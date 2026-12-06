import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ChevronDown,
  DatabaseBackup,
  Download,
  HardDriveUpload,
  History,
  Loader2,
  Pin,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  createSqliteBackupOnServer,
  deleteSqliteBackupOnServer,
  downloadSqliteBackupFile,
  fetchSqliteBackupBytes,
  fetchSqliteBackups,
  importSqliteBackupFile,
  restoreSqliteBackupOnServer,
  triggerBlobDownload,
  updateSqliteBackupMetaOnServer,
  type PersistedCareerStatePayload,
  type SqliteBackupEntry,
  type SqliteBackupSource,
} from '../utils/careerStateApi';
import {
  deleteBrowserSandboxBackup,
  isBrowserSandboxSupported,
  listBrowserSandboxBackups,
  readBackupFileFromBrowserSandbox,
  saveBackupToBrowserSandbox,
  updateBrowserSandboxBackupMeta,
  type SandboxBackupEntry,
} from '../utils/sandboxBackupStorage';

interface BackupFeedback {
  type: 'success' | 'error';
  message: string;
}

interface SqliteBackupMenuProps {
  onFlushBeforeBackup: () => Promise<void>;
  onRestoredState: (state: PersistedCareerStatePayload) => void;
  onFeedback: (feedback: BackupFeedback) => void;
}

interface MergedBackupItem {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  label: string;
  source: SqliteBackupSource;
  pinned: boolean;
  companyCount: number;
  inServerSandbox: boolean;
  inBrowserSandbox: boolean;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

function formatCreatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}/${pad(date.getMonth() + 1)}/${pad(
    date.getDate()
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(
    date.getSeconds()
  )}`;
}

function mergeBackupLists(
  serverItems: SqliteBackupEntry[],
  browserItems: SandboxBackupEntry[]
): MergedBackupItem[] {
  const byName = new Map<string, MergedBackupItem>();

  for (const item of serverItems) {
    byName.set(item.filename, {
      filename: item.filename,
      sizeBytes: item.sizeBytes,
      createdAt: item.createdAt,
      label: item.label,
      source: item.source,
      pinned: item.pinned,
      companyCount: item.companyCount,
      inServerSandbox: true,
      inBrowserSandbox: false,
    });
  }

  for (const item of browserItems) {
    const existing = byName.get(item.filename);
    if (existing) {
      existing.inBrowserSandbox = true;
      if (!existing.label && item.label) {
        existing.label = item.label;
      }
      if (!existing.pinned && item.pinned) {
        existing.pinned = true;
      }
    } else {
      byName.set(item.filename, {
        filename: item.filename,
        sizeBytes: item.sizeBytes,
        createdAt: item.createdAt,
        label: item.label,
        source: item.source,
        pinned: item.pinned,
        companyCount: item.companyCount,
        inServerSandbox: false,
        inBrowserSandbox: true,
      });
    }
  }

  return Array.from(byName.values()).sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

export function SqliteBackupMenu({
  onFlushBeforeBackup,
  onRestoredState,
  onFeedback,
}: SqliteBackupMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [sqliteEnabled, setSqliteEnabled] = useState(true);
  const [backups, setBackups] = useState<MergedBackupItem[]>([]);
  const [backupMemo, setBackupMemo] = useState('');
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [busyFilename, setBusyFilename] = useState<string | null>(null);
  const [pendingRestoreFilename, setPendingRestoreFilename] = useState<
    string | null
  >(null);

  const browserSandboxAvailable = isBrowserSandboxSupported();

  useEffect(() => {
    if (!isOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setIsOpen(false);
        setPendingRestoreFilename(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
        setPendingRestoreFilename(null);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const refreshMergedList = async (
    overrideServerList?: SqliteBackupEntry[]
  ) => {
    const [serverResult, browserList] = await Promise.all([
      overrideServerList
        ? Promise.resolve({ sqliteEnabled: true, backups: overrideServerList })
        : fetchSqliteBackups().catch(() => ({
            sqliteEnabled: false,
            backups: [] as SqliteBackupEntry[],
          })),
      listBrowserSandboxBackups().catch(() => [] as SandboxBackupEntry[]),
    ]);
    setSqliteEnabled(serverResult.sqliteEnabled);
    setBackups(mergeBackupLists(serverResult.backups, browserList));
  };

  const loadBackups = async () => {
    setIsLoadingList(true);
    try {
      await refreshMergedList();
    } finally {
      setIsLoadingList(false);
    }
  };

  const mirrorBackupToBrowserSandbox = async (entry: SqliteBackupEntry) => {
    if (!browserSandboxAvailable) return false;
    try {
      const bytes = await fetchSqliteBackupBytes(entry.filename);
      return await saveBackupToBrowserSandbox(
        {
          filename: entry.filename,
          sizeBytes: entry.sizeBytes,
          createdAt: entry.createdAt,
          label: entry.label,
          source: entry.source,
          pinned: entry.pinned,
          companyCount: entry.companyCount,
        },
        bytes
      );
    } catch {
      return false;
    }
  };

  const handleToggleOpen = () => {
    const nextOpen = !isOpen;
    setIsOpen(nextOpen);
    setPendingRestoreFilename(null);
    if (nextOpen) {
      void loadBackups();
    }
  };

  const handleSaveToSandbox = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isCreating || isImporting) return;
    setIsCreating(true);
    setPendingRestoreFilename(null);
    try {
      await onFlushBeforeBackup();
      const trimmedMemo = backupMemo.trim();
      const { backup, backups: updatedServerList } =
        await createSqliteBackupOnServer({
          label: trimmedMemo,
        });

      const mirroredToOpfs = await mirrorBackupToBrowserSandbox(backup);
      await refreshMergedList(updatedServerList);
      setBackupMemo('');

      const locationText = mirroredToOpfs
        ? 'アプリ専用サンドボックス（ブラウザ＋サーバー）'
        : 'アプリ専用サンドボックス（data/backups）';
      const labelText = backup.label ? `「${backup.label}」` : '';
      onFeedback({
        type: 'success',
        message: `SQLiteバックアップ${labelText}を${locationText}に履歴保存しました（Downloadsには保存されません）。`,
      });
    } catch (error) {
      onFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'SQLiteバックアップの作成に失敗しました。',
      });
    } finally {
      setIsCreating(false);
    }
  };

  const handleTriggerSqliteImport = () => {
    if (isCreating || isImporting || busyFilename) return;
    fileInputRef.current?.click();
  };

  const handleSqliteFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsImporting(true);
    setPendingRestoreFilename(null);
    try {
      await onFlushBeforeBackup();
      const result = await importSqliteBackupFile(file);
      if (result.safetyBackup) {
        await mirrorBackupToBrowserSandbox(result.safetyBackup);
      }
      await refreshMergedList(result.backups);
      onRestoredState(result.state);
      setIsOpen(false);
      const safetyNote = result.safetyBackup
        ? '（復元前の状態もサンドボックス履歴に自動退避しました）'
        : '';
      onFeedback({
        type: 'success',
        message: `SQLiteファイル（${file.name}）をインポートして復元しました${safetyNote}。`,
      });
    } catch (error) {
      onFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'SQLiteファイルのインポートに失敗しました。',
      });
    } finally {
      setIsImporting(false);
    }
  };

  const handleConfirmRestoreExisting = async (item: MergedBackupItem) => {
    if (busyFilename || isCreating || isImporting) return;
    setBusyFilename(item.filename);
    try {
      await onFlushBeforeBackup();
      let result;
      if (item.inServerSandbox) {
        result = await restoreSqliteBackupOnServer(item.filename);
      } else {
        const sandboxFile = await readBackupFileFromBrowserSandbox(
          item.filename
        );
        if (!sandboxFile) {
          throw new Error(
            'ブラウザのサンドボックスからバックアップファイルを読み込めませんでした。'
          );
        }
        result = await importSqliteBackupFile(sandboxFile);
      }

      if (result.safetyBackup) {
        await mirrorBackupToBrowserSandbox(result.safetyBackup);
      }
      await refreshMergedList(result.backups);
      onRestoredState(result.state);
      setPendingRestoreFilename(null);
      setIsOpen(false);
      const safetyNote = result.safetyBackup
        ? '（復元前の状態もサンドボックス履歴に自動退避しました）'
        : '';
      const displayName = item.label
        ? `「${item.label}」`
        : formatCreatedAt(item.createdAt);
      onFeedback({
        type: 'success',
        message: `サンドボックス履歴（${displayName}）から復元しました${safetyNote}。`,
      });
    } catch (error) {
      onFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'バックアップからの復元に失敗しました。',
      });
    } finally {
      setBusyFilename(null);
    }
  };

  const handleTogglePin = async (item: MergedBackupItem) => {
    if (busyFilename || isCreating || isImporting) return;
    setBusyFilename(item.filename);
    const nextPinned = !item.pinned;
    try {
      let updatedServerList: SqliteBackupEntry[] | undefined;
      if (item.inServerSandbox) {
        const res = await updateSqliteBackupMetaOnServer(item.filename, {
          pinned: nextPinned,
        });
        updatedServerList = res.backups;
      }
      if (item.inBrowserSandbox) {
        await updateBrowserSandboxBackupMeta(item.filename, {
          pinned: nextPinned,
        });
      }
      await refreshMergedList(updatedServerList);
    } catch (error) {
      onFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : '保護設定の変更に失敗しました。',
      });
    } finally {
      setBusyFilename(null);
    }
  };

  const handleExportOutsideSandbox = async (item: MergedBackupItem) => {
    if (busyFilename) return;
    setBusyFilename(item.filename);
    try {
      if (item.inServerSandbox) {
        await downloadSqliteBackupFile(item.filename);
      } else {
        const file = await readBackupFileFromBrowserSandbox(item.filename);
        if (!file) {
          throw new Error('サンドボックスからファイルを取得できませんでした。');
        }
        triggerBlobDownload(file, item.filename);
      }
      onFeedback({
        type: 'success',
        message: `SQLiteバックアップ（${item.filename}）を外部ファイルとして書き出しました。`,
      });
    } catch (error) {
      onFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : '外部への書き出しに失敗しました。',
      });
    } finally {
      setBusyFilename(null);
    }
  };

  const handleDeleteExisting = async (item: MergedBackupItem) => {
    if (busyFilename || item.pinned) return;
    setBusyFilename(item.filename);
    try {
      let updatedServerList: SqliteBackupEntry[] | undefined;
      if (item.inServerSandbox) {
        updatedServerList = await deleteSqliteBackupOnServer(item.filename);
      }
      if (item.inBrowserSandbox) {
        await deleteBrowserSandboxBackup(item.filename);
      }
      await refreshMergedList(updatedServerList);
      if (pendingRestoreFilename === item.filename) {
        setPendingRestoreFilename(null);
      }
      onFeedback({
        type: 'success',
        message: `バックアップ履歴（${formatCreatedAt(item.createdAt)}）を削除しました。`,
      });
    } catch (error) {
      onFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'バックアップの削除に失敗しました。',
      });
    } finally {
      setBusyFilename(null);
    }
  };

  const isAnyActionBusy = isCreating || isImporting || Boolean(busyFilename);

  return (
    <div ref={menuRef} className="relative shrink-0">
      <input
        ref={fileInputRef}
        type="file"
        accept=".sqlite,.sqlite3,.db,application/x-sqlite3,application/vnd.sqlite3"
        onChange={handleSqliteFileChange}
        className="sr-only"
        aria-label="外部のSQLiteバックアップファイルをインポート"
      />

      <button
        type="button"
        onClick={handleToggleOpen}
        aria-expanded={isOpen}
        aria-haspopup="dialog"
        className="inline-flex h-8 items-center gap-1.5 rounded-md border border-[var(--theme-border-control)] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
      >
        {isCreating || isImporting ? (
          <Loader2
            aria-hidden="true"
            className="h-3.5 w-3.5 animate-spin text-[var(--theme-ink)]"
          />
        ) : (
          <History
            aria-hidden="true"
            className="h-3.5 w-3.5 text-[var(--theme-ink)]"
          />
        )}
        <span>SQLite履歴・復元</span>
        <ChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
            isOpen ? 'rotate-180' : ''
          }`}
        />
      </button>

      {isOpen && (
        <div
          role="dialog"
          aria-label="SQLiteサンドボックス履歴管理"
          className="absolute right-0 z-30 mt-2 w-96 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--theme-border)] bg-white p-4 shadow-lg"
        >
          <div className="border-b border-[var(--theme-border-subtle)] pb-3">
            <div className="flex items-center gap-1.5">
              <ShieldCheck
                aria-hidden="true"
                className="h-4 w-4 text-[var(--theme-ink)] shrink-0"
              />
              <h2 className="text-xs font-semibold text-slate-900">
                SQLiteサンドボックス履歴管理
              </h2>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              Downloadsフォルダを使わず、アプリ専用のサンドボックス領域（
              {browserSandboxAvailable
                ? 'ブラウザOPFS＋サーバー'
                : 'サーバー専用領域'}
              ）に履歴を安全に保存します。誤削除を防ぎ、いつでも復元できます。
            </p>
          </div>

          {!sqliteEnabled ? (
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              現在の実行環境ではSQLiteデータベースが無効になっているため、履歴管理機能を利用できません。JSONのエクスポート／インポートをご利用ください。
            </p>
          ) : (
            <>
              <form onSubmit={handleSaveToSandbox} className="mt-3 space-y-2">
                <label htmlFor="sqlite-backup-memo" className="sr-only">
                  バックアップ履歴メモ（任意）
                </label>
                <input
                  id="sqlite-backup-memo"
                  type="text"
                  value={backupMemo}
                  onChange={(e) => setBackupMemo(e.target.value)}
                  placeholder="履歴メモ（任意：例 一次面接前、条件見直し前）"
                  maxLength={60}
                  disabled={isAnyActionBusy}
                  className="h-8 w-full rounded-md border border-[var(--theme-border-control)] bg-white px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[var(--theme-primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                />
                <button
                  type="submit"
                  disabled={isAnyActionBusy}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--theme-primary)] px-3 text-xs font-semibold text-[var(--theme-on-primary)] transition-colors hover:bg-[var(--theme-primary-hover)] disabled:cursor-wait disabled:opacity-70 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                >
                  {isCreating ? (
                    <Loader2
                      aria-hidden="true"
                      className="h-3.5 w-3.5 animate-spin"
                    />
                  ) : (
                    <DatabaseBackup
                      aria-hidden="true"
                      className="h-3.5 w-3.5"
                    />
                  )}
                  <span>
                    {isCreating
                      ? 'サンドボックスに保存中...'
                      : '現在の状態をサンドボックスに履歴保存'}
                  </span>
                </button>
              </form>

              <div className="mt-4 border-t border-[var(--theme-border-subtle)] pt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-700">
                    保存済み履歴（保護中は自動削除されません）
                  </span>
                  <span className="text-[11px] text-slate-400 tabular-nums">
                    {backups.length} 件
                  </span>
                </div>

                {isLoadingList ? (
                  <div className="mt-3 flex items-center justify-center gap-1.5 py-4 text-xs text-slate-500">
                    <Loader2
                      aria-hidden="true"
                      className="h-3.5 w-3.5 animate-spin"
                    />
                    <span>履歴を読み込み中...</span>
                  </div>
                ) : backups.length === 0 ? (
                  <p className="mt-2.5 rounded-lg bg-[var(--theme-surface-soft)] px-3 py-3 text-center text-[11px] text-slate-500">
                    まだサンドボックス履歴がありません
                  </p>
                ) : (
                  <ul className="mt-2 max-h-60 space-y-1.5 overflow-y-auto pr-0.5">
                    {backups.map((item) => {
                      const isRowBusy = busyFilename === item.filename;
                      const isConfirmingRestore =
                        pendingRestoreFilename === item.filename;
                      const titleText =
                        item.label ||
                        (item.source === 'pre-restore'
                          ? '復元前の自動退避'
                          : '手動バックアップ');

                      return (
                        <li
                          key={item.filename}
                          className={`rounded-lg border px-2.5 py-2 ${
                            item.pinned
                              ? 'border-[var(--theme-primary)]/40 bg-[var(--theme-surface-soft)]'
                              : 'border-[var(--theme-border-subtle)] bg-[var(--theme-surface-soft)]/70'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                {item.pinned && (
                                  <Pin
                                    aria-hidden="true"
                                    className="h-3 w-3 shrink-0 text-[var(--theme-ink)]"
                                  />
                                )}
                                <p className="truncate text-xs font-semibold text-slate-900">
                                  {titleText}
                                </p>
                              </div>
                              <p className="mt-0.5 truncate text-[10px] text-slate-500 tabular-nums">
                                {formatCreatedAt(item.createdAt)} · 企業{' '}
                                {item.companyCount}社 ·{' '}
                                {formatByteSize(item.sizeBytes)}
                              </p>
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={isAnyActionBusy}
                                onClick={() => void handleTogglePin(item)}
                                title={
                                  item.pinned
                                    ? '保護を解除'
                                    : '保護する（削除・自動整理を防止）'
                                }
                                aria-pressed={item.pinned}
                                aria-label={
                                  item.pinned
                                    ? `${titleText}の保護を解除`
                                    : `${titleText}を保護`
                                }
                                className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                                  item.pinned
                                    ? 'border-[var(--theme-primary)] bg-[var(--theme-surface-tray)] text-[var(--theme-ink)]'
                                    : 'border-[var(--theme-border-control)] bg-white text-slate-500 hover:border-[var(--theme-border-hover)] hover:text-slate-900'
                                }`}
                              >
                                <Pin
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5"
                                />
                              </button>

                              <button
                                type="button"
                                disabled={isAnyActionBusy}
                                onClick={() =>
                                  setPendingRestoreFilename(
                                    isConfirmingRestore ? null : item.filename
                                  )
                                }
                                title="この時点へ復元"
                                aria-label={`${titleText}から復元`}
                                className={`inline-flex h-7 w-7 items-center justify-center rounded-md border transition-colors disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)] ${
                                  isConfirmingRestore
                                    ? 'border-[var(--theme-primary)] bg-[var(--theme-primary)] text-[var(--theme-on-primary)]'
                                    : 'border-[var(--theme-border-control)] bg-white text-[var(--theme-ink)] hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-tray)]'
                                }`}
                              >
                                {isRowBusy ? (
                                  <Loader2
                                    aria-hidden="true"
                                    className="h-3.5 w-3.5 animate-spin"
                                  />
                                ) : (
                                  <RotateCcw
                                    aria-hidden="true"
                                    className="h-3.5 w-3.5"
                                  />
                                )}
                              </button>

                              <button
                                type="button"
                                disabled={isAnyActionBusy}
                                onClick={() =>
                                  void handleExportOutsideSandbox(item)
                                }
                                title="外部ファイルとして書き出し（任意）"
                                aria-label={`${titleText}を外部ファイルとして書き出し`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--theme-border-control)] bg-white text-slate-500 transition-colors hover:border-[var(--theme-border-hover)] hover:text-slate-900 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                              >
                                <Download
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5"
                                />
                              </button>

                              <button
                                type="button"
                                disabled={isAnyActionBusy || item.pinned}
                                onClick={() => void handleDeleteExisting(item)}
                                title={
                                  item.pinned
                                    ? '保護中のため削除できません'
                                    : '履歴を削除'
                                }
                                aria-label={`${titleText}を削除`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:cursor-not-allowed disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/40"
                              >
                                <Trash2
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5"
                                />
                              </button>
                            </div>
                          </div>

                          {isConfirmingRestore && (
                            <div className="mt-2 rounded-md border border-[var(--theme-border)] bg-white p-2">
                              <p className="text-[11px] leading-snug text-slate-700">
                                この時点のデータへ復元しますか？（現在の状態は自動でサンドボックス履歴に退避されます）
                              </p>
                              <div className="mt-2 flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  disabled={isAnyActionBusy}
                                  onClick={() =>
                                    setPendingRestoreFilename(null)
                                  }
                                  className="inline-flex h-7 items-center rounded px-2.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100"
                                >
                                  キャンセル
                                </button>
                                <button
                                  type="button"
                                  disabled={isAnyActionBusy}
                                  onClick={() =>
                                    void handleConfirmRestoreExisting(item)
                                  }
                                  className="inline-flex h-7 items-center rounded bg-[var(--theme-primary)] px-2.5 text-[11px] font-semibold text-[var(--theme-on-primary)] hover:bg-[var(--theme-primary-hover)] disabled:opacity-60"
                                >
                                  復元を実行
                                </button>
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>

              <div className="mt-3 border-t border-[var(--theme-border-subtle)] pt-3">
                <button
                  type="button"
                  disabled={isAnyActionBusy}
                  onClick={handleTriggerSqliteImport}
                  className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--theme-border-control)] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 disabled:cursor-wait disabled:opacity-60 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                >
                  {isImporting ? (
                    <Loader2
                      aria-hidden="true"
                      className="h-3.5 w-3.5 animate-spin"
                    />
                  ) : (
                    <HardDriveUpload
                      aria-hidden="true"
                      className="h-3.5 w-3.5 text-[var(--theme-ink)]"
                    />
                  )}
                  <span>
                    {isImporting
                      ? 'SQLiteファイルを復元中...'
                      : '別端末などの .sqlite ファイルから復元'}
                  </span>
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}

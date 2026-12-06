import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  ChevronDown,
  DatabaseBackup,
  Download,
  HardDriveDownload,
  HardDriveUpload,
  Loader2,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  createSqliteBackupOnServer,
  deleteSqliteBackupOnServer,
  downloadSqliteBackupFile,
  fetchSqliteBackups,
  importSqliteBackupFile,
  restoreSqliteBackupOnServer,
  type PersistedCareerStatePayload,
  type SqliteBackupEntry,
} from '../utils/careerStateApi';

interface BackupFeedback {
  type: 'success' | 'error';
  message: string;
}

interface SqliteBackupMenuProps {
  onFlushBeforeBackup: () => Promise<void>;
  onRestoredState: (state: PersistedCareerStatePayload) => void;
  onFeedback: (feedback: BackupFeedback) => void;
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

export function SqliteBackupMenu({
  onFlushBeforeBackup,
  onRestoredState,
  onFeedback,
}: SqliteBackupMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [sqliteEnabled, setSqliteEnabled] = useState(true);
  const [backups, setBackups] = useState<SqliteBackupEntry[]>([]);
  const [isLoadingList, setIsLoadingList] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [busyFilename, setBusyFilename] = useState<string | null>(null);
  const [pendingRestoreFilename, setPendingRestoreFilename] = useState<
    string | null
  >(null);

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

  const loadBackups = async () => {
    setIsLoadingList(true);
    try {
      const result = await fetchSqliteBackups();
      setSqliteEnabled(result.sqliteEnabled);
      setBackups(result.backups);
    } catch {
      setBackups([]);
    } finally {
      setIsLoadingList(false);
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

  const handleCreateBackup = async (downloadImmediately: boolean) => {
    if (isCreating || isImporting) return;
    setIsCreating(true);
    setPendingRestoreFilename(null);
    try {
      await onFlushBeforeBackup();
      const { backup, backups: updatedList } =
        await createSqliteBackupOnServer();
      setBackups(updatedList);
      setSqliteEnabled(true);

      if (downloadImmediately) {
        await downloadSqliteBackupFile(backup.filename);
        onFeedback({
          type: 'success',
          message: `SQLiteバックアップ（${backup.filename}）を作成しダウンロードしました（保存先：${backup.relativePath}）。`,
        });
      } else {
        onFeedback({
          type: 'success',
          message: `SQLiteバックアップを作成しました（保存先：${backup.relativePath}）。`,
        });
      }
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
      setBackups(result.backups);
      onRestoredState(result.state);
      setIsOpen(false);
      const safetyNote = result.safetyBackup
        ? `（復元前の状態は ${result.safetyBackup.filename} に自動保存しました）`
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

  const handleConfirmRestoreExisting = async (filename: string) => {
    if (busyFilename || isCreating || isImporting) return;
    setBusyFilename(filename);
    try {
      await onFlushBeforeBackup();
      const result = await restoreSqliteBackupOnServer(filename);
      setBackups(result.backups);
      onRestoredState(result.state);
      setPendingRestoreFilename(null);
      setIsOpen(false);
      const safetyNote = result.safetyBackup
        ? `（復元前の状態は ${result.safetyBackup.filename} に自動保存しました）`
        : '';
      onFeedback({
        type: 'success',
        message: `バックアップ（${filename}）から復元しました${safetyNote}。`,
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

  const handleDownloadExisting = async (filename: string) => {
    if (busyFilename) return;
    setBusyFilename(filename);
    try {
      await downloadSqliteBackupFile(filename);
      onFeedback({
        type: 'success',
        message: `SQLiteバックアップ（${filename}）をダウンロードしました。`,
      });
    } catch (error) {
      onFeedback({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'バックアップのダウンロードに失敗しました。',
      });
    } finally {
      setBusyFilename(null);
    }
  };

  const handleDeleteExisting = async (filename: string) => {
    if (busyFilename) return;
    setBusyFilename(filename);
    try {
      const updated = await deleteSqliteBackupOnServer(filename);
      setBackups(updated);
      if (pendingRestoreFilename === filename) {
        setPendingRestoreFilename(null);
      }
      onFeedback({
        type: 'success',
        message: `バックアップ（${filename}）を削除しました。`,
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
        aria-label="SQLiteバックアップファイルをインポート"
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
          <DatabaseBackup
            aria-hidden="true"
            className="h-3.5 w-3.5 text-[var(--theme-ink)]"
          />
        )}
        <span>SQLiteバックアップ・復元</span>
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
          aria-label="SQLiteバックアップと復元"
          className="absolute right-0 z-30 mt-2 w-84 max-w-[calc(100vw-2rem)] rounded-xl border border-[var(--theme-border)] bg-white p-4 shadow-lg"
        >
          <div className="border-b border-[var(--theme-border-subtle)] pb-3">
            <h2 className="text-xs font-semibold text-slate-900">
              SQLiteバックアップ・復元
            </h2>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-500">
              バックアップの作成・ダウンロードと、`.sqlite` ファイルや履歴からの復元ができます（復元時は現在の状態も自動退避されます）。
            </p>
          </div>

          {!sqliteEnabled ? (
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              現在の実行環境ではSQLiteデータベースが無効になっているため、バックアップ・復元機能を利用できません。JSONのエクスポート／インポートをご利用ください。
            </p>
          ) : (
            <>
              <div className="mt-3 space-y-2">
                <button
                  type="button"
                  disabled={isAnyActionBusy}
                  onClick={() => void handleCreateBackup(true)}
                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-[var(--theme-primary)] px-3 text-xs font-semibold text-[var(--theme-on-primary)] transition-colors hover:bg-[var(--theme-primary-hover)] disabled:cursor-wait disabled:opacity-70 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                >
                  {isCreating ? (
                    <Loader2
                      aria-hidden="true"
                      className="h-3.5 w-3.5 animate-spin"
                    />
                  ) : (
                    <HardDriveDownload
                      aria-hidden="true"
                      className="h-3.5 w-3.5"
                    />
                  )}
                  <span>
                    {isCreating
                      ? 'バックアップ作成中...'
                      : 'バックアップを作成してダウンロード'}
                  </span>
                </button>

                <div className="grid grid-cols-1 gap-1.5">
                  <button
                    type="button"
                    disabled={isAnyActionBusy}
                    onClick={() => void handleCreateBackup(false)}
                    className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--theme-border-control)] bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-soft)] hover:text-slate-900 disabled:cursor-wait disabled:opacity-60 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                  >
                    <DatabaseBackup
                      aria-hidden="true"
                      className="h-3.5 w-3.5 text-[var(--theme-ink)]"
                    />
                    <span>サーバー内（data/backups）のみに保存</span>
                  </button>

                  <button
                    type="button"
                    disabled={isAnyActionBusy}
                    onClick={handleTriggerSqliteImport}
                    className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--theme-border-control)] bg-[var(--theme-surface-soft)] px-3 text-xs font-semibold text-[var(--theme-ink)] transition-colors hover:border-[var(--theme-border-hover)] hover:bg-[var(--theme-surface-tray)] disabled:cursor-wait disabled:opacity-60 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                  >
                    {isImporting ? (
                      <Loader2
                        aria-hidden="true"
                        className="h-3.5 w-3.5 animate-spin"
                      />
                    ) : (
                      <HardDriveUpload
                        aria-hidden="true"
                        className="h-3.5 w-3.5"
                      />
                    )}
                    <span>
                      {isImporting
                        ? 'SQLiteファイルを復元中...'
                        : 'SQLiteファイルをインポート（復元）'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="mt-4 border-t border-[var(--theme-border-subtle)] pt-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-700">
                    作成済みバックアップ（最大30世代）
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
                    <span>読み込み中...</span>
                  </div>
                ) : backups.length === 0 ? (
                  <p className="mt-2.5 rounded-lg bg-[var(--theme-surface-soft)] px-3 py-3 text-center text-[11px] text-slate-500">
                    まだバックアップがありません
                  </p>
                ) : (
                  <ul className="mt-2 max-h-52 space-y-1.5 overflow-y-auto pr-0.5">
                    {backups.map((item) => {
                      const isRowBusy = busyFilename === item.filename;
                      const isConfirmingRestore =
                        pendingRestoreFilename === item.filename;

                      return (
                        <li
                          key={item.filename}
                          className="rounded-lg border border-[var(--theme-border-subtle)] bg-[var(--theme-surface-soft)] px-2.5 py-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[11px] font-semibold text-slate-800 tabular-nums">
                                {formatCreatedAt(item.createdAt)}
                              </p>
                              <p className="truncate text-[10px] text-slate-500 tabular-nums">
                                {item.filename} · {formatByteSize(item.sizeBytes)}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                disabled={isAnyActionBusy}
                                onClick={() =>
                                  setPendingRestoreFilename(
                                    isConfirmingRestore ? null : item.filename
                                  )
                                }
                                title="このバックアップから復元"
                                aria-label={`${item.filename}から復元`}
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
                                  void handleDownloadExisting(item.filename)
                                }
                                title="ダウンロード"
                                aria-label={`${item.filename}をダウンロード`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--theme-border-control)] bg-white text-slate-600 transition-colors hover:border-[var(--theme-border-hover)] hover:text-slate-900 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--theme-ring)]"
                              >
                                <Download
                                  aria-hidden="true"
                                  className="h-3.5 w-3.5"
                                />
                              </button>
                              <button
                                type="button"
                                disabled={isAnyActionBusy}
                                onClick={() =>
                                  void handleDeleteExisting(item.filename)
                                }
                                title="削除"
                                aria-label={`${item.filename}を削除`}
                                className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-transparent text-slate-400 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400/40"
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
                                この時点のデータへ復元しますか？（現在のデータは自動でバックアップされます）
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
                                    void handleConfirmRestoreExisting(
                                      item.filename
                                    )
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
            </>
          )}
        </div>
      )}
    </div>
  );
}

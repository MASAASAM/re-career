import type { SqliteBackupSource } from './careerStateApi';

export interface SandboxBackupEntry {
  filename: string;
  sizeBytes: number;
  createdAt: string;
  label: string;
  source: SqliteBackupSource;
  pinned: boolean;
  companyCount: number;
}

const OPFS_BACKUP_DIR_NAME = 'career-step-backups';
const OPFS_MANIFEST_FILE = 'manifest.json';
const BACKUP_FILENAME_RE =
  /^career-step-backup-\d{8}-\d{6}(?:-\d{3})?\.sqlite$/;
const MAX_SANDBOX_UNPINNED = 30;

export function isBrowserSandboxSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage !== 'undefined' &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

async function getBackupDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  if (!isBrowserSandboxSupported()) return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OPFS_BACKUP_DIR_NAME, {
      create: true,
    });
  } catch {
    return null;
  }
}

async function readManifest(
  dir: FileSystemDirectoryHandle
): Promise<Record<string, SandboxBackupEntry>> {
  try {
    const handle = await dir.getFileHandle(OPFS_MANIFEST_FILE);
    const file = await handle.getFile();
    const text = await file.text();
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, SandboxBackupEntry> = {};
    for (const [key, value] of Object.entries(
      parsed as Record<string, unknown>
    )) {
      if (
        !BACKUP_FILENAME_RE.test(key) ||
        typeof value !== 'object' ||
        value === null
      ) {
        continue;
      }
      const record = value as Record<string, unknown>;
      result[key] = {
        filename: key,
        sizeBytes:
          typeof record.sizeBytes === 'number' &&
          Number.isFinite(record.sizeBytes)
            ? Math.max(0, Math.round(record.sizeBytes))
            : 0,
        createdAt:
          typeof record.createdAt === 'string'
            ? record.createdAt
            : new Date().toISOString(),
        label:
          typeof record.label === 'string' ? record.label.trim().slice(0, 60) : '',
        source: record.source === 'pre-restore' ? 'pre-restore' : 'manual',
        pinned: Boolean(record.pinned),
        companyCount:
          typeof record.companyCount === 'number' &&
          Number.isFinite(record.companyCount)
            ? Math.max(0, Math.round(record.companyCount))
            : 0,
      };
    }
    return result;
  } catch {
    return {};
  }
}

async function writeManifest(
  dir: FileSystemDirectoryHandle,
  manifest: Record<string, SandboxBackupEntry>
): Promise<void> {
  try {
    const handle = await dir.getFileHandle(OPFS_MANIFEST_FILE, {
      create: true,
    });
    const writable = await handle.createWritable();
    await writable.write(JSON.stringify(manifest, null, 2));
    await writable.close();
  } catch {
    // Ignore OPFS manifest write restrictions
  }
}

export async function listBrowserSandboxBackups(): Promise<
  SandboxBackupEntry[]
> {
  const dir = await getBackupDirectoryHandle();
  if (!dir) return [];

  const manifest = await readManifest(dir);
  const existingEntries: SandboxBackupEntry[] = [];
  let manifestChanged = false;

  for (const [filename, meta] of Object.entries(manifest)) {
    if (!BACKUP_FILENAME_RE.test(filename)) {
      delete manifest[filename];
      manifestChanged = true;
      continue;
    }
    try {
      const handle = await dir.getFileHandle(filename);
      const file = await handle.getFile();
      existingEntries.push({
        ...meta,
        sizeBytes: file.size || meta.sizeBytes,
      });
    } catch {
      delete manifest[filename];
      manifestChanged = true;
    }
  }

  if (manifestChanged) {
    await writeManifest(dir, manifest);
  }

  return existingEntries.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

export async function saveBackupToBrowserSandbox(
  entry: SandboxBackupEntry,
  bytes: ArrayBuffer
): Promise<boolean> {
  if (!BACKUP_FILENAME_RE.test(entry.filename)) return false;
  const dir = await getBackupDirectoryHandle();
  if (!dir) return false;

  try {
    const fileHandle = await dir.getFileHandle(entry.filename, {
      create: true,
    });
    const writable = await fileHandle.createWritable();
    await writable.write(bytes);
    await writable.close();

    const manifest = await readManifest(dir);
    manifest[entry.filename] = {
      ...entry,
      sizeBytes: bytes.byteLength,
    };

    const unpinned = Object.values(manifest)
      .filter((item) => !item.pinned)
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

    for (const stale of unpinned.slice(MAX_SANDBOX_UNPINNED)) {
      try {
        await dir.removeEntry(stale.filename);
      } catch {
        // Ignore removal errors
      }
      delete manifest[stale.filename];
    }

    await writeManifest(dir, manifest);
    return true;
  } catch {
    return false;
  }
}

export async function readBackupFileFromBrowserSandbox(
  filename: string
): Promise<File | null> {
  if (!BACKUP_FILENAME_RE.test(filename)) return null;
  const dir = await getBackupDirectoryHandle();
  if (!dir) return null;

  try {
    const handle = await dir.getFileHandle(filename);
    const file = await handle.getFile();
    return new File([await file.arrayBuffer()], filename, {
      type: 'application/x-sqlite3',
    });
  } catch {
    return null;
  }
}

export async function updateBrowserSandboxBackupMeta(
  filename: string,
  patch: { label?: string; pinned?: boolean }
): Promise<void> {
  if (!BACKUP_FILENAME_RE.test(filename)) return;
  const dir = await getBackupDirectoryHandle();
  if (!dir) return;

  const manifest = await readManifest(dir);
  const current = manifest[filename];
  if (!current) return;

  manifest[filename] = {
    ...current,
    ...(typeof patch.label === 'string'
      ? { label: patch.label.trim().slice(0, 60) }
      : {}),
    ...(typeof patch.pinned === 'boolean' ? { pinned: patch.pinned } : {}),
  };
  await writeManifest(dir, manifest);
}

export async function deleteBrowserSandboxBackup(
  filename: string
): Promise<boolean> {
  if (!BACKUP_FILENAME_RE.test(filename)) return false;
  const dir = await getBackupDirectoryHandle();
  if (!dir) return false;

  const manifest = await readManifest(dir);
  if (manifest[filename]?.pinned) {
    throw new Error(
      '保護されたバックアップは削除できません。先に保護を解除してください。'
    );
  }

  let removed = false;
  try {
    await dir.removeEntry(filename);
    removed = true;
  } catch {
    // Entry may already be absent
  }

  if (filename in manifest) {
    delete manifest[filename];
    await writeManifest(dir, manifest);
    removed = true;
  }

  return removed;
}

const OPFS_ATTACHMENTS_DIR_NAME = 'career-step-company-files';
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function isOpfsSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.storage !== 'undefined' &&
    typeof navigator.storage.getDirectory === 'function'
  );
}

function buildSafeAttachmentKey(companyId: string, fileId: string): string | null {
  const c = companyId.trim();
  const f = fileId.trim();
  if (!SAFE_ID_RE.test(c) || !SAFE_ID_RE.test(f)) return null;
  return `${c}__${f}.bin`;
}

async function getAttachmentsDir(): Promise<FileSystemDirectoryHandle | null> {
  if (!isOpfsSupported()) return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OPFS_ATTACHMENTS_DIR_NAME, {
      create: true,
    });
  } catch {
    return null;
  }
}

export async function saveCompanyAttachmentToSandbox(
  companyId: string,
  fileId: string,
  bytes: ArrayBuffer
): Promise<boolean> {
  const key = buildSafeAttachmentKey(companyId, fileId);
  if (!key) return false;
  const dir = await getAttachmentsDir();
  if (!dir) return false;

  try {
    const handle = await dir.getFileHandle(key, { create: true });
    const writable = await handle.createWritable();
    await writable.write(bytes);
    await writable.close();
    return true;
  } catch {
    return false;
  }
}

export async function readCompanyAttachmentFromSandbox(
  companyId: string,
  fileId: string
): Promise<ArrayBuffer | null> {
  const key = buildSafeAttachmentKey(companyId, fileId);
  if (!key) return null;
  const dir = await getAttachmentsDir();
  if (!dir) return null;

  try {
    const handle = await dir.getFileHandle(key);
    const file = await handle.getFile();
    return await file.arrayBuffer();
  } catch {
    return null;
  }
}

export async function deleteCompanyAttachmentFromSandbox(
  companyId: string,
  fileId: string
): Promise<void> {
  const key = buildSafeAttachmentKey(companyId, fileId);
  if (!key) return;
  const dir = await getAttachmentsDir();
  if (!dir) return;

  try {
    await dir.removeEntry(key);
  } catch {
    // Ignore absent file
  }
}

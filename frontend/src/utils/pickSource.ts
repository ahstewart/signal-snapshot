/**
 * Decide what to import from files the user dropped or picked. Nothing here reads file contents
 * beyond the first 16 bytes; nothing leaves the browser.
 */

export type SourceFile = { file: File; kind: 'json-export' | 'desktop-db'; label: string };

const SQLITE_HEADER = 'SQLite format 3\u0000';

/** Names worth collecting when walking a dropped folder (media under files/ is skipped). */
export const isRelevantName = (name: string) => /\.(jsonl|sqlite3?|db)$/i.test(name) || name === 'metadata.json';

async function looksLikeSqlite(file: File): Promise<boolean> {
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  return head.length === 16 && [...head].every((b, i) => b === SQLITE_HEADER.charCodeAt(i));
}

export async function pickSource(files: File[], folderName?: string): Promise<SourceFile> {
  const byName = (re: RegExp) => files.find((f) => re.test(f.name));
  const jsonl = byName(/^main\.jsonl$/i) ?? byName(/\.jsonl$/i);
  if (jsonl) return { file: jsonl, kind: 'json-export', label: folderName || jsonl.name };

  const db = byName(/\.(sqlite3?|db)$/i) ?? (files.length === 1 ? files[0] : undefined);
  if (db) {
    if (await looksLikeSqlite(db)) return { file: db, kind: 'desktop-db', label: db.name };
    if (/\.(sqlite3?|db)$/i.test(db.name)) {
      throw new Error(
        `${db.name} is encrypted. Signal Desktop's database is protected with SQLCipher. ` +
          'Use Signal\'s "Export chat history" instead, or decrypt the database first.',
      );
    }
  }
  throw new Error(
    'No Signal data found. Drop the export folder (the one containing main.jsonl), the main.jsonl file itself, or a decrypted Signal Desktop database.',
  );
}

/** Collect relevant files from a drag-and-drop, descending into dropped folders (but not into files/). */
export async function filesFromDrop(dt: DataTransfer): Promise<{ files: File[]; folderName?: string }> {
  const items = [...dt.items];
  const entries = items.map((i) => i.webkitGetAsEntry?.()).filter((e): e is FileSystemEntry => !!e);
  if (!entries.length) return { files: [...dt.files] };

  const out: File[] = [];
  let folderName: string | undefined;
  const readAll = (dir: FileSystemDirectoryEntry) =>
    new Promise<FileSystemEntry[]>((resolve, reject) => {
      const reader = dir.createReader();
      const acc: FileSystemEntry[] = [];
      const next = () =>
        reader.readEntries((batch) => {
          if (!batch.length) resolve(acc);
          else {
            acc.push(...batch);
            next();
          }
        }, reject);
      next();
    });
  const walk = async (entry: FileSystemEntry, depth: number): Promise<void> => {
    if (entry.isFile) {
      if (depth === 0 || isRelevantName(entry.name)) {
        out.push(await new Promise<File>((res, rej) => (entry as FileSystemFileEntry).file(res, rej)));
      }
    } else if (entry.isDirectory && depth < 2 && entry.name !== 'files') {
      if (depth === 0) folderName = entry.name;
      for (const child of await readAll(entry as FileSystemDirectoryEntry)) await walk(child, depth + 1);
    }
  };
  for (const e of entries) await walk(e, 0);
  return { files: out, folderName };
}

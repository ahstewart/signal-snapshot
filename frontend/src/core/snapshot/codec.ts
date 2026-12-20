/**
 * Snapshot serialization. Uses only WebCrypto and CompressionStream (browser + Node 18+).
 *
 * Encrypted link format (`<id>.snap`):
 *   "SSNP" | version (1 byte) | IV (12 bytes) | AES-256-GCM( gzip( JSON(bundle) ) )
 *   The 5 header bytes are authenticated as additional data. The 256-bit key travels only in the URL
 *   fragment (#/w/<id>/<key>), which browsers never send to servers.
 *
 * Plain file format (`.snapshot`, shared directly inside Signal):
 *   "SSNZ" | version (1 byte) | gzip( JSON(bundle) )
 */
import { SNAPSHOT_SCHEMA_VERSION, type SnapshotBundle } from './types';

const ENC_MAGIC = [0x53, 0x53, 0x4e, 0x50]; // SSNP
const PLAIN_MAGIC = [0x53, 0x53, 0x4e, 0x5a]; // SSNZ
const FORMAT_VERSION = 1;

export class SnapshotFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotFormatError';
  }
}

async function streamBytes(input: Uint8Array, transform: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const stream = new Blob([input as BlobPart]).stream().pipeThrough(transform as unknown as ReadableWritablePair<Uint8Array, Uint8Array>);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const gzip = (b: Uint8Array) => streamBytes(b, new CompressionStream('gzip'));
const gunzip = (b: Uint8Array) => streamBytes(b, new DecompressionStream('gzip'));

export function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

const startsWith = (b: Uint8Array, magic: number[]) => magic.every((m, i) => b[i] === m);

function validate(value: unknown): SnapshotBundle {
  const b = value as SnapshotBundle;
  if (!b || b.generator !== 'signal-snapshot' || typeof b.schemaVersion !== 'number') {
    throw new SnapshotFormatError('This file is not a Signal Snapshot.');
  }
  if (b.schemaVersion > SNAPSHOT_SCHEMA_VERSION) {
    throw new SnapshotFormatError('This snapshot was made with a newer version of Signal Snapshot. Reload the page and try again.');
  }
  return b;
}

/** Random, URL-safe snapshot id (96 bits). */
export function newSnapshotId(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(12)));
}

export async function encryptSnapshot(bundle: SnapshotBundle): Promise<{ bytes: Uint8Array; key: string }> {
  const rawKey = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey('raw', rawKey, 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const header = new Uint8Array([...ENC_MAGIC, FORMAT_VERSION]);
  const plain = await gzip(new TextEncoder().encode(JSON.stringify(bundle)));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, key, plain as BufferSource));
  const out = new Uint8Array(header.length + iv.length + cipher.length);
  out.set(header, 0);
  out.set(iv, header.length);
  out.set(cipher, header.length + iv.length);
  return { bytes: out, key: toBase64Url(rawKey) };
}

export async function decryptSnapshot(bytes: Uint8Array, keyB64Url: string): Promise<SnapshotBundle> {
  if (bytes.length < 5 + 12 + 16 || !startsWith(bytes, ENC_MAGIC)) throw new SnapshotFormatError('This is not an encrypted Signal Snapshot.');
  if (bytes[4] !== FORMAT_VERSION) throw new SnapshotFormatError('Unsupported snapshot format version.');
  let rawKey: Uint8Array;
  try {
    rawKey = fromBase64Url(keyB64Url);
  } catch {
    throw new SnapshotFormatError('The link is incomplete: its key is malformed.');
  }
  if (rawKey.length !== 32) throw new SnapshotFormatError('The link is incomplete: its key has the wrong length.');
  const key = await crypto.subtle.importKey('raw', rawKey as BufferSource, 'AES-GCM', false, ['decrypt']);
  let plain: Uint8Array;
  try {
    plain = new Uint8Array(
      await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(5, 17), additionalData: bytes.slice(0, 5) }, key, bytes.slice(17)),
    );
  } catch {
    throw new SnapshotFormatError("This link's key doesn't match the snapshot. Check that the whole link was copied.");
  }
  return validate(JSON.parse(new TextDecoder().decode(await gunzip(plain))));
}

export async function encodeSnapshotFile(bundle: SnapshotBundle): Promise<Uint8Array> {
  const body = await gzip(new TextEncoder().encode(JSON.stringify(bundle)));
  const out = new Uint8Array(5 + body.length);
  out.set([...PLAIN_MAGIC, FORMAT_VERSION], 0);
  out.set(body, 5);
  return out;
}

export async function decodeSnapshotFile(bytes: Uint8Array): Promise<SnapshotBundle> {
  if (!startsWith(bytes, PLAIN_MAGIC)) {
    if (startsWith(bytes, ENC_MAGIC)) throw new SnapshotFormatError('This snapshot is encrypted. Open it with its link instead.');
    throw new SnapshotFormatError('This file is not a Signal Snapshot.');
  }
  if (bytes[4] !== FORMAT_VERSION) throw new SnapshotFormatError('Unsupported snapshot format version.');
  return validate(JSON.parse(new TextDecoder().decode(await gunzip(bytes.slice(5)))));
}

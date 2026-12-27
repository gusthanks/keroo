/**
 * src/core/syncCrypto.ts
 *
 * Keys and encryption for Keroo's optional sync.
 *
 * - The sync key is 25 random characters (125 bits) made on the first device and typed
 *   on the others. It never leaves the browser.
 * - HKDF-SHA-256 turns it into two independent secrets: a bearer token the server uses
 *   to find the file, and an AES-GCM-256 key the server never sees.
 * - A snapshot is the backup JSON, encrypted as it is (no compression, so every browser
 *   Keroo supports can read what another one wrote).
 *
 * Envelope: "KRS1" | flags (1 byte, 0 today) | IV (12 bytes) | AES-GCM ciphertext.
 * The first five bytes are authenticated as additional data.
 */

/** Crockford base32: no I, L, O or U, so a typed key is hard to get wrong. */
const KEY_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const SYNC_KEY_LENGTH = 25;
const KEY_GROUP = 5;

const MAGIC = [0x4b, 0x52, 0x53, 0x31]; // "KRS1"
const HEADER_BYTES = MAGIC.length + 1;
const IV_BYTES = 12;
const HKDF_SALT = 'keroo-sync-v1';

export type SyncCryptoErrorCode = 'CRYPTO_UNAVAILABLE' | 'BAD_ENVELOPE' | 'DECRYPT_FAILED';

export class SyncCryptoError extends Error {
  readonly code: SyncCryptoErrorCode;

  constructor(code: SyncCryptoErrorCode) {
    super(`[SyncCryptoError] ${code}`);
    this.name = 'SyncCryptoError';
    this.code = code;
  }
}

export interface SyncSecrets {
  /** 64 hex characters sent as `Authorization: Bearer`. */
  authToken: string;
  /** AES-GCM-256 key; stays in this browser. */
  encryptionKey: CryptoKey;
}

function getCrypto(): Crypto {
  const webCrypto = globalThis.crypto;
  if (!webCrypto?.subtle) {
    // Browsers only expose Web Crypto on HTTPS pages and on localhost.
    throw new SyncCryptoError('CRYPTO_UNAVAILABLE');
  }
  return webCrypto;
}

/** A fresh buffer-backed copy; keeps Web Crypto's BufferSource typing happy. */
function bytesOf(values: ArrayLike<number>): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(values.length));
  out.set(values);
  return out;
}

const utf8 = (text: string): Uint8Array<ArrayBuffer> => bytesOf(new TextEncoder().encode(text));

/** A new random sync key, without separators (25 characters). */
export function generateSyncKey(): string {
  const random = getCrypto().getRandomValues(new Uint8Array(SYNC_KEY_LENGTH));
  let key = '';
  // 256 is a multiple of 32, so the low five bits of a random byte are unbiased.
  for (const byte of random) key += KEY_ALPHABET[byte & 31];
  return key;
}

/**
 * Cleans a typed key: any case, spaces and dashes allowed, O read as 0 and I/L as 1.
 * Returns the 25 canonical characters, or null when it cannot be a sync key.
 */
export function normalizeSyncKey(input: string): string | null {
  const cleaned = input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (cleaned.length !== SYNC_KEY_LENGTH) return null;
  for (const char of cleaned) {
    if (!KEY_ALPHABET.includes(char)) return null;
  }
  return cleaned;
}

/** XXXXX-XXXXX-XXXXX-XXXXX-XXXXX, the way the key is shown and written down. */
export function formatSyncKey(key: string): string {
  const groups: string[] = [];
  for (let index = 0; index < key.length; index += KEY_GROUP) {
    groups.push(key.slice(index, index + KEY_GROUP));
  }
  return groups.join('-');
}

/** Derives the server token and the encryption key from a canonical sync key. */
export async function deriveSyncSecrets(key: string): Promise<SyncSecrets> {
  const subtle = getCrypto().subtle;
  const material = await subtle.importKey('raw', utf8(key), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const salt = utf8(HKDF_SALT);
  const authBits = await subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info: utf8('auth') },
    material,
    256
  );
  const encryptionKey = await subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: utf8('enc') },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
  const authToken = Array.from(new Uint8Array(authBits), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return { authToken, encryptionKey };
}

/** Encrypts snapshot text into the sync envelope. */
export async function encryptSnapshot(encryptionKey: CryptoKey, text: string): Promise<Uint8Array<ArrayBuffer>> {
  const webCrypto = getCrypto();
  const payload = utf8(text);
  const header = bytesOf([...MAGIC, 0]);
  const iv = webCrypto.getRandomValues(new Uint8Array(new ArrayBuffer(IV_BYTES)));
  const cipher = new Uint8Array(
    await webCrypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: header }, encryptionKey, payload)
  );
  const out = new Uint8Array(new ArrayBuffer(HEADER_BYTES + IV_BYTES + cipher.byteLength));
  out.set(header, 0);
  out.set(iv, HEADER_BYTES);
  out.set(cipher, HEADER_BYTES + IV_BYTES);
  return out;
}

/** Decrypts a sync envelope back into snapshot text. */
export async function decryptSnapshot(encryptionKey: CryptoKey, envelope: Uint8Array): Promise<string> {
  const webCrypto = getCrypto();
  if (envelope.byteLength <= HEADER_BYTES + IV_BYTES || MAGIC.some((value, index) => envelope[index] !== value)) {
    throw new SyncCryptoError('BAD_ENVELOPE');
  }
  // Flags are reserved: a copy written by a newer format is refused, never misread.
  if (envelope[MAGIC.length] !== 0) throw new SyncCryptoError('BAD_ENVELOPE');
  const header = bytesOf(envelope.subarray(0, HEADER_BYTES));
  const iv = bytesOf(envelope.subarray(HEADER_BYTES, HEADER_BYTES + IV_BYTES));
  const cipher = bytesOf(envelope.subarray(HEADER_BYTES + IV_BYTES));
  try {
    const plain = await webCrypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: header }, encryptionKey, cipher);
    return new TextDecoder().decode(plain);
  } catch {
    throw new SyncCryptoError('DECRYPT_FAILED');
  }
}

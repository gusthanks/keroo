/**
 * api/_syncHandler.js
 *
 * The whole logic of Keroo's optional sync endpoint, with the storage passed in, so the
 * tests can run it against memory and `api/sync.js` can run it against Vercel Blob.
 * (Vercel does not turn files that start with "_" into routes.)
 *
 * What the server stores is ONE opaque file per sync key: the browser encrypts the
 * database before it uploads, and the key never leaves the browser. The server only
 * sees a bearer token derived from that key, and it stores the file under the SHA-256
 * of that token.
 *
 * Protocol (all on one path):
 *   GET     -> 200 file bytes + X-Keroo-Version | 304 (same as X-Keroo-Have-Version) | 404
 *   PUT     -> X-Keroo-If-Version is required: a version (replace only that one) or
 *              "none" (create only). 200 { version } | 412 when the stored copy is another.
 *   DELETE  -> removes the copy and frees the deployment for a new key. 204.
 *
 * One deployment serves one sync key: the first key that uploads becomes the owner and
 * every other token gets 403. The address is public, so what a stranger can cost matters:
 * the owner is remembered in memory, and a request with any other token is refused from
 * that memory, without a storage call. A server instance reads the owner record once
 * when it starts and again at most every ten minutes.
 *
 * What a stranger can still do: while NO key owns the deployment (before the first
 * upload, or after the copy was deleted), each request costs one storage read, and an
 * upload takes the deployment (the real owner then sees "another key" and has to empty
 * the store). Once a key owns it: nothing to the copy (no read, write or delete), and no
 * storage calls beyond that occasional owner lookup.
 */

export const MAX_BODY_BYTES = 4 * 1024 * 1024;
export const OWNER_PATH = 'sync/owner.json';
export const ENVELOPE_MAGIC = [0x4b, 0x52, 0x53, 0x31]; // "KRS1"

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
/**
 * How long a known owner is trusted from memory. A reset shows up elsewhere after this.
 * "Nobody owns this yet" is never remembered: an answer of "no copy here" must always
 * come from the storage, because the app turns sync off when it hears it.
 */
const OWNER_CACHE_MS = 10 * 60_000;

/** Thrown by a storage when a conditional write finds another version (or an existing file). */
export class PreconditionFailed extends Error {
  constructor() {
    super('precondition failed');
    this.name = 'PreconditionFailed';
  }
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function json(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function bearerToken(request) {
  const header = request.headers.get('authorization') ?? '';
  const match = /^Bearer ([0-9a-f]{64})$/.exec(header.trim());
  return match && TOKEN_PATTERN.test(match[1]) ? match[1] : null;
}

/**
 * @param {{
 *   read(path: string, ifNoneMatch?: string): Promise<null | { notModified: true, version: string } | { bytes: Uint8Array, version: string }>,
 *   write(path: string, bytes: Uint8Array, options: { ifVersion?: string | null }): Promise<{ version: string }>,
 *   remove(path: string): Promise<void>,
 * }} storage
 * @param {{ now?: () => number }} [options]
 */
export function createSyncHandler(storage, options = {}) {
  const now = options.now ?? (() => Date.now());
  /** @type {{ vault: string | null, at: number } | null} */
  let ownerCache = null;

  async function loadOwner(force = false) {
    if (!force && ownerCache && ownerCache.vault !== null && now() - ownerCache.at < OWNER_CACHE_MS) {
      return ownerCache.vault;
    }
    const found = await storage.read(OWNER_PATH);
    let vault = null;
    if (found && 'bytes' in found) {
      try {
        const parsed = JSON.parse(textDecoder.decode(found.bytes));
        if (typeof parsed?.vault === 'string' && TOKEN_PATTERN.test(parsed.vault)) vault = parsed.vault;
      } catch {
        vault = null;
      }
    }
    ownerCache = { vault, at: now() };
    return vault;
  }

  /** Makes `vault` the owner when there is none yet. Returns the owner after the attempt. */
  async function claimOwner(vault) {
    try {
      await storage.write(OWNER_PATH, textEncoder.encode(JSON.stringify({ vault })), { ifVersion: null });
      ownerCache = { vault, at: now() };
      return vault;
    } catch (error) {
      if (error instanceof PreconditionFailed) return loadOwner(true);
      throw error;
    }
  }

  return async function handle(request) {
    const method = request.method.toUpperCase();
    if (method !== 'GET' && method !== 'PUT' && method !== 'DELETE') {
      return json(405, { error: 'method_not_allowed' }, { Allow: 'GET, PUT, DELETE' });
    }

    const token = bearerToken(request);
    if (!token) return json(401, { error: 'unauthorized' });

    try {
      const vault = await sha256Hex(token);
      const dataPath = `sync/${vault}.bin`;
      let owner = await loadOwner();
      // Refused from memory: a stranger's request must not cost a storage call. (After a
      // reset done through another instance, a new key can see this for up to ten minutes.)
      if (owner !== null && owner !== vault) return json(403, { error: 'other_key' });

      if (method === 'GET') {
        if (owner === null) return json(404, { error: 'not_found' });
        const have = request.headers.get('x-keroo-have-version') || undefined;
        const found = await storage.read(dataPath, have);
        if (!found) return json(404, { error: 'not_found' });
        if ('notModified' in found) {
          return new Response(null, {
            status: 304,
            headers: { 'X-Keroo-Version': found.version, 'Cache-Control': 'no-store' },
          });
        }
        return new Response(found.bytes, {
          status: 200,
          headers: {
            'Content-Type': 'application/octet-stream',
            'X-Content-Type-Options': 'nosniff',
            'X-Keroo-Version': found.version,
            'Cache-Control': 'no-store',
          },
        });
      }

      if (method === 'PUT') {
        const ifVersionHeader = request.headers.get('x-keroo-if-version');
        if (!ifVersionHeader) return json(400, { error: 'missing_if_version' });
        const declared = Number(request.headers.get('content-length') ?? '0');
        if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return json(413, { error: 'too_large' });
        const bytes = new Uint8Array(await request.arrayBuffer());
        if (bytes.byteLength > MAX_BODY_BYTES) return json(413, { error: 'too_large' });
        if (bytes.byteLength < ENVELOPE_MAGIC.length + 1 || ENVELOPE_MAGIC.some((value, index) => bytes[index] !== value)) {
          return json(400, { error: 'bad_envelope' });
        }
        if (owner === null) {
          owner = await claimOwner(vault);
          if (owner !== vault) return json(403, { error: 'other_key' });
        }
        try {
          const written = await storage.write(dataPath, bytes, {
            ifVersion: ifVersionHeader === 'none' ? null : ifVersionHeader,
          });
          return json(200, { version: written.version }, { 'X-Keroo-Version': written.version });
        } catch (error) {
          if (error instanceof PreconditionFailed) return json(412, { error: 'version_mismatch' });
          throw error;
        }
      }

      // DELETE
      if (owner === null) return json(404, { error: 'not_found' });
      await storage.remove(dataPath);
      await storage.remove(OWNER_PATH);
      ownerCache = { vault: null, at: now() };
      return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
    } catch (error) {
      console.error('[keroo-sync] storage error:', error instanceof Error ? error.message : error);
      return json(502, { error: 'storage_error' });
    }
  };
}

/** In-memory storage with the same contract as the Blob one (tests, local experiments). */
export function createMemoryStorage() {
  /** @type {Map<string, { bytes: Uint8Array, version: string }>} */
  const files = new Map();
  let counter = 0;
  const stats = { reads: 0, writes: 0, removes: 0 };
  return {
    files,
    stats,
    async read(path, ifNoneMatch) {
      stats.reads += 1;
      const file = files.get(path);
      if (!file) return null;
      if (ifNoneMatch && ifNoneMatch === file.version) return { notModified: true, version: file.version };
      return { bytes: file.bytes.slice(), version: file.version };
    },
    async write(path, bytes, { ifVersion } = {}) {
      stats.writes += 1;
      const file = files.get(path);
      if (ifVersion === null && file) throw new PreconditionFailed();
      if (typeof ifVersion === 'string' && (!file || file.version !== ifVersion)) throw new PreconditionFailed();
      counter += 1;
      const version = `"v${counter}"`;
      files.set(path, { bytes: bytes.slice(), version });
      return { version };
    },
    async remove(path) {
      stats.removes += 1;
      files.delete(path);
    },
  };
}

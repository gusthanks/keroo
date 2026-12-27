/**
 * api/sync.js  ->  /api/sync on Vercel
 *
 * Keroo's optional sync endpoint, backed by a PRIVATE Vercel Blob store connected to the
 * project. Without a store this answers 503 and the app keeps working local-only.
 * The logic lives in ./_syncHandler.js; this file only adapts Vercel Blob to it.
 */

import { BlobPreconditionFailedError, del, get, head, put } from '@vercel/blob';
import { createSyncHandler, PreconditionFailed } from './_syncHandler.js';

const ACCESS = 'private';

async function exists(path) {
  try {
    await head(path);
    return true;
  } catch {
    return false;
  }
}

const blobStorage = {
  async read(path, ifNoneMatch) {
    // useCache: false reads from the origin, so a copy written a moment ago is the one returned.
    const result = await get(path, { access: ACCESS, useCache: false, ifNoneMatch });
    if (!result) return null;
    if (result.statusCode === 304) return { notModified: true, version: result.blob.etag };
    const bytes = new Uint8Array(await new Response(result.stream).arrayBuffer());
    return { bytes, version: result.blob.etag };
  },
  async write(path, bytes, { ifVersion } = {}) {
    const options = {
      access: ACCESS,
      addRandomSuffix: false,
      contentType: 'application/octet-stream',
      cacheControlMaxAge: 60,
      allowOverwrite: ifVersion !== null,
    };
    if (typeof ifVersion === 'string') options.ifMatch = ifVersion;
    try {
      const blob = await put(path, Buffer.from(bytes), options);
      return { version: blob.etag };
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) throw new PreconditionFailed();
      // "Create only" has no dedicated error class: tell "already there" apart by looking.
      if (ifVersion === null && (await exists(path))) throw new PreconditionFailed();
      throw error;
    }
  },
  async remove(path) {
    await del(path);
  },
};

const handle = createSyncHandler(blobStorage);

function isConfigured() {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID);
}

export default {
  async fetch(request) {
    if (!isConfigured()) {
      return new Response(JSON.stringify({ error: 'not_configured' }), {
        status: 503,
        headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
      });
    }
    return handle(request);
  },
};

import { describe, it, expect, beforeEach } from 'vitest';
import { KerooDatabase } from '../db';
import { seedCleanSlate } from '../db/seed';
import {
  SYNC_STORAGE_KEY,
  SyncEngine,
  clearSyncState,
  createDexieSafetyStore,
  type SyncDeviceKind,
  type SyncStateStorage,
} from '../db/syncEngine';
import {
  SyncCryptoError,
  decryptSnapshot,
  deriveSyncSecrets,
  encryptSnapshot,
  formatSyncKey,
  generateSyncKey,
  normalizeSyncKey,
} from '../core/syncCrypto';
import {
  MAX_BODY_BYTES,
  OWNER_PATH,
  createMemoryStorage,
  createSyncHandler,
  type MemorySyncStorage,
} from '../../api/_syncHandler.js';
import type { Account, Transaction } from '../types';

const NOW = '2026-12-26T12:00:00.000Z';
const unique = () => `${Date.now()}_${Math.random().toString(36).slice(2)}`;

const makeAccount = (id: string, balanceCents: number): Account => ({
  id,
  name: id,
  type: 'checking',
  currency: 'BRL',
  initialBalanceCents: 0,
  currentBalanceCents: balanceCents,
  isArchived: false,
  createdAt: NOW,
  updatedAt: NOW,
});

const makeTx = (id: string, payee: string, amountCents = 1000): Transaction => ({
  id,
  accountId: 'bank',
  date: '2026-12-20',
  amountCents,
  type: 'expense',
  categoryId: null,
  payee,
  notes: '',
  status: 'cleared',
  createdAt: NOW,
  updatedAt: NOW,
});

class MemoryState implements SyncStateStorage {
  private values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
}

interface Server {
  storage: MemorySyncStorage;
  fetchFn: typeof fetch;
  /** Requests seen, as "METHOD status". */
  log: string[];
  /** When true, every request fails like a dropped connection. */
  offline: boolean;
}

function makeServer(): Server {
  const storage = createMemoryStorage();
  const handle = createSyncHandler(storage);
  const server: Server = {
    storage,
    log: [],
    offline: false,
    fetchFn: (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (server.offline) throw new TypeError('network down');
      const response = await handle(new Request(`https://keroo.test${String(input)}`, init));
      server.log.push(`${init?.method ?? 'GET'} ${response.status}`);
      return response;
    }) as typeof fetch,
  };
  return server;
}

interface Device {
  db: KerooDatabase;
  state: MemoryState;
  engine: SyncEngine;
  payees: () => Promise<string[]>;
}

async function makeDevice(server: Server, kind: SyncDeviceKind, seeded = true): Promise<Device> {
  const id = unique();
  const db = new KerooDatabase(`keroo_sync_${kind}_${id}`);
  await db.open();
  if (seeded) {
    await seedCleanSlate(db, 'pt-BR', 'BRL', 'Keroo');
    await db.accounts.add(makeAccount('bank', 100_000));
  }
  const state = new MemoryState();
  const engine = new SyncEngine({
    db,
    storage: state,
    fetchFn: server.fetchFn,
    safety: createDexieSafetyStore(`keroo_sync_safety_${id}`),
    deviceKind: kind,
    debounceMs: 0,
      missingRetryMs: 0, // the tests call sync() themselves
  });
  engine.attach();
  return {
    db,
    state,
    engine,
    payees: async () => (await db.transactions.toArray()).map((tx) => tx.payee).sort(),
  };
}

const token = 'a'.repeat(64);
const otherToken = 'b'.repeat(64);
const envelope = (fill = 7) => new Uint8Array([0x4b, 0x52, 0x53, 0x31, 0, fill, fill, fill]);

function call(
  handle: (request: Request) => Promise<Response>,
  method: string,
  options: { auth?: string | null; headers?: Record<string, string>; body?: Uint8Array } = {}
) {
  const headers: Record<string, string> = { ...options.headers };
  if (options.auth !== null) headers.Authorization = `Bearer ${options.auth ?? token}`;
  return handle(
    new Request('https://keroo.test/api/sync', {
      method,
      headers,
      body: options.body ? new Blob([new Uint8Array(options.body)]) : undefined,
    })
  );
}

describe('sync key and encryption', () => {
  it('makes 25-character keys from the unambiguous alphabet', () => {
    const key = generateSyncKey();
    expect(key).toMatch(/^[0-9A-HJKMNP-TV-Z]{25}$/);
    expect(generateSyncKey()).not.toBe(key);
    expect(formatSyncKey('ABCDE01234FGHJK56789MNPQR')).toBe('ABCDE-01234-FGHJK-56789-MNPQR');
  });

  it('accepts a key typed with dashes, spaces, lower case and look-alike letters', () => {
    expect(normalizeSyncKey('abcde-o1234 fghjk-5678i-mnpql')).toBe('ABCDE01234FGHJK56781MNPQ1');
    expect(normalizeSyncKey('ABCDE-01234')).toBeNull();
    expect(normalizeSyncKey('UUUUU-UUUUU-UUUUU-UUUUU-UUUUU')).toBeNull();
  });

  it('derives the same secrets from the same key and different ones from another', async () => {
    const a1 = await deriveSyncSecrets('ABCDE01234FGHJK56789MNPQR');
    const a2 = await deriveSyncSecrets('ABCDE01234FGHJK56789MNPQR');
    const b = await deriveSyncSecrets('ABCDE01234FGHJK56789MNPQS');
    expect(a1.authToken).toMatch(/^[0-9a-f]{64}$/);
    expect(a2.authToken).toBe(a1.authToken);
    expect(b.authToken).not.toBe(a1.authToken);
  });

  it('round-trips text and hides it from anyone without the key', async () => {
    const { encryptionKey } = await deriveSyncSecrets('ABCDE01234FGHJK56789MNPQR');
    const text = JSON.stringify({ payee: 'Padaria do Zé', amountCents: 1234 });
    const sealed = await encryptSnapshot(encryptionKey, text);
    expect(new TextDecoder().decode(sealed)).not.toContain('Padaria');
    expect(await decryptSnapshot(encryptionKey, sealed)).toBe(text);

    const other = await deriveSyncSecrets('ABCDE01234FGHJK56789MNPQS');
    await expect(decryptSnapshot(other.encryptionKey, sealed)).rejects.toMatchObject({ code: 'DECRYPT_FAILED' });

    const tampered = sealed.slice();
    tampered[tampered.length - 1] ^= 1;
    await expect(decryptSnapshot(encryptionKey, tampered)).rejects.toBeInstanceOf(SyncCryptoError);
    await expect(decryptSnapshot(encryptionKey, new Uint8Array([1, 2, 3]))).rejects.toMatchObject({
      code: 'BAD_ENVELOPE',
    });
  });
});

describe('sync endpoint (server handler on in-memory storage)', () => {
  let storage: MemorySyncStorage;
  let handle: (request: Request) => Promise<Response>;

  beforeEach(() => {
    storage = createMemoryStorage();
    handle = createSyncHandler(storage);
  });

  it('refuses requests without a well-formed token, before touching the storage', async () => {
    expect((await call(handle, 'GET', { auth: null })).status).toBe(401);
    expect((await call(handle, 'GET', { auth: 'short' })).status).toBe(401);
    expect((await call(handle, 'POST')).status).toBe(405);
    expect(storage.stats.reads + storage.stats.writes).toBe(0);
  });

  it('creates, reads, answers 304 for a known version and replaces only that version', async () => {
    expect((await call(handle, 'GET')).status).toBe(404);

    const created = await call(handle, 'PUT', { headers: { 'X-Keroo-If-Version': 'none' }, body: envelope(1) });
    expect(created.status).toBe(200);
    const v1 = created.headers.get('x-keroo-version')!;
    expect(v1).toBeTruthy();

    const read = await call(handle, 'GET');
    expect(read.status).toBe(200);
    expect(read.headers.get('x-keroo-version')).toBe(v1);
    expect(read.headers.get('cache-control')).toBe('no-store');
    expect(new Uint8Array(await read.arrayBuffer())).toEqual(envelope(1));

    expect((await call(handle, 'GET', { headers: { 'X-Keroo-Have-Version': v1 } })).status).toBe(304);

    const replaced = await call(handle, 'PUT', { headers: { 'X-Keroo-If-Version': v1 }, body: envelope(2) });
    expect(replaced.status).toBe(200);
    const v2 = replaced.headers.get('x-keroo-version')!;
    expect(v2).not.toBe(v1);

    // A device that still believes in v1 cannot overwrite v2, and cannot "create" either.
    expect((await call(handle, 'PUT', { headers: { 'X-Keroo-If-Version': v1 }, body: envelope(3) })).status).toBe(412);
    expect((await call(handle, 'PUT', { headers: { 'X-Keroo-If-Version': 'none' }, body: envelope(3) })).status).toBe(412);
    expect(new Uint8Array(await (await call(handle, 'GET')).arrayBuffer())).toEqual(envelope(2));
  });

  it('requires the version condition and the envelope header, and caps the size', async () => {
    expect((await call(handle, 'PUT', { body: envelope() })).status).toBe(400);
    expect(
      (await call(handle, 'PUT', { headers: { 'X-Keroo-If-Version': 'none' }, body: new Uint8Array([1, 2, 3, 4, 5, 6]) })).status
    ).toBe(400);
    const big = new Uint8Array(MAX_BODY_BYTES + 1);
    big.set(envelope());
    expect((await call(handle, 'PUT', { headers: { 'X-Keroo-If-Version': 'none' }, body: big })).status).toBe(413);
    expect(storage.files.size).toBe(0);
  });

  it('serves one key per deployment: other keys get 403 and cost no storage calls at all', async () => {
    await call(handle, 'PUT', { headers: { 'X-Keroo-If-Version': 'none' }, body: envelope() });
    expect(storage.files.has(OWNER_PATH)).toBe(true);
    const before = { ...storage.stats };

    // A stranger hammering the public address with made-up keys.
    for (let index = 0; index < 200; index += 1) {
      const madeUp = index.toString(16).padStart(64, 'c');
      expect((await call(handle, 'GET', { auth: madeUp })).status).toBe(403);
    }
    expect((await call(handle, 'PUT', { auth: otherToken, headers: { 'X-Keroo-If-Version': 'none' }, body: envelope() })).status).toBe(403);
    expect((await call(handle, 'DELETE', { auth: otherToken })).status).toBe(403);
    expect(storage.stats).toEqual(before);
    expect(storage.files.size).toBe(2);
  });

  it('a fresh server instance learns the owner with one read, then refuses strangers for free', async () => {
    await call(handle, 'PUT', { headers: { 'X-Keroo-If-Version': 'none' }, body: envelope() });
    let clock = 1_000_000;
    const cold = createSyncHandler(storage, { now: () => clock });
    const before = storage.stats.reads;
    for (let index = 0; index < 50; index += 1) {
      expect((await call(cold, 'GET', { auth: otherToken })).status).toBe(403);
    }
    expect(storage.stats.reads - before).toBe(1);
    // The owner is looked up again only after ten minutes.
    clock += 9 * 60_000;
    await call(cold, 'GET', { auth: otherToken });
    expect(storage.stats.reads - before).toBe(1);
    clock += 2 * 60_000;
    await call(cold, 'GET', { auth: otherToken });
    await call(cold, 'GET', { auth: otherToken });
    expect(storage.stats.reads - before).toBe(2);
  });

  it('"no copy here" always comes from the storage, never from memory', async () => {
    const other = createSyncHandler(storage);
    expect((await call(other, 'GET')).status).toBe(404); // this instance has seen "no owner"
    expect((await call(other, 'DELETE')).status).toBe(404);
    // The owner uploads through another instance; the first one must see it at once,
    // because the app turns sync off on a device that is told the copy is gone.
    await call(handle, 'PUT', { headers: { 'X-Keroo-If-Version': 'none' }, body: envelope() });
    expect((await call(other, 'GET')).status).toBe(200);
    expect((await call(other, 'DELETE')).status).toBe(204);
    expect(storage.files.size).toBe(0);
  });

  it('lets the owner delete the copy, which frees the deployment for a new key', async () => {
    await call(handle, 'PUT', { headers: { 'X-Keroo-If-Version': 'none' }, body: envelope() });
    expect((await call(handle, 'DELETE')).status).toBe(204);
    expect(storage.files.size).toBe(0);
    expect((await call(handle, 'GET')).status).toBe(404);
    expect(
      (await call(handle, 'PUT', { auth: otherToken, headers: { 'X-Keroo-If-Version': 'none' }, body: envelope() })).status
    ).toBe(200);
  });

  it('answers 502 instead of leaking details when the storage fails', async () => {
    const broken = createSyncHandler({
      read: async () => {
        throw new Error('secret-internal-detail');
      },
      write: async () => ({ version: 'x' }),
      remove: async () => {},
    });
    const response = await call(broken, 'GET');
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain('secret-internal-detail');
  });
});

describe('two devices through the sync endpoint', () => {
  let server: Server;
  let pc: Device;
  let phone: Device;
  let key: string;

  beforeEach(async () => {
    server = makeServer();
    pc = await makeDevice(server, 'desktop');
    phone = await makeDevice(server, 'mobile');
    await pc.db.transactions.add(makeTx('t1', 'Padaria'));
    key = await pc.engine.activate();
    await phone.engine.join(key);
  });

  it('activation uploads an encrypted copy and the second device receives it', async () => {
    expect(key).toMatch(/^([0-9A-Z]{5}-){4}[0-9A-Z]{5}$/);
    expect(pc.engine.getView()).toMatchObject({ connected: true, status: 'synced', hasLocalChanges: false });
    expect(phone.engine.getView()).toMatchObject({ connected: true, status: 'synced', notice: 'received' });
    expect(await phone.payees()).toEqual(['Padaria']);
    expect((await phone.db.accounts.get('bank'))?.currentBalanceCents).toBe(100_000);

    // What sits on the server is unreadable without the key.
    const stored = [...server.storage.files.entries()].find(([path]) => path !== OWNER_PATH)!;
    expect(new TextDecoder().decode(stored[1].bytes)).not.toContain('Padaria');
    // The key itself is not in the file name either.
    expect(stored[0]).not.toContain(normalizeSyncKey(key)!);
  });

  it('one device at a time: each change reaches the other device on its next cycle', async () => {
    await phone.db.transactions.add(makeTx('t2', 'Mercado'));
    expect(phone.engine.getView()).toMatchObject({ status: 'pending', hasLocalChanges: true });
    await phone.engine.sync();
    expect(phone.engine.getView()).toMatchObject({ status: 'synced', hasLocalChanges: false });

    await pc.engine.sync();
    expect(await pc.payees()).toEqual(['Mercado', 'Padaria']);
    expect(pc.engine.getView()).toMatchObject({ status: 'synced', notice: 'received', conflict: null });

    await pc.db.transactions.update('t1', { payee: 'Padaria Central' });
    await pc.db.transactions.delete('t2');
    await pc.engine.sync();
    await phone.engine.sync();
    expect(await phone.payees()).toEqual(['Padaria Central']);
    expect(phone.engine.getView().conflict).toBeNull();
  });

  it('does nothing when neither side changed (one cheap request, no upload)', async () => {
    server.log.length = 0;
    const writes = server.storage.stats.writes;
    await pc.engine.sync();
    await phone.engine.sync();
    expect(server.log).toEqual(['GET 304', 'GET 304']);
    expect(server.storage.stats.writes).toBe(writes);
  });

  it('receiving a copy is not counted as a local change (no upload echo)', async () => {
    await pc.db.transactions.add(makeTx('t2', 'Mercado'));
    await pc.engine.sync();
    await phone.engine.sync();
    expect(phone.engine.getView().hasLocalChanges).toBe(false);
    server.log.length = 0;
    await phone.engine.sync();
    expect(server.log).toEqual(['GET 304']);
  });

  it('edits on both sides stop in a conflict: nothing is overwritten until a choice is made', async () => {
    await pc.db.transactions.add(makeTx('pc1', 'Feito no PC'));
    await phone.db.transactions.add(makeTx('ph1', 'Feito no celular'));
    await pc.engine.sync(); // PC uploads first
    await phone.engine.sync(); // phone has changes AND finds a newer copy

    const view = phone.engine.getView();
    expect(view.status).toBe('conflict');
    expect(view.conflict).toMatchObject({
      local: { deviceKind: 'mobile', transactions: 2 },
      remote: { deviceKind: 'desktop', transactions: 2 },
    });
    // Neither side lost anything yet.
    expect(await phone.payees()).toEqual(['Feito no celular', 'Padaria']);
    await pc.engine.sync();
    expect(await pc.payees()).toEqual(['Feito no PC', 'Padaria']);
    // More cycles while the question is open change nothing.
    await phone.engine.sync();
    expect(phone.engine.getView().status).toBe('conflict');
    expect(await phone.payees()).toEqual(['Feito no celular', 'Padaria']);
  });

  it('conflict, keep this device: the server takes it and the other side is kept as a safety copy', async () => {
    await pc.db.transactions.add(makeTx('pc1', 'Feito no PC'));
    await phone.db.transactions.add(makeTx('ph1', 'Feito no celular'));
    await pc.engine.sync();
    await phone.engine.sync();

    await phone.engine.resolveConflict('local');
    expect(phone.engine.getView()).toMatchObject({
      status: 'synced',
      conflict: null,
      safetyCopy: { holds: 'other_device' },
    });
    await pc.engine.sync();
    expect(await pc.payees()).toEqual(['Feito no celular', 'Padaria']);
    // The PC kept what it had before receiving, and can put it back.
    expect(pc.engine.getView().safetyCopy).toMatchObject({ holds: 'this_device' });
    await pc.engine.restoreSafetyCopy();
    expect(await pc.payees()).toEqual(['Feito no PC', 'Padaria']);
    expect(pc.engine.getView()).toMatchObject({ hasLocalChanges: true, notice: 'safety_restored' });
  });

  it('conflict, keep the other device: local data is replaced and stays in the safety copy', async () => {
    await pc.db.transactions.add(makeTx('pc1', 'Feito no PC'));
    await phone.db.transactions.add(makeTx('ph1', 'Feito no celular'));
    await pc.engine.sync();
    await phone.engine.sync();

    await phone.engine.resolveConflict('remote');
    expect(await phone.payees()).toEqual(['Feito no PC', 'Padaria']);
    expect(phone.engine.getView()).toMatchObject({
      status: 'synced',
      hasLocalChanges: false,
      safetyCopy: { holds: 'this_device' },
    });
    await phone.engine.restoreSafetyCopy();
    expect(await phone.payees()).toEqual(['Feito no celular', 'Padaria']);
  });

  it('a copy that changes again while the question is open asks again instead of overwriting', async () => {
    await pc.db.transactions.add(makeTx('pc1', 'Feito no PC'));
    await phone.db.transactions.add(makeTx('ph1', 'Feito no celular'));
    await pc.engine.sync();
    await phone.engine.sync();
    expect(phone.engine.getView().status).toBe('conflict');

    await pc.db.transactions.add(makeTx('pc2', 'Mais um no PC'));
    await pc.engine.sync();

    await phone.engine.resolveConflict('local');
    expect(phone.engine.getView().status).toBe('conflict');
    expect(phone.engine.getView().conflict?.remote.transactions).toBe(3);
    await pc.engine.sync();
    expect(await pc.payees()).toEqual(['Feito no PC', 'Mais um no PC', 'Padaria']);
  });

  it('offline: changes stay marked and go up when the connection is back', async () => {
    server.offline = true;
    await phone.db.transactions.add(makeTx('t2', 'Sem sinal'));
    await phone.engine.sync();
    expect(phone.engine.getView()).toMatchObject({ status: 'offline', hasLocalChanges: true, errorCode: null });

    server.offline = false;
    await phone.engine.sync();
    expect(phone.engine.getView()).toMatchObject({ status: 'synced', hasLocalChanges: false });
    await pc.engine.sync();
    expect(await pc.payees()).toEqual(['Padaria', 'Sem sinal']);
  });

  it('a change made while an upload is in flight is not forgotten', async () => {
    const original = server.fetchFn;
    let injected = false;
    const slow = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await original(input, init);
      if (init?.method === 'PUT' && !injected) {
        injected = true;
        await phone.db.transactions.add(makeTx('late', 'Durante o envio'));
      }
      return response;
    }) as typeof fetch;
    const engine = new SyncEngine({
      db: phone.db,
      storage: phone.state,
      fetchFn: slow,
      safety: createDexieSafetyStore(`keroo_sync_safety_${unique()}`),
      deviceKind: 'mobile',
      debounceMs: 0,
      missingRetryMs: 0,
    });
    phone.engine.attach()(); // detach the first engine's hooks
    engine.attach();

    await phone.db.transactions.add(makeTx('t2', 'Antes do envio'));
    await engine.sync();
    expect(engine.getView().hasLocalChanges).toBe(true);
    await engine.sync();
    expect(engine.getView()).toMatchObject({ status: 'synced', hasLocalChanges: false });
    await pc.engine.sync();
    expect(await pc.payees()).toEqual(['Antes do envio', 'Durante o envio', 'Padaria']);
  });

  it('a change made while a check is in flight is not lost, and is uploaded by that same cycle', async () => {
    const original = server.fetchFn;
    let injected = false;
    const slow = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await original(input, init);
      if ((init?.method ?? 'GET') === 'GET' && !injected) {
        injected = true;
        await phone.db.transactions.add(makeTx('late', 'Durante a conferência'));
      }
      return response;
    }) as typeof fetch;
    phone.engine.attach()();
    const engine = new SyncEngine({
      db: phone.db,
      storage: phone.state,
      fetchFn: slow,
      safety: createDexieSafetyStore(`keroo_sync_safety_${unique()}`),
      deviceKind: 'mobile',
      debounceMs: 0,
      missingRetryMs: 0,
    });
    engine.attach();
    await engine.sync();
    expect(engine.getView()).toMatchObject({ status: 'synced', hasLocalChanges: false });
    await pc.engine.sync();
    expect(await pc.payees()).toEqual(['Durante a conferência', 'Padaria']);
  });

  it('turning sync off while a check is in flight stays off (nothing is written back or sent)', async () => {
    const original = server.fetchFn;
    let engine: SyncEngine | null = null;
    const slow = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await original(input, init);
      // The person resets the app right now: sync goes off, then the data is emptied.
      engine?.disconnect();
      await phone.db.transactions.clear();
      return response;
    }) as typeof fetch;
    phone.engine.attach()();
    engine = new SyncEngine({
      db: phone.db,
      storage: phone.state,
      fetchFn: slow,
      safety: createDexieSafetyStore(`keroo_sync_safety_${unique()}`),
      deviceKind: 'mobile',
      debounceMs: 0,
      missingRetryMs: 0,
    });
    engine.attach();
    await phone.db.transactions.add(makeTx('t2', 'Antes do reset'));
    server.log.length = 0;
    await engine.sync();
    expect(engine.getView()).toMatchObject({ connected: false, status: 'off' });
    expect(phone.state.getItem(SYNC_STORAGE_KEY)).toBeNull();
    expect(server.log).toEqual(['GET 304']);
    await pc.engine.sync();
    expect(await pc.payees()).toEqual(['Padaria']);
  });

  it('leaving the app sends waiting changes in one request and never overwrites a newer copy', async () => {
    await phone.db.transactions.add(makeTx('t2', 'Antes de sair'));
    server.log.length = 0;
    await phone.engine.flush();
    expect(server.log).toEqual(['PUT 200']);
    expect(phone.engine.getView()).toMatchObject({ status: 'synced', hasLocalChanges: false });

    // Nothing waiting: leaving costs no request at all.
    await phone.engine.flush();
    expect(server.log).toEqual(['PUT 200']);

    // The PC never saw that upload and has its own change: its quick send is refused,
    // its change stays marked, and the next full cycle stops in a conflict.
    await pc.db.transactions.add(makeTx('pc1', 'Feito no PC'));
    await pc.engine.flush();
    expect(server.log).toEqual(['PUT 200', 'PUT 412']);
    expect(pc.engine.getView()).toMatchObject({ status: 'pending', hasLocalChanges: true });
    await phone.engine.sync();
    expect(await phone.payees()).toEqual(['Antes de sair', 'Padaria']);
    await pc.engine.sync();
    expect(pc.engine.getView().status).toBe('conflict');
  });

  describe('an upload whose answer never arrives (page frozen or connection dropped)', () => {
    /** Phone engine whose next upload reaches the server but looks like a network failure. */
    function phoneWithLostAnswer(): SyncEngine {
      let lose = true;
      const lossy = (async (input: RequestInfo | URL, init?: RequestInit) => {
        const response = await server.fetchFn(input, init);
        if (init?.method === 'PUT' && lose) {
          lose = false;
          expect(response.status).toBe(200);
          throw new TypeError('connection dropped after the server saved the copy');
        }
        return response;
      }) as typeof fetch;
      phone.engine.attach()();
      const engine = new SyncEngine({
        db: phone.db,
        storage: phone.state,
        fetchFn: lossy,
        safety: createDexieSafetyStore(`keroo_sync_safety_${unique()}`),
        deviceKind: 'mobile',
        debounceMs: 0,
      missingRetryMs: 0,
      });
      engine.attach();
      return engine;
    }

    it('is recognised as this device\'s own on the next cycle: no conflict, nothing replaced', async () => {
      const engine = phoneWithLostAnswer();
      await phone.db.transactions.add(makeTx('t2', 'Antes de fechar'));
      await engine.flush();
      expect(engine.getView()).toMatchObject({ status: 'offline', hasLocalChanges: true });

      await engine.sync();
      expect(engine.getView()).toMatchObject({
        status: 'synced',
        hasLocalChanges: false,
        conflict: null,
        notice: null,
        safetyCopy: null, // nothing was replaced, so no safety copy was made
      });
      expect(await phone.payees()).toEqual(['Antes de fechar', 'Padaria']);
      await pc.engine.sync();
      expect(await pc.payees()).toEqual(['Antes de fechar', 'Padaria']);
    });

    it('followed by more changes here simply uploads the newer state', async () => {
      const engine = phoneWithLostAnswer();
      await phone.db.transactions.add(makeTx('t2', 'Antes de fechar'));
      await engine.flush();
      await phone.db.transactions.add(makeTx('t3', 'Depois de reabrir'));
      await engine.sync();
      expect(engine.getView()).toMatchObject({ status: 'synced', hasLocalChanges: false, conflict: null });
      await pc.engine.sync();
      expect(await pc.payees()).toEqual(['Antes de fechar', 'Depois de reabrir', 'Padaria']);
    });

    it('that the other device then built on is received, not fought over', async () => {
      const engine = phoneWithLostAnswer();
      await phone.db.transactions.add(makeTx('t2', 'Antes de fechar'));
      await engine.flush();
      // The PC receives that upload, adds to it and uploads twice.
      await pc.engine.sync();
      await pc.db.transactions.add(makeTx('pc1', 'Feito no PC'));
      await pc.engine.sync();
      await pc.db.transactions.add(makeTx('pc2', 'Mais um no PC'));
      await pc.engine.sync();

      await engine.sync();
      expect(engine.getView()).toMatchObject({ status: 'synced', conflict: null, notice: 'received' });
      expect(await phone.payees()).toEqual(['Antes de fechar', 'Feito no PC', 'Mais um no PC', 'Padaria']);
    });

    it('still stops in a conflict when both devices really changed after it', async () => {
      const engine = phoneWithLostAnswer();
      await phone.db.transactions.add(makeTx('t2', 'Antes de fechar'));
      await engine.flush();
      await pc.engine.sync();
      await pc.db.transactions.add(makeTx('pc1', 'Feito no PC'));
      await pc.engine.sync();
      await phone.db.transactions.add(makeTx('t3', 'Depois, no celular'));

      await engine.sync();
      expect(engine.getView().status).toBe('conflict');
      expect(await phone.payees()).toEqual(['Antes de fechar', 'Depois, no celular', 'Padaria']);
    });
  });

  it('conflict, keep this device, while offline: the choice is kept and sent later without asking again', async () => {
    await pc.db.transactions.add(makeTx('pc1', 'Feito no PC'));
    await phone.db.transactions.add(makeTx('ph1', 'Feito no celular'));
    await pc.engine.sync();
    await phone.engine.sync();
    expect(phone.engine.getView().status).toBe('conflict');

    server.offline = true;
    await phone.engine.resolveConflict('local');
    expect(phone.engine.getView()).toMatchObject({ status: 'offline', conflict: null, hasLocalChanges: true });
    server.offline = false;
    await phone.engine.sync();
    expect(phone.engine.getView()).toMatchObject({ status: 'synced', conflict: null, hasLocalChanges: false });
    await pc.engine.sync();
    expect(await pc.payees()).toEqual(['Feito no celular', 'Padaria']);
  });

  it('the state survives a reload of the app', async () => {
    await phone.db.transactions.add(makeTx('t2', 'Antes de fechar'));
    const reopened = new SyncEngine({
      db: phone.db,
      storage: phone.state,
      fetchFn: server.fetchFn,
      safety: createDexieSafetyStore(`keroo_sync_safety_${unique()}`),
      deviceKind: 'mobile',
      debounceMs: 0,
      missingRetryMs: 0,
    });
    expect(reopened.getView()).toMatchObject({ connected: true, status: 'pending', hasLocalChanges: true });
    expect(reopened.getView().formattedKey).toBe(key);
    await reopened.sync();
    await pc.engine.sync();
    expect(await pc.payees()).toEqual(['Antes de fechar', 'Padaria']);
  });

  it('disconnecting one device leaves its data and the server copy alone', async () => {
    const files = server.storage.files.size;
    phone.engine.disconnect();
    expect(phone.engine.getView()).toMatchObject({ connected: false, status: 'off' });
    expect(phone.state.getItem(SYNC_STORAGE_KEY)).toBeNull();
    expect(await phone.payees()).toEqual(['Padaria']);
    expect(server.storage.files.size).toBe(files);

    // Changes on a disconnected device are not uploaded.
    server.log.length = 0;
    await phone.db.transactions.add(makeTx('t2', 'Fora da sincronização'));
    await phone.engine.sync();
    expect(server.log).toEqual([]);
  });

  it('deleting the server copy turns sync off on the other device instead of re-uploading', async () => {
    await pc.engine.deleteRemote();
    expect(server.storage.files.size).toBe(0);
    expect(pc.engine.getView().connected).toBe(false);

    await phone.db.transactions.add(makeTx('t2', 'Depois de apagar'));
    await phone.engine.sync();
    expect(phone.engine.getView()).toMatchObject({ connected: false, notice: 'remote_deleted' });
    expect(server.storage.files.size).toBe(0);
    expect(await phone.payees()).toEqual(['Depois de apagar', 'Padaria']);
  });

  it('a wiped device (forgot password) cannot push its empty database over the good copy', async () => {
    // "Forgot password" deletes the database and clears the sync state.
    await phone.db.delete();
    clearSyncState(phone.state);
    const wipedDb = new KerooDatabase(`keroo_sync_wiped_${unique()}`);
    await wipedDb.open();
    const wiped = new SyncEngine({
      db: wipedDb,
      storage: phone.state,
      fetchFn: server.fetchFn,
      safety: createDexieSafetyStore(`keroo_sync_safety_${unique()}`),
      debounceMs: 0,
      missingRetryMs: 0,
    });
    wiped.attach();
    expect(wiped.getView().connected).toBe(false);
    server.log.length = 0;
    await wiped.sync();
    expect(server.log).toEqual([]);
    // Before onboarding there is nothing to upload, so sync cannot be started from here.
    await expect(wiped.activate()).rejects.toMatchObject({ code: 'NOTHING_TO_SEND' });
    // Typing the key brings everything back.
    await wiped.join(key);
    expect((await wipedDb.transactions.toArray()).map((tx) => tx.payee)).toEqual(['Padaria']);
    await pc.engine.sync();
    expect(await pc.payees()).toEqual(['Padaria']);
  });
});

describe('turning sync on: failure cases', () => {
  it('a second "activate" on the same deployment is refused and nothing is stored locally', async () => {
    const server = makeServer();
    const pc = await makeDevice(server, 'desktop');
    const phone = await makeDevice(server, 'mobile');
    await pc.engine.activate();
    await expect(phone.engine.activate()).rejects.toMatchObject({ code: 'OTHER_KEY' });
    expect(phone.engine.getView().connected).toBe(false);
    expect(phone.state.getItem(SYNC_STORAGE_KEY)).toBeNull();
  });

  it('a mistyped or unknown key is refused and the local data stays', async () => {
    const server = makeServer();
    const pc = await makeDevice(server, 'desktop');
    const phone = await makeDevice(server, 'mobile');
    await phone.db.transactions.add(makeTx('mine', 'Só no celular'));
    await pc.engine.activate();

    await expect(phone.engine.join('ABCDE-01234')).rejects.toMatchObject({ code: 'INVALID_KEY' });
    await expect(phone.engine.join(formatSyncKey(generateSyncKey()))).rejects.toMatchObject({ code: 'KEY_NOT_FOUND' });
    expect(phone.engine.getView().connected).toBe(false);
    expect(await phone.payees()).toEqual(['Só no celular']);
  });

  it('joining keeps what was on the device in the safety copy', async () => {
    const server = makeServer();
    const pc = await makeDevice(server, 'desktop');
    const phone = await makeDevice(server, 'mobile');
    await phone.db.transactions.add(makeTx('mine', 'Só no celular'));
    await pc.db.transactions.add(makeTx('t1', 'Padaria'));
    const key = await pc.engine.activate();
    await phone.engine.join(key);
    expect(await phone.payees()).toEqual(['Padaria']);
    expect(phone.engine.getView().safetyCopy).toMatchObject({ holds: 'this_device' });
  });

  it('without the endpoint (static host) or without storage it says so and stays off', async () => {
    const pc = await makeDevice(makeServer(), 'desktop');
    for (const status of [404, 503]) {
      const engine = new SyncEngine({
        db: pc.db,
        storage: new MemoryState(),
        fetchFn: (async () => new Response('nope', { status })) as typeof fetch,
        safety: createDexieSafetyStore(`keroo_sync_safety_${unique()}`),
        debounceMs: 0,
      missingRetryMs: 0,
      });
      await expect(engine.activate()).rejects.toMatchObject({ code: 'NOT_CONFIGURED' });
      expect(engine.getView().connected).toBe(false);
    }
  });

  it('a server problem during a cycle shows as an error and keeps the changes marked', async () => {
    const server = makeServer();
    const pc = await makeDevice(server, 'desktop');
    await pc.engine.activate();
    await pc.db.transactions.add(makeTx('t1', 'Padaria'));
    const failing = new SyncEngine({
      db: pc.db,
      storage: pc.state,
      fetchFn: (async () => new Response('{}', { status: 502 })) as typeof fetch,
      safety: createDexieSafetyStore(`keroo_sync_safety_${unique()}`),
      debounceMs: 0,
      missingRetryMs: 0,
    });
    await failing.sync();
    expect(failing.getView()).toMatchObject({ status: 'error', errorCode: 'SERVER', hasLocalChanges: true });
  });
});

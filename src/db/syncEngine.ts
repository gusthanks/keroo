/**
 * src/db/syncEngine.ts
 *
 * Optional sync: the same Keroo data on more than one device, through one encrypted
 * file on the deployment's `/api/sync` endpoint (see `api/sync.js`).
 *
 * The model is deliberately simple, for one person who uses one device at a time:
 *
 * - The whole database travels as one snapshot (the backup format), encrypted in the
 *   browser with a key the server never sees (`src/core/syncCrypto.ts`).
 * - Each device remembers the version of the copy it last saw and whether it has changed
 *   anything since ("dirty").
 * - One cycle (`sync()`) asks the server for a copy newer than the one this device knows:
 *
 *     server copy      this device      what happens
 *     ---------------  ---------------  ------------------------------------------
 *     same version     no changes       nothing
 *     same version     changed          upload (only if the server still has that version)
 *     newer version    no changes       keep a safety copy, then replace local data
 *     newer version    changed          CONFLICT: nothing is overwritten; the person
 *                                       picks which side to keep, the other side goes
 *                                       to the safety copy
 *     gone             (any)            sync turns itself off on this device
 *
 * An upload can reach the server without this device ever seeing the answer (the phone
 * freezes the page, the connection drops). So every snapshot carries an id and the ids of
 * the snapshots it was built on, and a device remembers the ids it tried to upload. A
 * "newer" server copy that turns out to be this device's own upload, or one built on it,
 * is recognised as such and is not treated as a conflict.
 *
 * Nothing here merges rows: account balances are stored running totals, and two edited
 * snapshots cannot be combined safely. That is why the conflict case stops and asks.
 *
 * The engine is UI-free and takes its database, storage and `fetch` from the caller, so
 * the tests run two "devices" against the real server handler in memory.
 */

import Dexie from 'dexie';
import {
  exportBackup,
  parseBackup,
  restoreBackup,
  type KerooBackup,
} from '../core/backup';
import {
  SyncCryptoError,
  decryptSnapshot,
  deriveSyncSecrets,
  encryptSnapshot,
  formatSyncKey,
  generateSyncKey,
  normalizeSyncKey,
  type SyncSecrets,
} from '../core/syncCrypto';

/** localStorage key holding this browser's sync state (key, last seen version, dirty mark). */
export const SYNC_STORAGE_KEY = 'keroo_sync';
export const SYNC_ENDPOINT = '/api/sync';
/** The server refuses bigger uploads; checked here first for a clear message. */
export const SYNC_MAX_BYTES = 4 * 1024 * 1024;
/** Wait this long after the last local change before uploading. */
export const SYNC_DEBOUNCE_MS = 3_000;
/** While Keroo stays open and visible, look for a newer copy this often. */
export const SYNC_POLL_MS = 10 * 60 * 1000;

export type SyncDeviceKind = 'mobile' | 'desktop';

export type SyncErrorCode =
  | 'INVALID_KEY'
  | 'KEY_NOT_FOUND'
  | 'OTHER_KEY'
  | 'NOT_CONFIGURED'
  | 'OFFLINE'
  | 'SERVER'
  | 'TOO_LARGE'
  | 'DECRYPT_FAILED'
  | 'BAD_SNAPSHOT'
  | 'CRYPTO_UNAVAILABLE'
  | 'NOTHING_TO_SEND';

/** Every {@link SyncErrorCode}; `satisfies` keeps the list exhaustive (the i18n test reads it). */
export const SYNC_ERROR_CODES = Object.keys({
  INVALID_KEY: true,
  KEY_NOT_FOUND: true,
  OTHER_KEY: true,
  NOT_CONFIGURED: true,
  OFFLINE: true,
  SERVER: true,
  TOO_LARGE: true,
  DECRYPT_FAILED: true,
  BAD_SNAPSHOT: true,
  CRYPTO_UNAVAILABLE: true,
  NOTHING_TO_SEND: true,
} satisfies Record<SyncErrorCode, true>) as SyncErrorCode[];

export class SyncError extends Error {
  readonly code: SyncErrorCode;

  constructor(code: SyncErrorCode, detail?: string) {
    super(detail ? `[SyncError] ${code}: ${detail}` : `[SyncError] ${code}`);
    this.name = 'SyncError';
    this.code = code;
  }
}

export function isSyncError(err: unknown): err is SyncError {
  return err instanceof SyncError;
}

/** Internal: the server holds another version than the one this upload was meant to replace. */
class VersionMismatch extends Error {}

/** Internal: sync was turned off while a request was being prepared; nothing may be sent. */
class Cancelled extends Error {}

/**
 * - off: this device does not sync.
 * - synced: the server copy and this device are the same.
 * - pending: local changes wait for the upload that follows the debounce.
 * - syncing: a cycle is running.
 * - offline: the server could not be reached; local changes (if any) are only here.
 * - conflict: both sides changed; waiting for the person's choice.
 * - error: the server answered with a problem (see `errorCode`).
 */
export type SyncStatus = 'off' | 'synced' | 'pending' | 'syncing' | 'offline' | 'conflict' | 'error';

export interface SyncSideInfo {
  /** When that side was last changed/saved (UTC ISO 8601), when known. */
  savedAt: string | null;
  deviceKind: SyncDeviceKind | null;
  transactions: number;
  accounts: number;
}

export interface SyncConflict {
  local: SyncSideInfo;
  remote: SyncSideInfo;
}

/** Whose data the safety copy holds. */
export type SafetyCopyHolds = 'this_device' | 'other_device';

export interface SyncSafetyCopy {
  id: 'last';
  savedAt: string;
  holds: SafetyCopyHolds;
  backup: KerooBackup;
}

/** One-slot store for the data a sync replaced, so the last replacement can be undone. */
export interface SyncSafetyStore {
  save(copy: SyncSafetyCopy): Promise<void>;
  load(): Promise<SyncSafetyCopy | null>;
  clear(): Promise<void>;
}

export type SyncNotice = 'received' | 'remote_deleted' | 'safety_restored';

export interface SyncView {
  connected: boolean;
  status: SyncStatus;
  errorCode: SyncErrorCode | null;
  /** Last time this device and the server were confirmed equal. */
  lastSyncAt: string | null;
  /** True while this device holds changes the server does not have. */
  hasLocalChanges: boolean;
  conflict: SyncConflict | null;
  notice: SyncNotice | null;
  safetyCopy: { savedAt: string; holds: SafetyCopyHolds } | null;
  /** The sync key as shown to the person (grouped), when connected. */
  formattedKey: string | null;
}

interface StoredState {
  version: 1;
  key: string;
  /** Version (ETag) of the server copy this device last saw or wrote. */
  lastVersion: string;
  /** A token that changes on every local change; null when nothing waits for upload. */
  dirty: string | null;
  lastChangeAt: string | null;
  lastSyncAt: string | null;
  /** Ids of the snapshot this device last saw or wrote and of its ancestors, newest first. */
  head: string[];
  /** Uploads sent without a seen answer yet: snapshot id and the dirty mark it carried. */
  attempts: UploadAttempt[];
}

interface UploadAttempt {
  id: string;
  dirty: string | null;
}

interface SyncPayload {
  format: 'keroo-sync';
  version: 1;
  /** Unique id of this snapshot. */
  id: string;
  /** Ids of the snapshots this one was built on, newest first. */
  ancestors: string[];
  savedAt: string;
  deviceKind: SyncDeviceKind;
  backup: KerooBackup;
}

export type SyncStateStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface SyncEngineOptions {
  db: Dexie;
  storage: SyncStateStorage | null;
  fetchFn: typeof fetch;
  safety: SyncSafetyStore;
  endpoint?: string;
  deviceKind?: SyncDeviceKind;
  now?: () => Date;
  /** Upload this long after the last local change. 0 or less: the caller drives `sync()`. */
  debounceMs?: number;
  /** Wait before asking a second time when the server says the copy is gone. */
  missingRetryMs?: number;
}

const DIRTY_WRITE_THROTTLE_MS = 200;
const MISSING_RETRY_MS = 1_500;
const MAX_HEAD_IDS = 40;
const MAX_ATTEMPTS = 5;
const KEEPALIVE_MAX_BYTES = 48 * 1024;

/** Dexie-backed safety store in its own database, so a restore of the main one never touches it. */
export function createDexieSafetyStore(databaseName = 'keroo_sync_safety'): SyncSafetyStore {
  const safetyDb = new Dexie(databaseName);
  safetyDb.version(1).stores({ copies: 'id' });
  const copies = safetyDb.table<SyncSafetyCopy, string>('copies');
  return {
    async save(copy) {
      await copies.put(copy);
    },
    async load() {
      return (await copies.get('last')) ?? null;
    },
    async clear() {
      await copies.clear();
    },
  };
}

/** Phone/tablet or computer, from what the browser says about itself. Only a label. */
export function detectDeviceKind(): SyncDeviceKind {
  try {
    if (typeof navigator === 'undefined') return 'desktop';
    const hinted = (navigator as Navigator & { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile;
    if (typeof hinted === 'boolean') return hinted ? 'mobile' : 'desktop';
    return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') ? 'mobile' : 'desktop';
  } catch {
    return 'desktop';
  }
}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parseStoredState(raw: string | null): StoredState | null {
  if (!raw) return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isPlainObject(value) || value.version !== 1) return null;
    if (typeof value.key !== 'string' || normalizeSyncKey(value.key) !== value.key) return null;
    if (typeof value.lastVersion !== 'string' || value.lastVersion.length === 0) return null;
    return {
      version: 1,
      key: value.key,
      lastVersion: value.lastVersion,
      dirty: typeof value.dirty === 'string' ? value.dirty : null,
      lastChangeAt: typeof value.lastChangeAt === 'string' ? value.lastChangeAt : null,
      lastSyncAt: typeof value.lastSyncAt === 'string' ? value.lastSyncAt : null,
      head: stringList(value.head),
      attempts: Array.isArray(value.attempts)
        ? value.attempts
            .filter((item): item is Record<string, unknown> => isPlainObject(item) && typeof item.id === 'string')
            .map((item) => ({ id: item.id as string, dirty: typeof item.dirty === 'string' ? item.dirty : null }))
        : [],
    };
  } catch {
    return null;
  }
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

function newSnapshotId(): string {
  return globalThis.crypto.randomUUID();
}

/** A snapshot's own id followed by the ids it was built on. */
const lineOf = (payload: SyncPayload): string[] =>
  [payload.id, ...payload.ancestors].filter((id) => id.length > 0).slice(0, MAX_HEAD_IDS);

function parsePayload(text: string): SyncPayload {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SyncError('BAD_SNAPSHOT');
  }
  if (!isPlainObject(raw) || raw.format !== 'keroo-sync' || raw.version !== 1) {
    throw new SyncError('BAD_SNAPSHOT');
  }
  let backup: KerooBackup;
  try {
    backup = parseBackup(JSON.stringify(raw.backup));
  } catch {
    throw new SyncError('BAD_SNAPSHOT');
  }
  return {
    format: 'keroo-sync',
    version: 1,
    id: typeof raw.id === 'string' ? raw.id : '',
    ancestors: stringList(raw.ancestors),
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : '',
    deviceKind: raw.deviceKind === 'mobile' ? 'mobile' : 'desktop',
    backup,
  };
}

const rowCount = (backup: KerooBackup, table: string): number =>
  Object.prototype.hasOwnProperty.call(backup.tables, table) ? backup.tables[table].length : 0;

/** True once onboarding wrote the settings row: an unset database is never uploaded. */
async function isDatabaseSetUp(db: Dexie): Promise<boolean> {
  if (!db.tables.some((table) => table.name === 'user_settings')) return true;
  return (await db.table('user_settings').count()) > 0;
}

const OFF_VIEW: SyncView = {
  connected: false,
  status: 'off',
  errorCode: null,
  lastSyncAt: null,
  hasLocalChanges: false,
  conflict: null,
  notice: null,
  safetyCopy: null,
  formattedKey: null,
};

export class SyncEngine {
  private readonly db: Dexie;
  private readonly storage: SyncStateStorage | null;
  private readonly fetchFn: typeof fetch;
  private readonly safety: SyncSafetyStore;
  private readonly endpoint: string;
  private readonly deviceKind: SyncDeviceKind;
  private readonly now: () => Date;
  private readonly debounceMs: number;
  private readonly missingRetryMs: number;

  private listeners = new Set<() => void>();
  private view: SyncView = OFF_VIEW;
  private status: SyncStatus = 'off';
  private errorCode: SyncErrorCode | null = null;
  private notice: SyncNotice | null = null;
  private safetyInfo: SyncView['safetyCopy'] = null;
  private pendingConflict: { payload: SyncPayload; version: string; info: SyncConflict } | null = null;

  /** Bumped on every local change; tells "changed while uploading" apart from "uploaded". */
  private generation = 0;
  private writtenGeneration = 0;
  /** True once an upload read the dirty mark: the next change must write a new one at once. */
  private tokenCaptured = false;
  private dirtyWriteTimer: ReturnType<typeof setTimeout> | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;
  /** > 0 while this engine itself rewrites the database (those writes are not "changes"). */
  private applying = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private secretsCache: { key: string; secrets: SyncSecrets } | null = null;
  /** Bumped by disconnect(); an upload prepared before that is dropped, not sent. */
  private epoch = 0;
  private detachHooks: (() => void) | null = null;

  constructor(options: SyncEngineOptions) {
    this.db = options.db;
    this.storage = options.storage;
    this.fetchFn = options.fetchFn;
    this.safety = options.safety;
    this.endpoint = options.endpoint ?? SYNC_ENDPOINT;
    this.deviceKind = options.deviceKind ?? detectDeviceKind();
    this.now = options.now ?? (() => new Date());
    this.debounceMs = options.debounceMs ?? SYNC_DEBOUNCE_MS;
    this.missingRetryMs = options.missingRetryMs ?? MISSING_RETRY_MS;

    const state = this.read();
    if (state) this.status = state.dirty ? 'pending' : 'synced';
    this.refreshView();
    void this.loadSafetyInfo();
  }

  // -------------------------------------------------------------------------
  // Subscription (React's useSyncExternalStore reads these)
  // -------------------------------------------------------------------------

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getView = (): SyncView => this.view;

  isConnected(): boolean {
    return this.read() !== null;
  }

  dismissNotice(): void {
    if (this.notice === null) return;
    this.notice = null;
    this.refreshView();
  }

  // -------------------------------------------------------------------------
  // Change tracking
  // -------------------------------------------------------------------------

  /** Starts watching the database for changes. Returns the function that stops it. */
  attach(): () => void {
    if (this.detachHooks) return this.detachHooks;
    const onChange = () => {
      if (this.applying === 0) this.markDirty();
    };
    // Dexie's hook callbacks carry arguments; a plain function ignores them.
    const creating = function creating() {
      onChange();
    };
    const updating = function updating() {
      onChange();
    };
    const deleting = function deleting() {
      onChange();
    };
    for (const table of this.db.tables) {
      table.hook('creating', creating);
      table.hook('updating', updating);
      table.hook('deleting', deleting);
    }
    this.detachHooks = () => {
      for (const table of this.db.tables) {
        table.hook('creating').unsubscribe(creating);
        table.hook('updating').unsubscribe(updating);
        table.hook('deleting').unsubscribe(deleting);
      }
      this.detachHooks = null;
      this.cancelTimers();
    };
    return this.detachHooks;
  }

  /** Records that this device changed something the server does not have yet. */
  markDirty(): void {
    this.generation += 1;
    const state = this.read();
    if (!state) return;
    // Bulk writes fire this once per row; one storage write per burst is enough, as long
    // as the stored mark is already set (an upload may have cleared it a moment ago).
    if (state.dirty === null || this.dirtyWriteTimer === null || this.tokenCaptured) this.writeDirty();
    if (this.dirtyWriteTimer === null) {
      this.dirtyWriteTimer = setTimeout(() => {
        this.dirtyWriteTimer = null;
        if (this.writtenGeneration !== this.generation) this.writeDirty();
      }, DIRTY_WRITE_THROTTLE_MS);
    }
    if (this.status === 'synced' || this.status === 'pending') this.setStatus('pending');
    this.scheduleSync();
  }

  private writeDirty(): void {
    const state = this.read();
    if (!state) return;
    this.writtenGeneration = this.generation;
    this.tokenCaptured = false;
    this.write({
      ...state,
      dirty: `${this.now().getTime()}-${this.generation}-${Math.random().toString(36).slice(2, 8)}`,
      lastChangeAt: this.now().toISOString(),
    });
  }

  private scheduleSync(): void {
    if (this.debounceMs <= 0) return;
    if (this.syncTimer !== null) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void this.sync();
    }, this.debounceMs);
  }

  private cancelTimers(): void {
    if (this.syncTimer !== null) clearTimeout(this.syncTimer);
    if (this.dirtyWriteTimer !== null) clearTimeout(this.dirtyWriteTimer);
    this.syncTimer = null;
    this.dirtyWriteTimer = null;
  }

  // -------------------------------------------------------------------------
  // Turning sync on and off
  // -------------------------------------------------------------------------

  /**
   * First device: makes a key and uploads this device's data. Nothing is saved locally
   * unless the upload worked. Returns the key, formatted for display.
   */
  activate(): Promise<string> {
    return this.exclusive(async () => {
      if (this.read()) throw new SyncError('OTHER_KEY', 'already connected');
      if (!(await isDatabaseSetUp(this.db))) throw new SyncError('NOTHING_TO_SEND');
      const key = generateSyncKey();
      const secrets = await this.secretsFor(key);
      const generation = this.generation;
      const id = newSnapshotId();
      const version = await this.upload(secrets, 'none', id, []);
      this.write({
        version: 1,
        key,
        lastVersion: version,
        dirty: this.generation === generation ? null : 'changed-during-activation',
        lastChangeAt: null,
        lastSyncAt: this.now().toISOString(),
        head: [id],
        attempts: [],
      });
      this.errorCode = null;
      this.setStatus(this.generation === generation ? 'synced' : 'pending');
      if (this.generation !== generation) this.scheduleSync();
      return formatSyncKey(key);
    });
  }

  /**
   * Another device: takes the typed key, downloads the copy and REPLACES this device's
   * data with it (what was here goes to the safety copy first).
   */
  join(keyInput: string): Promise<void> {
    return this.exclusive(async () => {
      if (this.read()) throw new SyncError('OTHER_KEY', 'already connected');
      const key = normalizeSyncKey(keyInput);
      if (!key) throw new SyncError('INVALID_KEY');
      const secrets = await this.secretsFor(key);
      const response = await this.request('GET', secrets, {});
      if (response.status === 404 || response.status === 403 || response.status === 401) {
        throw new SyncError('KEY_NOT_FOUND');
      }
      if (response.status !== 200) throw this.errorForStatus(response.status);
      const version = response.headers.get('x-keroo-version');
      if (!version) throw new SyncError('SERVER', 'missing version');
      const payload = await this.decode(secrets, new Uint8Array(await response.arrayBuffer()));
      await this.replaceLocal(payload.backup, 'this_device');
      this.write({
        version: 1,
        key,
        lastVersion: version,
        dirty: null,
        lastChangeAt: null,
        lastSyncAt: this.now().toISOString(),
        head: lineOf(payload),
        attempts: [],
      });
      this.errorCode = null;
      this.notice = 'received';
      this.setStatus('synced');
    });
  }

  /** Stops syncing on this device. Local data and the server copy both stay as they are. */
  disconnect(): void {
    this.epoch += 1;
    this.cancelTimers();
    try {
      this.storage?.removeItem(SYNC_STORAGE_KEY);
    } catch {
      // Storage blocked: nothing was stored either.
    }
    this.secretsCache = null;
    this.pendingConflict = null;
    this.errorCode = null;
    this.setStatus('off');
  }

  /** Deletes the server copy (every device stops syncing) and disconnects this one. */
  deleteRemote(): Promise<void> {
    return this.exclusive(async () => {
      const state = this.read();
      if (!state) return;
      const secrets = await this.secretsFor(state.key);
      const response = await this.request('DELETE', secrets, {});
      if (response.status !== 204 && response.status !== 404) throw this.errorForStatus(response.status);
      this.disconnect();
    });
  }

  // -------------------------------------------------------------------------
  // The cycle
  // -------------------------------------------------------------------------

  /**
   * Sends waiting changes in ONE request, without first asking the server what it has.
   * For the moment Keroo leaves the screen: the browser may freeze the page right after,
   * and the next thing opened may be the other device. If the server copy turned out to
   * be another one, nothing is overwritten and the next full cycle sorts it out.
   */
  flush(): Promise<void> {
    return this.exclusive(async () => {
      const state = this.read();
      if (!state || !state.dirty || this.pendingConflict) return;
      if (this.syncTimer !== null) {
        clearTimeout(this.syncTimer);
        this.syncTimer = null;
      }
      this.setStatus('syncing');
      try {
        await this.push(state, await this.secretsFor(state.key), state.lastVersion, 1, true);
      } catch (err) {
        if (err instanceof VersionMismatch) this.setStatus('pending');
        else this.fail(err);
      }
    });
  }

  /** One sync cycle. Never throws: problems end up in the view (`status`, `errorCode`). */
  sync(): Promise<void> {
    return this.exclusive(async () => {
      if (this.syncTimer !== null) {
        clearTimeout(this.syncTimer);
        this.syncTimer = null;
      }
      const state = this.read();
      if (!state || this.pendingConflict) return;
      this.setStatus('syncing');
      try {
        await this.cycle(state, 0);
      } catch (err) {
        this.fail(err);
      }
      // A change that landed in the last moments of the cycle still has to go up.
      if (this.status === 'synced' && this.read()?.dirty) {
        this.setStatus('pending');
        this.scheduleSync();
      }
    });
  }

  /** The stored state as it is NOW, or null when sync was turned off meanwhile. */
  private current(key: string): StoredState | null {
    const state = this.read();
    return state && state.key === key ? state : null;
  }

  private async cycle(started: StoredState, attempt: number): Promise<void> {
    const secrets = await this.secretsFor(started.key);
    let response = await this.request('GET', secrets, { have: started.lastVersion });
    if (response.status === 404) {
      // "The copy is gone" turns sync off here, so it is asked twice before it is believed.
      if (this.missingRetryMs > 0) await new Promise((resolve) => setTimeout(resolve, this.missingRetryMs));
      response = await this.request('GET', secrets, { have: started.lastVersion });
    }
    // The request took time: the person may have changed something, or turned sync off.
    // Everything below decides on the state as it is now, never on the one read before.
    const state = this.current(started.key);
    if (!state) return;

    if (response.status === 404) {
      // The copy was deleted from another device: stop here instead of re-creating it.
      this.disconnect();
      this.notice = 'remote_deleted';
      this.refreshView();
      return;
    }

    const remoteVersion = response.headers.get('x-keroo-version');
    const unchanged = response.status === 304 || (response.status === 200 && remoteVersion === started.lastVersion);
    if (unchanged) {
      if (state.dirty) {
        await this.push(state, secrets, started.lastVersion, attempt);
      } else {
        this.write({ ...state, lastSyncAt: this.now().toISOString() });
        this.errorCode = null;
        this.setStatus('synced');
      }
      return;
    }

    if (response.status !== 200) throw this.errorForStatus(response.status);
    if (!remoteVersion) throw new SyncError('SERVER', 'missing version');
    const payload = await this.decode(secrets, new Uint8Array(await response.arrayBuffer()));

    const fresh = this.current(started.key);
    if (!fresh) return;
    const remoteLine = lineOf(payload);
    let hasLocalChanges = fresh.dirty !== null;

    // Was one of our own uploads (whose answer we never saw) the origin of this copy?
    const landed = fresh.attempts.find((candidate) => remoteLine.includes(candidate.id));
    if (landed) {
      const changedSince = fresh.dirty !== landed.dirty;
      if (payload.id === landed.id) {
        // The server copy IS our upload: nothing to receive.
        this.write({
          ...fresh,
          lastVersion: remoteVersion,
          head: remoteLine,
          attempts: [],
          dirty: changedSince ? fresh.dirty : null,
          lastSyncAt: this.now().toISOString(),
        });
        this.errorCode = null;
        const next = this.current(started.key);
        if (changedSince && next) {
          // We kept working after that upload: ours is simply the newer state.
          await this.push(next, secrets, remoteVersion, attempt);
        } else {
          this.setStatus('synced');
        }
        return;
      }
      // Another device built on our upload. If nothing changed here since, we only receive.
      if (!changedSince) hasLocalChanges = false;
    }

    if (!hasLocalChanges) {
      await this.replaceLocal(payload.backup, 'this_device');
      const after = this.current(started.key);
      if (!after) return;
      this.write({
        ...after,
        lastVersion: remoteVersion,
        head: remoteLine,
        attempts: [],
        dirty: null,
        lastSyncAt: this.now().toISOString(),
      });
      this.errorCode = null;
      this.notice = 'received';
      this.setStatus('synced');
      return;
    }

    // Both sides changed. Nothing is overwritten until the person chooses.
    this.pendingConflict = {
      payload,
      version: remoteVersion,
      info: {
        local: {
          savedAt: fresh.lastChangeAt,
          deviceKind: this.deviceKind,
          transactions: await this.countRows('transactions'),
          accounts: await this.countRows('accounts'),
        },
        remote: {
          savedAt: payload.savedAt || null,
          deviceKind: payload.deviceKind,
          transactions: rowCount(payload.backup, 'transactions'),
          accounts: rowCount(payload.backup, 'accounts'),
        },
      },
    };
    this.errorCode = null;
    this.setStatus('conflict');
  }

  /** Uploads this device's data, on the condition that the server still has `ifVersion`. */
  private async push(
    state: StoredState,
    secrets: SyncSecrets,
    ifVersion: string,
    attempt: number,
    leaving = false
  ): Promise<void> {
    if (!(await isDatabaseSetUp(this.db))) throw new SyncError('NOTHING_TO_SEND');
    // Make the stored dirty mark current, then remember which mark this upload carries.
    if (this.writtenGeneration !== this.generation) this.writeDirty();
    const before = this.current(state.key);
    if (!before) return;
    const dirtyAtStart = before.dirty;
    const generation = this.generation;
    this.tokenCaptured = true;
    const id = newSnapshotId();
    // Recorded BEFORE sending: if the answer never arrives, the next cycle can still
    // recognise this upload on the server instead of mistaking it for another device's.
    this.write({
      ...before,
      attempts: [{ id, dirty: dirtyAtStart }, ...before.attempts].slice(0, MAX_ATTEMPTS),
    });
    let version: string;
    try {
      version = await this.upload(secrets, ifVersion, id, before.head, leaving);
    } catch (err) {
      if (err instanceof VersionMismatch && attempt < 1) {
        // Someone wrote between our check and our upload: look again.
        const fresh = this.read();
        if (fresh) await this.cycle(fresh, attempt + 1);
        return;
      }
      throw err;
    }
    const current = this.current(state.key);
    if (!current) return;
    const changedMeanwhile = current.dirty !== dirtyAtStart || this.generation !== generation;
    this.write({
      ...current,
      lastVersion: version,
      head: [id, ...before.head].slice(0, MAX_HEAD_IDS),
      // The server moved to this version, so no earlier upload of ours can land any more.
      attempts: [],
      dirty: changedMeanwhile ? current.dirty ?? 'changed-during-upload' : null,
      lastSyncAt: this.now().toISOString(),
    });
    this.errorCode = null;
    if (changedMeanwhile) {
      this.setStatus('pending');
      this.scheduleSync();
    } else {
      this.setStatus('synced');
    }
  }

  private async upload(
    secrets: SyncSecrets,
    ifVersion: string,
    id: string,
    ancestors: string[],
    leaving = false
  ): Promise<string> {
    const epoch = this.epoch;
    const savedAt = this.now();
    const payload: SyncPayload = {
      format: 'keroo-sync',
      version: 1,
      id,
      ancestors: ancestors.slice(0, MAX_HEAD_IDS - 1),
      savedAt: savedAt.toISOString(),
      deviceKind: this.deviceKind,
      backup: await exportBackup(this.db, savedAt),
    };
    const bytes = await this.encode(secrets, JSON.stringify(payload));
    if (bytes.byteLength > SYNC_MAX_BYTES) throw new SyncError('TOO_LARGE');
    // Turned off while the snapshot was being read (for example right before a reset
    // empties the database): what was read may already be the emptied data. Drop it.
    if (this.epoch !== epoch) throw new Cancelled();
    // keepalive lets a small upload finish after the page is hidden; browsers cap such
    // requests at 64 KB in total, so bigger snapshots go as ordinary requests.
    const keepalive = leaving && bytes.byteLength <= KEEPALIVE_MAX_BYTES;
    const response = await this.request('PUT', secrets, { ifVersion, body: bytes, keepalive });
    if (response.status === 412) throw new VersionMismatch();
    if (response.status !== 200) throw this.errorForStatus(response.status);
    const version = response.headers.get('x-keroo-version');
    if (!version) throw new SyncError('SERVER', 'missing version');
    return version;
  }

  // -------------------------------------------------------------------------
  // Conflict and safety copy
  // -------------------------------------------------------------------------

  /**
   * Settles a conflict. 'local' keeps this device's data and replaces the server copy;
   * 'remote' takes the other device's data. The side that loses goes to the safety copy.
   */
  resolveConflict(choice: 'local' | 'remote'): Promise<void> {
    return this.exclusive(async () => {
      const conflict = this.pendingConflict;
      const state = this.read();
      if (!conflict || !state) return;
      this.setStatus('syncing');
      try {
        if (choice === 'remote') {
          await this.replaceLocal(conflict.payload.backup, 'this_device');
          const current = this.current(state.key);
          if (!current) return;
          this.write({
            ...current,
            lastVersion: conflict.version,
            head: lineOf(conflict.payload),
            attempts: [],
            dirty: null,
            lastSyncAt: this.now().toISOString(),
          });
          this.pendingConflict = null;
          this.notice = 'received';
          this.setStatus('synced');
          return;
        }
        await this.saveSafety(conflict.payload.backup, 'other_device');
        this.pendingConflict = null;
        const secrets = await this.secretsFor(state.key);
        const current = this.current(state.key);
        if (!current) return;
        // The choice is recorded first: this device now counts the copy it saw as known
        // and its own data as the next step after it. If the upload fails (no connection),
        // the next cycle simply sends it, without asking the same question again.
        this.write({ ...current, lastVersion: conflict.version, head: lineOf(conflict.payload) });
        // Replace exactly the copy the person saw; if it changed again, this asks again.
        await this.push(current, secrets, conflict.version, 0);
      } catch (err) {
        this.fail(err);
      }
    });
  }

  /**
   * Puts the safety copy back on this device (and what is here now becomes the new
   * safety copy, so this can itself be undone). Counts as a local change: it uploads.
   */
  restoreSafetyCopy(): Promise<void> {
    return this.exclusive(async () => {
      const copy = await this.safety.load();
      if (!copy) return;
      const current = await exportBackup(this.db, this.now());
      this.applying += 1;
      try {
        await restoreBackup(this.db, copy.backup);
      } finally {
        this.applying -= 1;
      }
      await this.saveSafety(current, 'this_device');
      this.notice = 'safety_restored';
      this.refreshView();
      this.markDirty();
    });
  }

  private async replaceLocal(backup: KerooBackup, holds: SafetyCopyHolds): Promise<void> {
    await this.saveSafety(await exportBackup(this.db, this.now()), holds);
    this.applying += 1;
    try {
      await restoreBackup(this.db, backup);
    } catch (err) {
      throw new SyncError('BAD_SNAPSHOT', err instanceof Error ? err.message : undefined);
    } finally {
      this.applying -= 1;
    }
  }

  private async saveSafety(backup: KerooBackup, holds: SafetyCopyHolds): Promise<void> {
    const savedAt = this.now().toISOString();
    await this.safety.save({ id: 'last', savedAt, holds, backup });
    this.safetyInfo = { savedAt, holds };
  }

  private async loadSafetyInfo(): Promise<void> {
    try {
      const copy = await this.safety.load();
      this.safetyInfo = copy ? { savedAt: copy.savedAt, holds: copy.holds } : null;
      this.refreshView();
    } catch {
      // No IndexedDB for the safety store: sync still works, only "undo" is missing.
    }
  }

  // -------------------------------------------------------------------------
  // Plumbing
  // -------------------------------------------------------------------------

  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    const guarded = () =>
      locks?.request ? (locks.request('keroo-sync', () => task()) as Promise<T>) : task();
    const run = this.queue.then(guarded, guarded);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async secretsFor(key: string): Promise<SyncSecrets> {
    if (this.secretsCache?.key === key) return this.secretsCache.secrets;
    try {
      const secrets = await deriveSyncSecrets(key);
      this.secretsCache = { key, secrets };
      return secrets;
    } catch (err) {
      throw this.fromCrypto(err);
    }
  }

  private async encode(secrets: SyncSecrets, text: string): Promise<Uint8Array<ArrayBuffer>> {
    try {
      return await encryptSnapshot(secrets.encryptionKey, text);
    } catch (err) {
      throw this.fromCrypto(err);
    }
  }

  private async decode(secrets: SyncSecrets, bytes: Uint8Array): Promise<SyncPayload> {
    let text: string;
    try {
      text = await decryptSnapshot(secrets.encryptionKey, bytes);
    } catch (err) {
      throw this.fromCrypto(err);
    }
    return parsePayload(text);
  }

  private fromCrypto(err: unknown): SyncError {
    if (err instanceof SyncCryptoError) {
      if (err.code === 'CRYPTO_UNAVAILABLE') return new SyncError('CRYPTO_UNAVAILABLE');
      if (err.code === 'DECRYPT_FAILED') return new SyncError('DECRYPT_FAILED');
      return new SyncError('BAD_SNAPSHOT');
    }
    return new SyncError('CRYPTO_UNAVAILABLE', err instanceof Error ? err.message : undefined);
  }

  private async request(
    method: 'GET' | 'PUT' | 'DELETE',
    secrets: SyncSecrets,
    extra: { have?: string; ifVersion?: string; body?: Uint8Array<ArrayBuffer>; keepalive?: boolean }
  ): Promise<Response> {
    const headers: Record<string, string> = { Authorization: `Bearer ${secrets.authToken}` };
    if (extra.have) headers['X-Keroo-Have-Version'] = extra.have;
    if (extra.ifVersion) headers['X-Keroo-If-Version'] = extra.ifVersion;
    if (extra.body) headers['Content-Type'] = 'application/octet-stream';
    try {
      return await this.fetchFn(this.endpoint, {
        method,
        headers,
        body: extra.body,
        cache: 'no-store',
        ...(extra.keepalive ? { keepalive: true } : {}),
      });
    } catch {
      throw new SyncError('OFFLINE');
    }
  }

  private errorForStatus(status: number): SyncError {
    if (status === 401 || status === 403) return new SyncError('OTHER_KEY');
    if (status === 413) return new SyncError('TOO_LARGE');
    if (status === 503) return new SyncError('NOT_CONFIGURED');
    // A static host without the endpoint answers 404/405 with a page, not our JSON.
    if (status === 404 || status === 405) return new SyncError('NOT_CONFIGURED');
    return new SyncError('SERVER', String(status));
  }

  private async countRows(table: string): Promise<number> {
    return this.db.tables.some((candidate) => candidate.name === table) ? this.db.table(table).count() : 0;
  }

  private fail(err: unknown): void {
    if (err instanceof Cancelled) {
      // Sync was turned off while this was running: there is nothing to report.
      this.refreshView();
      return;
    }
    const code: SyncErrorCode = isSyncError(err) ? err.code : 'SERVER';
    if (code === 'OFFLINE') {
      this.errorCode = null;
      this.setStatus('offline');
      return;
    }
    this.errorCode = code;
    this.setStatus('error');
  }

  private read(): StoredState | null {
    try {
      return parseStoredState(this.storage?.getItem(SYNC_STORAGE_KEY) ?? null);
    } catch {
      return null;
    }
  }

  private write(state: StoredState): void {
    try {
      this.storage?.setItem(SYNC_STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Storage full or blocked: the next cycle simply repeats the work.
    }
    this.refreshView();
  }

  private setStatus(status: SyncStatus): void {
    this.status = status;
    this.refreshView();
  }

  private refreshView(): void {
    const state = this.read();
    const next: SyncView = state
      ? {
          connected: true,
          status: this.status === 'off' ? 'synced' : this.status,
          errorCode: this.errorCode,
          lastSyncAt: state.lastSyncAt,
          hasLocalChanges: state.dirty !== null,
          conflict: this.pendingConflict?.info ?? null,
          notice: this.notice,
          safetyCopy: this.safetyInfo,
          formattedKey: formatSyncKey(state.key),
        }
      : { ...OFF_VIEW, notice: this.notice, safetyCopy: this.safetyInfo };
    const previous = this.view;
    const same =
      previous.connected === next.connected &&
      previous.status === next.status &&
      previous.errorCode === next.errorCode &&
      previous.lastSyncAt === next.lastSyncAt &&
      previous.hasLocalChanges === next.hasLocalChanges &&
      previous.conflict === next.conflict &&
      previous.notice === next.notice &&
      previous.safetyCopy === next.safetyCopy &&
      previous.formattedKey === next.formattedKey;
    if (same) return;
    this.view = next;
    for (const listener of this.listeners) listener();
  }
}

/** Removes this browser's sync state without an engine (used by "forgot password": erase all). */
export function clearSyncState(storage?: SyncStateStorage | null): void {
  try {
    const target = storage === undefined ? (typeof localStorage === 'undefined' ? null : localStorage) : storage;
    target?.removeItem(SYNC_STORAGE_KEY);
  } catch {
    // Storage blocked: nothing to clear.
  }
}

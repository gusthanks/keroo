export declare const MAX_BODY_BYTES: number;
export declare const OWNER_PATH: string;
export declare const ENVELOPE_MAGIC: number[];

export declare class PreconditionFailed extends Error {}

export type SyncStorageRead =
  | null
  | { notModified: true; version: string }
  | { bytes: Uint8Array; version: string };

export interface SyncServerStorage {
  read(path: string, ifNoneMatch?: string): Promise<SyncStorageRead>;
  write(path: string, bytes: Uint8Array, options: { ifVersion?: string | null }): Promise<{ version: string }>;
  remove(path: string): Promise<void>;
}

export interface MemorySyncStorage extends SyncServerStorage {
  files: Map<string, { bytes: Uint8Array; version: string }>;
  stats: { reads: number; writes: number; removes: number };
}

export declare function createSyncHandler(
  storage: SyncServerStorage,
  options?: { now?: () => number }
): (request: Request) => Promise<Response>;

export declare function createMemoryStorage(): MemorySyncStorage;

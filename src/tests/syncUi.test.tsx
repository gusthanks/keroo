import React from 'react';
import { describe, it, expect, beforeEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { I18nProvider } from '../i18n';
import { KerooDatabase, db as appDb } from '../db';
import { seedCleanSlate } from '../db/seed';
import {
  SYNC_STORAGE_KEY,
  SyncEngine,
  createDexieSafetyStore,
  type SyncDeviceKind,
  type SyncStateStorage,
} from '../db/syncEngine';
import { SyncCard, SyncIndicator, SyncProvider } from '../components/sync';
import { AppLockGate } from '../components/lock';
import { createAppLockRecord, writeAppLock } from '../core/appLock';
import { SettingsView } from '../views/SettingsView';
import { DashboardView } from '../views/DashboardView';
import { AccountsView } from '../views/AccountsView';
import { createMemoryStorage, createSyncHandler, type MemorySyncStorage } from '../../api/_syncHandler.js';
import type { Account, Transaction } from '../types';

const NOW = '2026-12-26T12:00:00.000Z';
const unique = () => `${Date.now()}_${Math.random().toString(36).slice(2)}`;

const makeAccount = (id: string, balanceCents: number, type: Account['type'] = 'checking'): Account => ({
  id,
  name: id,
  type,
  currency: 'BRL',
  initialBalanceCents: 0,
  currentBalanceCents: balanceCents,
  isArchived: false,
  createdAt: NOW,
  updatedAt: NOW,
});

const makeTx = (id: string, payee: string, patch: Partial<Transaction> = {}): Transaction => ({
  id,
  accountId: 'bank',
  date: '2026-12-20',
  amountCents: 1000,
  type: 'expense',
  categoryId: null,
  payee,
  notes: '',
  status: 'cleared',
  createdAt: NOW,
  updatedAt: NOW,
  ...patch,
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

function makeServer(): { storage: MemorySyncStorage; fetchFn: typeof fetch } {
  const storage = createMemoryStorage();
  const handle = createSyncHandler(storage);
  return {
    storage,
    fetchFn: ((input: RequestInfo | URL, init?: RequestInit) =>
      handle(new Request(`https://keroo.test${String(input)}`, init))) as typeof fetch,
  };
}

interface Device {
  db: KerooDatabase;
  state: MemoryState;
  engine: SyncEngine;
}

async function makeDevice(
  fetchFn: typeof fetch,
  kind: SyncDeviceKind,
  database?: KerooDatabase,
  state: SyncStateStorage = new MemoryState()
): Promise<Device> {
  const db = database ?? new KerooDatabase(`keroo_syncui_${kind}_${unique()}`);
  if (!database) {
    await db.open();
    await seedCleanSlate(db, 'pt-BR', 'BRL', 'Keroo');
    await db.accounts.add(makeAccount('bank', 100_000));
  }
  const engine = new SyncEngine({
    db,
    storage: state,
    fetchFn,
    safety: createDexieSafetyStore(`keroo_syncui_safety_${unique()}`),
    deviceKind: kind,
    debounceMs: 0,
      missingRetryMs: 0,
  });
  return { db, state: state as MemoryState, engine };
}

const renderWithSync = (engine: SyncEngine, ui: React.ReactNode) =>
  render(
    <I18nProvider initialLanguage="pt-BR">
      <SyncProvider engine={engine}>{ui}</SyncProvider>
    </I18nProvider>
  );

const payees = async (db: KerooDatabase) => (await db.transactions.toArray()).map((tx) => tx.payee).sort();

describe('Sync card in Settings', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('turns sync on, shows the key, and a second device joins by typing it', async () => {
    const server = makeServer();
    const pc = await makeDevice(server.fetchFn, 'desktop');
    await pc.db.transactions.add(makeTx('t1', 'Padaria'));

    renderWithSync(
      pc.engine,
      <>
        <SyncIndicator />
        <SyncCard />
      </>
    );
    expect(screen.getByTestId('sync-status-badge')).toHaveTextContent('Desligada');
    expect(screen.queryByTestId('sync-indicator')).toBeNull();

    fireEvent.click(screen.getByTestId('sync-activate-button'));
    const keyText = await screen.findByTestId('sync-key-value');
    const key = keyText.textContent ?? '';
    expect(key).toMatch(/^([0-9A-Z]{5}-){4}[0-9A-Z]{5}$/);
    expect(screen.getByTestId('sync-status-badge')).toHaveTextContent('Sincronizado');
    expect(screen.getByTestId('sync-indicator')).toHaveAttribute('data-sync-status', 'synced');
    expect(screen.getByTestId('sync-message')).toHaveTextContent('primeira cópia');
    expect(server.storage.files.size).toBe(2);

    // The key can be hidden again; it stays available on this device.
    fireEvent.click(screen.getByTestId('sync-key-toggle'));
    expect(screen.queryByTestId('sync-key-value')).toBeNull();
    cleanup();

    const phone = await makeDevice(server.fetchFn, 'mobile');
    await phone.db.transactions.add(makeTx('mine', 'Só no celular'));
    renderWithSync(phone.engine, <SyncCard />);
    fireEvent.click(screen.getByTestId('sync-join-open-button'));
    expect(screen.getByTestId('sync-join-warning')).toHaveTextContent('serão trocados');

    // A wrong key says so and changes nothing.
    fireEvent.change(screen.getByTestId('sync-join-input'), { target: { value: 'abcde-12345' } });
    fireEvent.click(screen.getByTestId('sync-join-button'));
    expect(await screen.findByTestId('sync-error')).toHaveTextContent('incompleta');
    expect(await payees(phone.db)).toEqual(['Só no celular']);

    fireEvent.change(screen.getByTestId('sync-join-input'), { target: { value: key.toLowerCase() } });
    fireEvent.click(screen.getByTestId('sync-join-button'));
    await waitFor(() => expect(screen.getByTestId('sync-status-badge')).toHaveTextContent('Sincronizado'));
    expect(await payees(phone.db)).toEqual(['Padaria']);
    // What was on the phone is offered back.
    expect(await screen.findByTestId('sync-safety-copy')).toHaveTextContent('antes de serem trocados');
    expect(screen.getByTestId('sync-notice')).toHaveTextContent('recebeu os dados');
  });

  it('a second "turn on" on the same server explains to use the existing key', async () => {
    const server = makeServer();
    const pc = await makeDevice(server.fetchFn, 'desktop');
    await pc.engine.activate();
    const phone = await makeDevice(server.fetchFn, 'mobile');
    renderWithSync(phone.engine, <SyncCard />);
    fireEvent.click(screen.getByTestId('sync-activate-button'));
    expect(await screen.findByTestId('sync-error')).toHaveTextContent('Já tenho uma chave');
    expect(screen.getByTestId('sync-status-badge')).toHaveTextContent('Desligada');
  });

  it('turning off needs two taps and leaves data and server copy in place', async () => {
    const server = makeServer();
    const pc = await makeDevice(server.fetchFn, 'desktop');
    await pc.db.transactions.add(makeTx('t1', 'Padaria'));
    await pc.engine.activate();
    renderWithSync(pc.engine, <SyncCard />);

    fireEvent.click(await screen.findByTestId('sync-disconnect-button'));
    expect(screen.getByTestId('sync-disconnect-button')).toHaveTextContent('Toque de novo');
    expect(pc.engine.getView().connected).toBe(true);
    fireEvent.click(screen.getByTestId('sync-disconnect-button'));
    await waitFor(() => expect(screen.getByTestId('sync-status-badge')).toHaveTextContent('Desligada'));
    expect(await payees(pc.db)).toEqual(['Padaria']);
    expect(server.storage.files.size).toBe(2);
  });

  it('deleting the server copy needs two taps and empties the server', async () => {
    const server = makeServer();
    const pc = await makeDevice(server.fetchFn, 'desktop');
    await pc.engine.activate();
    renderWithSync(pc.engine, <SyncCard />);
    fireEvent.click(await screen.findByTestId('sync-delete-remote-button'));
    expect(server.storage.files.size).toBe(2);
    fireEvent.click(screen.getByTestId('sync-delete-remote-button'));
    await waitFor(() => expect(server.storage.files.size).toBe(0));
    await waitFor(() => expect(screen.getByTestId('sync-status-badge')).toHaveTextContent('Desligada'));
  });
});

describe('Sync while the app is open', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  async function twoDevicesInConflict() {
    const server = makeServer();
    const pc = await makeDevice(server.fetchFn, 'desktop');
    const phone = await makeDevice(server.fetchFn, 'mobile');
    const key = await pc.engine.activate();
    await phone.engine.join(key);
    phone.engine.dismissNotice();
    pc.engine.attach();
    phone.engine.attach();
    await pc.db.transactions.add(makeTx('pc1', 'Feito no PC'));
    await phone.db.transactions.add(makeTx('ph1', 'Feito no celular'));
    await pc.engine.sync();
    return { server, pc, phone };
  }

  it('opening the app on the other device receives the changes and says so', async () => {
    const server = makeServer();
    const pc = await makeDevice(server.fetchFn, 'desktop');
    const phone = await makeDevice(server.fetchFn, 'mobile');
    const key = await pc.engine.activate();
    await phone.engine.join(key);
    phone.engine.dismissNotice();
    pc.engine.attach();
    await pc.db.transactions.add(makeTx('t1', 'Padaria'));
    await pc.engine.sync();

    // Mounting the provider is "opening the app": it syncs right away.
    renderWithSync(phone.engine, <SyncIndicator />);
    expect(await screen.findByTestId('sync-notice')).toHaveTextContent('recebeu os dados');
    expect(await payees(phone.db)).toEqual(['Padaria']);
    expect(screen.getByTestId('sync-indicator')).toHaveAttribute('data-sync-status', 'synced');
  });

  it('a change made in the open app shows as waiting and then as sent', async () => {
    const server = makeServer();
    const pc = await makeDevice(server.fetchFn, 'desktop');
    await pc.engine.activate();
    renderWithSync(pc.engine, <SyncIndicator />);
    // Let the cycle that runs when the app opens finish first.
    await act(async () => {
      await pc.engine.sync();
    });
    expect(screen.getByTestId('sync-indicator')).toHaveAttribute('data-sync-status', 'synced');

    await pc.db.transactions.add(makeTx('t1', 'Padaria'));
    await waitFor(() => expect(screen.getByTestId('sync-indicator')).toHaveAttribute('data-sync-status', 'pending'));
    // Leaving the app sends what is waiting.
    window.dispatchEvent(new Event('pagehide'));
    await waitFor(() => expect(screen.getByTestId('sync-indicator')).toHaveAttribute('data-sync-status', 'synced'));
    expect(pc.engine.getView().hasLocalChanges).toBe(false);
  });

  it('both sides changed: a dialog asks, and "keep the other device" replaces local data', async () => {
    const { phone } = await twoDevicesInConflict();
    renderWithSync(phone.engine, <SyncCard />);

    const dialog = await screen.findByTestId('sync-conflict-dialog');
    expect(dialog).toBeInTheDocument();
    expect(screen.getByTestId('sync-conflict-local')).toHaveTextContent('Este aparelho (celular)');
    expect(screen.getByTestId('sync-conflict-local')).toHaveTextContent('1 lançamentos');
    expect(screen.getByTestId('sync-conflict-remote')).toHaveTextContent('Outro aparelho (computador)');
    // Nothing was replaced while the question is open.
    expect(await payees(phone.db)).toEqual(['Feito no celular']);

    fireEvent.click(screen.getByTestId('sync-conflict-keep-remote'));
    await waitFor(() => expect(screen.queryByTestId('sync-conflict-dialog')).toBeNull());
    expect(await payees(phone.db)).toEqual(['Feito no PC']);
    expect(await screen.findByTestId('sync-safety-copy')).toBeInTheDocument();

    // The choice can be undone from Settings (two taps).
    fireEvent.click(screen.getByTestId('sync-safety-restore-button'));
    fireEvent.click(screen.getByTestId('sync-safety-restore-button'));
    await waitFor(async () => expect(await payees(phone.db)).toEqual(['Feito no celular']));
  });

  it('both sides changed: "keep this device" sends it, and the other device then receives it', async () => {
    const { pc, phone } = await twoDevicesInConflict();
    renderWithSync(phone.engine, <SyncIndicator />);
    fireEvent.click(await screen.findByTestId('sync-conflict-keep-local'));
    await waitFor(() => expect(screen.getByTestId('sync-indicator')).toHaveAttribute('data-sync-status', 'synced'));
    expect(await payees(phone.db)).toEqual(['Feito no celular']);
    await pc.engine.sync();
    expect(await payees(pc.db)).toEqual(['Feito no celular']);
  });

  it('both sides changed: "decide later" leaves a banner that reopens the question', async () => {
    const { phone } = await twoDevicesInConflict();
    renderWithSync(phone.engine, <SyncIndicator />);
    fireEvent.click(await screen.findByTestId('sync-conflict-later'));
    expect(screen.queryByTestId('sync-conflict-dialog')).toBeNull();
    const banner = screen.getByTestId('sync-conflict-banner');
    expect(banner).toHaveTextContent('os dois aparelhos mudaram');
    expect(screen.getByTestId('sync-indicator')).toHaveAttribute('data-sync-status', 'conflict');
    expect(await payees(phone.db)).toEqual(['Feito no celular']);
    fireEvent.click(banner.querySelector('button')!);
    expect(screen.getByTestId('sync-conflict-dialog')).toBeInTheDocument();
  });
});

describe('Actions that empty the database turn sync off first', () => {
  beforeEach(async () => {
    localStorage.clear();
    await seedCleanSlate(appDb, 'pt-BR', 'BRL', 'Keroo');
  });

  it('the clean-slate reset in Settings does not replace the server copy', async () => {
    const server = makeServer();
    await appDb.accounts.add(makeAccount('bank', 100_000));
    await appDb.transactions.add(makeTx('t1', 'Padaria'));
    const device = await makeDevice(server.fetchFn, 'desktop', appDb);
    await device.engine.activate();
    const stored = () => [...server.storage.files.values()].map((file) => file.version).sort();
    const before = stored();

    renderWithSync(device.engine, <SettingsView currency="BRL" initialAction="reset" />);
    expect(await screen.findByTestId('reset-sync-note')).toHaveTextContent('será desligada');
    const confirm = screen
      .getAllByRole('button')
      .filter((button) => button.className.includes('bg-danger') || button.textContent?.includes('Confirmar'));
    fireEvent.click(confirm[confirm.length - 1]);

    await waitFor(async () => expect(await appDb.transactions.count()).toBe(0));
    expect(device.engine.getView().connected).toBe(false);
    await device.engine.sync();
    expect(stored()).toEqual(before);
  });

  it('"forgot password" clears the sync state together with the data', async () => {
    const server = makeServer();
    const device = await makeDevice(server.fetchFn, 'desktop', appDb, localStorage);
    await device.engine.activate();
    expect(localStorage.getItem(SYNC_STORAGE_KEY)).not.toBeNull();
    writeAppLock(await createAppLockRecord('1234', 1000));

    let erased = false;
    // The real eraser also reloads the page; here only its sync part is exercised.
    const { clearSyncState } = await import('../db/syncEngine');
    render(
      <I18nProvider initialLanguage="pt-BR">
        <AppLockGate
          onEraseAll={async () => {
            clearSyncState();
            erased = true;
          }}
        >
          <span>app</span>
        </AppLockGate>
      </I18nProvider>
    );
    fireEvent.click(screen.getByText('Esqueceu a senha?'));
    expect(screen.getByTestId('lock-forgot-panel')).toHaveTextContent('chave de sincronização');
    fireEvent.click(screen.getByText('Apagar tudo e recomeçar'));
    await waitFor(() => expect(erased).toBe(true));
    expect(localStorage.getItem(SYNC_STORAGE_KEY)).toBeNull();
  });
});

describe('Ledger and Dashboard details touched by sync', () => {
  beforeEach(async () => {
    localStorage.clear();
    await seedCleanSlate(appDb, 'pt-BR', 'BRL', 'Keroo');
    await appDb.accounts.bulkAdd([makeAccount('bank', 100_000), makeAccount('card', -30_000, 'credit_card')]);
  });

  it('shows the two rows of a transfer with opposite signs', async () => {
    await appDb.transactions.bulkAdd([
      makeTx('out', 'Fatura do cartão', {
        type: 'transfer',
        amountCents: 80_000,
        transferTransactionId: 'in',
        transferAccountId: 'card',
        transferDirection: 'out',
      }),
      makeTx('in', 'Fatura do cartão', {
        accountId: 'card',
        type: 'transfer',
        amountCents: 80_000,
        transferTransactionId: 'out',
        transferAccountId: 'bank',
        transferDirection: 'in',
      }),
    ]);
    render(
      <I18nProvider initialLanguage="pt-BR">
        <AccountsView currency="BRL" />
      </I18nProvider>
    );
    const rows = await screen.findAllByText('Fatura do cartão');
    const amounts = rows.map((cell) => cell.closest('tr')?.lastElementChild?.textContent ?? '');
    expect(amounts.filter((text) => text.startsWith('+'))).toHaveLength(1);
    expect(amounts.filter((text) => text.startsWith('-'))).toHaveLength(1);
  });

  it('keeps the backup reminder quiet while sync is on', async () => {
    await appDb.transactions.add(makeTx('t1', 'Padaria'));
    const server = makeServer();
    const device = await makeDevice(server.fetchFn, 'desktop', appDb);

    const first = renderWithSync(device.engine, <DashboardView currency="BRL" />);
    expect(await screen.findByTestId('backup-reminder')).toBeInTheDocument();
    first.unmount();

    await device.engine.activate();
    renderWithSync(device.engine, <DashboardView currency="BRL" />);
    await screen.findByText('Padaria');
    expect(screen.queryByTestId('backup-reminder')).toBeNull();
  });
});

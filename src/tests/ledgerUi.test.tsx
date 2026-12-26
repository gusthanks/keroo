import React from 'react';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nProvider } from '../i18n';
import { db } from '../db';
import { seedDemoData } from '../db/seed';
import { AccountsView } from '../views/AccountsView';
import type { Account, Transaction } from '../types';

const NOW = '2026-12-26T12:00:00.000Z';

const makeAccount = (id: string, name: string, balanceCents: number, type: Account['type']): Account => ({
  id,
  name,
  type,
  currency: 'BRL',
  initialBalanceCents: 0,
  currentBalanceCents: balanceCents,
  isArchived: false,
  createdAt: NOW,
  updatedAt: NOW,
});

const balanceOf = async (id: string) => (await db.accounts.get(id))?.currentBalanceCents;

describe('Accounts ledger: edit, delete, transfer and file import', () => {
  beforeEach(async () => {
    localStorage.clear();
    await seedDemoData(db, 'pt-BR', 'BRL', 'Keroo');
    // A small, known set of accounts and one plain expense on top of the demo data.
    await db.accounts.clear();
    await db.transactions.clear();
    await db.accounts.bulkAdd([
      makeAccount('acc-bank', 'Banco Teste', 100_000, 'checking'),
      makeAccount('acc-card', 'Cartão Teste', -30_000, 'credit_card'),
    ]);
    const expense: Transaction = {
      id: 'tx-padaria',
      accountId: 'acc-bank',
      date: '2026-12-20',
      amountCents: 1_000,
      type: 'expense',
      categoryId: null,
      payee: 'Padaria Teste',
      notes: '',
      status: 'cleared',
      createdAt: NOW,
      updatedAt: NOW,
    };
    await db.transactions.add(expense);
    await db.accounts.update('acc-bank', { currentBalanceCents: 99_000 });
  });

  afterEach(() => {
    localStorage.clear();
  });

  const renderView = () =>
    render(
      <I18nProvider initialLanguage="pt-BR">
        <AccountsView currency="BRL" />
      </I18nProvider>
    );

  it('edits a transaction from the ledger and adjusts the account balance', async () => {
    renderView();
    fireEvent.click(await screen.findByTestId('ledger-open-tx-padaria'));

    expect(await screen.findByText('Editar Transação')).toBeInTheDocument();
    const amount = screen.getByLabelText(/Valor/i) as HTMLInputElement;
    expect(amount.value).toBe('10,00');
    // The transfer option is only offered for new entries.
    expect(screen.queryByTestId('tx-type-transfer')).toBeNull();

    fireEvent.change(amount, { target: { value: '25,50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(screen.queryByText('Editar Transação')).toBeNull());
    expect((await db.transactions.get('tx-padaria'))?.amountCents).toBe(2_550);
    expect(await balanceOf('acc-bank')).toBe(97_450);
  });

  it('shows an inline error for an invalid amount and saves nothing', async () => {
    renderView();
    fireEvent.click(await screen.findByTestId('ledger-open-tx-padaria'));
    fireEvent.change(await screen.findByLabelText(/Valor/i), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));

    expect(await screen.findByTestId('tx-error')).toHaveTextContent(/Valor inválido/i);
    expect((await db.transactions.get('tx-padaria'))?.amountCents).toBe(1_000);
    expect(await balanceOf('acc-bank')).toBe(99_000);
  });

  it('deletes a transaction only after a second tap and restores the balance', async () => {
    renderView();
    fireEvent.click(await screen.findByTestId('ledger-open-tx-padaria'));

    const del = await screen.findByTestId('tx-delete');
    fireEvent.click(del);
    // First tap only arms the button.
    expect(await screen.findByText(/Toque de novo para excluir/i)).toBeInTheDocument();
    expect(await db.transactions.get('tx-padaria')).toBeDefined();

    fireEvent.click(screen.getByTestId('tx-delete'));
    await waitFor(async () => expect(await db.transactions.get('tx-padaria')).toBeUndefined());
    expect(await balanceOf('acc-bank')).toBe(100_000);
  });

  it('pays a card statement with a transfer and can undo it', async () => {
    renderView();
    fireEvent.click(await screen.findByText(/Nova Transação/i));
    fireEvent.click(await screen.findByTestId('tx-type-transfer'));

    fireEvent.change(screen.getByTestId('tx-account-select'), { target: { value: 'acc-bank' } });
    fireEvent.change(screen.getByTestId('tx-to-account-select'), { target: { value: 'acc-card' } });
    fireEvent.change(screen.getByLabelText(/Valor/i), { target: { value: '300,00' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar Transação/i }));

    await waitFor(async () => expect(await balanceOf('acc-card')).toBe(0));
    expect(await balanceOf('acc-bank')).toBe(69_000);
    const legs = (await db.transactions.toArray()).filter((tx) => tx.type === 'transfer');
    expect(legs).toHaveLength(2);

    // Open one leg from the ledger and delete the whole transfer.
    fireEvent.click(await screen.findByTestId(`ledger-open-${legs[0].id}`));
    fireEvent.click(await screen.findByTestId('transfer-delete'));
    fireEvent.click(screen.getByTestId('transfer-delete'));

    await waitFor(async () => expect(await balanceOf('acc-card')).toBe(-30_000));
    expect(await balanceOf('acc-bank')).toBe(99_000);
    expect((await db.transactions.toArray()).filter((tx) => tx.type === 'transfer')).toHaveLength(0);
  });

  it('refuses a transfer to the same account', async () => {
    renderView();
    fireEvent.click(await screen.findByText(/Nova Transação/i));
    fireEvent.click(await screen.findByTestId('tx-type-transfer'));
    fireEvent.change(screen.getByTestId('tx-account-select'), { target: { value: 'acc-bank' } });
    fireEvent.change(screen.getByTestId('tx-to-account-select'), { target: { value: 'acc-bank' } });
    fireEvent.change(screen.getByLabelText(/Valor/i), { target: { value: '10,00' } });
    fireEvent.click(screen.getByRole('button', { name: /Salvar Transação/i }));

    expect(await screen.findByTestId('tx-error')).toHaveTextContent(/duas contas diferentes/i);
    expect(await balanceOf('acc-bank')).toBe(99_000);
  });

  it('loads a statement file picked from the device, keeping Latin-1 accents', async () => {
    renderView();
    fireEvent.click(await screen.findByText(/Importar Extrato/i));

    const csv = 'Data;Descrição;Valor\n20/12/2026;Padaria São João;-12,50\n';
    const latin1 = Uint8Array.from(csv, (ch) => ch.charCodeAt(0));
    const file = new File([latin1], 'extrato.csv', { type: 'text/csv' });
    fireEvent.change(screen.getByTestId('import-file-input'), { target: { files: [file] } });

    expect(await screen.findByTestId('import-file-name')).toHaveTextContent('extrato.csv');
    const box = screen.getByPlaceholderText(/Cole aqui o texto/i) as HTMLTextAreaElement;
    expect(box.value).toContain('Padaria São João');

    fireEvent.click(screen.getByText(/Processar Prévia/i));
    expect(await screen.findByText(/Confirmar e Salvar 1 Transações/i)).toBeInTheDocument();
  });
});

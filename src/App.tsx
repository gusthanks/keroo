import React, { useState, useEffect, useMemo } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from './db';
import { I18nProvider, useTranslation } from './i18n';
import type {
  KerooMood,
  SupportedCurrency,
  SupportedTheme,
} from './types';
import { evaluateKerooMood, type KerooMetrics } from './core/kerooMood';
import { defaultCurrencyFor } from './core/currency';
import { getLocalTodayISO, getLocalYearMonth } from './core/dates';
import {
  AppLayout,
  applyThemeClass,
  readStoredTheme,
  THEME_STORAGE_KEY,
  type ViewId,
} from './components/layout';
import { AppLockGate, useAppLock } from './components/lock';
import { SyncProvider } from './components/sync';
import { CommandPalette } from './components/command';
import { OnboardingWizard } from './components/onboarding/OnboardingWizard';
import {
  DashboardView,
  AccountsView,
  CreditCardsView,
  SubscriptionsView,
  PiggyBanksView,
  SplitView,
  SettingsView,
  ExpensesView,
} from './views';
import { ExpenseSheet } from './components/expense/ExpenseSheet';
import { monthEntries, sumEntries } from './core/spending';

const MainAppContent: React.FC = () => {
  const { t, language, setLanguage } = useTranslation();
  const { isEnabled: isLockEnabled, lockNow } = useAppLock();
  const today = getLocalTodayISO();
  const currentYearMonth = getLocalYearMonth();

  // Active view state
  const [activeView, setActiveView] = useState<ViewId>('dashboard');

  // Deep-link actions coming from the command palette
  const [settingsInitialAction, setSettingsInitialAction] = useState<'demo' | 'reset' | null>(null);
  const [piggyOpenCreate, setPiggyOpenCreate] = useState(false);

  // Command palette state
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  // Global Quick Add Transaction Modal state
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  // Live queries
  // NOTE: `useLiveQuery` yields `undefined` both while loading AND when the row
  // does not exist. On a clean slate there is no 'global' row yet, so we map a
  // missing row to `null` to tell "fresh database" apart from "still loading".
  // Without this the first launch stays on the loading screen forever.
  const settings = useLiveQuery(
    async () => (await db.user_settings.get('global')) ?? null,
    []
  );
  const mascot = useLiveQuery(() => db.keroo_state.get('current'));
  const accounts = useLiveQuery(() => db.accounts.toArray(), [], []);
  const allMonthTransactions = useLiveQuery(
    () => db.transactions.where('date').startsWith(currentYearMonth).toArray(),
    [currentYearMonth],
    []
  );
  const envelopes = useLiveQuery(
    () => db.monthly_envelopes.where('yearMonth').equals(currentYearMonth).toArray(),
    [currentYearMonth],
    []
  );
  const recurringBills = useLiveQuery(() => db.recurring_bills.toArray(), [], []);
  const plans = useLiveQuery(() => db.installment_plans.toArray(), [], []);

  // Theme synchronization with .dark class on <html>
  const [theme, setTheme] = useState<SupportedTheme>(readStoredTheme);

  useEffect(() => {
    if (settings?.theme) {
      setTheme(settings.theme);
    }
  }, [settings?.theme]);

  useEffect(() => {
    applyThemeClass(theme);
    localStorage.setItem(THEME_STORAGE_KEY, theme);
  }, [theme]);

  // Header/Sidebar call this straight from onClick, so the first argument may be a
  // PointerEvent. Only accept a real theme string; anything else toggles light/dark.
  const handleToggleTheme = async (nextTheme?: unknown) => {
    const target: SupportedTheme =
      nextTheme === 'light' || nextTheme === 'dark' || nextTheme === 'system'
        ? nextTheme
        : theme === 'dark'
          ? 'light'
          : 'dark';
    setTheme(target);
    if (settings) {
      await db.user_settings.update('global', {
        theme: target,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  const handleCurrencyChange = async (newCurr: SupportedCurrency) => {
    if (settings) {
      await db.user_settings.update('global', {
        currency: newCurr,
        updatedAt: new Date().toISOString(),
      });
    }
  };

  // Keyboard shortcut for Cmd+K (macOS) / Ctrl+K (Windows/Linux)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Synchronous Keroo Mood Evaluation
  const evaluatedMood: KerooMood = useMemo(() => {
    let overdue = 0;
    let dueSoon = 0;
    let committedNext30 = 0;

    for (const b of recurringBills) {
      if (!b.isActive) continue;
      if (b.nextDueDate < today) {
        overdue += 1;
        committedNext30 += b.amountCents;
      } else if (b.nextDueDate === today) {
        dueSoon += 1;
        committedNext30 += b.amountCents;
      } else {
        const diffDays = Math.ceil(
          (new Date(b.nextDueDate).getTime() - new Date(today).getTime()) /
            (1000 * 3600 * 24)
        );
        if (diffDays <= 3) dueSoon += 1;
        if (diffDays <= 30) committedNext30 += b.amountCents;
      }
    }

    let income = 0;
    for (const tx of allMonthTransactions) {
      if (tx.type === 'income') income += tx.amountCents;
    }
    const expenses = sumEntries(monthEntries(allMonthTransactions, plans, currentYearMonth));

    let budget = 0;
    let overspent = 0;
    for (const env of envelopes) {
      budget += env.assignedCents;
      if (env.availableCents < 0) overspent += 1;
    }

    let liquid = 0;
    let checking = 0;
    for (const acc of accounts) {
      if (acc.isArchived) continue;
      if (acc.type === 'checking' || acc.type === 'cash')
        liquid += acc.currentBalanceCents;
      if (acc.type === 'checking') checking += acc.currentBalanceCents;
    }

    const metrics: KerooMetrics = {
      lastInteractionDays: 0,
      overdueBillsCount: overdue,
      dueSoonBillsCount: dueSoon,
      upcomingBills3DaysCount: dueSoon,
      overspentEnvelopesCount: overspent,
      monthExpensesCents: expenses,
      monthBudgetCents: budget,
      monthIncomeCents: income,
      liquidCashCents: liquid,
      checkingBalanceCents: checking,
      committedBillsNext30DaysCents: committedNext30,
    };

    return evaluateKerooMood(metrics).mood;
  }, [recurringBills, today, allMonthTransactions, plans, currentYearMonth, envelopes, accounts]);

  // Initial loading state while Dexie initializes
  if (settings === undefined) {
    return (
      <div className="min-h-screen bg-surface-canvas flex items-center justify-center p-6 text-text-secondary">
        <p className="animate-pulse">{t('common.loading')}</p>
      </div>
    );
  }

  // Onboarding wizard if database is fresh / not completed
  if (!settings || !settings.onboardingCompleted) {
    return <OnboardingWizard onComplete={() => window.location.reload()} />;
  }

  const curr = settings.currency || defaultCurrencyFor(language);
  const petNick = mascot?.nickname || settings.petNickname || 'Keroo';
  const roamingEnabled = settings.roamingPetEnabled ?? true;

  // View titles & subtitles
  const VIEW_TITLES: Record<ViewId, { title: string; subtitle?: string }> = {
    dashboard: {
      title: t('nav.dashboard'),
      subtitle: t('app.tagline'),
    },
    expenses: {
      title: t('nav.expenses'),
    },
    accounts: {
      title: t('nav.accounts'),
      subtitle: t('app.subtitles.accounts'),
    },
    credit_cards: {
      title: t('nav.credit_cards'),
      subtitle: t('app.subtitles.credit_cards'),
    },
    subscriptions: {
      title: t('nav.subscriptions'),
      subtitle: t('app.subtitles.subscriptions'),
    },
    piggy_banks: {
      title: t('nav.piggy_banks'),
      subtitle: t('app.subtitles.piggy_banks'),
    },
    split: {
      title: t('nav.split'),
      subtitle: t('app.subtitles.split'),
    },
    settings: {
      title: t('nav.settings'),
      subtitle: t('app.subtitles.settings'),
    },
  };

  const currentViewCfg = VIEW_TITLES[activeView] || VIEW_TITLES.dashboard;

  return (
    <>
      <AppLayout
        activeView={activeView}
        onNavigate={(v) => setActiveView(v)}
        title={currentViewCfg.title}
        subtitle={currentViewCfg.subtitle}
        mood={evaluatedMood}
        currency={curr}
        petNickname={petNick}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
        onLock={isLockEnabled ? lockNow : undefined}
        onQuickAdd={() => setIsQuickAddOpen(true)}
        roamingPetEnabled={roamingEnabled}
      >
        {activeView === 'dashboard' && (
          <DashboardView
            onNavigate={(v) => setActiveView(v)}
            onQuickAdd={() => setIsQuickAddOpen(true)}
            currency={curr}
          />
        )}
        {activeView === 'expenses' && <ExpensesView currency={curr} />}
        {activeView === 'accounts' && <AccountsView currency={curr} />}
        {activeView === 'credit_cards' && <CreditCardsView currency={curr} />}
        {activeView === 'subscriptions' && <SubscriptionsView currency={curr} />}
        {activeView === 'piggy_banks' && (
          <PiggyBanksView
            currency={curr}
            initialOpenCreate={piggyOpenCreate}
            onInitialOpenCreateHandled={() => setPiggyOpenCreate(false)}
          />
        )}
        {activeView === 'split' && <SplitView currency={curr} />}
        {activeView === 'settings' && (
          <SettingsView
            theme={theme}
            onToggleTheme={handleToggleTheme}
            currency={curr}
            onCurrencyChange={handleCurrencyChange}
            initialAction={settingsInitialAction}
            onInitialActionHandled={() => setSettingsInitialAction(null)}
          />
        )}
      </AppLayout>

      {/* Global Command Palette (Cmd+K / Ctrl+K) */}
      <CommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        onNavigate={(v) => setActiveView(v)}
        onQuickAddTransaction={() => setIsQuickAddOpen(true)}
        onNewPiggyBank={() => {
          setPiggyOpenCreate(true);
          setActiveView('piggy_banks');
        }}
        onLoadDemoData={() => {
          setSettingsInitialAction('demo');
          setActiveView('settings');
        }}
        onResetCleanSlate={() => {
          setSettingsInitialAction('reset');
          setActiveView('settings');
        }}
        onToggleTheme={handleToggleTheme}
        onToggleLanguage={() =>
          setLanguage(language === 'pt-BR' ? 'en-US' : 'pt-BR')
        }
        onToggleRoamingPet={async () => {
          if (settings) {
            await db.user_settings.update('global', {
              roamingPetEnabled: !roamingEnabled,
              updatedAt: new Date().toISOString(),
            });
          }
        }}
        currency={curr}
      />

      <ExpenseSheet isOpen={isQuickAddOpen} currency={curr} onClose={() => setIsQuickAddOpen(false)} />
    </>
  );
};

export const App: React.FC = () => {
  return (
    <I18nProvider>
      <AppLockGate>
        <SyncProvider>
          <MainAppContent />
        </SyncProvider>
      </AppLockGate>
    </I18nProvider>
  );
};

export default App;

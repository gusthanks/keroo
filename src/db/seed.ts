import { KerooDatabase } from './index';
import type {
  SupportedLocale,
  SupportedCurrency,
  SupportedTheme,
} from './schema';
import { getLocalTodayISO } from '../core/dates';

/** Settings that a reset / demo load must keep from the current user_settings row. */
export interface SeedPreserveOptions {
  theme?: SupportedTheme;
  roamingPetEnabled?: boolean;
}

export interface SeedCategoryGroup {
  group: string;
  groupEn: string;
  categories: string[];
  categoriesEn: string[];
}

export const CLEAN_SLATE_SEED_CATEGORIES: SeedCategoryGroup[] = [
  {
    group: 'Moradia & Contas Fixas',
    groupEn: 'Housing & Fixed Bills',
    categories: ['Aluguel / Condomínio', 'Energia Elétrica', 'Água & Saneamento', 'Internet Fibra', 'Gás'],
    categoriesEn: ['Rent / Mortgage', 'Electricity', 'Water & Sewer', 'Fiber Internet', 'Gas'],
  },
  {
    group: 'Alimentação & Mercado',
    groupEn: 'Food & Groceries',
    categories: ['Supermercado', 'Restaurantes & Cafés', 'Delivery (iFood / Takeout)', 'Padaria & Lanches'],
    categoriesEn: ['Groceries', 'Restaurants & Cafes', 'Delivery & Takeout', 'Bakery & Snacks'],
  },
  {
    group: 'Transporte & Mobilidade',
    groupEn: 'Transportation & Mobility',
    categories: ['Combustível', 'Transporte Público / Metrô', 'Uber / Táxi', 'Seguro & Manutenção Auto'],
    categoriesEn: ['Fuel / Gas', 'Public Transit / Metro', 'Rideshare / Taxi', 'Auto Insurance & Maintenance'],
  },
  {
    group: 'Estilo de Vida & Lazer',
    groupEn: 'Lifestyle & Leisure',
    categories: ['Assinaturas & Streaming', 'Compras & Vestuário', 'Viagens & Passeios', 'Cinema & Cultura'],
    categoriesEn: ['Subscriptions & Streaming', 'Shopping & Clothing', 'Travel & Trips', 'Cinema & Culture'],
  },
  {
    group: 'Saúde & Cuidados',
    groupEn: 'Health & Personal Care',
    categories: ['Farmácia & Medicamentos', 'Plano de Saúde', 'Academia & Esportes', 'Barbearia & Salão'],
    categoriesEn: ['Pharmacy & Medicine', 'Health Insurance', 'Gym & Fitness', 'Barber & Salon'],
  },
  {
    group: 'Metas & Investimentos',
    groupEn: 'Goals & Investments',
    categories: ['Reserva de Emergência', 'Aportes em Investimentos', 'Poupança Viagem'],
    categoriesEn: ['Emergency Fund', 'Investments', 'Travel Savings'],
  },
];

/**
 * Seeds a pristine clean-slate database with default category groups,
 * categories, initial user settings, and Keroo mascot state.
 */
export async function seedCleanSlate(
  db: KerooDatabase,
  lang: SupportedLocale = 'en-US',
  currency: SupportedCurrency = 'USD',
  petNickname: string = 'Keroo',
  preserve?: SeedPreserveOptions
): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    await writeCleanSlate(db, lang, currency, petNickname, preserve);
  });
}

/**
 * Clean-slate body. MUST be called inside an open `db.transaction('rw', db.tables, ...)`
 * so callers (seedCleanSlate / seedDemoData) stay atomic.
 */
export async function writeCleanSlate(
  db: KerooDatabase,
  lang: SupportedLocale,
  currency: SupportedCurrency,
  petNickname: string,
  preserve?: SeedPreserveOptions
): Promise<void> {
  const isEn = lang === 'en-US';
  const nowIso = new Date().toISOString();
  const today = getLocalTodayISO();
  const nickname = (petNickname && petNickname.trim()) || 'Keroo';

  // Clear all 14 tables to guarantee zero leftover state
  await Promise.all(db.tables.map((table) => table.clear()));

  // Seed Groups and Categories
  for (let gIdx = 0; gIdx < CLEAN_SLATE_SEED_CATEGORIES.length; gIdx++) {
    const gDef = CLEAN_SLATE_SEED_CATEGORIES[gIdx];
    const groupId = `grp_${gIdx + 1}`;
    const groupName = isEn ? gDef.groupEn : gDef.group;

    await db.category_groups.add({
      id: groupId,
      name: groupName,
      sortOrder: gIdx,
      isArchived: false,
    });

    const catList = isEn ? gDef.categoriesEn : gDef.categories;
    for (let cIdx = 0; cIdx < catList.length; cIdx++) {
      const catName = catList[cIdx];
      const categoryId = `cat_${gIdx + 1}_${cIdx + 1}`;

      await db.categories.add({
        id: categoryId,
        groupId,
        name: catName,
        sortOrder: cIdx,
        isArchived: false,
        rolloverMode: 'rollover_negative',
      });
    }
  }

  // Seed Singleton UserSettings
  await db.user_settings.put({
    id: 'global',
    language: lang,
    currency,
    theme: preserve?.theme ?? 'system',
    onboardingCompleted: true,
    petNickname: nickname,
    roamingPetEnabled: preserve?.roamingPetEnabled ?? true,
    rolloverModeDefault: 'rollover_negative',
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  // Seed Singleton KerooPetState
  await db.keroo_state.put({
    id: 'current',
    nickname,
    mood: 'thriving',
    lastMoodReason: isEn
      ? 'All set to start your financial journey!'
      : 'Tudo pronto para começar sua jornada financeira!',
    lastInteractionDate: today,
    lastEvaluatedTimestamp: Date.now(),
  });
}

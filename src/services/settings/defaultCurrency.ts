import { safeCurrency } from '@/utils/formatting';
import { createDefaultSchedule } from '@/data/defaultBudget';
import type { CostSchedule } from '@/types/costModel';

/**
 * Currency for NEW, EMPTY estimates, taken from the build configuration
 * (`VITE_DEFAULT_CURRENCY` in `.env.development` / `.env.production`).
 *
 * It only says what the amounts of a new estimate are in; amounts are never
 * converted. Without the variable (for example under vitest, mode `test`) or
 * with an invalid code the result is 'EUR', the upstream default.
 */
export function defaultCurrency(): string {
  const raw: unknown = import.meta.env.VITE_DEFAULT_CURRENCY;
  return typeof raw === 'string' ? safeCurrency(raw) : 'EUR';
}

/**
 * Schedule for a genuinely new, empty estimate: the neutral default schedule
 * in the build's default currency. Importers and opened files never use this;
 * they build on `createDefaultSchedule()`, which stays EUR, so a file whose
 * format has no currency field is never relabelled.
 */
export function createNewEstimateSchedule(): CostSchedule {
  return { ...createDefaultSchedule(), currency: defaultCurrency() };
}

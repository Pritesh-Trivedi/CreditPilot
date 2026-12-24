import type { AccountType, StrategyName } from '../types/api';

const inrWholeFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

const inrPreciseFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/**
 * Formats integer paise into Indian Rupee display (e.g. ₹1,80,000 or ₹1,80,000.50).
 */
export function formatINR(paise: number | null | undefined, showDecimalsIfWhole = false): string {
  if (paise === null || paise === undefined || Number.isNaN(paise)) {
    return 'Not reported';
  }
  const rupees = paise / 100;
  const hasFraction = paise % 100 !== 0;
  if (hasFraction || showDecimalsIfWhole) {
    return inrPreciseFormatter.format(rupees);
  }
  return inrWholeFormatter.format(rupees);
}

/**
 * Parses a user-entered rupee string (allowing commas, spaces, ₹) into integer paise.
 * Returns null if the string is empty or invalid.
 */
export function parseRupeesToPaise(raw: string): number | null {
  const cleaned = raw.replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const [whole, frac = ''] = cleaned.split('.');
  const paddedFrac = (frac + '00').slice(0, 2);
  const paise = Number(whole) * 100 + Number(paddedFrac);
  if (!Number.isSafeInteger(paise) || paise < 0) return null;
  return paise;
}

export function paiseToRupeesInput(paise: number | null | undefined): string {
  if (paise === null || paise === undefined) return '';
  if (paise % 100 === 0) return String(paise / 100);
  return (paise / 100).toFixed(2);
}

export function formatPercent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 'N/A';
  }
  return `${value.toFixed(digits)}%`;
}

export function formatDate(isoDate: string | null | undefined): string {
  if (!isoDate) return 'Not reported';
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function formatDateTime(isoDateTime: string | null | undefined): string {
  if (!isoDateTime) return 'Not recorded';
  const parsed = new Date(isoDateTime);
  if (Number.isNaN(parsed.getTime())) return isoDateTime;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  credit_card: 'Credit Card',
  credit_line: 'Credit Line',
  personal_loan: 'Personal Loan',
  home_loan: 'Home Loan',
  auto_loan: 'Auto Loan',
  education_loan: 'Education Loan',
  other_installment: 'Other Installment',
};

export function accountTypeLabel(type: AccountType): string {
  return ACCOUNT_TYPE_LABELS[type] ?? type;
}

const STRATEGY_LABELS: Record<StrategyName, string> = {
  obligations_first: 'Obligations First',
  debt_avalanche: 'Debt Avalanche',
  debt_snowball: 'Debt Snowball',
  utilization_optimizer: 'Utilization Optimizer',
};

export function strategyLabel(strategy: StrategyName): string {
  return STRATEGY_LABELS[strategy] ?? strategy;
}

export function humanizeKey(key: string): string {
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

const compactINR = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  notation: 'compact',
  maximumFractionDigits: 2,
});

export function formatCompactINR(paise: number): string {
  return compactINR.format(paise / 100);
}

const MINOR_UNITS: Record<string, number> = {
  THB: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  JPY: 0,
  KRW: 0,
  VND: 0,
  IDR: 0,
};

export function minorUnitsFor(currency: string): number {
  return MINOR_UNITS[currency.toUpperCase()] ?? 2;
}

export function toMinor(amount: number, currency: string): number {
  return Math.round(amount * 10 ** minorUnitsFor(currency));
}

export function fromMinor(minor: number, currency: string): number {
  return minor / 10 ** minorUnitsFor(currency);
}

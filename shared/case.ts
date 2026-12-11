export interface PoolEvidence {
  address: string;
  openUsd: string;
  highUsd: string;
  volumeUsd: number;
  sourceUrl: string;
}

export const bonkCase = {
  pair: 'BONK/SOL',
  network: 'Solana',
  startUtc: '2026-12-08T23:45:00Z',
  endUtc: '2026-12-09T00:00:00Z',
  durationMinutes: 15,
  poolCount: 3,
};

export interface RecordedCase {
  pair: string;
  network: string;
  startUtc: string;
  endUtc: string;
  durationMinutes: number;
  pools: PoolEvidence[];
}

export const recordedCasePath = '/api/cases/bonk';

export function peakMovePercent(open: string | number, high: string | number): number {
  return (Number(high) / Number(open) - 1) * 100;
}

function decimalRatio(value: string | number) {
  const [mantissa, exponent = '0'] = String(value).toLowerCase().split('e');
  const [whole, fraction = ''] = mantissa.split('.');
  const places = fraction.length - Number(exponent);
  const digits = BigInt(whole + fraction);

  return {
    numerator: digits * 10n ** BigInt(Math.max(0, -places)),
    denominator: 10n ** BigInt(Math.max(0, places)),
  };
}

export function reachesThreshold(open: string | number, high: string | number, thresholdPercent: number): boolean {
  const start = decimalRatio(open);
  const peak = decimalRatio(high);
  const threshold = decimalRatio(thresholdPercent);

  // Compare high * 100 >= open * (100 + threshold) in exact decimal arithmetic.
  const hundred = 100n * threshold.denominator;
  return peak.numerator * start.denominator * hundred
    >= start.numerator * peak.denominator * (hundred + threshold.numerator);
}

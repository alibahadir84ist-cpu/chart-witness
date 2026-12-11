import { reachesThreshold } from './case.ts';

export const liveCheckPath = '/api/check';
export const liveWindowSeconds = 15 * 60;

export interface LiveCheckInput {
  mint: string;
  startUtc: string;
  thresholdPercent: number;
}

export interface LiveCheckError {
  error: { code: string; message: string };
}

export type LiveProviderErrorCode =
  | 'provider_auth'
  | 'provider_rate_limit'
  | 'provider_unavailable'
  | 'provider_invalid_data';

export interface MarketPoolSource {
  address: string;
  name: string;
  exchange?: string;
  sourceUrl: string;
  dataUrl: string;
}

export type LivePoolEvidence = MarketPoolSource & (
  | {
      status: 'observed';
      openUsd: string;
      highUsd: string;
      volumeUsd: number;
      movePercent: number;
    }
  | {
      status: 'missing_interval' | 'no_trade_data';
    }
  | {
      status: 'provider_error';
      error: LiveProviderErrorCode;
    }
);

export type LiveCheckedPool =
  | (Extract<LivePoolEvidence, { status: 'observed' }> & { meetsThreshold: boolean })
  | Exclude<LivePoolEvidence, { status: 'observed' }>;

export interface LiveCheckResult {
  status: 'checked' | 'no_pools' | 'no_trade_data' | 'incomplete';
  network: 'solana';
  mint: string;
  startUtc: string;
  endUtc: string;
  thresholdPercent: number;
  checkedPools: number;
  usablePools: number;
  matchedPools: number | null;
  pools: LiveCheckedPool[];
}

export function compareLivePools(evidence: LivePoolEvidence[], thresholdPercent: number) {
  let usablePools = 0;
  let matches = 0;
  const pools: LiveCheckedPool[] = evidence.map((pool) => {
    if (pool.status !== 'observed') return pool;

    const meetsThreshold = reachesThreshold(pool.openUsd, pool.highUsd, thresholdPercent);
    usablePools++;
    if (meetsThreshold) matches++;
    return { ...pool, meetsThreshold };
  });

  return { pools, usablePools, matchedPools: usablePools > 0 ? matches : null };
}

import { peakMovePercent, reachesThreshold } from '../shared/case.ts';
import { liveWindowSeconds, type LivePoolEvidence, type LiveProviderErrorCode, type MarketPoolSource } from '../shared/live-check.ts';
import { isSolanaAddress } from './solana.ts';

const plans = {
  pro: { baseUrl: 'https://pro-api.coingecko.com/api/v3', header: 'x-cg-pro-api-key' },
  demo: { baseUrl: 'https://api.coingecko.com/api/v3', header: 'x-cg-demo-api-key' },
};

export type CoinGeckoPlan = keyof typeof plans;
export const windowSeconds = liveWindowSeconds;

export class CoinGeckoError extends Error {
  readonly code: LiveProviderErrorCode;

  constructor(code: LiveProviderErrorCode) {
    super(code);
    this.code = code;
  }
}

interface Pool {
  address: string;
  name: string;
  exchange?: string;
}

type PoolCandles = { source: MarketPoolSource } & (
  { rows: Map<number, unknown[]> } | { error: LiveProviderErrorCode }
);

interface PoolListResponse {
  data?: Array<{
    attributes?: { address?: unknown; name?: unknown };
    relationships?: { dex?: { data?: { id?: unknown; type?: unknown } | null } };
  }>;
  included?: Array<{ id?: unknown; type?: unknown; attributes?: { name?: unknown } }>;
}

interface CandleResponse {
  data?: { attributes?: { ohlcv_list?: unknown[] } };
}

function preserveCandlePrice(this: unknown, key: string, value: unknown, context?: { source: string }): unknown {
  if (Array.isArray(this) && (key === '1' || key === '2' || key === '4') && typeof value === 'number') {
    return context?.source;
  }
  return value;
}

async function fetchJson(
  url: URL,
  header: string,
  apiKey: string,
  fetchUpstream: typeof fetch,
  preserveCandlePrices = false,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchUpstream(url, {
      headers: { [header]: apiKey, Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new CoinGeckoError('provider_unavailable');
  }

  if (response.status === 401 || response.status === 403) throw new CoinGeckoError('provider_auth');
  if (response.status === 429) throw new CoinGeckoError('provider_rate_limit');
  if (!response.ok) throw new CoinGeckoError('provider_unavailable');

  try {
    if (preserveCandlePrices) return JSON.parse(await response.text(), preserveCandlePrice);
    return await response.json();
  } catch {
    throw new CoinGeckoError('provider_invalid_data');
  }
}

function parsePools(body: PoolListResponse | null, count: number): Pool[] {
  if (!Array.isArray(body?.data)) throw new CoinGeckoError('provider_invalid_data');

  const dexNames = new Map<string, string>();
  if (Array.isArray(body.included)) {
    for (const resource of body.included) {
      if (resource?.type !== 'dex' || typeof resource.id !== 'string') continue;
      const name = resource.attributes?.name;
      if (typeof name === 'string' && name.trim()) dexNames.set(resource.id, name);
    }
  }

  const pools = new Map<string, Pool>();
  for (const item of body.data) {
    const { address, name } = item?.attributes ?? {};
    if (!isSolanaAddress(address)) throw new CoinGeckoError('provider_invalid_data');

    if (!pools.has(address)) {
      const dex = item?.relationships?.dex?.data;
      const exchange = dex?.type === 'dex' && typeof dex.id === 'string' ? dexNames.get(dex.id) : undefined;
      pools.set(address, {
        address,
        name: typeof name === 'string' && name ? name : address,
        ...(exchange ? { exchange } : {}),
      });
    }
    if (pools.size === count) break;
  }

  return [...pools.values()];
}

function parseCandles(body: CandleResponse | null): Map<number, unknown[]> {
  const candles = body?.data?.attributes?.ohlcv_list;
  if (!Array.isArray(candles) || candles.some((row) => !Array.isArray(row) || !Number.isSafeInteger(row[0]))) {
    throw new CoinGeckoError('provider_invalid_data');
  }

  const rows = new Map<number, unknown[]>();
  for (const row of candles) {
    const candle = row as unknown[];
    const timestamp = candle[0] as number;
    if (!rows.has(timestamp)) rows.set(timestamp, candle);
  }
  return rows;
}

export function readCandle(
  candle: unknown[] | undefined, source: MarketPoolSource,
): Exclude<LivePoolEvidence, { status: 'provider_error' }> {
  if (!candle) return { ...source, status: 'missing_interval' };
  const [, open, high, , , volume] = candle;
  if (typeof volume !== 'number' || !Number.isFinite(volume) || volume < 0) throw new CoinGeckoError('provider_invalid_data');
  if (volume === 0) return { ...source, status: 'no_trade_data' };
  if (!isPositivePrice(open) || !isPositivePrice(high) || !reachesThreshold(open, high, 0)) {
    throw new CoinGeckoError('provider_invalid_data');
  }

  const movePercent = peakMovePercent(open, high);
  if (!Number.isFinite(movePercent)) throw new CoinGeckoError('provider_invalid_data');
  return { ...source, status: 'observed', openUsd: open, highUsd: high, volumeUsd: volume, movePercent };
}

export function isPositivePrice(value: unknown): value is string {
  return typeof value === 'string' && /^(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(value)
    && Number.isFinite(Number(value)) && Number(value) > 0;
}

export async function getPoolCandles(
  mint: string,
  end: number,
  intervals: number,
  count: number,
  apiKey: string,
  plan: CoinGeckoPlan,
  fetchUpstream: typeof fetch,
): Promise<PoolCandles[]> {
  const { baseUrl, header } = plans[plan];
  const solanaUrl = `${baseUrl}/onchain/networks/solana`;
  const poolListUrl = new URL(`${solanaUrl}/tokens/${mint}/pools?page=1&include=dex`);
  const body = await fetchJson(poolListUrl, header, apiKey, fetchUpstream) as PoolListResponse | null;
  const pools = parsePools(body, count);

  return Promise.all(pools.map(async (pool): Promise<PoolCandles> => {
    const candleUrl = new URL(`${solanaUrl}/pools/${pool.address}/ohlcv/minute`);
    candleUrl.search = new URLSearchParams({
      aggregate: '15',
      before_timestamp: String(end - 1),
      limit: String(intervals),
      currency: 'usd',
      token: mint,
      include_empty_intervals: 'true',
    }).toString();

    const source = {
      ...pool,
      sourceUrl: `https://www.geckoterminal.com/solana/pools/${pool.address}`,
      dataUrl: candleUrl.href,
    };

    try {
      const data = await fetchJson(candleUrl, header, apiKey, fetchUpstream, true) as CandleResponse | null;
      return { source, rows: parseCandles(data) };
    } catch (error) {
      const code = error instanceof CoinGeckoError ? error.code : 'provider_invalid_data';
      return { source, error: code };
    }
  }));
}

export async function getPoolEvidence(
  mint: string,
  timestamp: number,
  apiKey: string,
  plan: CoinGeckoPlan,
  fetchUpstream: typeof fetch,
): Promise<LivePoolEvidence[]> {
  const pools = await getPoolCandles(mint, timestamp + windowSeconds, 1, 3, apiKey, plan, fetchUpstream);
  return pools.map((pool) => {
    if ('error' in pool) return { ...pool.source, status: 'provider_error', error: pool.error };
    try {
      return readCandle(pool.rows.get(timestamp), pool.source);
    } catch {
      return { ...pool.source, status: 'provider_error', error: 'provider_invalid_data' };
    }
  });
}

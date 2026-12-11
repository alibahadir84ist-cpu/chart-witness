import { compareLivePools, liveWindowSeconds, type LiveCheckResult, type LivePoolEvidence } from '../shared/live-check.ts';
import { getPoolEvidence } from './coingecko.ts';
import { cachedEvidence, coinGeckoConfig, problem, providerProblem, type CoinGeckoEnv, type MarketCache } from './market-request.ts';
import { isSolanaAddress } from './solana.ts';

interface CheckBody {
  mint?: unknown;
  startUtc?: unknown;
  thresholdPercent?: unknown;
}

const isIncomplete = (pools: LivePoolEvidence[]) =>
  pools.some((pool) => pool.status === 'provider_error' || pool.status === 'missing_interval');

function completedWindowStart(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::00(?:\.000)?)?Z$/.test(value)) return null;

  const startMs = Date.parse(value);
  const start = startMs / 1000;
  if (!Number.isFinite(start) || start % liveWindowSeconds !== 0 || startMs + liveWindowSeconds * 1000 > Date.now()) return null;
  if (new Date(startMs).toISOString().slice(0, 16) !== value.slice(0, 16)) return null;
  return start;
}

export async function handleLiveCheck(
  request: Request,
  env: CoinGeckoEnv,
  cache?: MarketCache,
  fetchUpstream: typeof fetch = (input, init) => globalThis.fetch(input, init),
): Promise<Response> {
  if (request.method !== 'POST') return problem(405, 'method_not_allowed', 'Use POST to submit a price check.', { Allow: 'POST' });
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return problem(415, 'invalid_content_type', 'Send an application/json request body.');
  }

  let body: CheckBody | null;
  try {
    body = await request.json() as CheckBody | null;
  } catch {
    return problem(400, 'invalid_json', 'Send a valid JSON request body.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return problem(400, 'invalid_json', 'Send a JSON object.');
  }

  const { mint, startUtc, thresholdPercent } = body;
  if (!isSolanaAddress(mint)) return problem(400, 'invalid_mint', 'Enter a valid Solana token address.');
  const start = completedWindowStart(startUtc);
  if (start === null) return problem(400, 'invalid_interval', 'Enter the UTC start of a completed 15-minute interval.');
  if (typeof thresholdPercent !== 'number' || !Number.isFinite(thresholdPercent) || thresholdPercent <= 0) {
    return problem(400, 'invalid_threshold', 'Enter a percentage greater than zero.');
  }

  const provider = coinGeckoConfig(env);
  if (!provider) return problem(503, 'provider_not_configured', 'Live price checks are temporarily unavailable.');

  const { apiKey, plan } = provider;
  const cacheKey = new Request(new URL(`/api/.internal/coingecko/v1/${plan}/${mint}/${start}`, request.url));
  let evidence: LivePoolEvidence[];
  try {
    evidence = await cachedEvidence(cache, cacheKey, () => getPoolEvidence(mint, start, apiKey, plan, fetchUpstream), isIncomplete);
  } catch (error) {
    return providerProblem(error);
  }

  const { pools, usablePools, matchedPools } = compareLivePools(evidence, thresholdPercent);
  const status = isIncomplete(evidence) ? 'incomplete'
    : pools.length === 0 ? 'no_pools'
    : usablePools === 0 ? 'no_trade_data' : 'checked';

  const result: LiveCheckResult = {
    status,
    network: 'solana',
    mint,
    startUtc: new Date(start * 1000).toISOString(),
    endUtc: new Date((start + liveWindowSeconds) * 1000).toISOString(),
    thresholdPercent,
    checkedPools: pools.length,
    usablePools,
    matchedPools,
    pools,
  };
  return Response.json(result);
}

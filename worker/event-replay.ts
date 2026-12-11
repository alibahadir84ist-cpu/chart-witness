import { reachesThreshold } from '../shared/case.ts';
import { eventMoment, replaySchedule, utc, type ReplayCandle, type ReplayPool, type ReplayResult, type ReplaySchedule } from '../shared/event-replay.ts';
import { getPoolCandles, isPositivePrice, readCandle } from './coingecko.ts';
import { cachedEvidence, coinGeckoConfig, problem, providerProblem, type CoinGeckoEnv, type MarketCache } from './market-request.ts';
import { isSolanaAddress } from './solana.ts';

function parseEventTime(value: unknown): number | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.000)?)?Z$/.test(value)) return null;
  const seconds = Date.parse(value) / 1000;
  if (!Number.isSafeInteger(seconds) || seconds < 3600) return null;
  return utc(seconds).startsWith(value.slice(0, -1)) ? seconds : null;
}

async function fetchReplayPools(
  mint: string, end: number, intervals: ReplaySchedule['intervals'], poolCount: number,
  provider: NonNullable<ReturnType<typeof coinGeckoConfig>>, fetchUpstream: typeof fetch,
): Promise<ReplayPool[]> {
  const pools = await getPoolCandles(mint, end, intervals.length, poolCount, provider.apiKey, provider.plan, fetchUpstream);
  return pools.map((pool) => ({
    ...pool.source,
    candles: intervals.map(({ start }): ReplayCandle => {
      if ('error' in pool) return { status: 'provider_error', error: pool.error };
      const row = pool.rows.get(start);
      try {
        const candle = readCandle(row, pool.source);
        if (candle.status !== 'observed') return { status: candle.status };
        const closeUsd = row?.[4];
        if (isPositivePrice(closeUsd) && reachesThreshold(closeUsd, candle.highUsd, 0)) {
          const { openUsd, highUsd, volumeUsd } = candle;
          return { status: 'observed', openUsd, highUsd, closeUsd, volumeUsd };
        }
      } catch {
        // A malformed candle affects only its own interval.
      }
      return { status: 'provider_error', error: 'provider_invalid_data' };
    }),
  }));
}

export async function handleEventReplay(
  request: Request, env: CoinGeckoEnv, cache?: MarketCache,
  fetchUpstream: typeof fetch = (input, init) => globalThis.fetch(input, init),
): Promise<Response> {
  if (request.method !== 'POST') return problem(405, 'method_not_allowed', 'Use POST to submit an event replay.', { Allow: 'POST' });
  if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return problem(415, 'invalid_content_type', 'Send an application/json request body.');
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return problem(400, 'invalid_json', 'Send a valid JSON request body.');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return problem(400, 'invalid_json', 'Send a JSON object.');
  const { mint, eventUtc, poolCount = 3 } = body as Record<string, unknown>;
  if (!isSolanaAddress(mint)) return problem(400, 'invalid_mint', 'Enter a valid Solana token address.');
  const event = parseEventTime(eventUtc);
  if (event === null) return problem(400, 'invalid_event_time', 'Enter a valid event time in UTC.');
  if (poolCount !== 3 && poolCount !== 5) return problem(400, 'invalid_pool_count', 'Choose 3 or 5 pools.');
  const schedule = replaySchedule(event);
  const end = Date.parse(schedule.after.endUtc) / 1000;
  if (end * 1000 > Date.now()) {
    return problem(409, 'after_period_pending', `The after period is still pending. This replay is available at ${eventMoment(schedule.after.endUtc)}.`);
  }
  const provider = coinGeckoConfig(env);
  if (!provider) return problem(503, 'provider_not_configured', 'Event Replay is temporarily unavailable.');

  const start = schedule.intervals[0].start;
  const cacheKey = new Request(new URL(`/api/.internal/coingecko/replay/v1/${provider.plan}/${mint}/${poolCount}/${start}/${end}`, request.url));
  let pools: ReplayPool[];
  try {
    pools = await cachedEvidence(cache, cacheKey,
      () => fetchReplayPools(mint, end, schedule.intervals, poolCount, provider, fetchUpstream),
      (data) => data.some((pool) => pool.candles.some(({ status }) => status === 'provider_error' || status === 'missing_interval')));
  } catch (error) {
    return providerProblem(error);
  }
  const result: ReplayResult = { mint, eventUtc: utc(event), poolCount, ...schedule, pools };
  return Response.json(result);
}

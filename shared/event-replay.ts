import { peakMovePercent } from './case.ts';
import { formatUtcMoment, poolLabel } from './finding.ts';
import { liveWindowSeconds, type LiveProviderErrorCode, type MarketPoolSource } from './live-check.ts';

export const replayPath = '/event-replay';
export const replayApiPath = '/api/event-replay';
export const periodIntervals = 4;
const hour = periodIntervals * liveWindowSeconds;

type IntervalKind = 'before' | 'event' | 'after';
type Period = { startUtc: string; endUtc: string };
type ReplayInterval = { start: number; kind: IntervalKind };

export interface ReplaySchedule {
  before: Period;
  after: Period;
  intervals: ReplayInterval[];
}

export type ReplayCandle =
  | { status: 'observed'; openUsd: string; highUsd: string; closeUsd: string; volumeUsd: number }
  | { status: 'missing_interval' | 'no_trade_data' }
  | { status: 'provider_error'; error: LiveProviderErrorCode };

export type ReplayPool = MarketPoolSource & { candles: ReplayCandle[] };

export interface ReplayInput {
  mint: string;
  eventUtc: string;
  poolCount: 3 | 5;
}

export interface ReplayResult extends ReplayInput, ReplaySchedule {
  pools: ReplayPool[];
}

export interface EventReference {
  title: string;
  url: string;
}

export const utc = (seconds: number) => new Date(seconds * 1000).toISOString();

export function replaySchedule(event: number): ReplaySchedule {
  const beforeEnd = Math.floor(event / liveWindowSeconds) * liveWindowSeconds;
  const afterStart = Math.ceil(event / liveWindowSeconds) * liveWindowSeconds;
  const beforeStart = beforeEnd - hour;
  const afterEnd = afterStart + hour;
  const intervals: ReplayInterval[] = [];
  for (let start = beforeStart; start < afterEnd; start += liveWindowSeconds) {
    intervals.push({ start, kind: start < beforeEnd ? 'before' : start < afterStart ? 'event' : 'after' });
  }
  return {
    before: { startUtc: utc(beforeStart), endUtc: utc(beforeEnd) },
    after: { startUtc: utc(afterStart), endUtc: utc(afterEnd) },
    intervals,
  };
}

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const percent = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero',
});
export const replayVolume = (value: number) => money.format(value);
export const replayPercent = (value: number) => `${percent.format(value)}%`;
export const replayPoolLabel = (pool: ReplayPool, index: number) => poolLabel(pool.address, index, pool.exchange);

export function eventMoment(timestamp: string): string {
  const seconds = timestamp.slice(17, 19);
  return `${formatUtcMoment(timestamp)}${seconds && seconds !== '00' ? `:${seconds}` : ''} UTC`;
}

type TradeCandle = Extract<ReplayCandle, { status: 'observed' }>;
const isTrade = (candle: ReplayCandle): candle is TradeCandle => candle.status === 'observed';

export function defaultReplayPool(result: ReplayResult): number {
  let best = 0;
  let bestHasBoth = false;
  let bestVolume = -1;
  for (const [index, pool] of result.pools.entries()) {
    const before = result.intervals.some(({ kind }, i) => kind === 'before' && isTrade(pool.candles[i]));
    const after = result.intervals.some(({ kind }, i) => kind === 'after' && isTrade(pool.candles[i]));
    const hasBoth = before && after;
    const volume = pool.candles.filter(isTrade).reduce((sum, candle) => sum + candle.volumeUsd, 0);
    if ((hasBoth && !bestHasBoth) || (hasBoth === bestHasBoth && volume > bestVolume)) {
      best = index;
      bestHasBoth = hasBoth;
      bestVolume = volume;
    }
  }
  return best;
}

export function replayPeriod(result: ReplayResult, pool: ReplayPool, kind: 'before' | 'after') {
  const candles = pool.candles.filter((_, index) => result.intervals[index].kind === kind);
  const traded = candles.filter(isTrade);
  const empty = candles.filter(({ status }) => status === 'no_trade_data').length;
  const missing = candles.filter(({ status }) => status === 'missing_interval').length;
  const failed = candles.filter(({ status }) => status === 'provider_error').length;
  const volume = traded.reduce((sum, candle) => sum + candle.volumeUsd, 0);
  const complete = traded.length === periodIntervals;
  const changeTo = (price: string | number) => {
    if (!complete) return null;
    const change = peakMovePercent(traded[0].openUsd, price);
    return Number.isFinite(change) ? change : null;
  };
  return {
    coverage: `${traded.length}/${periodIntervals} intervals with trades${empty ? ` · ${empty} without trades` : ''}${missing ? ` · ${missing} missing` : ''}${failed ? ` · ${failed} provider errors` : ''}`,
    closeMove: changeTo(traded[traded.length - 1]?.closeUsd),
    peakMove: changeTo(Math.max(...traded.map(({ highUsd }) => Number(highUsd)))),
    volume: missing || failed || !Number.isFinite(volume) ? null : volume,
  };
}

export type ReplayPeriodMetrics = ReturnType<typeof replayPeriod>;

export function replayInterpretation(before: ReplayPeriodMetrics, after: ReplayPeriodMetrics): string[] {
  const sentences: string[] = [];
  if (before.closeMove !== null && after.closeMove !== null) {
    sentences.push(`In this pool, the closing move was ${replayPercent(before.closeMove)} before the event and ${replayPercent(after.closeMove)} after it.`);
  }
  if (before.volume !== null && after.volume !== null) {
    if (before.volume === after.volume) sentences.push('USD trading volume was the same in both periods.');
    else sentences.push(`USD trading volume was higher ${before.volume > after.volume ? 'before' : 'after'} the event.`);
  }
  return sentences;
}

export function replayFindingText(
  result: ReplayResult, poolIndex: number, reference: EventReference,
  before: ReplayPeriodMetrics, after: ReplayPeriodMetrics,
): string {
  const pool = result.pools[poolIndex];
  const lines = [
    'Chart Witness · Event Replay', `${reference.title} · ${eventMoment(result.eventUtc)}`,
    `Solana mint ${result.mint}`,
    `Pool: ${replayPoolLabel(pool, poolIndex)} (${pool.address}) · ${result.pools.length} of ${result.poolCount} requested pools checked`,
  ];
  if (reference.url) lines.push(`User-provided event reference: ${reference.url}`);
  for (const [kind, metrics] of [['before', before], ['after', after]] as const) {
    const { startUtc, endUtc } = result[kind];
    const move = (value: number | null) => value === null ? 'unavailable' : replayPercent(value);
    lines.push('', `${kind === 'before' ? 'Before' : 'After'}: ${formatUtcMoment(startUtc)} – ${eventMoment(endUtc)}`,
      `Open to close: ${move(metrics.closeMove)} · Open to peak: ${move(metrics.peakMove)} · Trading volume: ${metrics.volume === null ? 'unavailable' : replayVolume(metrics.volume)}`,
      metrics.coverage);
  }
  const eventInterval = result.intervals.find(({ kind }) => kind === 'event');
  if (eventInterval) {
    lines.push(`Event interval excluded: ${formatUtcMoment(utc(eventInterval.start))} – ${eventMoment(utc(eventInterval.start + liveWindowSeconds))}`);
  }
  lines.push('', ...replayInterpretation(before, after),
    'The comparison shows market activity around the supplied timestamp.',
    `GeckoTerminal pool page: ${pool.sourceUrl}`, `CoinGecko raw request (API access required): ${pool.dataUrl}`);
  return lines.join('\n');
}

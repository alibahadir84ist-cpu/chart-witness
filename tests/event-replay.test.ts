import assert from 'node:assert/strict';
import test from 'node:test';
import {
  defaultReplayPool, eventMoment, replayApiPath, replayFindingText, replayInterpretation, replayPeriod,
  replaySchedule, utc, type ReplayResult,
} from '../shared/event-replay.ts';
import { liveWindowSeconds } from '../shared/live-check.ts';
import { handleEventReplay } from '../worker/event-replay.ts';
import worker from '../worker/index.ts';

const mint = 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN';
const addresses = [
  '5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9',
  'AtcGozT6i1GR3wJAjVwRwmt7qbHqZrBUqKs2DcMAKoVe',
  '3ne4mWqdYuNiYrYZC9TrA3FcfuFdErghH97vNPbjicr1',
];
const env = { COINGECKO_API_KEY: 'fixture-key' };
const eventUtc = '2025-12-09T20:07:00Z';
const schedule = replaySchedule(Date.parse(eventUtc) / 1000);
const request = (time = eventUtc, poolCount = 3) => new Request(`https://chart-witness.test${replayApiPath}`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ mint, eventUtc: time, poolCount }),
});
const poolList = (items: string[]) => Response.json({ data: items.map((address) => ({ attributes: { address } })) });
const candles = (rows: number[][]) => Response.json({ data: { attributes: { ohlcv_list: rows } } });
const row = (start: number, volume = 10, high = 102, close = 101) => [start, 100, high, 98, close, volume];

test('a quarter-hour event splits eight unique candles exactly at the event', () => {
  const event = Date.parse('2025-12-09T20:00:00Z') / 1000;
  const { before, after, intervals } = replaySchedule(event);
  assert.equal(before.startUtc, '2025-12-09T19:00:00.000Z');
  assert.equal(before.endUtc, after.startUtc);
  assert.equal(after.endUtc, '2025-12-09T21:00:00.000Z');
  assert.deepEqual(intervals.map(({ kind }) => kind), ['before', 'before', 'before', 'before', 'after', 'after', 'after', 'after']);
  assert.equal(new Set(intervals.map(({ start }) => start)).size, 8);
  assert.equal(intervals[3].start + liveWindowSeconds, event);
  assert.equal(intervals[4].start, event);
});

test('fetches one exact series per distinct pool and excludes the 20:00–20:15 event interval', async () => {
  const calls: URL[] = [];
  const fetchUpstream: typeof fetch = async (input, options) => {
    const url = new URL(String(input));
    calls.push(url);
    assert.equal(new Headers(options?.headers).get('x-cg-pro-api-key'), env.COINGECKO_API_KEY);
    if (url.pathname.endsWith('/pools')) return poolList([addresses[0], ...addresses, addresses[2]]);
    return candles(schedule.intervals.map(({ start, kind }, index) => {
      if (kind === 'event') return row(start, 5000);
      if (kind === 'after') return row(start, 30, 108, 103);
      return row(start, 10, index === 1 ? 110 : 102, 101);
    }).reverse());
  };
  const response = await handleEventReplay(request(eventUtc, 5), env, undefined, fetchUpstream);
  assert.equal(response.status, 200);
  const result = await response.json() as ReplayResult;
  assert.equal(result.poolCount, 5);
  assert.deepEqual(result.pools.map(({ address }) => address), addresses);
  assert.equal(calls.length, 4);
  for (const call of calls.slice(1)) {
    assert.equal(call.searchParams.get('before_timestamp'), String(Date.parse('2025-12-09T21:15:00Z') / 1000 - 1));
    assert.equal(call.searchParams.get('limit'), '9');
    assert.equal(call.searchParams.get('aggregate'), '15');
    assert.equal(call.searchParams.get('currency'), 'usd');
    assert.equal(call.searchParams.get('token'), mint);
  }
  assert.equal(result.before.endUtc, '2025-12-09T20:00:00.000Z');
  assert.equal(result.after.startUtc, '2025-12-09T20:15:00.000Z');
  assert.equal(result.after.endUtc, '2025-12-09T21:15:00.000Z');
  assert.equal(result.intervals[4].kind, 'event');
  assert.equal(utc(result.intervals[4].start), result.before.endUtc);
  assert.equal(result.pools[0].candles[4].status, 'observed');

  const before = replayPeriod(result, result.pools[0], 'before');
  const after = replayPeriod(result, result.pools[0], 'after');
  assert.ok(Math.abs(before.closeMove! - 1) < 1e-10);
  assert.ok(Math.abs(before.peakMove! - 10) < 1e-10);
  assert.equal(before.volume, 40);
  assert.equal(after.volume, 120);
  const copied = replayFindingText(result, 0, { title: 'Example timestamp', url: '' }, before, after);
  assert.match(copied, /Open to close: \+1\.00% · Open to peak: \+10\.00%/);
  assert.match(copied, /3 of 5 requested pools checked/);
  assert.match(copied, /Event interval excluded: .*20:00.*20:15/);
  assert.match(copied, /4\/4 intervals with trades/);
  assert.ok(copied.includes(result.pools[0].sourceUrl) && copied.includes(result.pools[0].dataUrl));
  assert.equal(replayInterpretation(before, after)[1], 'USD trading volume was higher after the event.');
});

test('separates missing, zero-volume and provider failures and leaves incomplete comparisons blank', async () => {
  const fetchUpstream: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/pools')) return poolList(addresses);
    if (url.pathname.includes(addresses[2])) return new Response('Unavailable', { status: 500 });
    const missingBefore = url.pathname.includes(addresses[0]);
    return candles(schedule.intervals
      .filter((_, index) => !(missingBefore && index === 0))
      .map(({ start, kind }) => row(start, kind === 'before' ? 0 : 10)));
  };
  const result = await (await handleEventReplay(request(), env, undefined, fetchUpstream)).json() as ReplayResult;
  const [partial, zero, failed] = result.pools;
  assert.equal(partial.candles[0].status, 'missing_interval');
  assert.equal(partial.candles[1].status, 'no_trade_data');
  assert.equal(failed.candles[0].status, 'provider_error');
  const partialBefore = replayPeriod(result, partial, 'before');
  assert.equal(partialBefore.volume, null);
  assert.match(partialBefore.coverage, /3 without trades · 1 missing/);
  assert.deepEqual(replayInterpretation(partialBefore, replayPeriod(result, partial, 'after')), []);
  const zeroBefore = replayPeriod(result, zero, 'before');
  assert.equal(zeroBefore.volume, 0);
  assert.equal(zeroBefore.closeMove, null);
  assert.deepEqual(replayInterpretation(zeroBefore, replayPeriod(result, zero, 'after')), [
    'USD trading volume was higher after the event.',
  ]);
});

test('selects the highest-volume market with trades on both sides ahead of a one-sided market', () => {
  const result: ReplayResult = {
    ...schedule, mint, eventUtc, poolCount: 3,
    pools: addresses.map((address, index) => ({
      address, name: address, sourceUrl: '', dataUrl: '',
      candles: schedule.intervals.map(({ kind }) => index === 0 && kind === 'before' ? { status: 'missing_interval' }
        : { status: 'observed', openUsd: '1', highUsd: '1', closeUsd: '1', volumeUsd: [1000, 10, 20][index] }),
    })),
  };
  assert.equal(defaultReplayPool(result), 2);
});

test('reports the after-period availability time before making a provider call', async () => {
  const event = Math.floor(Date.now() / 1000) + 60 * 60;
  const response = await handleEventReplay(request(utc(event)), env, undefined, async () => {
    assert.fail('Pending requests must not reach CoinGecko');
  });
  assert.equal(response.status, 409);
  assert.match((await response.json()).error.message, /after period is still pending/);
  const body = await (await worker.fetch(new Request(`https://chart-witness.test${replayApiPath}`), env)).json();
  assert.equal(body.error.code, 'method_not_allowed');
  assert.ok((await (await handleEventReplay(request(utc(event)), env)).json()).error.message.includes(eventMoment(replaySchedule(event).after.endUtc)));
});

test('reuses evidence for timestamps in the same event interval without reusing the event time', async () => {
  const cached = new Map<string, Response>();
  const cache = {
    match: async (key: RequestInfo | URL) => cached.get((key as Request).url)?.clone(),
    put: async (key: RequestInfo | URL, value: Response) => { cached.set((key as Request).url, value.clone()); },
  };
  let calls = 0;
  const fetchUpstream: typeof fetch = async (input) => {
    calls++;
    return new URL(String(input)).pathname.endsWith('/pools')
      ? poolList([addresses[0]])
      : candles(schedule.intervals.map(({ start }) => row(start)));
  };
  await handleEventReplay(request(), env, cache, fetchUpstream);
  const response = await handleEventReplay(request('2025-12-09T20:08:00Z'), env, cache, fetchUpstream);
  assert.equal(calls, 2);
  assert.equal((await response.json()).eventUtc, '2025-12-09T20:08:00.000Z');
});

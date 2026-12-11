import assert from 'node:assert/strict';
import test from 'node:test';
import { handleLiveCheck } from '../worker/live-check.ts';
import worker from '../worker/index.ts';
import { peakMovePercent, reachesThreshold } from '../shared/case.ts';

const mint = 'So11111111111111111111111111111111111111112';
const poolA = '5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9';
const poolB = 'AtcGozT6i1GR3wJAjVwRwmt7qbHqZrBUqKs2DcMAKoVe';
const poolC = '3ne4mWqdYuNiYrYZC9TrA3FcfuFdErghH97vNPbjicr1';
const startUtc = '2026-12-08T23:45:00Z';
const env = { COINGECKO_API_KEY: 'fixture-key' };
const request = (body: unknown) => new Request('https://chart-witness.test/api/check', {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
});
type PoolResult = { address: string; status: string; openUsd?: string; highUsd?: string; meetsThreshold?: boolean };
type CheckResult = { status: string; checkedPools: number; usablePools: number; matchedPools: number | null; pools: PoolResult[]; error?: { code: string } };
const responseBody = async <T = CheckResult>(response: Response) => response.json() as Promise<T>;
const pools = (addresses = [poolA, poolB, poolC]) => ({
  data: addresses.map((address) => ({ attributes: { address, name: `${address} / SOL` } })),
});
const candles = (...rows: Array<[number, number, number, number, number, number]>) => ({
  data: { attributes: { ohlcv_list: rows } },
});
const candle = (open: number, high: number, epoch = Date.parse(startUtc) / 1000, volume = 12) =>
  [epoch, open, high, 0, 0, volume] as [number, number, number, number, number, number];

test('calculates peak move and threshold at rounded decimal boundary', () => {
  assert.ok(Math.abs(peakMovePercent('100', '101.5') - 1.5) < 1e-12);
  assert.equal(reachesThreshold('100', '101.5', 1.5), true);
  assert.equal(reachesThreshold('100', '101.499999', 1.5), false);
  assert.ok(Math.abs(peakMovePercent('0.000001', '0.000001015') - 1.5) < 1e-12);
});

test('live check counts BONK fixtures at 1.5% and 0.5% thresholds', async () => {
  const fetchUpstream: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/pools')) return Response.json(pools());
    const pathParts = url.pathname.split('/');
    const address = pathParts[pathParts.indexOf('pools') + 1];
    const open = 100;
    const high = address === poolA ? 101.5 : address === poolB ? 100.75 : 100.2;
    return Response.json(candles(candle(open, high)));
  };
  const payload = { mint, startUtc, thresholdPercent: 1.5 };
  const first = await responseBody(await handleLiveCheck(request(payload), env, undefined, fetchUpstream));
  assert.equal(first.status, 'checked');
  assert.equal(first.checkedPools, 3);
  assert.equal(first.usablePools, 3);
  assert.equal(first.matchedPools, 1);
  const second = await responseBody(await handleLiveCheck(request({ ...payload, thresholdPercent: 0.5 }), env, undefined, fetchUpstream));
  assert.equal(second.matchedPools, 2);
});

test('requests quote and target token direction and accepts only an exact interval', async () => {
  const seen: URL[] = [];
  const fetchUpstream: typeof fetch = async (input) => {
    const url = new URL(String(input)); seen.push(url);
    return url.pathname.endsWith('/pools')
      ? Response.json(pools([poolA]))
      : Response.json(candles(candle(10, 12, Date.parse(startUtc) / 1000 - 60)));
  };
  const body = await responseBody(await handleLiveCheck(request({ mint, startUtc, thresholdPercent: 1 }), env, undefined, fetchUpstream));
  assert.equal(seen[1].searchParams.get('token'), mint);
  assert.equal(seen[1].searchParams.get('currency'), 'usd');
  assert.equal(seen[1].searchParams.get('aggregate'), '15');
  assert.equal(seen[1].searchParams.get('before_timestamp'), String(Date.parse(startUtc) / 1000 + 899));
  assert.equal(body.status, 'incomplete');
  assert.equal(body.matchedPools, null);
  assert.equal(body.pools[0].status, 'missing_interval');
});

test('uses the target mint when quote-side candle data differs by token query', async () => {
  const seen: URL[] = [];
  const fetchUpstream: typeof fetch = async (input) => {
    const url = new URL(String(input)); seen.push(url);
    if (url.pathname.endsWith('/pools')) return Response.json(pools([poolA]));
    const timestamp = Date.parse(startUtc) / 1000;
    // The quote-side series would show a threshold crossing; target-token series would not.
    return Response.json(candles(candle(10, url.searchParams.get('token') === mint ? 10.1 : 12, timestamp)));
  };
  const result = await responseBody(await handleLiveCheck(request({ mint, startUtc, thresholdPercent: 10 }), env, undefined, fetchUpstream));
  assert.equal(seen[1].searchParams.get('token'), mint);
  assert.equal(result.pools[0].highUsd, '10.1');
  assert.equal(result.matchedPools, 0);
});

test('ranks only the first three distinct pools when provider results contain duplicates', async () => {
  const selected: string[] = [];
  const fetchUpstream: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/pools')) return Response.json(pools([poolA, poolA, poolB, poolB, poolC, mint]));
    const parts = url.pathname.split('/');
    selected.push(parts[parts.indexOf('pools') + 1]);
    return Response.json(candles(candle(10, 10.1)));
  };
  const result = await responseBody(await handleLiveCheck(request({ mint, startUtc, thresholdPercent: 1 }), env, undefined, fetchUpstream));
  assert.deepEqual(selected, [poolA, poolB, poolC]);
  assert.equal(result.checkedPools, 3);
});

test('compares the original provider price literal when parsing it as a number would reach the threshold', async () => {
  const fetchUpstream: typeof fetch = async (input) => {
    if (new URL(String(input)).pathname.endsWith('/pools')) return Response.json(pools([poolA]));
    const timestamp = Date.parse(startUtc) / 1000;
    return new Response(`{"data":{"attributes":{"ohlcv_list":[[${timestamp},1,1.09999999999999999,1,1,25]]}}}`);
  };
  const result = await responseBody(await handleLiveCheck(request({ mint, startUtc, thresholdPercent: 10 }), env, undefined, fetchUpstream));
  assert.equal(result.status, 'checked');
  assert.equal(result.pools[0].highUsd, '1.09999999999999999');
  assert.equal(result.matchedPools, 0);
});

test('reports zero volume as no trade data and distinguishes an empty pool list', async () => {
  const emptyPools: typeof fetch = async (input) => new URL(String(input)).pathname.endsWith('/pools')
    ? Response.json(pools([])) : Response.json(candles(candle(10, 12)));
  const noPools = await responseBody(await handleLiveCheck(request({ mint, startUtc, thresholdPercent: 1 }), env, undefined, emptyPools));
  assert.equal(noPools.status, 'no_pools');
  const zeroVolume: typeof fetch = async (input) => new URL(String(input)).pathname.endsWith('/pools')
    ? Response.json(pools([poolA])) : Response.json(candles(candle(10, 12, Date.parse(startUtc) / 1000, 0)));
  const noTrades = await responseBody(await handleLiveCheck(request({ mint, startUtc, thresholdPercent: 1 }), env, undefined, zeroVolume));
  assert.equal(noTrades.status, 'no_trade_data');
  assert.equal(noTrades.pools[0].status, 'no_trade_data');
});

test('rejects invalid input without making upstream calls', async () => {
  let calls = 0;
  const fetchUpstream: typeof fetch = async () => { calls++; return Response.json({}); };
  for (const body of [
    { mint: '', startUtc, thresholdPercent: 1 },
    { mint, startUtc: 'not-a-date', thresholdPercent: 1 },
    { mint, startUtc, thresholdPercent: 0 },
    { mint, startUtc, thresholdPercent: -1 },
  ]) {
    const response = await handleLiveCheck(request(body), env, undefined, fetchUpstream);
    assert.equal(response.status, 400);
  }
  assert.equal(calls, 0);
});

test('maps provider errors and counts only comparable pools in mixed evidence', async () => {
  const listFailure: typeof fetch = async () => new Response('upstream unavailable', { status: 503 });
  const failed = await handleLiveCheck(request({ mint, startUtc, thresholdPercent: 1 }), env, undefined, listFailure);
  assert.equal(failed.status, 502);
  assert.equal((await responseBody(failed)).error?.code, 'provider_unavailable');

  const mixed: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith('/pools')) return Response.json(pools([poolA, poolB, poolC]));
    if (url.pathname.includes(`/${poolB}/`)) return new Response('provider failure', { status: 500 });
    if (url.pathname.includes(`/${poolC}/`)) return Response.json(candles(candle(10, 12, Date.parse(startUtc) / 1000, 0)));
    return Response.json(candles(candle(10, 12)));
  };
  const partial = await responseBody(await handleLiveCheck(request({ mint, startUtc, thresholdPercent: 1 }), env, undefined, mixed));
  assert.equal(partial.status, 'incomplete');
  assert.equal(partial.checkedPools, 3);
  assert.equal(partial.usablePools, 1);
  assert.equal(partial.matchedPools, 1);
  assert.equal(partial.pools.find((pool) => pool.address === poolB)?.status, 'provider_error');
  assert.equal(partial.pools.find((pool) => pool.address === poolC)?.status, 'no_trade_data');
});

test('reuses cached provider responses across threshold changes', async () => {
  const entries = new Map<string, Response>();
  const cache = {
    match: async (key: RequestInfo | URL) => entries.get(key instanceof Request ? key.url : String(key))?.clone(),
    put: async (key: RequestInfo | URL, value: Response) => { entries.set(key instanceof Request ? key.url : String(key), value.clone()); },
  };
  let upstreamCalls = 0;
  const fetchUpstream: typeof fetch = async (input) => {
    upstreamCalls++;
    const url = new URL(String(input));
    return url.pathname.endsWith('/pools') ? Response.json(pools([poolA])) : Response.json(candles(candle(100, 102)));
  };
  await handleLiveCheck(request({ mint, startUtc, thresholdPercent: 1 }), env, cache, fetchUpstream);
  const afterFirst = upstreamCalls;
  await handleLiveCheck(request({ mint, startUtc, thresholdPercent: 2 }), env, cache, fetchUpstream);
  assert.equal(afterFirst, 2);
  assert.equal(upstreamCalls, afterFirst);
});

test('recorded worker still serves its case through the GET route', async () => {
  const response = await worker.fetch(new Request('https://chart-witness.test/api/cases/bonk', { method: 'GET' }), {});
  assert.equal(response.status, 200);
  const body = await responseBody<{ pair: string; pools: Array<{ openUsd: string; highUsd: string }> }>(response);
  assert.equal(body.pair, 'BONK/SOL');
  assert.equal(body.pools.length, 3);
  const matches = (threshold: number) => body.pools.filter((pool) => reachesThreshold(pool.openUsd, pool.highUsd, threshold)).length;
  assert.equal(matches(1.5), 1);
  assert.equal(matches(0.5), 2);
});

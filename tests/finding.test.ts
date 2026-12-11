import assert from 'node:assert/strict';
import test from 'node:test';
import { recordedCasePath, type RecordedCase } from '../shared/case.ts';
import { findingInterpretation, findingSentence, findingText, liveFinding, recordedFinding } from '../shared/finding.ts';
import type { LiveCheckResult } from '../shared/live-check.ts';
import worker from '../worker/index.ts';

test('recorded BONK case generates the expected threshold sentences and evidence text', async () => {
  const response = await worker.fetch(new Request(`https://chart-witness.test${recordedCasePath}`), {});
  assert.equal(response.status, 200);
  const recorded = await response.json() as RecordedCase;

  const atOnePointFive = recordedFinding(recorded, 1.5);
  const atPointFive = recordedFinding(recorded, 0.5);
  assert.equal(findingSentence(atOnePointFive), 'BONK rose at least 1.5% from its opening price in 1 of 3 checked pools.');
  assert.equal(findingSentence(atPointFive), 'BONK rose at least 0.5% from its opening price in 2 of 3 checked pools.');

  const defaultInterpretation = [
    'Only one of the three pools reached 1.5% above its opening price.',
    'That pool accounted for about 96% of the trading volume across the three.',
  ];
  const updatedInterpretation = [
    'Two of the three pools reached 0.5% above their opening prices.',
    'Those two pools accounted for about 99.9% of the trading volume across the three.',
  ];
  assert.deepEqual(findingInterpretation(atOnePointFive), defaultInterpretation);
  assert.deepEqual(findingInterpretation(atPointFive), updatedInterpretation);

  const copied = findingText(atOnePointFive);
  const updatedCopy = findingText(atPointFive);
  for (const sentence of defaultInterpretation) {
    assert.equal(copied.split('\n').filter((line) => line === sentence).length, 1);
    assert.ok(!updatedCopy.includes(sentence));
  }
  for (const sentence of updatedInterpretation) {
    assert.equal(updatedCopy.split('\n').filter((line) => line === sentence).length, 1);
  }
  assert.ok(copied.includes('BONK rose at least 1.5% from its opening price in 1 of 3 checked pools.'));
  assert.ok(copied.includes('Chart Witness · Recorded case'));
  assert.ok(copied.includes('8 Dec 2026, 23:45 – 9 Dec 2026, 00:00 UTC'));
  assert.ok(copied.includes('+1.92% move · $13,479.31 traded'));
  assert.ok(copied.includes(`GeckoTerminal raw OHLCV data — ${recorded.pools[0].sourceUrl}`));
  assert.ok(updatedCopy.startsWith(findingSentence(atPointFive)));
  assert.ok(updatedCopy.includes('Threshold 0.5%'));
});

test('recorded interpretation omits volume share for all matches, no matches, and zero volume', async () => {
  const response = await worker.fetch(new Request(`https://chart-witness.test${recordedCasePath}`), {});
  const recorded = await response.json() as RecordedCase;

  assert.deepEqual(findingInterpretation(recordedFinding(recorded, 0.001)), [
    'All three pools reached 0.001% above their opening prices.',
  ]);
  assert.deepEqual(findingInterpretation(recordedFinding(recorded, 100)), [
    'None of the three pools reached 100% above their opening prices.',
  ]);
  assert.deepEqual(findingInterpretation(recordedFinding(recorded, null)), []);
  const noVolume = { ...recorded, pools: recorded.pools.map((pool) => ({ ...pool, volumeUsd: 0 })) };
  assert.deepEqual(findingInterpretation(recordedFinding(noVolume, 1.5)), [
    'Only one of the three pools reached 1.5% above its opening price.',
  ]);
});

const liveResult = (pools: LiveCheckResult['pools'], usablePools: number, matchedPools: number | null): LiveCheckResult => ({
  status: 'incomplete', network: 'solana', mint: 'So11111111111111111111111111111111111111112',
  startUtc: '2026-12-08T23:45:00Z', endUtc: '2026-12-09T00:00:00Z', thresholdPercent: 1.5,
  checkedPools: pools.length, usablePools, matchedPools, pools,
});

test('live finding reports the usable denominator, full mint, and source labels', () => {
  const sourceUrl = 'https://www.geckoterminal.com/solana/pools/pool-one';
  const dataUrl = 'https://pro-api.coingecko.com/api/v3/onchain/networks/solana/pools/pool-one/ohlcv/minute';
  const result = liveResult([
    { address: 'pool-one-address', name: 'Pool one', exchange: 'Orca', sourceUrl, dataUrl, status: 'observed', openUsd: '100', highUsd: '102', volumeUsd: 30, movePercent: 2, meetsThreshold: true },
    { address: 'pool-two-address', name: 'Pool two', sourceUrl: 'https://www.geckoterminal.com/solana/pools/pool-two', dataUrl: 'https://api.coingecko.com/pools/pool-two', status: 'observed', openUsd: '100', highUsd: '100.5', volumeUsd: 10, movePercent: 0.5, meetsThreshold: false },
    { address: 'pool-three-address', name: 'Pool three', sourceUrl: 'https://www.geckoterminal.com/solana/pools/pool-three', dataUrl: 'https://api.coingecko.com/pools/pool-three', status: 'missing_interval' },
  ], 2, 1);
  const finding = liveFinding(result);
  const copied = findingText(finding);

  assert.equal(findingSentence(finding), 'So111…1112 rose at least 1.5% from its opening price in 1 of 2 pools with trade data. 3 pools checked.');
  assert.ok(copied.includes('Chart Witness · Live query'));
  assert.ok(copied.includes('Orca · pool-…ress —'));
  assert.ok(copied.includes('Pool B · pool-…ress —'));
  assert.ok(copied.includes('Solana mint So11111111111111111111111111111111111111112'));
  assert.ok(copied.includes(`GeckoTerminal pool page — ${sourceUrl}`));
  assert.ok(copied.includes(`CoinGecko raw request (API access required) — ${dataUrl}`));
  assert.deepEqual(findingInterpretation(finding), [
    'Only one of the two pools with trade data reached 1.5% above its opening price.',
    'That pool accounted for about 75% of the trading volume across the two.',
  ]);

  const singlePool = liveFinding(liveResult([result.pools[0], {
    address: 'pool-two-address', name: 'Pool two', sourceUrl, dataUrl, status: 'provider_error', error: 'provider_unavailable',
  }, result.pools[2]], 1, 1));
  assert.deepEqual(findingInterpretation(singlePool), [
    'Only one pool had trade data, and it reached the 1.5% threshold.',
    'That limits comparison across pools.',
  ]);
  assert.ok(findingText(singlePool).includes('CoinGecko data is unavailable for one or more pools.'));
});

test('all missing live intervals do not claim a zero match or price move', () => {
  const finding = liveFinding(liveResult([
    { address: 'pool-one-address', name: 'Pool one', sourceUrl: 'https://www.geckoterminal.com/pool-one', dataUrl: 'https://api.coingecko.com/pool-one', status: 'missing_interval' },
    { address: 'pool-two-address', name: 'Pool two', sourceUrl: 'https://www.geckoterminal.com/pool-two', dataUrl: 'https://api.coingecko.com/pool-two', status: 'provider_error', error: 'provider_unavailable' },
  ], 0, null));
  const sentence = findingSentence(finding);
  const copied = findingText(finding);

  assert.equal(sentence, 'No comparable trade data was available to assess So111…1112 at the 1.5% threshold. 2 pools checked.');
  assert.ok(!sentence.includes('0 of 0'));
  assert.ok(!copied.includes('rose at least'));
  assert.ok(copied.includes('CoinGecko data unavailable'));
  assert.deepEqual(findingInterpretation(finding), []);
});

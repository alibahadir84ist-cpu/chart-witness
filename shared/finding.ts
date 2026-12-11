import { peakMovePercent, reachesThreshold, type RecordedCase } from './case.ts';
import type { LiveCheckResult } from './live-check.ts';

const dateFormat = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeZone: 'UTC' });
const timeFormat = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const movement = new Intl.NumberFormat('en-US', {
  style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero',
});

export const recordedThreshold = 1.5;

interface EvidenceSource {
  label: string;
  url: string;
}

export interface FindingObservation {
  openUsd: string;
  highUsd: string;
  volumeUsd: number;
  movePercent: number;
  qualifies: boolean;
}

export interface FindingPool {
  address: string;
  label: string;
  sources: EvidenceSource[];
  observation?: FindingObservation;
  status?: string;
  note?: string;
}

export interface Finding {
  kind: 'Recorded case' | 'Live query';
  token: string;
  mint?: string;
  startUtc: string;
  endUtc: string;
  thresholdPercent: number | null;
  checkedPools: number;
  usablePools: number;
  matchedPools: number | null;
  pools: FindingPool[];
  note?: string;
}

export function formatUtcMoment(timestamp: string): string {
  const date = new Date(timestamp);
  return `${dateFormat.format(date)}, ${timeFormat.format(date)}`;
}

function shortAddress(address: string): string {
  return `${address.slice(0, 5)}…${address.slice(-4)}`;
}

export function poolLabel(address: string, index: number, exchange?: string): string {
  const market = exchange || `Pool ${String.fromCharCode(65 + index)}`;
  return `${market} · ${shortAddress(address)}`;
}

export function formatMove(movePercent: number): string {
  return `${movement.format(movePercent / 100)} move`;
}

export function formatVolume(volumeUsd: number): string {
  return `${dollars.format(volumeUsd)} traded`;
}

export function recordedFinding(recorded: RecordedCase, thresholdPercent: number | null): Finding {
  const pools = recorded.pools.map((pool, index) => ({
    address: pool.address,
    label: poolLabel(pool.address, index),
    sources: [{ label: 'GeckoTerminal raw OHLCV data', url: pool.sourceUrl }],
    observation: {
      openUsd: pool.openUsd,
      highUsd: pool.highUsd,
      volumeUsd: pool.volumeUsd,
      movePercent: peakMovePercent(pool.openUsd, pool.highUsd),
      qualifies: thresholdPercent !== null && reachesThreshold(pool.openUsd, pool.highUsd, thresholdPercent),
    },
  }));

  return {
    kind: 'Recorded case', token: recorded.pair.split('/')[0],
    startUtc: recorded.startUtc, endUtc: recorded.endUtc, thresholdPercent,
    checkedPools: pools.length, usablePools: pools.length, pools,
    matchedPools: thresholdPercent === null ? null : pools.filter((pool) => pool.observation.qualifies).length,
  };
}

export function liveFinding(result: LiveCheckResult): Finding {
  const pools: FindingPool[] = result.pools.map((pool, index) => {
    const item = {
      address: pool.address,
      label: poolLabel(pool.address, index, pool.exchange),
      sources: [
        { label: 'GeckoTerminal pool page', url: pool.sourceUrl },
        { label: 'CoinGecko raw request (API access required)', url: pool.dataUrl },
      ],
    };

    if (pool.status === 'observed') {
      const { openUsd, highUsd, volumeUsd, movePercent, meetsThreshold } = pool;
      return { ...item, observation: { openUsd, highUsd, volumeUsd, movePercent, qualifies: meetsThreshold } };
    }

    return {
      ...item,
      status: pool.status === 'provider_error' ? 'CoinGecko data unavailable' : 'No trade data',
      note: pool.status === 'missing_interval' ? 'No candle returned for this UTC interval.' : undefined,
    };
  });

  return {
    ...result, kind: 'Live query', token: shortAddress(result.mint), pools,
    note: result.pools.some((pool) => pool.status === 'provider_error')
      ? 'CoinGecko data is unavailable for one or more pools.' : undefined,
  };
}

export function findingSentence(finding: Finding): string {
  const { token, thresholdPercent, matchedPools, usablePools, checkedPools, kind } = finding;
  if (thresholdPercent === null) return `Enter a threshold to compare ${token} across the recorded pools.`;

  const checked = `${checkedPools} ${checkedPools === 1 ? 'pool' : 'pools'} checked.`;
  if (checkedPools === 0) return `CoinGecko found no pools to assess ${token} at the ${thresholdPercent}% threshold.`;
  if (matchedPools === null) return `No comparable trade data was available to assess ${token} at the ${thresholdPercent}% threshold. ${checked}`;

  const claim = `${token} rose at least ${thresholdPercent}% from its opening price in ${matchedPools} of ${usablePools}`;
  return kind === 'Recorded case'
    ? `${claim} checked ${usablePools === 1 ? 'pool' : 'pools'}.`
    : `${claim} ${usablePools === 1 ? 'pool' : 'pools'} with trade data. ${checked}`;
}

function countInWords(count: number): string {
  return ['zero', 'one', 'two', 'three'][count] ?? String(count);
}

function describeVolumeShare(percent: number): string {
  const rounded = Math.round(percent);
  const displayed = rounded === 0 || rounded === 100 ? Math.round(percent * 10) / 10 : rounded;
  if (displayed === 0 && percent > 0) return 'less than 0.1%';
  if (displayed === 100 && percent < 100) return 'more than 99.9%';
  return `about ${displayed}%`;
}

export function findingInterpretation(finding: Finding): string[] {
  const { thresholdPercent, checkedPools, pools } = finding;
  const observations = pools.flatMap(({ observation }) => observation ? [observation] : []);
  if (thresholdPercent === null || observations.length === 0) return [];

  const qualified = observations.filter(({ qualifies }) => qualifies);
  if (observations.length === 1) {
    const outcome = qualified.length ? 'reached' : 'fell short of';
    return [
      `Only one pool had trade data, and it ${outcome} the ${thresholdPercent}% threshold.`,
      'That limits comparison across pools.',
    ];
  }

  const count = countInWords(observations.length);
  const availability = observations.length < checkedPools ? ' with trade data' : '';
  const scope = `the ${count} pools${availability}`;
  const target = `${thresholdPercent}% above`;
  if (qualified.length === 0) return [`None of ${scope} reached ${target} their opening prices.`];
  if (qualified.length === observations.length) {
    const all = observations.length === 2 ? 'Both' : `All ${count}`;
    return [`${all} pools${availability} reached ${target} their opening prices.`];
  }

  const singular = qualified.length === 1;
  const matchedCount = countInWords(qualified.length);
  const matched = singular ? 'Only one' : matchedCount[0].toUpperCase() + matchedCount.slice(1);
  const opening = singular ? 'its opening price' : 'their opening prices';
  const interpretation = [`${matched} of ${scope} reached ${target} ${opening}.`];
  const total = observations.reduce((sum, { volumeUsd }) => sum + volumeUsd, 0);
  if (total > 0 && Number.isFinite(total)) {
    const matchedVolume = qualified.reduce((sum, { volumeUsd }) => sum + volumeUsd, 0);
    const share = describeVolumeShare(matchedVolume / total * 100);
    const subject = singular ? 'That pool' : `Those ${matchedCount} pools`;
    interpretation.push(`${subject} accounted for ${share} of the trading volume across the ${count}.`);
  }
  return interpretation;
}

export const findingMethod = 'Each move compares the opening price with the highest price reached in the 15-minute window.';

export function findingText(finding: Finding): string {
  const window = `${formatUtcMoment(finding.startUtc)} – ${formatUtcMoment(finding.endUtc)} UTC`;
  const lines = [findingSentence(finding), '', `Chart Witness · ${finding.kind}`, window];
  if (finding.mint) lines.push(`Solana mint ${finding.mint}`);
  if (finding.thresholdPercent !== null) lines.push(`Threshold ${finding.thresholdPercent}%`);
  lines.push(findingMethod);
  if (finding.note) lines.push(finding.note);
  const interpretation = findingInterpretation(finding);
  if (interpretation.length > 0) lines.push('', 'What this means', ...interpretation);

  for (const pool of finding.pools) {
    const move = pool.observation
      ? `${formatMove(pool.observation.movePercent)} · ${formatVolume(pool.observation.volumeUsd)}`
      : pool.status;
    lines.push('', `${pool.label} — ${move}`);
    if (pool.note) lines.push(pool.note);
    for (const source of pool.sources) lines.push(`${source.label} — ${source.url}`);
  }

  return lines.join('\n');
}

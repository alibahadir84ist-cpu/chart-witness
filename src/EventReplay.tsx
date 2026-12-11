import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  defaultReplayPool, eventMoment, replayApiPath, replayFindingText, replayInterpretation, replayPercent, replayPeriod,
  replayPoolLabel, replayVolume, utc, type EventReference, type ReplayInput, type ReplayPeriodMetrics, type ReplayResult,
} from '../shared/event-replay';
import { liveWindowSeconds, type LiveCheckError } from '../shared/live-check';
import { CaseWindow, CopyFinding, revealResult } from './Evidence';
import { ReplayCandleTable, ReplayChart } from './ReplayChart';

const example = { mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN', time: '2026-12-09T20:07' };

function PeriodCard({ kind, result, metrics }: { kind: 'before' | 'after'; result: ReplayResult; metrics: ReplayPeriodMetrics }) {
  return (
    <section className="replay-period" aria-labelledby={`replay-${kind}`}>
      <h3 id={`replay-${kind}`}>{kind === 'before' ? 'Before the event' : 'After the event'}</h3>
      <p className="case-window"><CaseWindow {...result[kind]} /></p>
      <dl className="replay-metrics">
        <div><dt>Open to close</dt><dd>{metrics.closeMove === null ? '—' : replayPercent(metrics.closeMove)}</dd></div>
        <div><dt>Open to peak</dt><dd>{metrics.peakMove === null ? '—' : replayPercent(metrics.peakMove)}</dd></div>
        <div><dt>Total USD volume</dt><dd>{metrics.volume === null ? '—' : replayVolume(metrics.volume)}</dd></div>
      </dl>
      <p className="replay-coverage">{metrics.coverage}</p>
    </section>
  );
}

function ReplayEvidence({ result, reference }: { result: ReplayResult; reference: EventReference }) {
  const [poolIndex, setPoolIndex] = useState(() => defaultReplayPool(result));
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { revealResult(heading.current); }, []);
  const pool = result.pools[poolIndex];
  const before = pool ? replayPeriod(result, pool, 'before') : null;
  const after = pool ? replayPeriod(result, pool, 'after') : null;
  const eventInterval = result.intervals.find(({ kind }) => kind === 'event');
  const interpretation = before && after ? replayInterpretation(before, after) : [];

  return (
    <section className="live-result replay-result" aria-labelledby="replay-result-title">
      <header className="finding-heading replay-result-heading">
        <div>
          <p className="case-label"><span aria-hidden="true" />Live query</p>
          <h2 ref={heading} tabIndex={-1} id="replay-result-title">{reference.title}</h2>
          <p className="replay-event-time"><time dateTime={result.eventUtc}>{eventMoment(result.eventUtc)}</time></p>
          <dl className="replay-result-windows">
            <div><dt>Before</dt><dd><CaseWindow {...result.before} /></dd></div>
            <div><dt>After</dt><dd><CaseWindow {...result.after} /></dd></div>
          </dl>
          {eventInterval && <p className="form-hint">Event interval excluded from both periods. <CaseWindow startUtc={utc(eventInterval.start)} endUtc={utc(eventInterval.start + liveWindowSeconds)} /></p>}
          {reference.url && <p className="form-hint"><a href={reference.url} target="_blank" rel="noopener noreferrer">User-provided event reference ↗</a></p>}
          <p className="live-token">Solana mint <code>{result.mint}</code></p>
        </div>
        <div className="replay-pool-control live-field">
          <p className="replay-count">{result.pools.length} of {result.poolCount} requested pools checked</p>
          {pool && <>
            <label htmlFor="replay-market">Selected pool</label>
            <select id="replay-market" value={poolIndex} onChange={(event) => setPoolIndex(Number(event.target.value))}>
              {result.pools.map((market, index) => <option key={market.address} value={index}>{replayPoolLabel(market, index)}</option>)}
            </select>
            <p className="form-hint">Pools are ranked by CoinGecko at query time.</p>
          </>}
        </div>
      </header>
      {pool && before && after ? <>
        <ReplayChart result={result} pool={pool} />
        <div className="replay-periods">
          <PeriodCard kind="before" result={result} metrics={before} />
          <PeriodCard kind="after" result={result} metrics={after} />
        </div>
        {(before.closeMove === null || after.closeMove === null) && (
          <p className="form-hint">Price changes need trade prices in all four intervals. Volume totals can include confirmed zero-volume intervals.</p>
        )}
        <section className="finding-interpretation" aria-labelledby="replay-meaning">
          <h3 id="replay-meaning">What this means</h3>
          <p>{interpretation.length ? interpretation.join(' ') : 'There is too little market data to compare the two periods for this pool.'}</p>
        </section>
        <div className="evidence-toolbar">
          <h3 className="evidence-title">Pool evidence</h3>
          <CopyFinding id="replay" text={replayFindingText(result, poolIndex, reference, before, after)} />
        </div>
        <details className="pool-details replay-details">
          <summary>View 15-minute data and sources</summary>
          <ReplayCandleTable result={result} pool={pool} />
          <p className="live-token">Pool address <code>{pool.address}</code></p>
          <ul className="evidence-links">
            <li><a href={pool.sourceUrl} target="_blank" rel="noopener noreferrer">GeckoTerminal pool page ↗</a></li>
            <li><a href={pool.dataUrl} target="_blank" rel="noopener noreferrer">CoinGecko raw request (API access required) ↗</a></li>
          </ul>
        </details>
      </> : <p className="form-hint">CoinGecko returned no pools for this mint.</p>}
    </section>
  );
}

export function EventReplay() {
  const [mint, setMint] = useState(example.mint);
  const [time, setTime] = useState(example.time);
  const [title, setTitle] = useState('');
  const [source, setSource] = useState('');
  const [poolCount, setPoolCount] = useState<ReplayInput['poolCount']>(3);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState('');
  const [replay, setReplay] = useState<{ result: ReplayResult; reference: EventReference }>();
  const isExample = mint.trim() === example.mint && time === example.time && !title.trim() && !source.trim();

  async function investigate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    const submittedTime = new FormData(event.currentTarget).get('eventTime');
    setFailure('');
    setReplay(undefined);
    let url = '';
    if (source.trim()) {
      try {
        const parsed = new URL(source.trim());
        if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) throw new Error();
        url = parsed.href;
      } catch {
        setFailure('Enter an HTTP or HTTPS event reference link.');
        return;
      }
    }
    const usesExample = mint.trim() === example.mint && submittedTime === example.time && !title.trim() && !url;
    const reference = { title: title.trim() || (usesExample ? 'Example timestamp' : 'Selected timestamp'), url };
    const input: ReplayInput = { mint: mint.trim(), eventUtc: `${submittedTime}Z`, poolCount };
    const unavailable = 'Event Replay is unavailable. Try again shortly.';
    setLoading(true);
    try {
      const response = await fetch(replayApiPath, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input), signal: AbortSignal.timeout(35_000),
      });
      if (response.ok) setReplay({ result: await response.json() as ReplayResult, reference });
      else {
        const body = await response.json() as LiveCheckError;
        setFailure(body.error?.message ?? unavailable);
      }
    } catch {
      setFailure(unavailable);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="replay-page">
      <header className="replay-intro">
        <h1>Event <em>Replay</em></h1>
        <p className="intro">Compare price and USD trading volume in the hour before and after a Solana event. The replay shows how market activity lines up with the timestamp.</p>
      </header>
      <div className="form-panel">
        <form onSubmit={investigate} aria-busy={loading}>
          <fieldset className="replay-form" disabled={loading}>
            <legend className="visually-hidden">Event details</legend>
            <div className="live-field replay-mint-field">
              <label htmlFor="replay-mint">Solana mint address</label>
              <input id="replay-mint" value={mint} onChange={(event) => setMint(event.target.value)} required spellCheck={false} autoComplete="off" />
            </div>
            <div className="live-field">
              <label htmlFor="replay-time">Event time (UTC)</label>
              <input id="replay-time" name="eventTime" type="datetime-local" defaultValue={example.time} onInput={(event) => setTime(event.currentTarget.value)} required />
            </div>
            <div className="live-field">
              <label htmlFor="replay-count">Pools to check</label>
              <select id="replay-count" value={poolCount} onChange={(event) => setPoolCount(event.target.value === '5' ? 5 : 3)}>
                <option value="3">3 pools</option><option value="5">5 pools</option>
              </select>
            </div>
            <div className="live-field">
              <label htmlFor="replay-title">Event name <span className="optional">optional</span></label>
              <input id="replay-title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} />
            </div>
            <div className="live-field replay-source-field">
              <label htmlFor="replay-source">Event reference URL <span className="optional">optional</span></label>
              <input id="replay-source" type="url" value={source} onChange={(event) => setSource(event.target.value)} maxLength={2048} placeholder="https://" />
            </div>
            <div className="replay-form-actions">
              <button type="submit">{loading ? 'Loading replay…' : 'Run event replay'} <span aria-hidden="true">↗</span></button>
              {isExample && <span className="form-hint">Example timestamp · JUP</span>}
            </div>
          </fieldset>
        </form>
        {failure && <p role="alert" className="field-error">{failure}</p>}
      </div>
      {replay && <ReplayEvidence {...replay} />}
    </div>
  );
}

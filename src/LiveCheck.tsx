import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  compareLivePools, liveCheckPath, liveWindowSeconds,
  type LiveCheckError, type LiveCheckInput, type LiveCheckResult,
} from '../shared/live-check';
import { liveFinding } from '../shared/finding';
import { FindingEvidence, parsePercent, revealResult } from './Evidence';

const example = {
  mint: 'JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN',
  window: '2026-12-09T20:45',
  threshold: '0.5',
};
const unavailable = { error: { code: 'unavailable', message: 'The live check is unavailable. Try again shortly.' } };

function latestCompletedStart(): string {
  const windowMs = liveWindowSeconds * 1000;
  return new Date(Math.floor(Date.now() / windowMs) * windowMs - windowMs).toISOString().slice(0, 16);
}

function LiveResult({ result }: { result: LiveCheckResult }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { revealResult(heading.current); }, [result]);

  return <FindingEvidence finding={liveFinding(result)} id="live-finding" heading={heading} />;
}

export function LiveCheck() {
  const [mint, setMint] = useState(example.mint);
  const [windowStart, setWindowStart] = useState(example.window);
  const [threshold, setThreshold] = useState(example.threshold);
  const [result, setResult] = useState<LiveCheckResult>();
  const [failure, setFailure] = useState<LiveCheckError>();
  const [loading, setLoading] = useState(false);

  function loadExample() {
    setMint(example.mint);
    setWindowStart(example.window);
    setThreshold(example.threshold);
    setFailure(undefined);
  }

  async function checkClaim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;
    setFailure(undefined);

    const minimum = parsePercent(threshold);
    if (minimum === null || minimum <= 0) {
      setFailure({ error: { code: 'invalid_threshold', message: 'Enter a percentage greater than zero.' } });
      return;
    }

    const input: LiveCheckInput = { mint: mint.trim(), startUtc: `${windowStart}Z`, thresholdPercent: minimum };
    if (result && input.mint === result.mint && Date.parse(input.startUtc) === Date.parse(result.startUtc)
      && minimum !== result.thresholdPercent) {
      setResult({ ...result, ...compareLivePools(result.pools, minimum), thresholdPercent: minimum });
      return;
    }

    setResult(undefined);
    setLoading(true);
    try {
      const reply = await fetch(liveCheckPath, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
        signal: AbortSignal.timeout(35_000),
      });
      if (reply.ok) {
        setResult(await reply.json() as LiveCheckResult);
      } else {
        const body = await reply.json() as LiveCheckError;
        setFailure(body.error?.message ? body : unavailable);
      }
    } catch {
      setFailure(unavailable);
    } finally {
      setLoading(false);
    }
  }

  const errorCode = failure?.error.code;

  return (
    <section className="live-check" id="live-check" aria-labelledby="live-check-title">
      <div className="form-panel">
        <div className="live-heading">
          <h2 id="live-check-title">Check another token</h2>
          <button className="secondary-button" type="button" onClick={loadExample} disabled={loading}>Use JUP example</button>
        </div>
        <form className="live-form" onSubmit={checkClaim} aria-busy={loading}>
          <div className="live-field">
            <label htmlFor="live-mint">Solana mint address</label>
            <input id="live-mint" value={mint} onChange={(event) => setMint(event.target.value)} required spellCheck={false} autoComplete="off" aria-invalid={errorCode === 'invalid_mint'} />
          </div>
          <div className="live-field">
            <label htmlFor="live-start">Interval start (UTC)</label>
            <input id="live-start" type="datetime-local" step={liveWindowSeconds} max={latestCompletedStart()} value={windowStart} onChange={(event) => setWindowStart(event.target.value)} required aria-invalid={errorCode === 'invalid_interval'} aria-describedby="live-start-hint" />
          </div>
          <div className="live-field">
            <label htmlFor="live-threshold">Minimum move (%)</label>
            <input id="live-threshold" value={threshold} onChange={(event) => setThreshold(event.target.value)} inputMode="decimal" required aria-invalid={errorCode === 'invalid_threshold'} />
          </div>
          <button type="submit" disabled={loading}>{loading ? 'Checking…' : 'Check claim'} <span aria-hidden="true">↗</span></button>
        </form>
        <p id="live-start-hint" className="form-hint">Use the start of a completed 15-minute window.</p>
        {failure && <p role="alert" className="field-error">{failure.error.message}</p>}
      </div>
      {result && <LiveResult result={result} />}
    </section>
  );
}

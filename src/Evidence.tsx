import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import {
  findingInterpretation, findingMethod, findingSentence, findingText, formatMove, formatUtcMoment, formatVolume,
  type Finding, type FindingPool,
} from '../shared/finding';

export function CaseWindow({ startUtc, endUtc }: { startUtc: string; endUtc: string }) {
  return (
    <>
      <time dateTime={startUtc}>{formatUtcMoment(startUtc)}</time>
      {' – '}
      <time dateTime={endUtc}>{formatUtcMoment(endUtc)}</time>
      {' UTC'}
    </>
  );
}

export function SourceCredit({ provider }: { provider: 'geckoterminal' | 'coingecko' }) {
  return (
    <p className="source-credit">
      {provider === 'geckoterminal'
        ? <>On-chain data provided by <a href="https://www.geckoterminal.com/">GeckoTerminal</a></>
        : <>Powered by <a href="https://www.coingecko.com/en/api/">CoinGecko API</a></>}
    </p>
  );
}

export function revealResult(heading: HTMLElement | null) {
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: 'start' });
}

export function parsePercent(input: string): number | null {
  const value = input.trim().replace(',', '.');
  if (!/^\+?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) return null;
  const percentage = Number(value);
  return Number.isFinite(percentage) ? percentage : null;
}

function PoolCard({ pool }: { pool: FindingPool }) {
  const { address, label, observation, status, note, sources } = pool;
  return (
    <li className="pool-card">
      <h4>{label}</h4>
      {observation ? (
        <div className="pool-metrics">
          <strong className={observation.qualifies ? 'qualifying-move' : undefined}>{formatMove(observation.movePercent)}</strong>
          <span>{formatVolume(observation.volumeUsd)}</span>
        </div>
      ) : (
        <>
          <p className="pool-status">{status}</p>
          {note && <p className="form-hint">{note}</p>}
        </>
      )}
      <details className="pool-details">
        <summary>View evidence</summary>
        <dl className="evidence-values">
          {observation && (
            <>
              <div><dt>Open (USD)</dt><dd><code>{observation.openUsd}</code></dd></div>
              <div><dt>Peak (USD)</dt><dd><code>{observation.highUsd}</code></dd></div>
            </>
          )}
          <div><dt>Pool address</dt><dd><code>{address}</code></dd></div>
        </dl>
        <ul className="evidence-links">
          {sources.map((source) => (
            <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.label} <span aria-hidden="true">↗</span></a></li>
          ))}
        </ul>
      </details>
    </li>
  );
}

export function MoveChart({ finding, compact = false }: { finding: Finding; compact?: boolean }) {
  const threshold = finding.thresholdPercent;
  const rows = finding.pools.flatMap(({ label, address, observation }) => observation ? [{ label, address, ...observation }] : []);
  if (rows.length === 0) return null;

  const chartMax = Math.max(2, Math.ceil(threshold ?? 0), ...rows.map((row) => Math.ceil(row.movePercent)));

  return (
    <figure className={`chart${compact ? ' chart-preview' : ''}`}>
      <figcaption>
        <span>Move from open to peak</span>
        {threshold !== null && <span className="chart-key">Threshold</span>}
      </figcaption>
      <ul className="chart-rows">
        {rows.map((row) => (
          <li className="chart-row" key={row.address}>
            <div className="chart-row-text">
              <span className="chart-label">{row.label}</span>
              <span className="chart-values">
                <strong>{formatMove(row.movePercent)}</strong>
                {!compact && <span>{formatVolume(row.volumeUsd)}</span>}
              </span>
            </div>
            <div className="chart-track" aria-hidden="true">
              <div className={`chart-bar${row.qualifies ? ' qualifies' : ''}`} style={{ width: `${row.movePercent / chartMax * 100}%` }} />
              {threshold !== null && <div className="chart-threshold" style={{ left: `${threshold / chartMax * 100}%` }} />}
            </div>
          </li>
        ))}
      </ul>
      <div className="chart-axis" aria-hidden="true"><span>0%</span><span>{chartMax.toLocaleString('en-US', { notation: 'compact' })}%</span></div>
    </figure>
  );
}

export function CopyFinding({ text, id }: { text: string | null; id: string }) {
  const [feedback, setFeedback] = useState<{ text: string; copied: boolean }>();
  const formText = useRef<HTMLTextAreaElement>(null);
  const copied = feedback?.text === text && feedback.copied;
  const showFallback = feedback?.text === text && !feedback.copied;

  useEffect(() => {
    if (showFallback) {
      formText.current?.focus();
      formText.current?.select();
    }
  }, [showFallback]);

  async function copy() {
    if (text === null) return;
    try {
      await navigator.clipboard.writeText(text);
      setFeedback({ text, copied: true });
    } catch {
      setFeedback({ text, copied: false });
    }
  }

  return (
    <>
      <button className="secondary-button copy-button" type="button" onClick={copy} disabled={text === null}>{copied ? 'Copied' : 'Copy finding'}</button>
      <span className="visually-hidden" role="status">{copied ? 'Finding copied to clipboard.' : ''}</span>
      {showFallback && (
        <div className="copy-fallback">
          <label htmlFor={`${id}-copy-text`}>Clipboard unavailable. Select and copy the finding below.</label>
          <textarea id={`${id}-copy-text`} ref={formText} readOnly value={text ?? ''} rows={6} />
        </div>
      )}
    </>
  );
}

export function FindingEvidence({ finding, id, heading, children }: {
  finding: Finding;
  id: string;
  heading: Ref<HTMLHeadingElement>;
  children?: ReactNode;
}) {
  const recorded = finding.kind === 'Recorded case';
  const interpretation = findingInterpretation(finding);

  return (
    <section className={recorded ? 'evidence' : 'live-result'} aria-labelledby={id}>
      <header className="finding-heading">
        <div>
          <p className="case-label"><span aria-hidden="true" />{finding.kind}</p>
          <h2 id={id} ref={heading} tabIndex={-1} aria-live="polite" aria-atomic="true">{findingSentence(finding)}</h2>
          <p className="case-window"><CaseWindow {...finding} /></p>
          <p className="finding-method">{findingMethod}</p>
          {finding.mint && <p className="live-token">Solana mint <code>{finding.mint}</code></p>}
          {finding.note && <p className="finding-note">{finding.note}</p>}
        </div>
        {children}
      </header>

      <MoveChart finding={finding} />
      {interpretation.length > 0 && (
        <section className="finding-interpretation" aria-labelledby={`${id}-interpretation`}>
          <h3 id={`${id}-interpretation`}>What this means</h3>
          <p>{interpretation.join(' ')}</p>
        </section>
      )}
      <div className="evidence-toolbar">
        <h3 className="evidence-title" id={`${id}-pools`}>{finding.pools.length > 0 ? 'Pool evidence' : 'Finding'}</h3>
        <CopyFinding id={id} text={finding.thresholdPercent === null ? null : findingText(finding)} />
      </div>
      {finding.pools.length > 0 && (
        <ul className="pool-grid" aria-labelledby={`${id}-pools`}>
          {finding.pools.map((pool) => <PoolCard key={pool.address} pool={pool} />)}
        </ul>
      )}
      {!recorded && <p className="method">Pools are ranked at query time.</p>}
      <SourceCredit provider={recorded ? 'geckoterminal' : 'coingecko'} />
    </section>
  );
}

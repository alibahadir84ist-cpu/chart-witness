import { useEffect, useRef, useState } from 'react';
import { bonkCase, recordedCasePath, type RecordedCase } from '../shared/case';
import { replayPath } from '../shared/event-replay';
import { recordedFinding, recordedThreshold } from '../shared/finding';
import { CaseWindow, FindingEvidence, MoveChart, parsePercent, revealResult, SourceCredit } from './Evidence';
import { LiveCheck } from './LiveCheck';
import { EventReplay } from './EventReplay';

function CaseEvidence({ recordedCase }: { recordedCase: RecordedCase }) {
  const [thresholdText, setThresholdText] = useState(String(recordedThreshold));
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    revealResult(heading.current);
  }, []);

  const threshold = parsePercent(thresholdText);
  return (
    <FindingEvidence finding={recordedFinding(recordedCase, threshold)} id="bonk-finding" heading={heading}>
        <div className="threshold-control">
          <label htmlFor="threshold">Minimum move</label>
          <div className="threshold-input">
            <input
              id="threshold"
              type="text"
              inputMode="decimal"
              value={thresholdText}
              onChange={(event) => setThresholdText(event.target.value)}
              aria-describedby={threshold === null ? 'threshold-error' : 'threshold-unit'}
              aria-invalid={threshold === null}
            />
            <span id="threshold-unit" aria-label="percent">%</span>
          </div>
          {threshold === null && <p className="field-error" id="threshold-error">Enter a percentage of 0 or more.</p>}
        </div>
    </FindingEvidence>
  );
}

function PriceClaim() {
  const [recordedCase, setRecordedCase] = useState<RecordedCase>();
  const [loadError, setLoadError] = useState(false);
  const [requestVersion, setRequestVersion] = useState(0);
  const [showEvidence, setShowEvidence] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function loadRecordedCase() {
      try {
        const response = await fetch(recordedCasePath, { signal: controller.signal });
        if (!response.ok) throw new Error('Unable to load the recorded case');
        const data: RecordedCase = await response.json();
        if (!controller.signal.aborted) setRecordedCase(data);
      } catch {
        if (!controller.signal.aborted) setLoadError(true);
      }
    }

    void loadRecordedCase();
    return () => controller.abort();
  }, [requestVersion]);

  function openCase() {
    if (recordedCase && showEvidence) revealResult(document.getElementById('bonk-finding'));
    setShowEvidence(true);
    if (loadError) {
      setLoadError(false);
      setRequestVersion((version) => version + 1);
    }
  }

  return (
    <>
        <section className="hero" aria-labelledby="page-title">
          <div>
            <h1 id="page-title">Check a Solana <em>price claim</em></h1>
            <p className="intro">Before sharing a chart, check how many markets reached the same price move in a 15-minute window.</p>
            <p className="pool-definition">A pool is one market where the token trades.</p>
            <div className="hero-actions">
              <button type="button" onClick={openCase} aria-expanded={showEvidence && !!recordedCase}>See the BONK evidence <span aria-hidden="true">↓</span></button>
              <a href="#live-check">Check another token <span aria-hidden="true">↗</span></a>
            </div>
          </div>
          <aside className="case-preview" aria-label="BONK case preview">
            <div className="preview-heading">
              <p className="case-label"><span aria-hidden="true" />Recorded case</p>
              <span className="preview-network">Solana</span>
            </div>
            <h2>Did BONK rise {recordedThreshold}% in more than one market?</h2>
            {recordedCase ? <>
              <MoveChart finding={recordedFinding(recordedCase, recordedThreshold)} compact />
              <SourceCredit provider="geckoterminal" />
            </>
              : <p className="preview-status" role="status">{loadError ? 'Recorded prices could not load. Use the evidence button to retry.' : 'Loading recorded prices…'}</p>}
            <p className="preview-window"><CaseWindow {...bonkCase} /></p>
          </aside>
        </section>
        {recordedCase && showEvidence && <CaseEvidence recordedCase={recordedCase} />}
        <LiveCheck />
    </>
  );
}

export function App() {
  const replay = window.location.pathname.replace(/\/$/, '') === replayPath;
  return (
    <div className="shell">
      <header className="site-header">
        <div className="wordmark"><span className="logo" aria-hidden="true"><i /><i /><i /></span>Chart Witness</div>
        <span className="network"><span aria-hidden="true" />Solana</span>
      </header>
      <nav className="analysis-modes" aria-label="Analysis mode">
        <a href="/" aria-current={replay ? undefined : 'page'}>Check a price claim</a>
        <a href={replayPath} aria-current={replay ? 'page' : undefined}>Investigate an event</a>
      </nav>
      <main>{replay ? <EventReplay /> : <PriceClaim />}</main>
    </div>
  );
}

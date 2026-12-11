import { eventMoment, replayVolume, utc, type ReplayCandle, type ReplayPool, type ReplayResult } from '../shared/event-replay';
import { liveWindowSeconds } from '../shared/live-check';
import { SourceCredit } from './Evidence';

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
const priceScale = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 5 });
const volumeScale = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1 });

export function candleStatus(candle: ReplayCandle) {
  switch (candle.status) {
    case 'observed': return 'Trade data';
    case 'no_trade_data': return 'No trades';
    case 'missing_interval': return 'Missing interval';
    case 'provider_error': return 'Provider error';
  }
}

export function ReplayChart({ result, pool }: { result: ReplayResult; pool: ReplayPool }) {
  const count = result.intervals.length;
  const eventIndex = result.intervals.findIndex(({ kind }) => kind === 'event');
  const eventOffset = (Date.parse(result.eventUtc) / 1000 - result.intervals[0].start) / (count * liveWindowSeconds) * 100;
  const closes = pool.candles.flatMap((candle) => candle.status === 'observed' ? [Number(candle.closeUsd)] : []);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const maxVolume = Math.max(0, ...pool.candles.map((candle) => candle.status === 'observed' ? candle.volumeUsd : 0));
  const points = pool.candles.map((candle, index) => candle.status !== 'observed' ? null : {
    x: (index + 1) / count * 100,
    y: min === max ? 50 : (max - Number(candle.closeUsd)) / (max - min) * 100,
  });

  return (
    <figure className="chart replay-chart">
      <figcaption>
        <span>15-minute closes and volume</span>
        <span className="replay-event-key"><i aria-hidden="true" /> {eventIndex >= 0 ? 'Event interval' : 'Event'} · {eventMoment(result.eventUtc)}</span>
      </figcaption>
      <div className="replay-chart-layout" aria-hidden="true">
        <div className="replay-scale">
          <div><strong>Close (USD)</strong><span>{closes.length ? priceScale.format(max) : '—'}</span><span>{closes.length ? priceScale.format(min) : '—'}</span></div>
          <div><strong>Volume (USD)</strong><span>{volumeScale.format(maxVolume)}</span><span>$0</span></div>
        </div>
        <div className="replay-chart-body">
          <div className="replay-chart-tracks">
            {eventIndex >= 0 && <div className="replay-event-band" style={{ left: `${eventIndex / count * 100}%`, width: `${100 / count}%` }} />}
            <div className="replay-close-plot">
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                {points.map((point, index) => {
                  const previous = points[index - 1];
                  return point && previous
                    ? <line key={index} x1={previous.x} y1={previous.y} x2={point.x} y2={point.y} vectorEffect="non-scaling-stroke" />
                    : null;
                })}
              </svg>
              {points.map((point, index) => point && <span className="replay-close-point" key={index} style={{ left: `${point.x}%`, top: `${point.y}%` }} />)}
            </div>
            <div className="replay-volume-plot" style={{ gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` }}>
              {pool.candles.map((candle, index) => (
                <div className="replay-volume-slot" key={result.intervals[index].start}>
                  {candle.status === 'observed' && <span className="replay-volume-bar" style={{ height: `${candle.volumeUsd / maxVolume * 100}%` }} />}
                  {candle.status === 'no_trade_data' && <span className="replay-volume-zero" />}
                </div>
              ))}
            </div>
            <div className="replay-event-line" style={{ left: `${eventOffset}%` }} />
          </div>
          <div className="chart-axis replay-times"><span>{clock.format(Date.parse(result.before.startUtc))}</span><span>{clock.format(Date.parse(result.after.endUtc))} UTC</span></div>
        </div>
      </div>
      <SourceCredit provider="coingecko" />
      <p className="form-hint">Gaps indicate intervals without a trade price. See 15-minute data for coverage and exact values.</p>
    </figure>
  );
}

export function ReplayCandleTable({ result, pool }: { result: ReplayResult; pool: ReplayPool }) {
  return (
    <table className="replay-candles">
      <caption className="visually-hidden">15-minute market data for the selected pool</caption>
      <thead><tr><th scope="col">Interval (UTC)</th><th scope="col">Close (USD)</th><th scope="col">Volume (USD)</th></tr></thead>
      <tbody>
        {result.intervals.map(({ start, kind }, index) => {
          const candle = pool.candles[index];
          const interval = `${clock.format(start * 1000)}–${clock.format((start + liveWindowSeconds) * 1000)}`;
          return (
            <tr key={start}>
              <th scope="row"><time dateTime={utc(start)}>{interval}</time>{kind === 'event' && <strong>Event interval</strong>}</th>
              <td>{candle.status === 'observed' ? candle.closeUsd : candleStatus(candle)}</td>
              <td>{candle.status === 'observed' ? replayVolume(candle.volumeUsd) : candle.status === 'no_trade_data' ? replayVolume(0) : '—'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

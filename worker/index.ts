import { bonkCase, recordedCasePath, type PoolEvidence, type RecordedCase } from '../shared/case.ts';
import { liveCheckPath } from '../shared/live-check.ts';
import { replayApiPath } from '../shared/event-replay.ts';
import { handleLiveCheck } from './live-check.ts';
import { handleEventReplay } from './event-replay.ts';
import type { CoinGeckoEnv } from './market-request.ts';

const { poolCount, ...caseDetails } = bonkCase;
const beforeTimestamp = Date.parse(caseDetails.endUtc) / 1000;

// Source: “GERÇEK VERİ DENEMESİ” in long-tail-100-fikir.txt.
const pools: Omit<PoolEvidence, 'sourceUrl'>[] = [
  {
    address: '5zpyutJu9ee6jFymDGoK7F6S5Kczqtc9FomP3ueKuyA9',
    openUsd: '0.0000018941588442375813',
    highUsd: '0.0000019305586564535427',
    volumeUsd: 13479.31,
  },
  {
    address: 'AtcGozT6i1GR3wJAjVwRwmt7qbHqZrBUqKs2DcMAKoVe',
    openUsd: '0.0000018982798338111388',
    highUsd: '0.0000019088277006230223',
    volumeUsd: 526.21,
  },
  {
    address: '3ne4mWqdYuNiYrYZC9TrA3FcfuFdErghH97vNPbjicr1',
    openUsd: '0.0000018943148109517505',
    highUsd: '0.000001895286783352484',
    volumeUsd: 11,
  },
];

const recordedCase: RecordedCase = {
  ...caseDetails,
  pools: pools.map((pool) => ({
    ...pool,
    sourceUrl: `https://api.geckoterminal.com/api/v2/networks/solana/pools/${pool.address}/ohlcv/minute?aggregate=15&limit=96&currency=usd&token=base&before_timestamp=${beforeTimestamp}`,
  })),
};

export default {
  fetch(request: Request, env: CoinGeckoEnv): Response | Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === liveCheckPath || pathname === replayApiPath) {
      const workerCaches = globalThis.caches as (CacheStorage & { default: Cache }) | undefined;
      const handler = pathname === liveCheckPath ? handleLiveCheck : handleEventReplay;
      return handler(request, env, workerCaches?.default);
    }

    if (pathname !== recordedCasePath) {
      return Response.json({ error: 'Case not found' }, { status: 404 });
    }

    if (request.method !== 'GET') {
      return Response.json({ error: 'Method not allowed' }, {
        status: 405,
        headers: { Allow: 'GET' },
      });
    }

    return Response.json(recordedCase);
  },
};

import type { LiveCheckError } from '../shared/live-check.ts';
import { CoinGeckoError, type CoinGeckoPlan } from './coingecko.ts';

export interface CoinGeckoEnv {
  COINGECKO_API_KEY?: string;
  COINGECKO_API_PLAN?: string;
}

export type MarketCache = Pick<Cache, 'match' | 'put'>;

export function coinGeckoConfig(env: CoinGeckoEnv): { apiKey: string; plan: CoinGeckoPlan } | null {
  const apiKey = env.COINGECKO_API_KEY?.trim();
  const plan = env.COINGECKO_API_PLAN?.trim().toLowerCase() || 'pro';
  return apiKey && (plan === 'pro' || plan === 'demo') ? { apiKey, plan } : null;
}

export function problem(status: number, code: string, message: string, headers?: HeadersInit) {
  const error: LiveCheckError = { error: { code, message } };
  return Response.json(error, { status, headers });
}

export function providerProblem(error: unknown) {
  const code = error instanceof CoinGeckoError ? error.code : 'provider_unavailable';
  if (code === 'provider_rate_limit') return problem(503, code, 'CoinGecko is rate limiting requests. Try again shortly.');
  return problem(502, code, 'CoinGecko pool data is currently unavailable.');
}

export async function cachedEvidence<T>(
  cache: MarketCache | undefined,
  cacheKey: Request,
  load: () => Promise<T>,
  incomplete: (data: T) => boolean,
): Promise<T> {
  try {
    const cached = await cache?.match(cacheKey);
    if (cached) return await cached.json() as T;
  } catch {
    // An unavailable cache should not prevent a live lookup.
  }
  const data = await load();
  const ttl = incomplete(data) ? 20 : 300;
  await cache?.put(cacheKey, Response.json(data, { headers: { 'Cache-Control': `max-age=${ttl}` } })).catch(() => undefined);
  return data;
}

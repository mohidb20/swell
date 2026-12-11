/** CoinGecko's free public API: no key, readable from the browser, rate-limited per visitor. */
import { toDaily } from '../core/markets.ts';
import type { Px } from '../core/markets.ts';

const API = 'https://api.coingecko.com/api/v3';

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const r = await fetch(API + path, { signal }).catch(() => {
    throw new Error('CoinGecko could not be reached');
  });
  if (r.status === 429) throw new Error('CoinGecko is rate-limiting free requests, try again in a minute');
  if (!r.ok) throw new Error(`CoinGecko answered ${r.status}`);
  return r.json() as Promise<T>;
}

export interface CoinHit {
  id: string;
  name: string;
  symbol: string;
}

export const searchCoins = async (q: string, signal?: AbortSignal): Promise<CoinHit[]> =>
  (await get<{ coins: CoinHit[] }>(`/search?query=${encodeURIComponent(q)}`, signal)).coins.slice(0, 8);

export interface Listed extends CoinHit {
  price: number;
  d1: number | null;
  d7: number | null;
  d30: number | null;
  cap: number;
}

export async function topCoins(): Promise<Listed[]> {
  const j = await get<{ id: string; name: string; symbol: string; current_price: number; market_cap: number; price_change_percentage_24h_in_currency: number | null; price_change_percentage_7d_in_currency: number | null; price_change_percentage_30d_in_currency: number | null }[]>(
    '/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=20&page=1&price_change_percentage=24h,7d,30d',
  );
  const pc = (x: number | null) => (x == null ? null : x / 100);
  return j.map((c) => ({ id: c.id, name: c.name, symbol: c.symbol.toUpperCase(), price: c.current_price, cap: c.market_cap, d1: pc(c.price_change_percentage_24h_in_currency), d7: pc(c.price_change_percentage_7d_in_currency), d30: pc(c.price_change_percentage_30d_in_currency) }));
}

export interface Coin extends CoinHit {
  price: number;
  cap: number;
  ath: number;
  athDate: string;
  /** Daily closes, last 12 months. */
  history: Px[];
}

export async function coin(id: string): Promise<Coin | null> {
  const [info, chart] = await Promise.all([
    get<{ id?: string; name: string; symbol: string; market_data: { current_price: { usd: number }; market_cap: { usd: number }; ath: { usd: number }; ath_date: { usd: string } } }>(
      `/coins/${encodeURIComponent(id)}?localization=false&tickers=false&community_data=false&developer_data=false`,
    ).catch((e: Error) => (/answered 404/.test(e.message) ? null : Promise.reject(e))),
    get<{ prices: [number, number][] }>(`/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=365&interval=daily`).catch((e: Error) => (/answered 404/.test(e.message) ? null : Promise.reject(e))),
  ]);
  if (!info || !chart) return null;
  const m = info.market_data;
  return { id, name: info.name, symbol: info.symbol.toUpperCase(), price: m.current_price.usd, cap: m.market_cap.usd, ath: m.ath.usd, athDate: m.ath_date.usd.slice(0, 10), history: toDaily(chart.prices) };
}

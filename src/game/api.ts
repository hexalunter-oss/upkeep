import { fromApi, type ApiCard } from '../engine/cards';
import type { CardDef, Color } from '../engine/types';
import { kv } from './store';

/**
 * Card data and images come live from Scryfall (https://scryfall.com/docs/api). Nothing is bundled.
 * Searches are limited to two a second, so requests queue, and results are kept for a week.
 */
const ROOT = 'https://api.scryfall.com';
const GAP = 550, WEEK = 7 * 864e5;
let chain: Promise<unknown> = Promise.resolve();
let last = 0;

export class ApiError extends Error {}

const pause = (ms: number) => new Promise(r => setTimeout(r, ms));
function request(url: string): Promise<{ data: ApiCard[]; has_more?: boolean; next_page?: string }> {
  const job = chain.then(async () => {
    for (let n = 0; n < 4; n++) {
      await pause(Math.max(0, last + GAP - Date.now()));
      last = Date.now();
      let r: Response;
      try { r = await fetch(url, { headers: { Accept: 'application/json;q=0.9,*/*;q=0.8' } }); } catch { if (n === 3) throw new ApiError('Couldn’t reach the card database. Check your connection and try again.'); await pause(800 * (n + 1)); continue; }
      if (r.status === 404) return { data: [] };
      if (r.status === 429 || r.status >= 500) { await pause(1500 * (n + 1)); continue; }
      if (!r.ok) throw new ApiError(`The card database refused that search (${r.status}).`);
      return r.json();
    }
    throw new ApiError('The card database is busy. Wait a moment and try again.');
  });
  chain = job.catch(() => {});
  return job;
}

const KEEP = ['id', 'name', 'mana_cost', 'cmc', 'type_line', 'oracle_text', 'power', 'toughness', 'loyalty', 'colors', 'color_identity', 'rarity', 'edhrec_rank', 'artist', 'scryfall_uri', 'layout'] as const;
function slim(c: ApiCard): ApiCard {
  const o: Record<string, unknown> = {};
  for (const k of KEEP) if (c[k] !== undefined) o[k] = c[k];
  if (c.image_uris) o.image_uris = { small: c.image_uris.small, normal: c.image_uris.normal, art_crop: c.image_uris.art_crop };
  return o as unknown as ApiCard;
}

const live = new Map<string, Promise<CardDef[]>>();
/** Runs a search, up to `pages` pages of 175, most-played cards first. */
export function search(q: string, pages = 1): Promise<CardDef[]> {
  const key = `q2:${pages}:${q}`;
  const hit = live.get(key);
  if (hit) return hit;
  const job = (async () => {
    const old = await kv.get<{ at: number; cards: ApiCard[] }>(key);
    if (old && Date.now() - old.at < WEEK && old.cards.length) return old.cards.map(fromApi);
    const cards: ApiCard[] = [];
    let url: string | undefined = `${ROOT}/cards/search?${new URLSearchParams({ q, order: 'edhrec', unique: 'cards' })}`;
    try {
      for (let n = 0; n < pages && url; n++) {
        const r: Awaited<ReturnType<typeof request>> = await request(url);
        cards.push(...r.data.filter(c => c.layout === 'normal' || c.layout === undefined).map(slim));
        url = r.has_more ? r.next_page : undefined;
      }
    } catch (e) {
      // An out-of-date copy beats no game.
      if (old?.cards.length) return old.cards.map(fromApi);
      throw e;
    }
    void kv.set(key, { at: Date.now(), cards });
    return cards.map(fromApi);
  })();
  live.set(key, job);
  job.catch(() => live.delete(key));
  return job;
}

const BASE = 'game:paper legal:commander -is:funny -is:dfc -is:split -is:flip -t:planeswalker -t:battle -t:saga';
const id = (cs: Color[]) => cs.join('').toLowerCase() || 'c';
const pairs = (cs: Color[]) => cs.flatMap((a, i) => cs.slice(i + 1).map(b => [a, b] as Color[]));

/** Every search a set of colors needs, so progress can be shown. */
function plan(cs: Color[], deep: boolean): { q: string; pages: number }[] {
  const out: { q: string; pages: number }[] = [];
  for (const c of cs) {
    out.push({ q: `${BASE} id=${id([c])} t:creature r<=uncommon`, pages: deep ? 2 : 1 });
    out.push({ q: `${BASE} id=${id([c])} -t:creature -t:land r<=uncommon`, pages: deep ? 2 : 1 });
    out.push({ q: `${BASE} id=${id([c])} -t:land r>=rare`, pages: deep ? 2 : 1 });
  }
  for (const p of pairs(cs)) out.push({ q: `${BASE} id=${id(p)} -t:land`, pages: 1 });
  out.push({ q: `${BASE} id=c -t:land`, pages: 2 });
  out.push({ q: `${BASE} t:land -t:basic id<=${id(cs)}`, pages: 1 });
  return out;
}

/** All cards playable in these colors that this game knows about. */
export async function pool(cs: Color[], opt: { deep?: boolean; onProgress?: (f: number) => void } = {}): Promise<CardDef[]> {
  const jobs = plan(cs, !!opt.deep), total = jobs.length;
  let done = 0;
  const lists = await Promise.all(jobs.map(j => search(j.q, j.pages).then(r => { opt.onProgress?.(++done / total); return r; })));
  return [...new Map(lists.flat().filter(d => d.ci.every(c => cs.includes(c))).map(d => [d.name, d])).values()];
}
export const commanders = (cs: Color[]) => search(`${BASE} is:commander t:creature id=${id(cs)}`, 2);

const BASIC: Record<string, string> = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G', Wastes: 'C' };
export async function basics(): Promise<Record<string, CardDef>> {
  const cards = await search('t:basic t:land -t:snow game:paper -is:funny', 1), out: Record<string, CardDef> = {};
  for (const d of cards) if (BASIC[d.name]) out[BASIC[d.name]] ??= d;
  if (['W', 'U', 'B', 'R', 'G'].some(c => !out[c])) throw new ApiError('The card database didn’t return the basic lands. Try again in a moment.');
  return out;
}

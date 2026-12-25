import { fromApi, type ApiCard } from '../engine/cards';
import type { CardDef, Color } from '../engine/types';
import { fromRow, key, type CardIndex, type FitFile, type Row } from './rows';
import { kv } from './store';

/**
 * Cards come from Scryfall (https://scryfall.com/docs/api). The published site carries a file of every card,
 * refreshed each week by scripts/cards.mts. Without it, the game searches Scryfall live instead, as below.
 * Pictures always come straight from Scryfall.
 *
 * Searches are limited to two a second, so requests queue, and results are kept for a week.
 * Being told to slow down (429) means no requests for 30 seconds, then a gentler pace: see
 * https://scryfall.com/docs/api/rate-limits. Another device on the same connection can cause it.
 */
const ROOT = 'https://api.scryfall.com';
const GAP = 550, BREAK = 31_000, BREAKS = 3, WEEK = 7 * 864e5;
let chain: Promise<unknown> = Promise.resolve();
let last = 0, gap = GAP, worked = false;
/** Goes up when loading is given up on, which drops everything still queued. */
let round = 0;

export class ApiError extends Error {}

const pause = (ms: number) => new Promise(r => setTimeout(r, ms));

let resting = false;
const watchers = new Set<() => void>();
/** Whether the card database has asked for a break, so the screen can say so. */
export const rest = { on: () => resting, watch: (f: () => void) => { watchers.add(f); return () => { watchers.delete(f); }; } };
async function takeBreak() {
  const set = (v: boolean) => { resting = v; watchers.forEach(f => f()); };
  gap = Math.min(gap * 2, GAP * 4);
  set(true);
  // Uneven, so two devices that were stopped together don't start together.
  await pause(BREAK + Math.random() * 9000);
  set(false);
}

type Page = { data: ApiCard[]; has_more?: boolean; next_page?: string };
function request(url: string): Promise<Page> {
  const mine = round;
  const job = chain.then(async (): Promise<Page> => {
    for (let breaks = 0, slips = 0; ;) {
      if (mine !== round) throw new ApiError('Loading stopped. Try again in a moment.');
      await pause(Math.max(0, last + gap - Date.now()));
      last = Date.now();
      let status = 0;
      try {
        const r = await fetch(url, { headers: { Accept: 'application/json;q=0.9,*/*;q=0.8' } });
        status = r.status;
        if (status === 404) return { data: [] };
        if (r.ok) { const page = await r.json() as Page; worked = true; return page; }
      } catch { /* no connection, or the reply was cut off */ }
      if (status >= 400 && status < 500 && status !== 429) { round++; throw new ApiError(`The card database refused that search (${status}).`); }
      if (status !== 429 && ++slips < 3) { await pause(800 * slips); continue; }
      // Browsers can hide a refusal's status, so going quiet partway through counts as one too.
      const limited = status === 429 || (!status && worked && navigator.onLine);
      if (limited && breaks++ < BREAKS) { slips = 0; await takeBreak(); continue; }
      round++;
      throw new ApiError(status ? 'The card database is busy. Wait a minute and try again.' : 'Couldn’t reach the card database. Check your connection and try again.');
    }
  });
  chain = job.catch(() => {});
  return job;
}

const KEEP = ['id', 'name', 'mana_cost', 'cmc', 'type_line', 'oracle_text', 'power', 'toughness', 'loyalty', 'colors', 'color_identity', 'rarity', 'edhrec_rank', 'scryfall_uri', 'layout'] as const;
function slim(c: ApiCard): ApiCard {
  const o: Record<string, unknown> = {};
  for (const k of KEEP) if (c[k] !== undefined) o[k] = c[k];
  if (c.image_uris) { const { grid, thumb, display, jpeg, normal } = c.image_uris; o.image_uris = { grid, thumb, display, jpeg: jpeg ?? normal }; }
  return o as unknown as ApiCard;
}

const live = new Map<string, Promise<CardDef[]>>();
/** Runs a search, up to `pages` pages of 175, most-played cards first. */
export function search(q: string, pages = 1): Promise<CardDef[]> {
  const key = `q3:${pages}:${q}`;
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

/* ---------- the published card files ---------- */

let index: Promise<CardIndex | null> | undefined;
/** Every card, prepared when the site was published. Missing when the game is opened as a file, or while developing. */
const cardIndex = () => (index ??= (location.protocol === 'file:' ? Promise.resolve(null) : fetch('cards/index.json').then(r => (r.ok ? r.json() as Promise<CardIndex> : null))).catch(() => null));
const shelves = new Map<string, Promise<CardDef[]>>();
function shelf(k: string, byHand: boolean): Promise<CardDef[]> {
  const name = byHand ? `${k}-more` : k, hit = shelves.get(name);
  if (hit) return hit;
  const job = (async () => {
    for (let n = 0; ; n++) {
      try { const r = await fetch(`cards/${name}.json`); if (r.ok) return (await r.json() as Row[]).map(x => fromRow(x, k)); } catch { /* try again below */ }
      if (n === 2) throw new ApiError('Couldn’t load the cards. Check your connection and try again.');
      await pause(700 * (n + 1));
    }
  })();
  shelves.set(name, job); job.catch(() => shelves.delete(name));
  return job;
}
/** Every combination of these colors, colorless included. */
const within = (cs: Color[]) => cs.reduce<Color[][]>((all, c) => [...all, ...all.map(x => [...x, c])], [[]]).map(key);

export interface Want { byHand?: boolean; onProgress?: (f: number) => void }
/** All cards playable in these colors: the ones the game runs by itself, plus the rest when `byHand` is set. */
export async function pool(cs: Color[], opt: Want & { deep?: boolean } = {}): Promise<CardDef[]> {
  const ix = await cardIndex();
  if (!ix) return searched(cs, opt);
  const jobs = within(cs).flatMap(k => [ix.counts[k]?.[0] ? [k, false] as const : null, opt.byHand && ix.counts[k]?.[1] ? [k, true] as const : null]).filter(x => x !== null);
  let done = 0;
  return (await Promise.all(jobs.map(([k, more]) => shelf(k, more).then(r => { opt.onProgress?.(++done / jobs.length); return r; })))).flat();
}
/** How many cards these colors can draw on, or null when that isn't known up front. */
export async function poolSize(cs: Color[], byHand: boolean): Promise<number | null> {
  const ix = await cardIndex();
  return ix && within(cs).reduce((n, k) => n + (ix.counts[k]?.[0] ?? 0) + (byHand ? ix.counts[k]?.[1] ?? 0 : 0), 0);
}
const fitFiles = new Map<string, Promise<FitFile | null>>();
/** The cards that go best with a commander, best first, with a short reason. Empty when nothing's been published for it. */
export async function matches(commander: CardDef): Promise<Map<string, { place: number; why: string }>> {
  const ix = await cardIndex(), k = key(commander.ci), out = new Map<string, { place: number; why: string }>();
  if (!ix) return out;
  if (!fitFiles.has(k)) fitFiles.set(k, fetch(`cards/${k}-fit.json`).then(r => (r.ok ? r.json() as Promise<FitFile> : null)).catch(() => null));
  const file = await fitFiles.get(k)!;
  if (!file) fitFiles.delete(k);
  file?.of[commander.name]?.forEach(([name, why], place) => out.set(name, { place, why: file.why[why] ?? '' }));
  return out;
}
const leads = (d: CardDef) => d.types.includes('creature') && (d.supers.includes('legendary') || /can be your commander/i.test(d.text));
export async function commanders(cs: Color[], byHand = false): Promise<CardDef[]> {
  const ix = await cardIndex(), k = key(cs);
  if (!ix) return search(`${BASE} is:commander t:creature id=${id(cs)}`, 2);
  const lists = await Promise.all([shelf(k, false), byHand && ix.counts[k]?.[1] ? shelf(k, true) : []]);
  return lists.flat().filter(leads);
}

/** The same by live search, a page or two at a time. Slower and shallower, but it needs nothing published. */
async function searched(cs: Color[], opt: { deep?: boolean; onProgress?: (f: number) => void }): Promise<CardDef[]> {
  const jobs = plan(cs, !!opt.deep), total = jobs.length;
  let done = 0;
  const lists = await Promise.all(jobs.map(j => search(j.q, j.pages).then(r => { opt.onProgress?.(++done / total); return r; })));
  return [...new Map(lists.flat().filter(d => d.ci.every(c => cs.includes(c))).map(d => [d.name, d])).values()];
}

const BASIC: Record<string, string> = { Plains: 'W', Island: 'U', Swamp: 'B', Mountain: 'R', Forest: 'G', Wastes: 'C' };
export async function basics(): Promise<Record<string, CardDef>> {
  const ix = await cardIndex(), cards = ix ? ix.basics.map(r => fromRow(r, (BASIC[r[0]] ?? 'C').toLowerCase())) : await search('t:basic t:land -t:snow game:paper -is:funny', 1), out: Record<string, CardDef> = {};
  for (const d of cards) if (BASIC[d.name]) out[BASIC[d.name]] ??= d;
  if (['W', 'U', 'B', 'R', 'G'].some(c => !out[c])) throw new ApiError('The card database didn’t return the basic lands. Try again in a moment.');
  return out;
}

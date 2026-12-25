/**
 * Prepares every Commander-legal card for the game. Runs when the site is published (see .github/workflows).
 *
 * Scryfall asks projects that need lots of cards to use its bulk files rather than thousands of searches:
 * https://scryfall.com/docs/api/bulk-data. This reads the "Oracle Cards" file (one entry per card), sorts out
 * which cards the game can run by itself, and writes small files split by color identity into dist/cards.
 *
 * It also works out the cards that go best with each commander, in scripts/compat.mts.
 *
 *   npm run cards                              download and write
 *   npm run cards -- cards.jsonl tags.jsonl    use files already on disk
 *   npm run cards -- --check                   also report how well the pairings match official decks
 */
import { createReadStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { fromApi, type ApiCard } from '../src/engine/cards.ts';
import { fromRow, key, toRow, type CardIndex, type FitFile, type Row } from '../src/game/rows.ts';
import { compat, type Item, type Tag } from './compat.mts';
import { readerStamp } from './reader.mts';

const OUT = 'dist/cards', AGENT = { 'User-Agent': 'commander-tower-game/1.0', Accept: 'application/json;q=0.9,*/*;q=0.8' };
type Full = ApiCard & { legalities?: Record<string, string>; games?: string[]; set_type?: string; oracle_id?: string; keywords?: string[] };
const files = process.argv.slice(2).filter(a => !a.startsWith('--')), check = process.argv.includes('--check');

async function get(url: string): Promise<Response> {
  for (let n = 1; ; n++) {
    const r = await fetch(url, { headers: AGENT }).catch((e: Error) => e);
    if (r instanceof Response && r.ok) return r;
    const why = r instanceof Response ? `${r.status} ${(await r.text()).slice(0, 200)}` : `${r.message} ${(r.cause as Error | undefined)?.message ?? ''}`;
    if (n === 4) throw new Error(`Couldn't fetch ${url}: ${why}`);
    // Being told to slow down means waiting at least 30 seconds.
    await new Promise(ok => setTimeout(ok, 35_000 * n));
  }
}
async function source(type: string, file?: string): Promise<NodeJS.ReadableStream> {
  if (file) return file.endsWith('.gz') ? createReadStream(file).pipe(createGunzip()) : createReadStream(file);
  const list = await (await get('https://api.scryfall.com/bulk-data')).json() as { data: { type: string; jsonl_download_uri?: string }[] };
  const url = list.data.find(b => b.type === type)?.jsonl_download_uri;
  if (!url) throw new Error(`Scryfall no longer lists the ${type} file where this expects it.`);
  const r = await get(url), body = Readable.fromWeb(r.body as never);
  return r.headers.get('content-encoding') === 'gzip' ? body : body.pipe(createGunzip());
}

const usable = (c: Full) => c.legalities?.commander === 'legal' && (c.games?.includes('paper') ?? true) && (c.layout ?? 'normal') === 'normal' && !!c.image_uris
  && !/Planeswalker|Battle|Saga/.test(c.type_line ?? '') && !['funny', 'memorabilia', 'token'].includes(c.set_type ?? '');

const auto = new Map<string, Row[]>(), more = new Map<string, Row[]>(), basics: Row[] = [], names = new Set<string>(), items: Item[] = [];
let seen = 0, odd = 0, hand = 0;
for await (const line of createInterface({ input: await source('oracle_cards', files[0]), crlfDelay: Infinity })) {
  if (!line.startsWith('{')) continue;
  const c = JSON.parse(line) as Full; seen++;
  // Every legal card helps find patterns, even those the game leaves out.
  const item: Item | null = c.legalities?.commander === 'legal' && c.oracle_id && !/\bLand\b/.test(c.type_line ?? '') ? { oid: c.oracle_id, name: c.name, type: c.type_line ?? '', ci: c.color_identity ?? [], keywords: c.keywords ?? [], rank: c.edhrec_rank ?? 32000, pick: false, lead: false } : null;
  if (item) items.push(item);
  if (!usable(c) || names.has(c.name)) continue;
  const row = toRow(c); if (!row) { odd++; continue; }
  names.add(c.name);
  if (/^Basic Land/.test(c.type_line ?? '') && !/Snow/.test(c.type_line ?? '')) { basics.push(row); continue; }
  const d = fromApi(c), to = d.left.length ? more : auto, k = key(c.color_identity ?? []);
  if (item) { item.pick = !d.left.length; item.lead = d.types.includes('creature') && (d.supers.includes('legendary') || /can be your commander/i.test(d.text)); }
  // What the game can't run by itself stays out, except commanders: you pick those knowing what's left to you.
  if (d.left.length) { hand++; if (!item?.lead) continue; } else row.push([d.ab, d.kw, d.kwN, d.tags]);
  if (to.has(k)) to.get(k)!.push(row); else to.set(k, [row]);
}

const total = names.size, runs = [...auto.values()].reduce((n, l) => n + l.length, 0);
// Something is badly wrong with the file or the reader if these drop. Better to keep the site as it was.
if (total < 20_000 || runs < 18_000 || basics.length < 5 || odd > total / 20) throw new Error(`Only ${total} cards (${runs} automatic, ${basics.length} basics, ${odd} without the usual pictures) out of ${seen}. Not publishing that.`);
const [sample] = auto.get('w')!; if (fromRow(sample, 'w').left.length) throw new Error('A card changed on its way through the file.');

await mkdir(OUT, { recursive: true });
const counts: CardIndex['counts'] = {};
for (const k of new Set([...auto.keys(), ...more.keys()])) {
  const a = auto.get(k) ?? [], m = more.get(k) ?? [];
  counts[k] = [a.length, m.length];
  // Most played first.
  for (const [name, list] of [[k, a], [`${k}-more`, m]] as const) await writeFile(`${OUT}/${name}.json`, JSON.stringify(list.sort((x, y) => x[9] - y[9])));
}
// Which cards belong with which commander.
const tags: Tag[] = [];
for await (const line of createInterface({ input: await source('oracle_tags', files[1]), crlfDelay: Infinity })) if (line.startsWith('{')) tags.push(JSON.parse(line) as Tag);
const fit = compat(items, tags, JSON.parse(await readFile(new URL('../data/decks.json', import.meta.url), 'utf8')));
if (check) { const r = fit.check(); console.log(`Against ${r.decks} official decks, a commander's top 25 holds ${r.lift.toFixed(1)}x as many of the deck's real cards as chance would.`); }
let led = 0;
for (const k of Object.keys(counts)) {
  const out: FitFile = { why: [''], of: {} }, say = new Map([['', 0]]);
  for (const c of items) {
    if (!c.lead || key(c.ci) !== k) continue;
    const best = fit.best(c.name); if (!best.length) continue;
    out.of[c.name] = best.map(m => { if (!say.has(m.why)) { say.set(m.why, out.why.length); out.why.push(m.why); } return [m.name, say.get(m.why)!]; }); led++;
  }
  await writeFile(`${OUT}/${k}-fit.json`, JSON.stringify(out));
}
if (led < 1500) throw new Error(`Only found pairings for ${led} commanders. Not publishing that.`);
await writeFile(`${OUT}/index.json`, JSON.stringify({ at: new Date().toISOString().slice(0, 10), v: readerStamp(), counts, basics } satisfies CardIndex));
console.log(`${total} cards from ${seen}: ${runs} run by themselves (${Math.round(100 * runs / total)}%), ${hand} left out, ${odd} skipped for missing pictures. Pairings for ${led} commanders.`);

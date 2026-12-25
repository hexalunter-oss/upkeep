/**
 * Prepares every Commander-legal card for the game. Runs when the site is published (see .github/workflows).
 *
 * Scryfall asks projects that need lots of cards to use its bulk files rather than thousands of searches:
 * https://scryfall.com/docs/api/bulk-data. This reads the "Oracle Cards" file (one entry per card), sorts out
 * which cards the game can run by itself, and writes small files split by color identity into dist/cards.
 *
 *   npm run cards                 download and write
 *   npm run cards -- file.jsonl   use a file already on disk
 */
import { createReadStream } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { createGunzip } from 'node:zlib';
import { fromApi, type ApiCard } from '../src/engine/cards.ts';
import { fromRow, key, toRow, type CardIndex, type Row } from '../src/game/rows.ts';

const OUT = 'dist/cards', AGENT = { 'User-Agent': 'commander-tower-game/1.0', Accept: 'application/json;q=0.9,*/*;q=0.8' };
type Full = ApiCard & { legalities?: Record<string, string>; games?: string[]; set_type?: string };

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
async function source(file?: string): Promise<NodeJS.ReadableStream> {
  if (file) return file.endsWith('.gz') ? createReadStream(file).pipe(createGunzip()) : createReadStream(file);
  const list = await (await get('https://api.scryfall.com/bulk-data')).json() as { data: { type: string; jsonl_download_uri?: string }[] };
  const url = list.data.find(b => b.type === 'oracle_cards')?.jsonl_download_uri;
  if (!url) throw new Error('Scryfall no longer lists the Oracle Cards file where this expects it.');
  const r = await get(url), body = Readable.fromWeb(r.body as never);
  return r.headers.get('content-encoding') === 'gzip' ? body : body.pipe(createGunzip());
}

const usable = (c: Full) => c.legalities?.commander === 'legal' && (c.games?.includes('paper') ?? true) && (c.layout ?? 'normal') === 'normal' && !!c.image_uris
  && !/Planeswalker|Battle|Saga/.test(c.type_line ?? '') && !['funny', 'memorabilia', 'token'].includes(c.set_type ?? '');

const auto = new Map<string, Row[]>(), more = new Map<string, Row[]>(), basics: Row[] = [], names = new Set<string>();
let seen = 0, odd = 0;
for await (const line of createInterface({ input: await source(process.argv[2]), crlfDelay: Infinity })) {
  if (!line.startsWith('{')) continue;
  const c = JSON.parse(line) as Full; seen++;
  if (!usable(c) || names.has(c.name)) continue;
  const row = toRow(c); if (!row) { odd++; continue; }
  names.add(c.name);
  if (/^Basic Land/.test(c.type_line ?? '') && !/Snow/.test(c.type_line ?? '')) { basics.push(row); continue; }
  const to = fromApi(c).left.length ? more : auto, k = key(c.color_identity ?? []);
  to.set(k, [...(to.get(k) ?? []), row]);
}

const total = names.size, runs = [...auto.values()].reduce((n, l) => n + l.length, 0);
// Something is badly wrong with the file or the reader if these drop. Better to keep the site as it was.
if (total < 20_000 || runs < 6_000 || basics.length < 5 || odd > total / 20) throw new Error(`Only ${total} cards (${runs} automatic, ${basics.length} basics, ${odd} without the usual pictures) out of ${seen}. Not publishing that.`);
const [sample] = auto.get('w')!; if (fromRow(sample, 'w').left.length) throw new Error('A card changed on its way through the file.');

await mkdir(OUT, { recursive: true });
const counts: CardIndex['counts'] = {};
for (const k of new Set([...auto.keys(), ...more.keys()])) {
  const a = auto.get(k) ?? [], m = more.get(k) ?? [];
  counts[k] = [a.length, m.length];
  // Most played first.
  for (const [name, list] of [[k, a], [`${k}-more`, m]] as const) await writeFile(`${OUT}/${name}.json`, JSON.stringify(list.sort((x, y) => x[9] - y[9])));
}
await writeFile(`${OUT}/index.json`, JSON.stringify({ at: new Date().toISOString().slice(0, 10), counts, basics } satisfies CardIndex));
console.log(`${total} cards from ${seen}: ${runs} run by themselves (${Math.round(100 * runs / total)}%), ${total - runs - basics.length} partly by hand, ${odd} skipped for missing pictures.`);

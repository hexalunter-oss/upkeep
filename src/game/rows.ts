import type { ApiCard, Reading } from '../engine/cards';
import { makeDef } from '../engine/cards';
import type { CardDef, Color } from '../engine/types';

/**
 * The compact card files the site publishes beside itself, one per color identity. Each card is a short row.
 * Pictures are stored once, as the part of the address every size shares.
 */
export type Row = [name: string, mana: string, cmc: number, type: string, text: string, power: string, tough: string, colors: string, rarity: number, rank: number, pic: string, page: string, read?: Reading];
/** `v` marks which version of the rules engine did the reading in these files. */
export interface CardIndex { at: string; v?: string; counts: Record<string, [auto: number, more: number]>; basics: Row[] }

/** The cards that go best with each commander, best first, and why. */
export interface FitFile { why: string[]; of: Record<string, [card: string, why: number][]> }

const RARITY = ['common', 'uncommon', 'rare', 'mythic'], PICS = 'https://cards.scryfall.io/', PAGE = 'https://scryfall.com/card/';
export const key = (cs: readonly string[]) => ['W', 'U', 'B', 'R', 'G'].filter(c => cs.includes(c)).join('').toLowerCase() || 'c';

export function toRow(c: ApiCard): Row | null {
  const u = c.image_uris; if (!u?.grid?.startsWith(`${PICS}grid/`)) return null;
  const pic = u.grid.slice(PICS.length + 5);
  // Never assume an address: only shorten it when every size really does share this part.
  if (u.thumb !== `${PICS}thumb/${pic}` || u.display !== `${PICS}display/${pic}`) return null;
  return [c.name, c.mana_cost ?? '', c.cmc ?? 0, c.type_line ?? '', c.oracle_text ?? '', c.power ?? '', c.toughness ?? '', (c.colors ?? []).join(''), Math.max(0, RARITY.indexOf(c.rarity ?? 'common')), c.edhrec_rank ?? 99999, pic, (c.scryfall_uri ?? '').replace(PAGE, '').split('?')[0]];
}
declare const __READER__: string | undefined;
export const READER = typeof __READER__ === 'string' ? __READER__ : '';
/** A card from its row. With `trust`, the reading that came with it is used, which is far quicker than reading it again. */
export function fromRow(r: Row, identity: string, trust = false): CardDef {
  const [name, mana, cmc, type, text, power, tough, colors, rarity, rank, pic, page, read] = r;
  return makeDef({
    id: pic.match(/[0-9a-f-]{36}/)?.[0] ?? name, name, mana, cmc, type, text, power: power || undefined, tough: tough || undefined, colors: [...colors] as Color[],
    ci: identity === 'c' ? [] : [...identity.toUpperCase()] as Color[], rarity: RARITY[rarity], rank,
    img: `${PICS}grid/${pic}`, imgSmall: `${PICS}thumb/${pic}`, imgBig: `${PICS}display/${pic}`, uri: page ? PAGE + page : '',
  }, trust ? read : undefined);
}

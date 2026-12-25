export type Color = 'W' | 'U' | 'B' | 'R' | 'G';
export const COLORS: Color[] = ['W', 'U', 'B', 'R', 'G'];

/* ---------- What the rules-text reader produces ---------- */

export type Cmp = ['>=' | '<=' | '=', number];

/** One alternative of a noun phrase, e.g. "nontoken artifact creature". */
export interface Atom {
  types?: string[]; subs?: string[]; supers?: string[]; not?: string[];
  colors?: Color[]; colorless?: boolean; multi?: boolean;
}
export interface Filter {
  any: Atom[];
  ctrl?: 'you' | 'opp' | 'that' | 'notyou';
  other?: boolean; kw?: string; noKw?: string;
  pow?: Cmp; tou?: Cmp; cmc?: Cmp; cmcX?: boolean;
  tapped?: boolean; attacking?: boolean; blocking?: boolean; combat?: boolean; token?: boolean; cmdr?: boolean;
  counter?: string; damaged?: boolean; attached?: boolean;
}

export interface TargetSpec {
  what: 'obj' | 'player' | 'any' | 'spell' | 'gy';
  f?: Filter; who?: 'opp' | 'any' | 'you'; min: number; max: number; other?: boolean;
}

export type Sel =
  | { k: 'target'; i: number } | { k: 'self' } | { k: 'it' } | { k: 'attached' }
  | { k: 'all'; f: Filter } | { k: 'pick'; f: Filter; n: number };
export type Who = 'you' | 'opps' | 'all' | 'that' | 'ctrl' | 'defender' | { t: number };

export type Amount =
  | number | { k: 'X' } | { k: 'that' }
  | { k: 'count'; f: Filter; zone: 'bf' | 'gy' | 'hand'; mul: number; plus?: number }
  | { k: 'stat'; s: 'power' | 'toughness' | 'cmc'; of: Sel }
  | { k: 'opps'; mul: number } | { k: 'devotion'; c: string } | { k: 'maxpow' } | { k: 'counters'; of: Sel; c: string };

export interface TokenSpec {
  name: string; p?: number; t?: number; types: string[]; subs: string[]; colors: Color[]; kw: string[]; text?: string;
}

export type Cond =
  | { c: 'control'; f: Filter; n: number } | { c: 'life'; n: number; op: '>=' | '<=' }
  | { c: 'attacked' } | { c: 'died' } | { c: 'yourTurn' } | { c: 'notYourTurn' } | { c: 'gained' } | { c: 'kicked' }
  | { c: 'gy'; f: Filter; n: number } | { c: 'cast'; n: number } | { c: 'hand'; n: number; op: '>=' | '<=' }
  | { c: 'lostLife' } | { c: 'selfAttacking' } | { c: 'hasCounter' } | { c: 'monstrous' } | { c: 'wasCast' } | { c: 'fresh' };

export type Eff =
  | { op: 'draw'; n: Amount; who: Who } | { op: 'discard'; n: Amount; who: Who; rand?: boolean; all?: boolean }
  | { op: 'dmg'; n: Amount; o?: Sel; who?: Who; src?: Sel }
  | { op: 'destroy' | 'exile' | 'bounce' | 'tap' | 'untap' | 'sac' | 'copy' | 'stun' | 'noblock' | 'goad' | 'totop' | 'tobottom' | 'detain' | 'back' | 'shufflein' | 'protect'; o: Sel; until?: boolean; hard?: boolean }
  | { op: 'life'; n: Amount; who: Who; lose?: boolean }
  | { op: 'token'; n: Amount; tok: TokenSpec; who: Who; tapped?: boolean; attacking?: boolean }
  | { op: 'ctr'; o: Sel; kind: string; n: Amount }
  | { op: 'pump'; o: Sel; p: Amount; t: Amount; np?: boolean; nt?: boolean; kw: string[]; forever?: boolean }
  | { op: 'search'; f: Filter; n: number; dest: 'bf' | 'hand' | 'top'; tapped?: boolean; who?: Who }
  | { op: 'mill' | 'scry' | 'surveil' | 'impulse'; n: Amount; who?: Who; long?: boolean }
  | { op: 'look'; n: Amount; take: number; f?: Filter; rest: 'bottom' | 'gy'; dest?: 'hand' | 'bf'; tapped?: boolean; all?: boolean }
  | { op: 'gy'; o: Sel; dest: 'hand' | 'bf' | 'top'; tapped?: boolean; mine?: boolean }
  | { op: 'edict'; who: Who; f: Filter; n: Amount } | { op: 'fight'; a: Sel; b: Sel }
  | { op: 'counter'; unless?: number } | { op: 'mana'; opts: string[]; n: Amount }
  | { op: 'control'; o: Sel; eot?: boolean } | { op: 'blink'; o: Sel }
  | { op: 'proliferate' | 'investigate' | 'fog' | 'extraLand' | 'explore' | 'shuffle' | 'monstrous' | 'populate' | 'handToLand' }
  | { op: 'exilegy'; who: Who } | { op: 'wheel'; n: number; who: Who }
  | { op: 'attach'; o: Sel } | { op: 'regen'; o: Sel } | { op: 'exileIfDies'; o: Sel } | { op: 'seize'; f: Filter; who: Who; exile?: boolean } | { op: 'later'; at: 'end' | 'upkeep'; do: Eff[] } | { op: 'amass'; n: Amount; sub: string } | { op: 'bolster'; n: Amount } | { op: 'tick'; c: string } | { op: 'byhand'; text: string } | { op: 'toplook'; n: number } | { op: 'cascade' }
  | { op: 'may'; do: Eff[]; cost?: Cost } | { op: 'if'; c: Cond; do: Eff[]; not?: boolean }
  | { op: 'unlesspay'; mana: string; who: Who; do: Eff[] };

export interface Cost {
  mana?: string; tap?: boolean; sacSelf?: boolean; sac?: Filter; life?: number; discard?: number; discardSelf?: boolean;
  removeCtr?: { c: string; n: number }; exileSelfGy?: boolean; tapOther?: { f: Filter; n: number };
}

export interface Body { targets: TargetSpec[]; do: Eff[] }

export type Event =
  | { e: 'enters'; f?: Filter; self?: boolean } | { e: 'dies'; f?: Filter; self?: boolean; attached?: boolean }
  | { e: 'attacks'; f?: Filter; self?: boolean; attached?: boolean; alone?: boolean; with?: number } | { e: 'blocks'; self?: boolean; f?: Filter } | { e: 'blocked'; self?: boolean; f?: Filter }
  | { e: 'hits'; f?: Filter; self?: boolean; attached?: boolean } | { e: 'leaves'; f?: Filter; self?: boolean }
  | { e: 'cast'; f: Filter; who: 'you' | 'opp' | 'any'; nth?: number; away?: boolean; notHand?: boolean; at?: Filter } | { e: 'upkeep' | 'end' | 'combat' | 'drawstep' | 'main' | 'main2'; who: 'you' | 'opp' | 'any' }
  | { e: 'draw'; who: 'you' | 'opp'; nth?: number } | { e: 'gain' } | { e: 'youattack'; n?: number; power?: number } | { e: 'scry' } | { e: 'sac'; f?: Filter } | { e: 'discard'; who: 'you' | 'opp' }
  | { e: 'damaged' } | { e: 'tapped'; self?: boolean } | { e: 'loselife'; who: 'opp' } | { e: 'counters' } | { e: 'castself' }
  | { e: 'cycle'; any?: boolean } | { e: 'targeted'; by: 'you' | 'opp' | 'any'; spell?: boolean } | { e: 'unblocked' | 'untapped' | 'hitc' | 'blkc' | 'blkdc' | 'monstrous'; self: true };

export interface Static {
  k: 'static';
  s: 'pump' | 'cda' | 'cost' | 'extraLand' | 'etbTapped' | 'etbCounters' | 'noMaxHand' | 'cant' | 'mustAttack' | 'noUntap' | 'grantMana' | 'extraDraw' | 'steal' | 'god';
  on?: 'self' | 'attached' | Filter;
  p?: Amount; t?: Amount; np?: boolean; nt?: boolean; kw?: string[]; cond?: Cond;
  n?: Amount; f?: Filter; who?: 'you' | 'opp'; counter?: string; cant?: ('attack' | 'block' | 'blocked' | 'activate')[];
  unless?: { f?: Filter; n?: number; life?: number; opps?: number; reveal?: boolean }; opts?: string[];
}

export type Ability =
  | ({ k: 'spell'; modes?: { min: number; max: number; list: Body[]; labels: string[] } } & Body)
  | ({ k: 'trig'; on: Event[]; cond?: Cond; once?: boolean; modes?: { min: number; max: number; list: Body[]; labels: string[] }; text: string } & Body)
  | ({ k: 'act'; cost: Cost; sorcery?: boolean; once?: boolean; early?: boolean; cond?: Cond; from?: 'hand' | 'gy'; mana?: boolean; equip?: boolean; crew?: number; text: string } & Body)
  | Static
  | { k: 'alt'; from: 'gy'; cost: string }
  | { k: 'kicker'; cost: string; back?: boolean } | { k: 'addcost'; cost: Cost }
  | { k: 'enchant'; f: Filter; player?: boolean };

/* ---------- Cards ---------- */

export interface CardDef {
  id: string; name: string; mana: string; cmc: number; type: string;
  types: string[]; subs: string[]; supers: string[];
  text: string; power?: string; tough?: string; loyalty?: string;
  colors: Color[]; ci: Color[]; kw: string[]; kwN: Record<string, number>;
  rarity: string; rank: number;
  img: string; imgSmall: string; imgBig: string; uri: string;
  ab: Ability[];
  /** Lines the reader could not turn into rules. Empty means the card runs itself. */
  left: string[];
  tags: string[]; token?: boolean;
}

/* ---------- Live game ---------- */

export type Zone = 'lib' | 'hand' | 'bf' | 'gy' | 'exile' | 'cmd' | 'stack';
export interface Inst {
  id: number; zc: number; token: boolean; def: string; owner: number; ctrl: number; zone: Zone;
  tapped: boolean; sick: boolean; dmg: number; dtDmg: boolean;
  ctr: Record<string, number>;
  eot: { p: number; t: number; kw: string[]; cant: string[]; ctrlBack?: number; regen?: number; exile?: boolean };
  forever: { p: number; t: number; kw: string[] };
  attached: number; cmdr: boolean; atk: number; blk: number; blocked: boolean;
  once: number; goad: number; playUntil: number; kicked: boolean; stun: number; monstrous: boolean; wasCast: boolean; came?: number;
}
export interface Player {
  id: number; name: string; human: boolean; life: number; lost: boolean;
  lib: number[]; hand: number[]; gy: number[]; exile: number[]; cmd: number[];
  mana: Record<string, number>;
  landsLeft: number; tax: Record<number, number>; cdmg: Record<number, number>;
  turns: number; brain: string; skill: number; boons: string[]; discount: number;
  t: { cast: number; drew: number; gained: number; lostLife: number; attacked: number; dealt: number };
  s: { cdmg: number; maxAtk: number; maxCast: number; maxDealt: number; gained: number; drew: number; tokens: number; cmdTurn: number; killed: number };
}
export interface StackItem { id: number; card?: number; name: string; def: string; by: number; body: Body; x: number; tg: Ref[][]; countered?: boolean; text?: string }
export type Ref = { p: number } | { o: number; z: number };

export interface State {
  seed: number; next: number; turn: number; active: number; phase: 'untap' | 'main1' | 'combat' | 'main2' | 'end';
  players: Player[]; inst: Record<number, Inst>; bf: number[]; stack: StackItem[];
  defs: Record<string, CardDef>; died: number; fog: boolean; over: boolean; winner: number;
  links: { src: number; ids: number[] }[];
  start: { life: number; twist: string }; log: LogLine[]; attackDone: boolean;
  /** Set once this turn's combat has begun, so "beginning of combat" happens exactly once. */
  fought?: boolean;
  later?: { at: 'end' | 'upkeep'; not: number; me: number; src: number; it: Ref[]; tg: Ref[][]; amt: number; x: number; do: Eff[] }[];
}
export interface LogLine { n: number; by: number; text: string; card?: string }

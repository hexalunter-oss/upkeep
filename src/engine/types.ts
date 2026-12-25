export type Color = 'W' | 'U' | 'B' | 'R' | 'G';
export const COLORS: Color[] = ['W', 'U', 'B', 'R', 'G'];

/* ---------- What the rules-text reader produces ---------- */

export type Op = '>=' | '<=' | '=' | '<' | '>';
export type Cmp = [Op, number];
export type StatName = 'power' | 'toughness' | 'cmc';

/** One alternative of a noun phrase, e.g. "nontoken artifact creature". */
export interface Atom {
  types?: string[]; subs?: string[]; supers?: string[]; not?: string[];
  colors?: Color[]; colorless?: boolean; multi?: boolean; mono?: boolean;
}
export interface Filter {
  any: Atom[];
  ctrl?: 'you' | 'opp' | 'that' | 'notyou'; own?: 'you' | 'opp';
  other?: boolean; kw?: string; noKw?: string; kwAny?: string[];
  pow?: Cmp; tou?: Cmp; cmc?: Cmp; vs?: { s: StatName; op: Op; n: Amount }[];
  tapped?: boolean; attacking?: boolean; blocking?: boolean; combat?: boolean; unblocked?: boolean; token?: boolean; cmdr?: boolean;
  /** A counter of this kind, or of any kind for "*". `noCounter` is the opposite. */
  counter?: string; noCounter?: string; damaged?: boolean; attached?: boolean;
  /** Matches what was chosen for the source: its creature type or color. */
  chosen?: 'type' | 'color'; notChosen?: 'type' | 'color'; named?: string; notNamed?: string;
  enchanted?: boolean; equipped?: boolean; down?: boolean; fresh?: boolean; attacked?: boolean; hurtBy?: boolean; onSelf?: boolean; onHost?: boolean; xcost?: boolean; small?: number; /** Shares a creature type with your commander. */ kin?: boolean; /** Drawn this turn. */ drawn?: boolean; /** Shares no name with your other creatures or those in your graveyard. */ uniq?: boolean; atYou?: boolean; vsSelf?: boolean;
  /** Has this ability printed on it, e.g. "cycling". */
  text?: string; notIt?: boolean; aims?: Filter | 'you'; single?: boolean; monstrous?: boolean; goaded?: boolean;
}

export interface TargetSpec {
  what: 'obj' | 'player' | 'any' | 'spell' | 'gy' | 'ability';
  f?: Filter; who?: 'opp' | 'any' | 'you' | 'that'; min: number; max: number; other?: boolean;
}

export type Sel =
  | { k: 'target'; i: number } | { k: 'self' } | { k: 'it' } | { k: 'attached' }
  | { k: 'all'; f: Filter; zone?: Zoned } | { k: 'pick'; f: Filter; n: number; up?: boolean; zone?: Zoned; rand?: boolean } | { k: 'set' } | { k: 'linked' } | { k: 'paired' } | { k: 'both'; list: Sel[] } /** What was sacrificed, discarded or exiled to pay for this. */ | { k: 'paid' };
/** While reading only: marks "that creature", which never means the card itself. */
export type That = Extract<Sel, { k: 'it' }> & { that?: boolean };
export type Who = 'you' | 'opps' | 'all' | 'that' | 'ctrl' | 'owner' | 'defender' | 'active' | 'host' | 'chosen' | 'others' | 'rand' | { t: number };

export type Zoned = 'bf' | 'gy' | 'hand' | 'exile' | 'opgy' | 'allgy' | 'linked' | 'set' | 'cmd' | 'it' | 'cmdr';
export type TurnStat = 'cast' | 'drew' | 'gained' | 'lostLife' | 'attacked' | 'dealt' | 'discarded' | 'sacked' | 'entered' | 'left' | 'died' | 'landed' | 'spent' | 'gyleft' | 'descended' | 'crimes' | 'tokens' | 'counters' | 'castNon' | 'castIS' | 'cdealt' | 'lostNon' | 'food' | 'diedAll' | 'artin' | 'crin';
export type Amount =
  | number | { k: 'X' } | { k: 'that' }
  | { k: 'count'; f: Filter; zone: Zoned; mul: number; plus?: number }
  | { k: 'stat'; s: StatName; of: Sel }
  | { k: 'opps'; mul: number } | { k: 'devotion'; c: string } | { k: 'maxpow' } | { k: 'counters'; of: Sel; c: string }
  | { k: 'life' | 'hand' | 'lib' | 'start'; who: Who } | { k: 'pctr'; c: string; who: Who } | { k: 'turn'; s: TurnStat; who: Who }
  | { k: 'top'; s: StatName; f: Filter; zone?: Zoned; min?: boolean } | { k: 'total'; s: StatName; f: Filter; zone?: Zoned }
  | { k: 'kinds'; what: 'types' | 'colors' | 'basics' | 'power' | 'names' | 'cmc'; f: Filter; zone: Zoned }
  | { k: 'sum'; list: Amount[] } | { k: 'mul'; a: Amount; by: number } | { k: 'half'; a: Amount; up: boolean } | { k: 'less'; a: Amount; b: Amount } | { k: 'atmost'; a: Amount; n: number }
  | { k: 'when'; c: Cond; a: Amount; b?: Amount } | { k: 'party' } | { k: 'spent' } | { k: 'colorsSpent' } | { k: 'kicks' } | { k: 'cmdcasts' } | { k: 'speed' } | { k: 'chosenNum' };

export interface TokenSpec {
  name: string; p?: number; t?: number; types: string[]; subs: string[]; colors: Color[]; kw: string[]; text?: string; supers?: string[];
}

/** `it` asks about the thing that set the ability off, rather than the card the ability is on. */
export type Cond = { it?: boolean } & (
  | { c: 'control'; f: Filter; n: number } | { c: 'life'; n: number; op: '>=' | '<=' }
  | { c: 'attacked' } | { c: 'died' } | { c: 'yourTurn' } | { c: 'notYourTurn' } | { c: 'gained' } | { c: 'kicked' }
  | { c: 'gy'; f: Filter; n: number } | { c: 'cast'; n: number } | { c: 'hand'; n: number; op: '>=' | '<=' }
  | { c: 'early'; n: number } | { c: 'lostLife' } | { c: 'selfAttacking' } | { c: 'hasCounter' } | { c: 'monstrous' } | { c: 'wasCast' } | { c: 'fresh' }
  | { c: 'cmp'; a: Amount; op: Op; b: Amount } | { c: 'is'; o: Sel; f: Filter } | { c: 'did' } | { c: 'not'; q: Cond } | { c: 'every' | 'some'; list: Cond[] }
  | { c: 'way'; w: string } | { c: 'from'; z: Zone } | { c: 'monarch'; who: Who | 'none' } | { c: 'blessed' } | { c: 'spentOf'; col: string; n: number }
  | { c: 'main' } | { c: 'firstCombat' } | { c: 'zone'; z: Zone } | { c: 'attachedHost' } | { c: 'bigger' } | { c: 'saddled' } | { c: 'paired' } | { c: 'opp'; q: Cond } | { c: 'upkeep' } | { c: 'combat' } | { c: 'selfAttacked' } | { c: 'ring' } | { c: 'enteredNow' } | { c: 'poisoned'; n: number });

/** Changes to what a permanent is: size, keywords, types, colors, abilities. */
export interface Mods {
  p?: Amount; t?: Amount; np?: boolean; nt?: boolean; set?: { p?: Amount; t?: Amount };
  kw?: string[]; cant?: string[]; lose?: boolean; loseKw?: string[];
  types?: string[]; subs?: string[]; supers?: string[]; colors?: Color[]; addColors?: boolean;
  /** Replaces the card types (or just the creature types) instead of adding to them. */
  only?: boolean; onlySubs?: boolean; /** A copy that keeps the ability that made it one. */ keep?: boolean; notType?: string; allTypes?: boolean; isChosen?: 'type' | 'color';
  ab?: Ability[];
  /** Can't be blocked by these, or except by these. */
  noBy?: Filter[]; onlyBy?: Filter[]; cantBlock?: Filter[]; minBlock?: number;
}
export type Until = 'eot' | 'ever' | 'next' | 'src' | 'combat' | 'tapped' | 'nextEnd';

export type Dest = 'hand' | 'bf' | 'gy' | 'exile' | 'top' | 'bottom' | 'shuffle';
export type Eff =
  | { op: 'draw'; n: Amount; who: Who; mark?: boolean } | { op: 'discard'; n: Amount; who: Who; rand?: boolean; all?: boolean; f?: Filter; up?: boolean }
  | { op: 'dmg'; n: Amount; o?: Sel; who?: Who; src?: Sel }
  | { op: 'destroy' | 'exile' | 'bounce' | 'tap' | 'untap' | 'sac' | 'copy' | 'stun' | 'noblock' | 'goad' | 'totop' | 'tobottom' | 'detain' | 'back' | 'shufflein' | 'protect' | 'uncombat' | 'phase' | 'switch' | 'suspect' | 'faceup' | 'nountap' | 'tapuntap'; o: Sel; until?: boolean; hard?: boolean; mine?: boolean; tapped?: boolean; down?: boolean; n?: Amount; mods?: Mods; plus?: Eff[]; attacking?: boolean; topOrBottom?: boolean; kind?: string }
  | { op: 'life'; n: Amount; who: Who; lose?: boolean }
  | { op: 'token'; n: Amount; tok: TokenSpec; who: Who; tapped?: boolean; attacking?: boolean; pt?: { p: Amount; t: Amount } }
  | { op: 'ctr'; o: Sel; kind: string; n: Amount }
  | { op: 'pump'; o: Sel; p: Amount; t: Amount; np?: boolean; nt?: boolean; kw: string[]; forever?: boolean; mods?: Mods; until?: Until; lose?: string[] }
  | { op: 'search'; f: Filter; n: number; /** They have to share a land type. */ same?: boolean; dest: 'bf' | 'hand' | 'top' | 'gy' | 'exile'; tapped?: boolean; who?: Who; attach?: boolean; also?: { dest: 'bf' | 'hand'; tapped?: boolean  } }
  | { op: 'mill' | 'scry' | 'surveil' | 'impulse'; n: Amount; who?: Who; long?: boolean }
  | { op: 'look'; n: Amount; take: number; f?: Filter; rest: 'bottom' | 'gy'; dest?: 'hand' | 'bf'; tapped?: boolean; all?: boolean }
  | { op: 'gy'; o: Sel; dest: 'hand' | 'bf' | 'top' | 'bottom'; tapped?: boolean; mine?: boolean; plus?: { kind: string; n: number }; attach?: boolean; attacking?: boolean }
  | { op: 'edict'; who: Who; f: Filter; n: Amount; how?: 'exile' | 'bounce' } | { op: 'fight'; a: Sel; b: Sel }
  | { op: 'counter'; unless?: number; x?: Amount; to?: 'exile' | 'hand' | 'top' | 'bottom'; ability?: boolean ; soft?: boolean } | { op: 'mana'; opts: string[]; n: Amount; combo?: boolean; among?: Filter }
  | { op: 'control'; o: Sel; eot?: boolean; src?: boolean; who?: Who } | { op: 'blink'; o: Sel; mine?: boolean; tapped?: boolean }
  | { op: 'proliferate' | 'investigate' | 'fog' | 'extraLand' | 'explore' | 'shuffle' | 'monstrous' | 'populate' | 'handToLand' }
  | { op: 'exilegy'; who: Who } | { op: 'wheel'; n: number; who: Who }
  | { op: 'attach'; o: Sel; what?: Sel } | { op: 'regen'; o: Sel } | { op: 'exileIfDies'; o: Sel } | { op: 'seize'; f: Filter; who: Who; exile?: boolean; n?: number; until?: boolean } | { op: 'later'; at: 'end' | 'upkeep' | 'myend' | 'myupkeep' | 'endcombat' | 'main'; do: Eff[] } | { op: 'amass'; n: Amount; sub: string } | { op: 'bolster'; n: Amount } | { op: 'tick'; c: string } | { op: 'byhand'; text: string } | { op: 'toplook'; n: number } | { op: 'cascade' }
  | { op: 'may'; do: Eff[]; cost?: Cost; else?: Eff[]; any?: boolean } | { op: 'if'; c: Cond; do: Eff[]; not?: boolean; else?: Eff[] }
  | { op: 'unlesspay'; mana?: string; cost?: Cost; who: Who; do: Eff[] ; x?: Amount }
  /** Players' own counters: energy, poison, experience and so on. */
  | { op: 'pctr'; c: string; n: Amount; who: Who }
  | { op: 'as'; who: Who; do: Eff[] } | { op: 'foreach'; o: Sel; do: Eff[] } | { op: 'times'; n: Amount; do: Eff[] } | { op: 'aim'; b: Body }
  | { op: 'modal'; min: number; max: number; list: Body[]; labels: string[]; again?: boolean }
  /** Cards being looked at: put aside, taken from, and the rest sent somewhere. */
  | { op: 'peek'; n: Amount; who?: Who; from?: 'hand' } | { op: 'take'; f?: Filter; n: Amount; up?: boolean; dest: Dest; tapped?: boolean; all?: boolean; opp?: boolean } | { op: 'rest'; dest: Dest }
  | { op: 'put'; o: Sel; dest: Dest; tapped?: boolean; mine?: boolean; plus?: { kind: string; n: number }; down?: boolean } | { op: 'seehand'; who: Who } | { op: 'castcopy'; o: Sel; n?: number } | { op: 'watch'; a: Extract<Ability, { k: 'trig' }>; o?: Sel; once?: boolean; until?: 'eot' | 'ever' }
  | { op: 'dig'; f: Filter; n: number; who?: Who; ex?: boolean } | { op: 'exiletop'; n: Amount; who?: Who; down?: boolean }
  | { op: 'playable'; until: 'eot' | 'next' | 'ever'; free?: boolean; any?: boolean; o?: Sel; cost?: string; f?: Filter } | { op: 'castnow'; o: Sel; free?: boolean; f?: Filter; exile?: boolean } | { op: 'that'; who: Who } | { op: 'freecast'; f: Filter; zone: 'hand' | 'gy' }
  | { op: 'copyspell'; o: Sel; n?: Amount; mods?: Mods } | { op: 'flip'; win: Eff[]; lose: Eff[] } | { op: 'clash'; win: Eff[] } | { op: 'roll'; sides: number; table: { lo: number; hi: number; do: Eff[] }[] }
  | { op: 'prevent'; n: Amount | 'all'; o?: Sel; who?: Who; combat?: boolean; by?: boolean }
  | { op: 'retarget' } | { op: 'shelter'; life?: boolean } | { op: 'livingdeath' } | { op: 'piles'; split: 'you' | 'opp'; pick: 'you' | 'opp'; a: Dest; b: Dest }
  | { op: 'turn'; who: Who } | { op: 'combat'; main?: boolean } | { op: 'win' | 'losegame'; who: Who } | { op: 'setlife'; n: Amount; who: Who }
  | { op: 'manifest'; n: Amount; how: 'manifest' | 'cloak' | 'dread'; who?: Who } | { op: 'monarch'; who: Who } | { op: 'ring' } | { op: 'speed' } | { op: 'bless' }
  | { op: 'choose'; what: 'type' | 'color' | 'player' | 'number'; not?: string } | { op: 'divide'; n: Amount; i: number; ctr?: string } | { op: 'rmctr'; o: Sel; kind: string; n: Amount | 'all' } | { op: 'dblctr'; o: Sel; kind: string } | { op: 'movectr'; from: Sel; to: Sel; kind?: string; n?: Amount }
  | { op: 'exchange'; a: Sel; b: Sel } | { op: 'block'; o: Sel; a?: Sel } | { op: 'handto'; n: Amount; dest: Dest; f?: Filter; up?: boolean; tapped?: boolean; who?: Who } | { op: 'recycle'; who: Who; from: ('hand' | 'gy')[]; draw?: Amount }
  | { op: 'discover'; n: Amount } | { op: 'learn' } | { op: 'connive'; o: Sel; n: Amount } | { op: 'endure'; n: Amount; o: Sel } | { op: 'earthbend'; n: Amount; o: Sel } | { op: 'clone'; f: Filter; mods?: Mods; o?: Sel; until?: Until; zone?: 'gy'; on?: Sel } | { op: 'soulbond' } | { op: 'nodamage' } | { op: 'link' } | { op: 'setamt'; n: Amount } | { op: 'cipher' } | { op: 'suspend' } | { op: 'evolve' } | { op: 'nolife'; who: Who } | { op: 'nocast'; who: Who } | { op: 'pguard'; next?: boolean; perms?: boolean; all?: boolean } | { op: 'flashy' } | { op: 'exert' } | { op: 'tribute'; n: number } | { op: 'devour'; n: number; f: Filter } | { op: 'hide' } | { op: 'unhide' } | { op: 'noprevent' };

export interface Cost {
  mana?: string; tap?: boolean; untap?: boolean; sacSelf?: boolean; sac?: Filter; sacN?: number; life?: number; /** Life for each color of your commander. */ lifeCi?: boolean; discard?: number; discardF?: Filter; discardRand?: boolean; discardAll?: boolean; discardSelf?: boolean;
  removeCtr?: { c: string; n: number }; removeFrom?: { f: Filter; c: string; n: number }; exileSelfGy?: boolean; exileSelf?: boolean; tapOther?: { f: Filter; n: number }; tapPower?: number;
  exileGy?: { f: Filter; n: number }; exileHand?: { f: Filter; n: number }; bounce?: { f: Filter; n: number }; bounceSelf?: boolean; energy?: number; mill?: number; evidence?: number; addCtr?: string; exert?: boolean; reveal?: { f: Filter; n: number }; tapHost?: boolean; helpers?: boolean; /** This part of the cost is X of something. */ xOf?: 'life' | 'sac' | 'discard' | 'tap' | 'gy' | 'ctr' | 'energy'; exileSelfHand?: boolean; exilePerm?: { f: Filter; n: number }; blight?: number;
}

export interface Body { targets: TargetSpec[]; do: Eff[] }

type Subject = { f?: Filter; self?: boolean; attached?: boolean };
export type Event =
  | ({ e: 'enters' | 'leaves' | 'blocks' | 'blocked' | 'up' | 'explores' | 'tapped' | 'untapped' | 'damaged' | 'exploits' | 'sacked' | 'exiled' | 'connives' | 'mutates' | 'exerted'; from?: 'gy' | 'exile' | 'hand'; untapped?: boolean; cast?: boolean } & Subject)
  | ({ e: 'dies' } & Subject) | ({ e: 'attacks'; alone?: boolean; with?: number; you?: boolean; saddled?: boolean; while?: Cond } & Subject)
  | ({ e: 'hits'; any?: boolean; you?: boolean } & Subject) | ({ e: 'deals'; to?: 'player' | 'creature' | 'opp' | 'you'; combat?: boolean } & Subject) | ({ e: 'hitc'; bf?: Filter } & Subject)
  | { e: 'cast'; f: Filter; who: 'you' | 'opp' | 'any'; nth?: number; nthOf?: 'non' | 'is'; away?: boolean; mineOnly?: boolean; notHand?: boolean; hand?: boolean; gy?: boolean; at?: Filter; kicked?: boolean } | { e: 'upkeep' | 'end' | 'combat' | 'drawstep' | 'main' | 'main2' | 'endcombat'; who: 'you' | 'opp' | 'any' | 'host' }
  | { e: 'draw'; who: 'you' | 'opp' | 'any'; nth?: number; notFirst?: boolean } | { e: 'gain'; who?: 'you' | 'opp' | 'any' } | { e: 'youattack'; n?: number; power?: number; opp?: boolean } | { e: 'scry' } | { e: 'sac'; f?: Filter; who?: 'you' | 'opp' | 'any' } | { e: 'discard'; who: 'you' | 'opp' | 'any'; f?: Filter }
  | { e: 'loselife'; who: 'opp' | 'you' | 'any' } | { e: 'counters'; f?: Filter; self?: boolean; kind?: string } | { e: 'castself' }
  | { e: 'cycle'; any?: boolean; all?: boolean } | ({ e: 'targeted'; by: 'you' | 'opp' | 'any'; spell?: boolean } & Subject) | { e: 'unblocked' | 'blkc' | 'blkdc' | 'monstrous'; self: true; bf?: Filter }
  | { e: 'state'; is: Cond }
  | { e: 'crime' | 'ringtempts' | 'proliferated' | 'expend' | 'gyleft' | 'pctr' | 'search' | 'token' | 'monarch' | 'surveil' | 'flipwin' | 'clashed' | 'milled' | 'discardself' | 'speedup' | 'coin' | 'foretold' | 'landed' | 'gone2'; n?: number; f?: Filter; who?: 'you' | 'opp' | 'any'; c?: string; away?: boolean };

export type Rule =
  | 'nogain' | 'cantlose' | 'hexproof' | 'shroud' | 'entertapped' | 'enteruntapped' | 'noUntap' | 'castlimit' | 'nocast' | 'flashy' | 'skipdraw' | 'topseen' | 'playtop' | 'playgy' | 'double' | 'dmgmod' | 'gainmod' | 'drawmod' | 'etbtwice' | 'noetb' | 'legendok' | 'handsize' | 'atktax' | 'exileinstead' | 'moremana' | 'butts' | 'uncounterable' | 'mayuntap' | 'keepmana' | 'targettax' | 'nosac' | 'lifefloor' | 'noattack' | 'nosearch' | 'nowin' | 'untapall' | 'crewplus' | 'loselifemod' | 'graveopen' | 'handseen' | 'noact' | 'openhand' | 'trigtwice' | 'enterwith' | 'trio' | 'labman' | 'equip0' | 'handonly' | 'noextra';
export interface Static extends Mods {
  k: 'static';
  s: 'pump' | 'cda' | 'cost' | 'extraLand' | 'etbTapped' | 'etbCounters' | 'noMaxHand' | 'cant' | 'mustAttack' | 'noUntap' | 'grantMana' | 'extraDraw' | 'steal' | 'god' | 'rule';
  on?: 'self' | 'attached' | 'paired' | Filter;
  cond?: Cond;
  n?: Amount; f?: Filter; who?: 'you' | 'opp' | 'all'; counter?: string;
  unless?: { f?: Filter; n?: number; life?: number; opps?: number; reveal?: boolean; cond?: Cond }; opts?: string[];
  r?: Rule; mul?: number; add?: number; what?: string; from?: Zone[]; more?: boolean; min?: number; to?: 'you' | 'opp' | 'self' | 'all' | 'attached' | Filter; combat?: boolean; acts?: Filter; equipOnly?: boolean; ctr?: boolean; life?: number; extra?: Cost;
}

export type Modes = { min: number; max: number; list: Body[]; labels: string[]; again?: boolean; unique?: 'turn' | 'game'; costs?: string[]; entwine?: string; escalate?: Cost; more?: { cond: Cond; max: number; min?: number } };
export type Ability =
  | ({ k: 'spell'; modes?: Modes } & Body)
  | ({ k: 'trig'; on: Event[]; cond?: Cond; once?: boolean; modes?: Modes; text: string; first?: boolean; gy?: boolean; twice?: boolean } & Body)
  | ({ k: 'act'; cost: Cost; sorcery?: boolean; once?: boolean; ever?: boolean; early?: boolean; cond?: Cond; from?: 'hand' | 'gy'; mana?: boolean; equip?: boolean; crew?: number; saddle?: number; text: string; /** What happens when this mana goes into a certain kind of spell. */ bonus?: { f: Filter; do: Eff[]; enters?: boolean }; only?: { spell?: Filter; act?: Filter; any?: boolean; sure?: boolean }; cheaper?: Amount; step?: 'blocks' | 'attacks' | 'combat' | 'upkeep'; way?: string } & Body)
  | Static
  /** Another way to cast the card: flashback, evoke, dash and so on. */
  | { k: 'alt'; way: string; from: 'hand' | 'gy' | 'exile'; cost: string; extra?: Cost; cond?: Cond; label: string; body?: Body; exile?: boolean; printed?: boolean; step?: 'blocks' }
  | { k: 'kicker'; cost: string; extra?: Cost; back?: boolean; multi?: boolean; way?: string } | { k: 'addcost'; cost: Cost; or?: Cost; opt?: string; more?: boolean }
  | { k: 'enchant'; f: Filter; player?: 'any' | 'opp'; gy?: boolean } | { k: 'only'; cond?: Cond; step?: string } | { k: 'note'; what: string; n?: number; cost?: Cost };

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
/** Changes in force on one permanent. Numbers are settled when they're made. */
export interface Live extends Omit<Mods, 'p' | 't' | 'set' | 'kw' | 'cant'> { p: number; t: number; kw: string[]; cant: string[]; set?: { p?: number; t?: number }; sw?: boolean }
export interface Inst {
  id: number; zc: number; token: boolean; def: string; owner: number; ctrl: number; zone: Zone;
  tapped: boolean; sick: boolean; dmg: number; dtDmg: boolean;
  ctr: Record<string, number>;
  eot: Live & { ctrlBack?: number; regen?: number; exile?: boolean; shield?: number; noDmg?: boolean; noCombatDmg?: boolean; noDeal?: boolean; noCombatDeal?: boolean; mustBlock?: number };
  forever: Live;
  /** Changes that last until someone's next turn, or while something else stays around. */
  while?: (Live & { who?: number; src?: number; tapped?: boolean; ctrlBack?: number })[];
  attached: number; cmdr: boolean; atk: number; blk: number; blocked: boolean;
  once: number; goad: number; playUntil: number; kicked: boolean; stun: number; monstrous: boolean; wasCast: boolean; came?: number;
  /** What the card really is, while it's face down or a copy. */
  /** The turn this was last drawn. */ drew?: number; orig?: string; down?: string;
  chosen?: { type?: string; color?: Color; player?: number; num?: number };
  onces?: Record<string, number>; link?: number[]; pair?: number; host?: number;
  /** How it was cast, from where, and what was spent. */
  way?: string; from?: Zone; spent?: string; kicks?: number; opts?: string[];
  born?: number; hurtBy?: number[]; attackedOn?: number; saddled?: number; exert?: number; best?: boolean; suspected?: boolean; out?: boolean; ringed?: boolean; evenOnce?: string[]; hold?: number;
  /** Permission to play it from where it is. */
  play?: { who: number; until: number; free?: boolean; cost?: string; any?: boolean; after?: number; exile?: boolean; way?: string };
  code?: string[];
}
export interface Player {
  id: number; name: string; human: boolean; life: number; lost: boolean;
  lib: number[]; hand: number[]; gy: number[]; exile: number[]; cmd: number[];
  mana: Record<string, number>;
  landsLeft: number; tax: Record<number, number>; cdmg: Record<number, number>;
  turns: number; brain: string; skill: number; boons: string[]; discount: number;
  t: { cast: number; drew: number; gained: number; lostLife: number; attacked: number; dealt: number } & Partial<Record<TurnStat, number>>;
  s: { cdmg: number; maxAtk: number; maxCast: number; maxDealt: number; gained: number; drew: number; tokens: number; cmdTurn: number; killed: number };
  ctr?: Record<string, number>; blessed?: boolean; ring?: number; speed?: number; sped?: number; shield?: number; noDmg?: boolean; noCombatDmg?: boolean; still?: number; nogain?: number; nocast?: number; skip?: number; flash?: number; guard?: number; safe?: number;
}
export interface StackItem { id: number; card?: number; name: string; def: string; by: number; body: Body; x: number; tg: Ref[][]; countered?: boolean; text?: string; to?: Dest; copy?: boolean; src?: number }
export type Ref = { p: number } | { o: number; z: number };

export interface State {
  seed: number; next: number; turn: number; active: number; phase: 'untap' | 'main1' | 'combat' | 'main2' | 'end';
  players: Player[]; inst: Record<number, Inst>; bf: number[]; stack: StackItem[];
  defs: Record<string, CardDef>; died: number; fog: boolean; over: boolean; winner: number;
  links: { src: number; ids: number[] }[];
  start: { life: number; twist: string }; log: LogLine[]; attackDone: boolean;
  /** Abilities waiting for something to happen, usually for the rest of the turn. */
  watch?: { a: Extract<Ability, { k: 'trig' }>; me: number; src: number; id?: number; once?: boolean; until: number }[];
  /** Set once this turn's combat has begun, so "beginning of combat" happens exactly once. */
  fought?: boolean; step?: 'attacks' | 'blocks' | 'upkeep' | ''; combats?: number; more?: number; extra?: number[]; monarch?: number; hard?: boolean; stayed?: Record<number, number[]>; left?: number;
  later?: { at: 'end' | 'upkeep' | 'myend' | 'myupkeep' | 'endcombat' | 'main'; not: number; me: number; src: number; it: Ref[]; tg: Ref[][]; amt: number; x: number; do: Eff[]; when?: number }[];
}
export interface LogLine { n: number; by: number; text: string; card?: string }

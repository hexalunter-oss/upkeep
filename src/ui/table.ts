import { useSyncExternalStore } from 'react';
import { autoAnswer, Bot } from '../engine/ai';
import { Game, GameOver, same, type Agent, type Ask, type Step } from '../engine/game';
import type { Ref, StackItem, State } from '../engine/types';
import { newGame, openingHand, type Seat } from '../engine/setup';
import { tokenDef } from '../engine/cards';
import type { CardDef } from '../engine/types';

export interface Prefs { pace: 'calm' | 'normal' | 'quick'; stops: 'smart' | 'never' | 'always'; autoMay: boolean; nudge: boolean }
export const PREFS: Prefs = { pace: 'normal', stops: 'smart', autoMay: true, nudge: true };
try { Object.assign(PREFS, JSON.parse(localStorage.getItem('upkeep.prefs') ?? '{}')); } catch { /* private mode */ }
export function setPrefs(p: Partial<Prefs>) { Object.assign(PREFS, p); try { localStorage.setItem('upkeep.prefs', JSON.stringify(PREFS)); } catch { /* private mode */ } }

export type Prompt =
  | { t: 'ask'; q: Ask; done: (v: any) => void; picked: Ref[] }
  | { t: 'window'; when: 'spell' | 'ability' | Step; item?: StackItem; done: () => void }
  | { t: 'window'; when: 'hand'; text: string; src: number; item?: undefined; done: () => void };

/** The parts of a card the game can't do, in plain words. With `loose`, only those it won't stop and ask about when the time comes. */
export function byHand(d: CardDef, loose = false): string {
  const asks = d.ab.flatMap(a => ('do' in a ? a.do.flatMap(e => (e.op === 'byhand' ? [`${a.k === 'act' || a.k === 'trig' ? a.text : ''} ${e.text}`] : [])) : []));
  return d.left.filter(l => !loose || !asks.some(t => t.includes(l))).join(' ').replace(/~/g, d.name.split(',')[0]);
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const WAIT: Record<string, number> = { turn: 420, land: 280, cast: 950, resolve: 260, trigger: 380, attack: 750, blocks: 550, damage: 520, activate: 700, countered: 700 };
export const ME = 0;

/** Everything one table needs: the game, what it's asking you, and what you've selected. */
export class Table implements Agent {
  g: Game; tick = 0; prompt: Prompt | null = null; idle = false; busy = false; dead = false;
  /** Creatures lined up to attack, and who each is facing. */
  attack = new Map<number, number>(); aimAt = 1;
  blocks = new Map<number, number>(); blocker = 0;
  focus: { id: number; by: number; kind: string } | null = null; hits = new Map<number, number>();
  toast: { text: string; card?: number; n: number } | null = null;
  /** Held while a menu is open, so opponents don't carry on behind it. */
  paused = false;
  private endTurn: (() => void) | null = null; private subs = new Set<() => void>(); private past: State[] = []; private lifeSeen: number[] = []; private queued = false;
  onIdle: (s: State) => void = () => {};
  onOver: (g: Game) => void = () => {};

  constructor(seats: Seat[], opt: { seed: number; twist: string; basics: Record<string, CardDef> }, resume?: State) {
    const agents: Agent[] = seats.map(s => (s.human ? this : new Bot()));
    this.g = resume ? new Game(resume, agents) : newGame(seats, agents, { ...opt, first: opt.seed % 2 === 0 ? 0 : 1 % seats.length });
    this.g.onChange = () => this.bump();
    this.g.beat = (k, i) => this.beat(k, i ?? {});
    this.lifeSeen = this.g.s.players.map(p => p.life);
    this.aimAt = this.g.opps(ME)[0]?.id ?? 1;
  }
  start() {
    this.g.play().then(() => { if (!this.dead) { this.prompt = null; this.idle = false; this.bump(); setTimeout(() => !this.dead && this.onOver(this.g), 700); } })
      .catch(e => { console.error(e); this.say('Something went wrong in the rules engine. Undo, or keep going by hand.'); });
  }
  stop() { this.dead = true; }

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f); }; };
  bump() {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.g.s.players.forEach((p, i) => { const d = p.life - (this.lifeSeen[i] ?? p.life); if (d) { this.hits.set(i, d); setTimeout(() => { this.hits.delete(i); this.bump(); }, 900); } this.lifeSeen[i] = p.life; });
      this.tick++; this.subs.forEach(f => f());
    });
  }
  say(text: string, card?: number) { const n = Date.now(); this.toast = { text, card, n }; this.bump(); setTimeout(() => { if (this.toast?.n === n) { this.toast = null; this.bump(); } }, 3600); }

  private async beat(kind: string, info: { id?: number; ids?: number[]; by?: number }) {
    if (this.dead) return new Promise<void>(() => {});
    const speed = PREFS.pace === 'calm' ? 1.7 : PREFS.pace === 'quick' ? 0.45 : 1;
    // Pauses inside your own action must never wait for that action to finish.
    const mine = info.by === ME, inside = this.busy;
    if (info.id && ['cast', 'activate', 'trigger', 'countered'].includes(kind) && this.g.s.inst[info.id]) this.focus = { id: info.id, by: info.by ?? 0, kind };
    this.bump();
    await sleep((WAIT[kind] ?? 300) * speed * (mine && kind !== 'damage' && kind !== 'attack' ? 0.35 : 1));
    if (kind !== 'cast') this.focus = null;
    // If you act while the table is moving, everyone else holds until you're done.
    while (this.busy && !inside && !this.dead) await sleep(60);
    // Nothing moves while the game is paused or out of sight.
    while ((this.paused || (typeof document !== 'undefined' && document.hidden)) && !this.dead) await sleep(80);
    if (this.dead) return new Promise<void>(() => {});
  }

  /* ---------- the engine asking you things ---------- */
  main(): Promise<void> {
    this.idle = true; this.busy = false; this.passing = 0; this.attack.clear(); this.bump();
    this.mark();
    return new Promise(res => { this.endTurn = () => { this.idle = false; this.attack.clear(); this.endTurn = null; this.bump(); res(); }; });
  }
  ask(g: Game, me: number, q: Ask): Promise<any> {
    if (q.t === 'targets' && q.from.length === 1 && q.spec.min === 1) {
      const r = q.from[0], mine = 'p' in r ? r.p === ME : g.i(r.o).zone !== 'bf' || g.i(r.o).ctrl === ME;
      if (mine === q.good || !q.cancel) return Promise.resolve([r]);
    }
    if (q.t === 'yes' && PREFS.autoMay && q.body.targets.length === 0 && !/pay|sacrifice|discard/i.test(q.text)) return Promise.resolve(autoAnswer(g, me, q));
    if (q.t === 'pick' && q.why === 'land' && q.from.length === 1) return Promise.resolve(q.from);
    if (q.t === 'block' && !g.creatures(ME).some(b => q.attackers.some(a => g.canBlock(b, a)))) return Promise.resolve([]);
    this.blocks.clear(); this.blocker = 0;
    return new Promise(res => { this.prompt = { t: 'ask', q, picked: [], done: v => { this.prompt = null; this.blocks = new Map(); this.bump(); res(v); } }; this.bump(); });
  }
  /** Set when you've passed for the rest of a turn. Holds that turn's number. */
  private passing = 0;
  /** Gives you priority. Comes straight back when there's nothing you could do with it. */
  private async hold(when: 'spell' | 'ability' | Step, item?: StackItem): Promise<void> {
    if (PREFS.stops === 'never' || this.passing === this.g.s.turn || this.dead || !this.canRespond) return;
    return new Promise(res => { this.prompt = { t: 'window', when, item, done: () => { this.prompt = null; this.bump(); res(); } }; this.bump(); });
  }
  /** Something you could do right now: a card you can pay for, or with every stop on, an ability. */
  get canRespond(): boolean {
    const g = this.g, P = g.P(ME), every = PREFS.stops === 'always';
    if ([...P.hand, ...P.cmd, ...g.elsewhere(ME)].some(h => !g.whyNot(ME, h))) return true;
    return [...g.bf(ME), ...P.hand, ...P.gy].some(id => this.acts(id).some(n => every || this.now(id, n)));
  }
  /** An ability that only works at this very moment, like a Ninja slipping in once blocks are set. */
  private now(id: number, n: number) { const a = this.g.ab(id)[n]; return a.k === 'act' && !!a.step && a.step !== 'combat'; }
  /** Which of a card's abilities you could use right now from where it is, mana abilities aside. */
  acts(id: number): number[] { const g = this.g; return g.ab(id).flatMap((a, n) => (a.k === 'act' && !a.mana && !g.whyNotAct(ME, id, n) ? [n] : [])); }
  /** Cards outside your hand that are yours to use: ones you may cast from elsewhere, abilities waiting in your graveyard, and anything suspended. */
  get reach(): number[] {
    const g = this.g, P = g.P(ME), on = this.free && (this.myTurn || this.prompt?.t === 'window');
    const out = g.elsewhere(ME).filter(x => g.i(x).zone === 'exile' || !g.whyNot(ME, x));
    if (on) out.push(...P.gy.filter(x => this.acts(x).length));
    return [...new Set([...out, ...P.exile.filter(x => g.i(x).hold !== undefined && g.i(x).ctr.time > 0)])];
  }
  async respond(g: Game, _: number, item: StackItem) {
    if (item.by === ME || item.countered) return;
    if (item.card) return this.hold('spell', item);
    // Abilities go by quickly unless they're aimed at you or yours.
    const atMe = item.tg.flat().some(r => ('p' in r ? r.p === ME : g.s.inst[r.o]?.ctrl === ME));
    if (atMe || PREFS.stops === 'always') await this.hold('ability', item);
  }
  async window(g: Game, _: number, when: Step) {
    const every = PREFS.stops === 'always';
    const due = !every && [...g.bf(ME), ...g.P(ME).hand].some(id => this.acts(id).some(n => this.now(id, n)));
    if ((when === 'upkeep' || when === 'draw' || when === 'combat') && !every && !due) return;
    if (when === 'attacks' && !every && !g.attackers().some(a => g.i(a).atk === ME)) return;
    // Once blocks are set, only stop if one of your creatures is in the fight.
    if (when === 'blocks' && !every && !due && !g.fighters().some(f => g.i(f).ctrl === ME && (g.i(f).blk || g.i(f).blocked))) return;
    await this.hold(when);
  }
  /** One of your cards did something only you can carry out. Everything stops, with the tools to hand, until you say it's done. */
  guide(g: Game, _: number, text: string, src: number): Promise<void> {
    return new Promise(res => { this.prompt = { t: 'window', when: 'hand', text: text.replace(/~/g, g.def(src).name.split(',')[0]), src, done: () => { this.prompt = null; this.bump(); res(); } }; this.bump(); });
  }
  /** Lets this go by. */
  pass() { if (this.prompt?.t === 'window') this.prompt.done(); }
  /** Lets everything go by until your next turn. You're still asked about blocks. */
  passTurn() { this.passing = this.g.s.turn; this.pass(); }

  /* ---------- you doing things ---------- */
  get myTurn() { return this.g.s.active === ME && this.idle; }
  /** Actions are fine on your own turn, and with instants whenever the table is waiting. */
  get free() { return !this.busy && !this.dead && !this.g.s.over && (!this.prompt || this.prompt.t === 'window' || (this.prompt.t === 'ask' && this.prompt.q.t === 'block')); }
  pause(on: boolean) { this.paused = on; }
  /** Where a saved game picks up again if you leave right now. */
  get savedAt(): 'here' | 'choice' | 'turn' | 'floor' { return this.myTurn ? (this.free && !this.prompt ? 'here' : 'choice') : this.past.length ? 'turn' : 'floor'; }
  mark() { if (!this.myTurn) return; const z = this.g.snapshot(); this.past.push(z); if (this.past.length > 40) this.past.shift(); this.onIdle(z); }
  get canUndo() { return this.myTurn && !this.busy && !this.prompt && this.past.length > 1; }
  undo() { if (!this.canUndo) return; this.past.pop(); this.g.restore(this.past[this.past.length - 1]); this.lifeSeen = this.g.s.players.map(p => p.life); this.attack.clear(); this.onIdle(this.past[this.past.length - 1]); this.bump(); }

  async act(fn: () => Promise<unknown>) {
    if (!this.free) return;
    const held = this.prompt;
    this.busy = true; this.prompt = null; this.bump();
    const release = () => { this.endTurn?.(); if (held?.t === 'window') held.done(); else if (held?.t === 'ask') held.done([]); };
    try { await fn(); } catch (e) {
      if (e instanceof GameOver) { this.busy = false; this.bump(); release(); return; }
      console.error(e); this.say('That didn’t work. Try it by hand.');
    }
    this.busy = false;
    // Put back whatever question was open before you acted, unless there's nothing left to do about it.
    if (held && !this.g.s.over) { if (held.t === 'window' && held.when !== 'hand' && (held.item?.countered || !this.canRespond)) held.done(); else this.prompt = held; }
    for (const id of [...this.attack.keys()]) if (!this.g.s.inst[id] || !this.g.canAttack(id)) this.attack.delete(id);
    if (this.g.s.over) release();
    this.mark(); this.bump();
  }
  play(id: number, opt: { free?: boolean; aim?: Ref } = {}) {
    const why = this.g.whyNot(ME, id, { free: opt.free, anytime: opt.free });
    if (why) { this.say(why, /mana|land|extra cost/.test(why) && this.free ? id : undefined); return; }
    const d = this.g.def(id);
    void this.act(async () => { const ok = await this.g.cast(ME, id, { ...opt, anytime: opt.free }); const rest = byHand(d, true); if (ok && rest) this.say(`Yours to do: ${rest}`); });
  }
  use(id: number, n: number, aim?: Ref) { const why = this.g.whyNotAct(ME, id, n); if (why) return this.say(why); void this.act(() => this.g.activate(ME, id, n, aim)); }
  toggleAttack(id: number, at = this.aimAt) {
    if (!this.myTurn || !this.free) return;
    if (this.attack.get(id) === at) this.attack.delete(id);
    else if (this.g.canAttack(id)) this.attack.set(id, at);
    else this.say(this.g.i(id).sick ? 'Just arrived. It can attack next turn' : this.g.i(id).tapped ? 'Already tapped' : 'This can’t attack');
    this.bump();
  }
  get ready() { return this.myTurn && !this.g.s.attackDone ? this.g.creatures(ME).filter(x => this.g.canAttack(x)) : []; }
  /** Abilities on your side you could use right now, mana abilities aside. Tapping ones are the easiest to forget. */
  get usable(): Map<number, { n: number; tap: boolean; mana?: string }> {
    const out = new Map<number, { n: number; tap: boolean; mana?: string }>(), g = this.g;
    if (!this.free || !(this.myTurn || this.prompt?.t === 'window')) return out;
    for (const id of g.bf(ME)) g.ab(id).forEach((a, n) => {
      if (a.k !== 'act' || a.mana || a.from || (a.equip && g.i(id).attached) || g.whyNotAct(ME, id, n)) return;
      const was = out.get(id), tap = !!a.cost.tap; if (!was || (tap && !was.tap)) out.set(id, { n, tap, mana: a.cost.mana });
    });
    return out;
  }
  /** A land you could still play this turn. */
  get landLeft() { return this.myTurn && this.free && this.g.P(ME).hand.some(h => this.g.def(h).types.includes('land') && !this.g.whyNot(ME, h)); }
  /** What would be tapped to play a card, so it can be shown first. */
  payFor(id: number): number[] { const g = this.g; if (g.whyNot(ME, id) || g.def(id).types.includes('land')) return []; return g.plan(ME, g.price(ME, id))?.use.map(u => u.src.id) ?? []; }
  concede() { this.hand(g => { g.P(ME).life = 0; }, 'You concede'); }
  attackAll() { for (const x of this.ready) if (this.g.view(x).p > 0) this.attack.set(x, this.aimAt); this.bump(); }
  strike() {
    for (const x of this.driven) if (!this.attack.has(x)) this.attack.set(x, this.aimAt);
    const decl = [...this.attack].map(([id, at]) => ({ id, at })); this.attack.clear();
    void this.act(async () => { await this.g.startCombat(); await this.g.attack(ME, decl.filter(d => this.g.canAttack(d.id))); });
  }
  /** Your creatures that have to attack if they can. */
  get driven(): number[] { return this.ready.filter(x => this.g.mustAttack(x)); }
  private told = 0;
  end() {
    if (!this.myTurn || !this.free) return;
    const go = this.driven;
    if (go.length && this.told !== this.g.s.turn) { this.told = this.g.s.turn; for (const x of go) this.attack.set(x, this.aimAt); this.say(`${go.length > 1 ? `${go.length} of your creatures have` : `${this.g.def(go[0]).name} has`} to attack this turn`); return; }
    this.endTurn?.();
  }

  /** Tapping a thing while a question about it is open. Returns whether it was used up. */
  choose(r: Ref): boolean {
    const p = this.prompt;
    if (p?.t !== 'ask') return false;
    const q = p.q;
    if (q.t === 'targets' || (q.t === 'pick' && 'o' in r)) {
      const okay = q.t === 'targets' ? q.from.some(f => same(f, r)) : q.from.includes((r as { o: number }).o);
      if (!okay) return true;
      const real = q.t === 'targets' ? q.from.find(f => same(f, r))! : r;
      const at = p.picked.findIndex(x => same(x, r)), max = q.t === 'targets' ? q.spec.max : q.max, min = q.t === 'targets' ? q.spec.min : q.min;
      if (at >= 0) p.picked.splice(at, 1); else { if (p.picked.length >= max) p.picked.shift(); p.picked.push(real); }
      if (p.picked.length === max && (max === 1 || max === min)) this.confirm(); else this.bump();
      return true;
    }
    if (q.t === 'block' && 'o' in r) {
      const id = r.o, g = this.g;
      if (g.i(id).ctrl === ME) {
        if (this.blocks.has(id)) { this.blocks.delete(id); this.blocker = 0; }
        else {
          const can = q.attackers.filter(a => g.canBlock(id, a));
          if (can.length === 1) { this.blocks.set(id, can[0]); this.blocker = 0; } else if (can.length) this.blocker = this.blocker === id ? 0 : id; else this.say('It can’t block any of these');
        }
      } else if (this.blocker && q.attackers.includes(id)) {
        if (g.canBlock(this.blocker, id)) { this.blocks.set(this.blocker, id); this.blocker = 0; } else this.say('It can’t block that one');
      }
      this.bump();
      return true;
    }
    return true;
  }
  confirm() {
    const p = this.prompt; if (!p) return;
    if (p.t === 'window') return p.done();
    const q = p.q;
    if (q.t === 'targets') { if (p.picked.length >= q.spec.min) p.done(p.picked); }
    else if (q.t === 'pick') { if (p.picked.length >= q.min) p.done(p.picked.map(r => (r as { o: number }).o)); }
    else if (q.t === 'block') p.done([...this.blocks]);
  }
  auto() {
    const p = this.prompt; if (p?.t !== 'ask') return;
    const a = autoAnswer(this.g, ME, p.q);
    if (p.q.t === 'block') { this.blocks = new Map(a); this.blocker = 0; this.bump(); if (!this.blocks.size) this.say('Better not to block'); } else p.done(a);
  }
  cancel() { const p = this.prompt; if (p?.t === 'ask' && ((p.q.t === 'targets' && p.q.cancel) || p.q.t === 'x')) p.done(null); else if (this.blocker) { this.blocker = 0; this.bump(); } else if (this.attack.size) { this.attack.clear(); this.bump(); } }

  /* ---------- sandbox: anything goes ---------- */
  hand(fn: (g: Game) => void, note?: string) {
    // While you're carrying out an ability, the engine is waiting and picks up anything you set off.
    if (this.busy && !(this.prompt?.t === 'window' && this.prompt.when === 'hand')) return;
    fn(this.g);
    if (note) this.g.log(ME, note);
    // By-hand changes still set off triggers and rules checks when it's your turn.
    if (this.myTurn && !this.prompt) void this.act(() => this.g.flush()); else this.g.touch();
  }
  shift(id: number, to: 'hand' | 'bf' | 'gy' | 'exile' | 'lib' | 'bottom' | 'cmd') {
    const g = this.g, d = g.def(id);
    this.hand(() => {
      if (to === 'bf') g.enter(id, g.i(id).ctrl);
      else if (to === 'cmd') { const c = g.i(id).cmdr; g.move(id, 'cmd'); g.i(id).cmdr = c; }
      else g.move(id, to === 'bottom' ? 'lib' : to, { bottom: to === 'bottom' });
    }, `You move ${d.name}`);
  }
  token(t: { name: string; p?: number; t?: number; color?: string; n: number }) {
    this.hand(g => { for (let k = 0; k < t.n; k++) g.createToken(tokenDef({ name: t.name, p: t.p, t: t.t, types: ['creature'], subs: [t.name.toLowerCase()], colors: (t.color ? [t.color] : []) as never, kw: [] }), ME); }, `You create ${t.n} ${t.name}`);
  }
  get canRedeal() { const P = this.g.P(ME); return this.myTurn && P.turns <= 1 && P.t.cast === 0 && P.landsLeft >= 1 && this.g.bf(ME).filter(x => !this.g.i(x).token).length === (P.boons.includes('land') ? 1 : 0) && !this.dealt; }
  dealt = false;
  redeal() { if (!this.canRedeal) return; this.dealt = true; const n = this.g.P(ME).hand.length; openingHand(this.g, ME, n); this.mark(); this.bump(); }
}

export function useTable(t: Table) { useSyncExternalStore(t.subscribe, () => t.tick); return t; }

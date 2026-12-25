import { tokenDef } from './cards';
import { COLW, pname, type Ctx, type Game } from './game';
import { knownToken } from './parse';
import { readCost } from './mana';
import { COLORS, type Amount, type CardDef, type Dest, type Eff, type Live, type Mods, type Ref, type Sel } from './types';

const SELF: Sel = { k: 'self' };
/** Creature types worth offering when a card asks for one: the ones around, commonest first. */
function typesFor(g: Game, me: number): string[] {
  const n = new Map<string, number>(), see = (id: number, w: number) => { const d = g.def(id); if (d.types.includes('creature') || d.types.includes('kindred')) for (const s of d.subs) n.set(s, (n.get(s) ?? 0) + w); };
  const P = g.P(me); for (const id of [...P.lib, ...P.hand, ...P.cmd, ...P.gy]) see(id, 1); for (const id of g.s.bf) see(id, g.i(id).ctrl === me ? 2 : 0.1);
  return [...n].sort((a, b) => b[1] - a[1]).map(x => x[0]).slice(0, 24);
}
/** The same card with a few things changed, for copies "except…". */
function variant(g: Game, d: CardDef, m: Mods | undefined, c: Ctx): CardDef {
  if (!m) return d;
  const live = g.settle(m, c), key = `${d.id}|${JSON.stringify({ ...m, set: live.set })}`;
  return g.s.defs[key] ??= {
    ...d, id: key, power: live.set?.p !== undefined ? String(live.set.p) : d.power, tough: live.set?.t !== undefined ? String(live.set.t) : d.tough,
    kw: [...new Set([...d.kw, ...(m.kw ?? [])])], supers: [...d.supers.filter(s => s !== m.notType), ...(m.supers ?? [])], types: [...new Set([...(m.only ? [] : d.types), ...(m.types ?? [])])].filter(t => t !== m.notType),
    subs: [...new Set([...d.subs, ...(live.subs ?? [])])], colors: live.colors ?? d.colors, ab: [...(m.lose ? [] : d.ab), ...(m.ab ?? []), ...(m.keep && g.s.inst[c.src] ? g.def(c.src).ab.filter(a => a.k !== 'static' && JSON.stringify(a).includes('"clone"') && !d.ab.some(b => b.k === a.k && 'text' in b && 'text' in a && b.text === a.text)) : [])],
  };
}

export async function more(g: Game, e: Eff, c: Ctx): Promise<void> {
  const A = g.agents[c.me], card = g.s.inst[c.src] ? g.i(c.src).def : '', me = c.me;
  const N = (a: Amount) => Math.max(0, g.amount(a, c));
  const ids = async (s: Sel, good = false) => g.objs(await g.pickSel(s, c, good));
  /** Remembers what was just affected. Targets stay the same cards even as they change zones. */
  const now = (l: number[], keep = false) => { if (!keep) { c.it = l.map(x => g.ref(x)); c.none = !l.length; } c.did = l.length > 0; for (const r of c.tg.flat()) if ('o' in r && l.includes(r.o)) r.z = g.i(r.o).zc; };
  /** Sends one card somewhere, from wherever it is. */
  const send = (id: number, to: Dest, x: { tapped?: boolean; mine?: boolean } = {}) => {
    if (to === 'bf') { const d = g.def(id); if (g.i(id).token && g.i(id).zone !== 'bf') return; if (d.types.includes('instant') || d.types.includes('sorcery')) return; if (d.subs.includes('aura')) { const f = d.ab.find(a => a.k === 'enchant'), h = f && f.k === 'enchant' && !f.player ? g.s.bf.filter(q => g.match(q, f.f, me)).sort((p, q) => Number(g.i(q).ctrl === me) - Number(g.i(p).ctrl === me))[0] : undefined; if (h !== undefined) g.enter(id, me, { on: h, tapped: x.tapped }); return; } g.enter(id, x.mine === false ? g.i(id).owner : me, { tapped: x.tapped }); }
    else if (to === 'top' || to === 'bottom') g.move(id, 'lib', { bottom: to === 'bottom' });
    else if (to === 'shuffle') { const o = g.i(id).owner; g.move(id, 'lib'); g.shuffle(g.P(o).lib); }
    else g.move(id, to);
  };
  const as = (p: number, x: Partial<Ctx> = {}): Ctx => ({ ...c, me: p, that: p, tg: c.tg, ...x });
  switch (e.op) {
    case 'draw': { const n = N(e.n); let any = false; for (const p of g.whos(e.who, c)) { if (n) { const was = new Set(g.P(p).hand); g.draw(p, n); any = true; if (e.mark) c.it = g.P(p).hand.filter(x => !was.has(x)).map(x => g.ref(x)); } } c.did = any; return; }
    case 'discard': {
      let all = 0; const got: number[] = [];
      for (const p of g.whos(e.who, c)) {
        const H = g.P(p).hand.filter(h => !e.f || g.match(h, { ...e.f, ctrl: undefined }, p, c.src)), n = Math.min(N(e.n), H.length);
        if (!n) continue;
        const l: number[] = e.up ? await g.agents[p].ask(g, p, { t: 'pick', from: [...H], min: 0, max: n, why: 'discard', card, good: false }) ?? [] : e.all || n === H.length ? H.slice(0, n) : e.rand ? g.shuffle([...H]).slice(0, n) : await g.agents[p].ask(g, p, { t: 'pick', from: [...H], min: n, max: n, why: 'discard', card, good: false });
        for (const id of l) { g.discard(p, id); got.push(id); all++; }
      }
      now(got); c.amt = all; return;
    }
    case 'seize': {
      for (const p of g.whos(e.who, c)) {
        const hand = g.P(p).hand, from = hand.filter(id => g.match(id, { ...e.f, ctrl: undefined }, me));
        if (!from.length) { if (g.P(me).human && hand.length) await A.ask(g, me, { t: 'pick', from: [...hand], min: 0, max: 0, why: 'look', card, good: true }); continue; }
        const k = Math.min(e.n ?? 1, from.length), l: number[] = await A.ask(g, me, { t: 'pick', from, min: k, max: k, why: 'seize', card, good: true }) ?? [];
        for (const id of l) if (e.exile) { g.move(id, 'exile'); if (e.until) { g.i(id).from = 'hand'; g.s.links.push({ src: c.src, ids: [id] }); } } else g.discard(p, id);
        now(l);
      }
      return;
    }
    case 'seehand': { for (const p of g.whos(e.who, c)) if (g.P(me).human && p !== me && g.P(p).hand.length) await A.ask(g, me, { t: 'pick', from: [...g.P(p).hand], min: 0, max: 0, why: 'look', card, good: true }); return; }
    case 'dmg': {
      const srcs = e.src ? g.objs(g.sel(e.src, c, false)) : []; let sum = 0;
      // "Each creature deals damage…" has as many sources as creatures.
      const from = e.src?.k === 'all' ? srcs : [srcs[0] ?? (e.src && e.src.k === 'it' && c.it[0] && 'o' in c.it[0] ? c.it[0].o : c.src)];
      const to = e.o ? await g.pickSel(e.o, c, false) : g.whos(e.who, c).map(p => ({ p }) as Ref);
      for (const s of from) { const n = e.src?.k === 'all' && typeof e.n === 'object' && e.n.k === 'stat' ? g.stat(s, e.n.s) : N(e.n); for (const r of to) sum += g.hurt(s, r, n); }
      c.amt = sum; c.did = sum > 0; return;
    }
    case 'divide': {
      const r = (c.tg[e.i] ?? []).filter(q => g.ok(q)), n = N(e.n); if (!r.length || !n) return;
      let split = r.map(() => 1); const left = n - r.length; if (left < 0) split = r.map((_, k) => (k < n ? 1 : 0));
      if (left > 0 && r.length > 1) {
        const all: number[][] = []; const go = (k: number, rem: number, cur: number[]) => { if (all.length > 40) return; if (k === r.length - 1) { all.push([...cur, rem]); return; } for (let q = rem - (r.length - k - 1); q >= 1; q--) go(k + 1, rem - q, [...cur, q]); }; go(0, n, []);
        const need = (q: Ref) => ('p' in q ? (g.P(q.p).life <= n ? g.P(q.p).life : 99) : e.ctr ? 1 : g.view(q.o).t - g.i(q.o).dmg), good = (s: number[]) => s.reduce((v, x, k) => v + (x >= need(r[k]) ? 10 : x * 0.1) - Math.max(0, x - need(r[k])) * 0.2, 0);
        all.sort((a, b) => good(b) - good(a)); split = all[0];
        if (g.P(me).human && all.length > 1) { const k: number[] | null = await A.ask(g, me, { t: 'mode', labels: all.slice(0, 12).map(s => s.map((x, q) => `${x} to ${g.nameOf(r[q])}`).join(', ')), min: 1, max: 1, card, list: [], src: c.src, hint: 'split', title: e.ctr ? 'Share the counters' : 'Share the damage' }); split = all[k?.[0] ?? 0]; }
      } else if (left > 0) split = [n];
      r.forEach((q, k) => { if (!split[k]) return; if (e.ctr) { if ('o' in q) g.addCtr(q.o, e.ctr, split[k], me); } else g.hurt(c.src, q, split[k]); }); return;
    }
    case 'destroy': { const l: number[] = []; for (const id of await ids(e.o)) if (g.i(id).zone === 'bf' && !g.has(id, 'indestructible')) { if (e.hard) g.i(id).eot.regen = 0; const z = g.i(id).zc; g.kill(id); if (g.i(id).zc !== z) l.push(id); } const it = c.it; now(l); if (!l.length) c.it = it; c.amt = l.length; return; }
    case 'exile': {
      const l = await ids(e.o); for (const id of l) { if (g.i(id).zone === 'bf' || g.i(id).zone !== 'stack') g.move(id, 'exile'); else { const k = g.s.stack.find(x => x.card === id); if (k) { k.countered = true; k.to = 'exile'; } else g.move(id, 'exile'); } if (e.n !== undefined && e.kind && g.i(id).zone === 'exile') { g.i(id).ctr[e.kind] = N(e.n); if (e.kind === 'time') g.i(id).hold = 1; } }
      now(l); c.amt = l.length;
      if (g.s.inst[c.src]) { const s = g.i(c.src); (s.link ??= []).push(...l); }
      if (e.until && l.length) { if (g.i(c.src)?.zone === 'bf') g.s.links.push({ src: c.src, ids: l }); else for (const id of l) g.enter(id, g.i(id).owner); }
      return;
    }
    case 'bounce': { const l = (await ids(e.o)).filter(id => ['bf', 'gy', 'exile'].includes(g.i(id).zone)); for (const id of l) g.move(id, 'hand'); now(l); c.amt = l.length; return; }
    case 'totop': case 'tobottom': {
      const l = await ids(e.o);
      for (const id of l) { let bottom = e.op === 'tobottom'; if (e.topOrBottom) { const o = g.i(id).owner; bottom = g.P(o).human ? !(await g.agents[o].ask(g, o, { t: 'yes', text: `Put ${g.def(id).name} on top? No puts it on the bottom.`, card, body: { targets: [], do: [] } })) : g.def(id).cmc < 2; } g.move(id, 'lib', { bottom }); }
      now(l); return;
    }
    case 'put': {
      const from = e.o.k === 'set' ? (c.set ?? []).filter(x => g.s.inst[x]) : g.sel(e.o, c).flatMap(r => ('o' in r ? [r.o] : [])), l = e.o.k === 'pick' ? await ids(e.o, true) : from; const done: number[] = [];
      for (const id of l) { if (g.i(id).zone === 'stack') continue; send(id, e.dest, { tapped: e.tapped, mine: e.mine }); if (e.plus && g.i(id).zone === 'bf') g.addCtr(id, e.plus.kind, e.plus.n, me); done.push(id); if (e.dest === 'bf' && id === c.src && g.freed >= 0 && c.body && 'way' in c.body && c.body.way === 'ninjutsu' && g.i(id).zone === 'bf') { g.i(id).atk = g.freed; g.touch(); } }
      c.set = (c.set ?? []).filter(x => !done.includes(x)); now(done); return;
    }
    case 'tap': { const l = (await ids(e.o)).filter(id => g.i(id).zone === 'bf'); let n = 0; for (const id of l) if (!g.i(id).tapped) { g.i(id).tapped = true; n++; g.emit('tapped', id, {}); } c.amt = n; c.did = l.length > 0; g.touch(); return; }
    case 'untap': { const l = await ids(e.o, true); for (const id of l) g.untap(id); c.did = l.length > 0; g.touch(); return; }
    case 'tapuntap': for (const id of await ids(e.o)) { if (g.i(id).tapped && g.i(id).ctrl === me) g.untap(id); else if (g.i(id).tapped) g.untap(id); else { g.i(id).tapped = true; g.emit('tapped', id, {}); } } g.touch(); return;
    case 'sac': { const l = g.objs(g.sel(e.o, c)).filter(id => g.i(id).zone === 'bf'); for (const id of l) g.sacrifice(id); c.did = l.length > 0; return; }
    case 'stun': for (const id of g.objs(await g.pickSel(e.o, c, false))) g.i(id).stun++; g.touch(); return;
    case 'nountap': return;
    case 'detain': for (const id of g.objs(g.sel(e.o, c))) g.alter(id, { p: 0, t: 0, kw: [], cant: ['attack', 'block', 'activate'] }, 'next', c); return;
    case 'noblock': for (const id of await ids(e.o)) g.i(id).eot.cant.push('block'); g.touch(); return;
    case 'goad': for (const id of await ids(e.o)) g.i(id).goad = me; g.touch(); return;
    case 'suspect': for (const id of await ids(e.o)) g.i(id).suspected = true; g.touch(); return;
    case 'regen': for (const id of g.objs(g.sel(e.o, c))) g.i(id).eot.regen = (g.i(id).eot.regen ?? 0) + 1; return;
    case 'exileIfDies': for (const id of g.objs(g.sel(e.o, c))) g.i(id).eot.exile = true; return;
    case 'uncombat': for (const id of g.objs(g.sel(e.o, c))) { const i = g.i(id); i.atk = -1; i.blk = 0; for (const x of g.s.bf) if (g.i(x).blk === id) g.i(x).blk = 0; } g.touch(); return;
    case 'phase': for (const id of g.objs(g.sel(e.o, c))) g.phaseOut(id); return;
    case 'switch': for (const id of g.objs(g.sel(e.o, c))) g.alter(id, { p: 0, t: 0, kw: [], cant: [], sw: true }, 'eot', c); return;
    case 'faceup': for (const id of g.objs(g.sel(e.o, c))) if (g.i(id).down) { const seen = g.i(id).down; g.show(id); if (e.hard) g.addCtr(id, '+1/+1', 1, me); g.log(me, `${g.def(id).name} is turned face up`, g.i(id).def); void seen; g.emit('up', id, { it: [g.ref(id)], that: g.i(id).ctrl }); } return;
    case 'block': { const a = e.a ? g.objs(g.sel(e.a, c))[0] : c.src; for (const id of g.objs(g.sel(e.o, c))) g.i(id).eot.mustBlock = a; g.touch(); return; }
    case 'copy': {
      const l = g.objs(e.o.k === 'pick' ? await g.pickSel(e.o, c, true) : g.sel(e.o, c, true).filter(r => 'o' in r && !!g.s.inst[r.o])), made: number[] = [];
      for (const id of l.length ? l : e.o.k === 'self' && g.s.inst[c.src] ? [c.src] : []) {
        const d = variant(g, g.s.defs[g.i(id).down ? g.i(id).orig ?? g.i(id).def : g.i(id).def], e.mods, c), n = Math.min(20, g.tokens(me, e.n === undefined ? 1 : N(e.n), d));
        if (d.types.includes('instant') || d.types.includes('sorcery')) continue;
        const at = e.attacking ? g.s.inst[c.src]?.atk ?? -1 : -1; g.s.defs[d.id] ??= d;
        for (let k = 0; k < n; k++) { const host = d.subs.includes('aura') ? g.i(id).attached || undefined : undefined; made.push(g.createToken(d, me, { tapped: e.tapped, attacking: e.attacking ? (at >= 0 ? at : g.opps(me)[0]?.id) : undefined, on: host })); }
      }
      now(made); return;
    }
    case 'populate': { const from = g.creatures(me).filter(x => g.i(x).token).sort((a, b) => g.view(b).p - g.view(a).p); if (from[0]) now([g.createToken(g.def(from[0]), me)]); return; }
    case 'life': {
      const n = N(e.n), who = g.whos(e.who, c); let sum = 0;
      for (const p of who) { const was = g.P(p).life; if (e.lose) g.loseLife(p, n); else g.gain(p, n); sum += Math.abs(g.P(p).life - was); }
      c.amt = e.lose ? sum : n; c.did = sum > 0; return;
    }
    case 'setlife': for (const p of g.whos(e.who, c)) { const d = N(e.n) - g.P(p).life; if (d > 0) g.gain(p, d); else g.loseLife(p, -d); } return;
    case 'token': {
      const pt = e.pt ? { p: N(e.pt.p), t: N(e.pt.t) } : undefined, d = tokenDef(pt ? { ...e.tok, ...pt } : e.tok), made: number[] = [];
      const TRIO = ['clue', 'food', 'treasure'];
      for (const p of g.whos(e.who, c)) {
        if (TRIO.some(t => d.subs.includes(t)) && g.rules('trio', p).length) { for (const t of TRIO) for (let k = Math.min(g.tokens(p, N(e.n), d), 40); k > 0; k--) made.push(g.createToken(tokenDef(knownToken(t)), p, { tapped: e.tapped })); continue; }
        const at = e.attacking ? g.s.inst[c.src]?.atk ?? -1 : -1, n = Math.min(g.tokens(p, N(e.n), d), 40);
        for (let k = 0; k < n; k++) made.push(g.createToken(d, p, { tapped: e.tapped, attacking: e.attacking ? (at >= 0 ? at : g.opps(p)[0]?.id) : undefined }));
      }
      now(made); return;
    }
    case 'investigate': if (g.rules('trio', me).length) return more(g, { op: 'token', n: 1, tok: knownToken('clue'), who: 'you' }, c); for (let k = g.tokens(me, 1, tokenDef(knownToken('clue'))); k > 0; k--) c.it = [g.ref(g.createToken(tokenDef(knownToken('clue')), me))]; return;
    case 'ctr': {
      const n = N(e.n), l = await ids(e.o, !['-1/-1', 'stun'].includes(e.kind)); let any = 0;
      for (const id of l) { if (g.i(id).zone === 'exile') { g.i(id).ctr[e.kind] = (g.i(id).ctr[e.kind] ?? 0) + n; any++; } else if (g.addCtr(id, e.kind, n, me)) any++; }
      c.did = any > 0; return;
    }
    case 'dblctr': for (const id of await ids(e.o, true)) for (const k of e.kind === '*' ? Object.keys(g.i(id).ctr) : [e.kind]) g.addCtr(id, k, g.i(id).ctr[k] ?? 0, me); return;
    case 'rmctr': {
      let sum = 0;
      for (const id of await ids(e.o)) { const q = g.i(id).ctr; let n = e.n === 'all' ? 999 : N(e.n); for (const k of e.kind === '*' ? Object.keys(q) : [e.kind]) { if (k === 'stun') { const t = Math.min(n, g.i(id).stun); g.i(id).stun -= t; sum += t; n -= t; continue; } const t = Math.min(n, q[k] ?? 0); if (t > 0) { q[k] -= t; n -= t; sum += t; } } }
      c.amt = sum; c.did = sum > 0; g.touch(); return;
    }
    case 'movectr': {
      const r = g.sel(e.from, c, true).find(q => 'o' in q), [to] = g.objs(await g.pickSel(e.to, c, true)); if (!r || !('o' in r) || to === undefined || to === r.o) return;
      const live = g.i(r.o).zone === 'bf', q = live ? g.i(r.o).ctr : g.lki.get(r.o)?.ctr ?? {}; let n = e.n === undefined ? 999 : N(e.n), any = false;
      for (const k of !e.kind || e.kind === '*' ? Object.keys(q) : [e.kind]) { const t = Math.min(n, q[k] ?? 0); if (t > 0) { if (live) q[k] -= t; n -= t; g.addCtr(to, k, t, me); any = true; } } c.did = any; g.touch(); return;
    }
    case 'proliferate': {
      for (const id of g.s.bf) { const i = g.i(id); for (const k of Object.keys(i.ctr)) if (i.ctr[k] > 0 && (['-1/-1', 'fade', 'time', 'age', 'bounty'].includes(k) ? i.ctrl !== me : i.ctrl === me)) g.addCtr(id, k, 1, me); if (i.stun > 0 && i.ctrl !== me) i.stun++; }
      for (const p of g.alive()) for (const [k, v] of Object.entries(p.ctr ?? {})) if (v > 0 && (['poison', 'rad'].includes(k) ? p.id !== me : p.id === me)) g.addPctr(p.id, k, 1);
      g.emit('proliferated', null, { pl: me }); g.touch(); return;
    }
    case 'pctr': { for (const p of g.whos(e.who, c)) g.addPctr(p, e.c, N(e.n)); c.did = true; return; }
    case 'pump': {
      const l = await ids(e.o, !(e.np || e.nt)), until = e.until ?? (e.forever ? 'ever' : 'eot');
      const m: Live = { ...(e.mods ? g.settle(e.mods, { ...c }) : { cant: [] as string[] }), p: g.amount(e.p, c) * (e.np ? -1 : 1), t: g.amount(e.t, c) * (e.nt ? -1 : 1), kw: [...e.kw] };
      for (const id of l) if (g.i(id).zone === 'bf' || (e.kw.includes('exiled') && g.i(id).zone === 'stack') || (g.i(id).zone === 'gy' && e.kw.includes('flashback'))) g.alter(id, { ...m, cant: [...m.cant], ab: m.ab ? [...m.ab] : undefined }, until, c);
      c.did = l.length > 0; return;
    }
    case 'fight': {
      const [a] = g.objs(await g.pickSel(e.a, c, true)), [b] = g.objs(g.sel(e.b, c));
      if (a === undefined || b === undefined || g.i(a).zone !== 'bf' || g.i(b).zone !== 'bf') return;
      const pa = g.view(a).p, pb = g.view(b).p; g.hurt(a, g.ref(b), pa); g.hurt(b, g.ref(a), pb); return;
    }
    case 'back': {
      const l: number[] = []; for (const r of g.sel(e.o, c, true)) if ('o' in r && g.s.inst[r.o] && ['exile', 'gy'].includes(g.i(r.o).zone) && !g.i(r.o).token) { g.enter(r.o, e.mine ? me : g.i(r.o).owner, { tapped: e.tapped }); l.push(r.o); }
      if (l.length) now(l); return;
    }
    case 'shufflein': for (const id of g.objs(await g.pickSel(e.o, c, false))) send(id, 'shuffle'); return;
    case 'protect': {
      const l = g.objs(g.sel(e.o, c)); if (!l.length) return;
      const names = COLORS.map(k => COLW[k]), k: number = (await A.ask(g, me, { t: 'mode', labels: names.map(n => n[0].toUpperCase() + n.slice(1)), min: 1, max: 1, card, list: [], src: c.src, hint: 'theirs' }))?.[0] ?? 0;
      for (const id of l) g.i(id).eot.kw.push(`protection from ${names[k]}`); g.log(me, `Protection from ${names[k]}`); g.touch(); return;
    }
    case 'choose': {
      if (!g.s.inst[c.src]) return; const ch = (g.i(c.src).chosen ??= {});
      if (e.what === 'player') { ch.player = g.opps(me)[0]?.id ?? me; c.that = ch.player; return; }
      if (e.what === 'number') { ch.num = 3; return; }
      if (e.what === 'color') { const cs = COLORS.filter(k => COLW[k] !== e.not), k: number = (await A.ask(g, me, { t: 'mode', labels: cs.map(q => COLW[q][0].toUpperCase() + COLW[q].slice(1)), min: 1, max: 1, card, list: [], src: c.src, hint: /protection|prevent|destroy|can['’]t|would deal/i.test(g.def(c.src).text) ? 'theirs' : 'mine', title: 'Choose a color' }))?.[0] ?? 0; ch.color = cs[k]; g.log(me, `${pname(g.P(me))} choose${g.P(me).human ? '' : 's'} ${COLW[cs[k]]}`); g.touch(); return; }
      const ts = typesFor(g, me).filter(t => t !== e.not); if (!ts.length) ts.push('human'); const k: number = (await A.ask(g, me, { t: 'mode', labels: ts.map(t => t[0].toUpperCase() + t.slice(1)), min: 1, max: 1, card, list: [], src: c.src, hint: 'type', title: 'Choose a creature type' }))?.[0] ?? 0;
      ch.type = ts[k]; g.log(me, `${pname(g.P(me))} choose${g.P(me).human ? '' : 's'} ${ts[k]}`); g.touch(); return;
    }
    case 'byhand': await A.guide?.(g, me, e.text, c.src); return;
    case 'later': (g.s.later ??= []).push({ at: e.at, not: (e.at === 'end' || e.at === 'myend') && g.s.phase === 'end' || (e.at === 'upkeep' || e.at === 'myupkeep') && g.s.phase === 'untap' || (e.at === 'main' && g.s.phase !== 'untap') ? g.s.turn : 0, me, src: c.src, it: c.it, tg: c.tg, amt: c.amt, x: c.x, do: e.do }); return;
    case 'watch': { const o = e.o ? g.sel(e.o, c).find(r => 'o' in r) : undefined; if (e.o && !o) return; (g.s.watch ??= []).push({ a: e.a, me, src: c.src, id: o && 'o' in o ? o.o : undefined, once: e.once, until: e.until === 'ever' ? 1e9 : g.s.turn + 1 }); return; }
    case 'amass': {
      const n = N(e.n); let [army] = g.creatures(me).filter(x => g.what(x).subs.includes('army'));
      army ??= g.createToken(tokenDef({ name: `${e.sub[0].toUpperCase() + e.sub.slice(1)} Army`, p: 0, t: 0, types: ['creature'], subs: [e.sub, 'army'], colors: ['B'], kw: [] }), me);
      g.addCtr(army, '+1/+1', n, me); now([army]); return;
    }
    case 'bolster': { const [w] = g.creatures(me).sort((a, b) => g.view(a).t - g.view(b).t || g.view(b).p - g.view(a).p), n = N(e.n); if (w && n) g.addCtr(w, '+1/+1', n, me); return; }
    case 'tick': { const i = g.s.inst[c.src]; if (i?.zone !== 'bf') return; const had = i.ctr[e.c] ?? 0; i.ctr[e.c] = Math.max(0, had - 1); if (e.c === 'fade' ? had < 1 : had <= 1) g.sacrifice(c.src); g.touch(); return; }

    /* ---------- libraries ---------- */
    case 'search': {
      const S = e.who ? g.whos(e.who, c)[0] : me; if (S === undefined) return;
      g.emit('search', null, { pl: S, that: S }); if (g.rules('nosearch', S).length) { c.did = false; return; }
      const P = g.P(S), from = P.lib.filter(id => g.match(id, { ...e.f, ctrl: undefined }, S, c.src, undefined, c)); let l: number[] = [];
      if (from.length) {
        // One of each card is enough to choose from.
        if (e.same) { const [a]: number[] = await g.agents[S].ask(g, S, { t: 'pick', from: [...new Map(from.map(id => [g.i(id).def, id])).values()], min: 0, max: 1, why: 'land', card, good: true }) ?? []; if (a) l = [a, ...from.filter(x => x !== a && g.def(x).subs.some(q => g.def(a).subs.includes(q))).slice(0, e.n - 1)]; }
        const uniq = [...new Map(from.map(id => [g.i(id).def, id])).values()];
        if (!e.same) l = await g.agents[S].ask(g, S, { t: 'pick', from: e.n > 1 ? from.filter((id, k) => from.findIndex(q => g.i(q).def === g.i(id).def) >= k - 1) : uniq, min: 0, max: Math.min(e.n, from.length), why: e.dest === 'bf' || g.def(from[0]).types.includes('land') ? 'land' : 'search', card, good: true }) ?? [];
        l.forEach((id, k) => { const to = e.also && k === 0 ? e.also : e; if (to.dest === 'bf') { if (e.attach && g.s.inst[c.src]?.zone === 'bf' && g.def(id).subs.some(s => s === 'aura' || s === 'equipment')) g.enter(id, S, { on: c.src }); else g.enter(id, S, { tapped: to.tapped }); } else if (to.dest !== 'top') g.move(id, to.dest === 'hand' ? 'hand' : to.dest === 'gy' ? 'gy' : 'exile'); });
        if (e.dest === 'exile') (g.s.inst[c.src] ? (g.i(c.src).link ??= []) : []).push(...l);
        g.shuffle(P.lib);
        if (e.dest === 'top') for (const id of l) { P.lib.splice(P.lib.indexOf(id), 1); P.lib.unshift(id); }
        if (l.length) g.log(S, `${pname(P)} ${P.human ? 'find' : 'finds'} ${l.map(id => g.def(id).name).join(', ')}`);
      }
      now(l); g.touch(); return;
    }
    case 'mill': { const l: number[] = []; for (const p of g.whos(e.who, c)) for (let k = N(e.n); k > 0 && g.P(p).lib.length; k--) { const id = g.P(p).lib[0]; g.move(id, 'gy'); l.push(id); } c.set = l.filter(x => g.i(x).zone === 'gy' || g.i(x).zone === 'exile'); c.it = l.map(x => g.ref(x)); c.amt = l.length; c.did = l.length > 0; return; }
    case 'scry': case 'surveil': {
      const P = g.P(me), top = P.lib.slice(0, N(e.n)); if (!top.length) return;
      const away: number[] = await A.ask(g, me, { t: 'top', cards: top, to: e.op === 'scry' ? 'bottom' : 'gy' }) ?? [];
      for (const id of away) g.move(id, e.op === 'scry' ? 'lib' : 'gy', { bottom: true });
      g.emit('scry', null, { pl: me }); if (e.op === 'surveil') g.emit('surveil', null, { pl: me }); g.touch(); return;
    }
    case 'toplook': return;
    case 'peek': { const p = e.who ? g.whos(e.who, c)[0] : me; if (p === undefined) { c.set = []; return; } c.set = g.P(p).lib.slice(0, N(e.n)); c.it = c.set.map(x => g.ref(x)); c.did = c.set.length > 0; if (g.P(me).human && p !== me && c.set.length) await A.ask(g, me, { t: 'pick', from: [...c.set], min: 0, max: 0, why: 'look', card, good: true }); return; }
    case 'dig': {
      const p = e.who ? g.whos(e.who, c)[0] : me; if (p === undefined) return; const P = g.P(p), seen: number[] = [], hit: number[] = [];
      for (const id of [...P.lib]) { if (hit.length >= e.n) break; if (g.match(id, { ...e.f, ctrl: undefined }, p, c.src, undefined, c)) hit.push(id); else seen.push(id); if (e.ex) g.move(id, 'exile'); }
      if (hit[0]) g.log(p, `${pname(P)} reveal${P.human ? '' : 's'} ${hit.map(x => g.def(x).name).join(', ')}`); if (!hit.length && !e.ex) g.shuffle(P.lib);
      c.set = seen; now(hit); c.amt = seen.length + hit.length; return;
    }
    case 'exiletop': { const l: number[] = []; for (const p of g.whos(e.who, c)) for (let k = N(e.n); k > 0 && g.P(p).lib.length; k--) { const id = g.P(p).lib[0]; g.move(id, 'exile'); l.push(id); } c.set = l; now(l); if (g.s.inst[c.src]) (g.i(c.src).link ??= []).push(...l); return; }
    case 'take': {
      const from = (c.set ?? []).filter(x => g.s.inst[x] && (!e.f || g.match(x, { ...e.f, ctrl: undefined }, me, c.src, undefined, c))); if (!from.length) { c.it = []; c.did = false; return; }
      const n = Math.min(typeof e.n === 'number' && e.n === 9 ? N(e.n) : N(e.n), from.length), opt = e.up || (!!e.f && !e.all);
      const l: number[] = e.all ? from : n === from.length && !opt ? from : await A.ask(g, me, { t: 'pick', from, min: opt ? 0 : n, max: n, why: 'take', card, good: true }) ?? [];
      for (const id of l) send(id, e.dest, { tapped: e.tapped }); if (e.dest === 'exile' && g.s.inst[c.src]) (g.i(c.src).link ??= []).push(...l);
      c.set = (c.set ?? []).filter(x => !l.includes(x)); now(l); c.amt = l.length; return;
    }
    case 'rest': { const l = (c.set ?? []).filter(x => g.s.inst[x] && !g.i(x).token); if (e.dest !== 'top') for (const id of e.dest === 'bottom' ? g.shuffle([...l]) : l) send(id, e.dest); c.set = []; return; }
    case 'look': {
      const P = g.P(me), top = P.lib.slice(0, N(e.n)); if (!top.length) return;
      const from = e.f ? top.filter(id => g.match(id, { ...e.f!, ctrl: undefined }, me)) : top;
      const l: number[] = e.all ? from : from.length ? await A.ask(g, me, { t: 'pick', from, min: e.f ? 0 : Math.min(e.take, from.length), max: Math.min(e.take, from.length), why: 'take', card, good: true }) ?? [] : [];
      for (const id of top) if (e.dest === 'bf' && l.includes(id)) g.enter(id, me, { tapped: e.tapped }); else g.move(id, l.includes(id) ? 'hand' : e.rest === 'gy' ? 'gy' : 'lib', { bottom: true }); return;
    }
    case 'impulse': { const P = g.P(me); for (let k = N(e.n); k > 0 && P.lib.length; k--) { const id = P.lib[0]; g.move(id, 'exile'); g.i(id).playUntil = g.s.turn + (e.long ? g.alive().length : 0); } return; }
    case 'playable': {
      const n = g.alive().length, away = (g.s.players.length + me - g.s.active) % g.s.players.length, until = e.until === 'eot' ? g.s.turn : e.until === 'ever' ? 1e9 : g.s.turn + (away || n);
      for (const r of e.o ? g.sel(e.o, c, true) : (c.set ?? []).map(x => g.ref(x))) if ('o' in r && g.s.inst[r.o] && ['exile', 'gy'].includes(g.i(r.o).zone) && !g.i(r.o).token && (!e.f || g.match(r.o, { ...e.f, ctrl: undefined }, me))) { if (g.i(r.o).zone === 'gy') g.move(r.o, 'exile'); g.i(r.o).play = { who: e.cost ? g.i(r.o).owner : me, until, free: e.free, any: e.any, cost: e.cost }; }
      g.touch(); return;
    }
    case 'castnow': {
      let any = false;
      for (const r of g.sel(e.o, c, true)) {
        if (!('o' in r) || !g.s.inst[r.o] || g.i(r.o).zone === 'bf' || g.i(r.o).zone === 'stack') continue; const d = g.def(r.o); if (e.f && !g.match(r.o, { ...e.f, ctrl: undefined }, me)) continue;
        if (d.types.includes('land') || (d.left.length && !g.P(me).human)) continue; const had = g.i(r.o).play, i = g.i(r.o), z = i.zone; if (z !== 'exile') { g.move(r.o, 'exile'); }
        i.play = had?.way === 'madness' || had?.way === 'miracle' ? had : { who: me, until: g.s.turn, free: e.free };
        const can = !g.whyNot(me, r.o, { anytime: true, free: e.free }); if (can && await A.ask(g, me, { t: 'yes', text: `Cast ${d.name}${e.free ? ' without paying its mana cost' : had?.cost ? ` for ${had.cost}` : ''}?`, card: i.def, body: { targets: [], do: [{ op: 'draw', n: 1, who: 'you' }] } })) any = (await g.cast(me, r.o, { anytime: true, free: e.free })) || any;
        if (i.zone === 'exile') { i.play = undefined; if (z !== 'exile') g.move(r.o, z, { bottom: false }); }
        else if (e.exile && g.zone(i.owner, 'gy').includes(r.o)) g.move(r.o, 'exile');
      }
      c.did = any; return;
    }
    case 'freecast': {
      const from = (e.zone === 'hand' ? g.P(me).hand : g.P(me).gy).filter(x => !g.def(x).types.includes('land') && !(g.def(x).left.length && !g.P(me).human) && g.match(x, { ...e.f, ctrl: undefined }, me, c.src, undefined, c)); if (!from.length) { c.did = false; return; }
      const [x]: number[] = await A.ask(g, me, { t: 'pick', from, min: 0, max: 1, why: 'choose', card, good: true }) ?? []; c.did = false; if (!x) return;
      g.move(x, 'exile'); g.i(x).play = { who: me, until: g.s.turn, free: true }; c.did = await g.cast(me, x, { anytime: true, free: true }); if (g.zone(me, 'exile').includes(x)) g.move(x, e.zone); return;
    }
    case 'castcopy': {
      const r = g.sel(e.o, c, true).find(q => 'o' in q); if (!r || !('o' in r) || !g.s.inst[r.o]) return;
      const id = g.make(g.i(r.o).def, me, 'exile', true); g.P(me).exile.push(id); g.i(id).play = { who: me, until: g.s.turn, free: true };
      c.did = await g.cast(me, id, { anytime: true, free: true }); if (g.i(id).zone === 'exile') g.detach(id); return;
    }
    case 'copyspell': {
      const r = g.sel(e.o, c, true).find(q => 'o' in q && g.s.stack.some(k => k.card === q.o)), k = r && 'o' in r ? g.s.stack.find(x => x.card === r.o) : e.o.k === 'self' || e.o.k === 'it' ? c.item : undefined; if (!k) return; const n = e.n === undefined ? 1 : N(e.n), d = g.s.defs[k.def];
      for (let q = 0; q < Math.min(n, 20); q++) {
        if (!d.types.includes('instant') && !d.types.includes('sorcery')) { const v = variant(g, d, e.mods, c); g.s.defs[v.id] ??= v; const t = g.createToken(v, me); if (d.subs.includes('aura')) { const h = k.tg[0]?.[0]; if (h && 'o' in h && g.ok(h)) g.i(t).attached = h.o; } continue; }
        const cc: Ctx = { ...g.ctx(me, k.card ?? c.src), x: k.x, kicked: g.s.inst[k.card ?? 0]?.kicked, body: k.body }; const tg = k.body.targets.length ? await g.aim(k.body, cc, d.text, false) : []; if (!tg) continue; cc.tg = tg;
        g.log(me, `A copy of ${k.name} resolves`, k.def); await g.beat('trigger', { id: c.src, by: me }); await g.run(k.body.do, cc);
      }
      return;
    }
    case 'discover': { const n = N(e.n); await g.cascade(me, n, true); return; }
    case 'learn': { const h = g.P(me).hand; if (!h.length) return; const l: number[] = await A.ask(g, me, { t: 'pick', from: [...h], min: 0, max: 1, why: 'discard', card, good: false }) ?? []; if (l[0]) { g.discard(me, l[0]); g.draw(me, 1); } return; }
    case 'handto': {
      for (const p of g.whos(e.who, c)) {
        const from = g.P(p).hand.filter(x => !e.f || g.match(x, { ...e.f, ctrl: undefined }, p, c.src, undefined, c)), n = Math.min(N(e.n), from.length); if (!n) { c.did = false; continue; } const opt = e.up || e.dest === 'bf';
        const l: number[] = n === from.length && !opt ? from : await g.agents[p].ask(g, p, { t: 'pick', from, min: opt ? 0 : n, max: n, why: e.dest === 'bf' ? (g.def(from[0]).types.includes('land') ? 'land' : 'choose') : 'discard', card, good: e.dest === 'bf' }) ?? [];
        for (const x of l) send(x, e.dest, { tapped: e.tapped }); now(l); c.amt = l.length;
      }
      return;
    }
    case 'recycle': for (const p of g.whos(e.who, c)) { const P = g.P(p), l = [...(e.from.includes('hand') ? P.hand : []), ...(e.from.includes('gy') ? P.gy : [])]; for (const x of l) g.move(x, 'lib'); g.shuffle(P.lib); const n = e.draw === undefined ? 0 : typeof e.draw === 'object' && e.draw.k === 'that' ? l.length : N(e.draw); if (n) g.draw(p, n); } return;
    case 'gy': {
      const pickd = e.o.k === 'pick' ? await ids(e.o, true) : undefined, l = pickd ?? g.objs(g.sel(e.o, c).length ? g.sel(e.o, c) : e.o.k === 'target' ? [] : c.it), done: number[] = [];
      for (const id of l) { if (g.i(id).zone !== 'gy' || g.i(id).token) continue; if (e.dest === 'bf') { send(id, 'bf', { tapped: e.tapped, mine: e.mine }); if (g.i(id).zone === 'bf') { done.push(id); if (e.attacking) { const at = g.s.inst[c.src]?.atk ?? -1; g.i(id).atk = at >= 0 ? at : g.opps(me)[0]?.id ?? -1; g.i(id).tapped = true; } } } else { send(id, e.dest === 'hand' ? 'hand' : e.dest); done.push(id); } }
      now(done, e.o.k === 'self'); return;
    }
    case 'exilegy': for (const p of g.whos(e.who, c)) for (const id of [...g.P(p).gy]) g.move(id, 'exile'); return;
    case 'wheel': { let most = 0; for (const p of g.whos(e.who, c)) { most = Math.max(most, g.P(p).hand.length); for (const id of [...g.P(p).hand]) g.discard(p, id); } for (const p of g.whos(e.who, c)) g.draw(p, e.n < 0 ? most : e.n); return; }
    case 'pguard': g.P(me)[e.all ? 'safe' : 'guard'] = e.next ? g.s.turn + g.alive().length - (g.s.active === me ? 0 : 1) : g.s.turn; g.touch(); return;
    case 'flashy': g.P(me).flash = g.s.turn; return;
    case 'exert': if (g.s.inst[c.src]?.zone === 'bf') { g.i(c.src).stun++; g.i(c.src).exert = g.s.turn; g.emit('exerted', c.src, { it: [g.ref(c.src)] }); c.did = true; } return;
    case 'shuffle': g.shuffle(g.P(me).lib); return;
    case 'handToLand': {
      const from = g.P(me).hand.filter(id => g.def(id).types.includes('land')); if (!from.length) return;
      const [id]: number[] = await A.ask(g, me, { t: 'pick', from, min: 0, max: 1, why: 'land', card, good: true }) ?? []; if (id) g.enter(id, me, { tapped: true }); return;
    }
    case 'explore': {
      const P = g.P(me), id = P.lib[0], r = c.tg.flat().length ? c.tg.flat() : c.it.length ? c.it : [g.ref(c.src)], [t] = g.objs(r); if (id === undefined) return;
      if (g.def(id).types.includes('land')) g.move(id, 'hand'); else { if (t !== undefined && g.i(t).zone === 'bf') g.addCtr(t, '+1/+1', 1, me); const away: number[] = await A.ask(g, me, { t: 'top', cards: [id], to: 'gy' }) ?? []; if (away.length) g.move(id, 'gy'); }
      if (t !== undefined) g.emit('explores', t, { it: [g.ref(t)] }); g.touch(); return;
    }
    case 'connive': {
      const n = N(e.n); for (const id of g.objs(await g.pickSel(e.o, c, true))) { const p = g.i(id).zone === 'bf' ? g.i(id).ctrl : me; g.draw(p, n); const H = g.P(p).hand, k = Math.min(n, H.length), l: number[] = !k ? [] : await g.agents[p].ask(g, p, { t: 'pick', from: [...H], min: k, max: k, why: 'discard', card, good: false }) ?? []; const non = l.filter(x => !g.def(x).types.includes('land')).length; for (const x of l) g.discard(p, x); if (non && g.i(id).zone === 'bf') g.addCtr(id, '+1/+1', non, p); g.emit('connives', id, { it: [g.ref(id)] }); }
      return;
    }
    case 'endure': {
      const n = N(e.n), [id] = g.objs(g.sel(e.o, c)); if (!n) return; const spirit = tokenDef({ name: 'Spirit', p: n, t: n, types: ['creature'], subs: ['spirit'], colors: ['W'], kw: [] });
      const k: number = id === undefined || g.i(id).zone !== 'bf' ? 1 : (await A.ask(g, me, { t: 'mode', labels: [`Put ${n} +1/+1 counters on it`, `Create a ${n}/${n} Spirit`], min: 1, max: 1, card, list: [{ targets: [], do: [{ op: 'ctr', o: SELF, kind: '+1/+1', n }] }, { targets: [], do: [{ op: 'token', n: 1, who: 'you', tok: { name: 'Spirit', p: n, t: n, types: ['creature'], subs: ['spirit'], colors: ['W'], kw: [] } }] }], src: c.src }))?.[0] ?? 0;
      if (k === 0) g.addCtr(id, '+1/+1', n, me); else g.createToken(spirit, me); return;
    }
    case 'earthbend': for (const id of g.objs(g.sel(e.o, c))) { if (!g.isType(id, 'creature')) g.alter(id, { p: 0, t: 0, kw: ['haste'], cant: [], types: ['creature'], set: { p: 0, t: 0 }, ab: [{ k: 'trig', on: [{ e: 'dies', self: true }, { e: 'exiled', self: true }], text: 'When it dies or is exiled, return it to the battlefield tapped', targets: [], do: [{ op: 'back', o: SELF, tapped: true }] }] }, 'ever', c); g.addCtr(id, '+1/+1', N(e.n), me); } return;
    case 'manifest': {
      const p = e.who ? g.whos(e.who, c)[0] ?? me : me, P = g.P(p), l: number[] = [];
      for (let k = N(e.n); k > 0 && P.lib.length; k--) {
        let id = P.lib[0]; if (e.how === 'dread' && P.lib.length > 1) { const two = P.lib.slice(0, 2); const [x]: number[] = await A.ask(g, me, { t: 'pick', from: two, min: 1, max: 1, why: 'take', card, good: true }) ?? []; id = x ?? two[0]; const other = two.find(q => q !== id)!; g.move(other, 'gy'); }
        g.hide(id, e.how === 'cloak' ? 'cloak' : 'manifest', true); const keep = { orig: g.i(id).orig, down: g.i(id).down, def: g.i(id).def }; g.enter(id, p); Object.assign(g.i(id), keep); g.touch(); l.push(id);
      }
      now(l); return;
    }
    case 'suspend': {
      const way = (c.body as { way?: string } | undefined)?.way ?? '', i = g.i(c.src), d = g.def(c.src); if (i.zone !== 'hand') return; g.move(c.src, 'exile'); if (!g.P(i.owner).exile.includes(c.src)) return;
      if (way.startsWith('suspend:')) { i.ctr.time = +way.slice(8); i.hold = 1; g.log(me, `${d.name} is suspended`, i.def); }
      else { const a = d.ab.find(q => q.k === 'alt' && q.way === way) as { cost: string } | undefined; i.play = { who: me, until: 1e9, after: g.s.turn + 1, way, cost: a?.cost ?? '{0}', free: way === 'plot' || undefined }; g.log(me, way === 'plot' ? `${d.name} is plotted` : 'A card is foretold', way === 'plot' ? i.def : undefined); g.emit('foretold', c.src, { pl: me }); }
      g.touch(); return;
    }

    /* ---------- players ---------- */
    case 'edict': {
      const got: number[] = [];
      for (const p of g.whos(e.who, c)) {
        const from = g.s.bf.filter(id => g.i(id).ctrl === p && !g.view(id).cant.has('sacrificed') && g.match(id, { ...e.f, ctrl: undefined, other: e.f.other }, p, c.src, p)), n = Math.min(N(e.n), from.length);
        if (!n) continue;
        const l: number[] = from.length === n ? from : await g.agents[p].ask(g, p, { t: 'pick', from, min: n, max: n, why: 'sacrifice', card, good: false });
        for (const id of l) { got.push(id); if (e.how === 'exile') g.move(id, 'exile'); else if (e.how === 'bounce') g.move(id, 'hand'); else g.sacrifice(id); }
      }
      c.it = c.paid = got.map(x => g.ref(x)); c.did = got.length > 0; c.amt = got.length; return;
    }
    case 'as': {
      let any = false, moved = false; const was = c.it, its: Ref[] = [], sets: number[] = [], who = g.whos(e.who, c);
      for (const p of who) { const q = as(p, { it: was }); await g.run(e.do, q); any ||= !!q.did; if (q.it !== was) { moved = true; its.push(...q.it); } if (q.set && q.set !== c.set) sets.push(...q.set); c.amt = q.amt; if (g.s.over) return; }
      if (moved) { c.it = its; c.none = !its.length; } if (sets.length) c.set = sets; c.did = any; return;
    }
    case 'monarch': for (const p of g.whos(e.who, c)) g.crown(p); return;
    case 'ring': {
      const P = g.P(me), mine = g.creatures(me); P.ring = Math.min(4, (P.ring ?? 0) + 1); if (mine.length) { const old = mine.find(x => g.i(x).ringed), [x]: number[] = mine.length === 1 ? mine : await A.ask(g, me, { t: 'pick', from: mine, min: 1, max: 1, why: 'choose', card, good: true }) ?? []; if (x) { if (old) g.i(old).ringed = undefined; g.i(x).ringed = true; } }
      g.emit('ringtempts', null, { pl: me }); g.touch(); return;
    }
    case 'speed': g.P(me).speed = Math.min(4, (g.P(me).speed ?? 0) + 1); return;
    case 'bless': g.P(me).blessed = true; return;
    case 'retarget': {
      const r = c.tg.flat().find(x => 'o' in x), k = r && 'o' in r ? g.s.stack.find(x => x.card === r.o) : undefined; c.did = false; if (!k || !k.body.targets.length || !k.tg.flat().length) return;
      const cc: Ctx = { ...g.ctx(k.by, k.card ?? c.src), x: k.x }, tg = await g.aim(k.body, cc, g.s.defs[k.def].text, false, me); if (!tg) return;
      k.tg = tg; c.did = true; g.log(me, `${pname(g.P(me))} change${g.P(me).human ? '' : 's'} where ${k.name} is pointed`, k.def); g.touch(); return;
    }
    // Safe from everything, and not a point of life either way, until your next turn.
    case 'shelter': { const P = g.P(me); if (e.life) { P.still = g.s.turn; return; } P.safe = P.guard = P.still = g.s.turn + (g.s.active === me ? 1 : 0); g.touch(); return; }
    case 'livingdeath': {
      const back = g.s.players.map(p => p.gy.filter(x => g.def(x).types.includes('creature'))); for (const l of back) for (const x of l) g.move(x, 'exile');
      await more(g, { op: 'sac', o: { k: 'all', f: { any: [{ types: ['creature'] }] } } }, c); back.forEach((l, p) => l.forEach(x => { if (g.i(x).zone === 'exile') g.enter(x, p); })); return;
    }
    case 'piles': {
      const all = [...(c.set ?? [])]; if (!all.length) return; const foe = g.opps(me)[0]?.id ?? me, cut = e.split === 'you' ? me : foe, takes = e.pick === 'you' ? me : foe;
      const worth = (x: number) => (g.def(x).types.includes('land') ? 1.5 : 2 + g.def(x).cmc * 0.6), sum = (l: number[]) => l.reduce((n, x) => n + worth(x), 0);
      let one: number[] = [];
      if (g.P(cut).human) one = await g.agents[cut].ask(g, cut, { t: 'pick', from: all, min: 0, max: all.length, why: 'pile', card, good: true }) ?? [];
      else for (const x of [...all].sort((a, b) => worth(b) - worth(a))) if (sum(one) <= sum(all.filter(y => y !== x && !one.includes(y))) - sum(one) * 0.5 && sum(one) + worth(x) <= sum(all) * 0.6) one.push(x);
      const two = all.filter(x => !one.includes(x)), say = (l: number[]) => (l.length ? l.map(x => g.def(x).name).join(', ') : 'Nothing');
      // Whoever picks takes the better pile for themselves, or leaves you the worse one.
      const k: number = g.P(takes).human ? (await g.agents[takes].ask(g, takes, { t: 'mode', labels: [say(one), say(two)], min: 1, max: 1, card, list: [], src: c.src, title: takes === me ? `Pick a pile ${e.a === 'hand' ? 'to keep' : ''}`.trim() : 'Pick the pile they get' }))?.[0] ?? 0 : (sum(one) >= sum(two)) === (takes === me) ? 0 : 1;
      const [a, b] = k ? [two, one] : [one, two]; for (const [l, to] of [[a, e.a], [b, e.b]] as const) for (const x of l) if (to === 'bf') g.enter(x, me); else if (to === 'top' || to === 'bottom') g.move(x, 'lib', { bottom: to === 'bottom' }); else if (to !== 'shuffle') g.move(x, to);
      g.log(me, `${pname(g.P(me))} take${g.P(me).human ? '' : 's'} ${say(a)}`); c.it = a.map(x => g.ref(x)); c.set = []; return;
    }
    case 'win': for (const p of g.whos(e.who, c)) for (const o of g.opps(p)) if (!g.rules('cantlose', o.id).length) o.lost = true; return;
    case 'losegame': for (const p of g.whos(e.who, c)) if (!g.rules('cantlose', p).length) { g.P(p).life = Math.min(0, g.P(p).life); g.P(p).lost = true; } return;
    case 'turn': for (const p of g.whos(e.who, c)) if (!g.rules('noextra', p).length) (g.s.extra ??= []).push(p); return;
    case 'combat': g.s.attackDone = false; g.s.fought = false; g.s.more = (g.s.more ?? 0) + 1; return;
    case 'nolife': for (const p of g.whos(e.who, c)) g.P(p).nogain = g.s.turn; return;
    case 'nocast': for (const p of g.whos(e.who, c)) g.P(p).nocast = g.s.turn; return;
    case 'noprevent': g.s.hard = true; return;
    case 'fog': g.s.fog = true; return;
    case 'extraLand': g.P(me).landsLeft++; g.touch(); return;
    case 'prevent': {
      const n = e.n === 'all' ? 'all' : N(e.n);
      if (e.who) for (const p of g.whos(e.who, c)) { const P = g.P(p); if (n === 'all') { if (e.combat) P.noCombatDmg = true; else P.noDmg = true; } else P.shield = (P.shield ?? 0) + n; }
      if (e.o) for (const r of await g.pickSel(e.o, c, !e.by)) { if ('p' in r) { const P = g.P(r.p); if (n === 'all') P.noDmg = true; else P.shield = (P.shield ?? 0) + n; continue; } if (!g.ok(r)) continue; const q = g.i(r.o).eot; if (e.by) { if (e.combat) q.noCombatDeal = true; else q.noDeal = true; } else if (n === 'all') { if (e.combat) q.noCombatDmg = true; else q.noDmg = true; } else q.shield = (q.shield ?? 0) + n; }
      return;
    }
    case 'nodamage': return;
    case 'counter': {
      const r = c.tg.flat().find(x => 'o' in x) ?? c.it.find(x => 'o' in x), k = r && 'o' in r ? g.s.stack.find(x => x.card === r.o) : undefined; c.did = false;
      if (!k) return; const d = g.s.defs[k.def]; if (!e.soft && d.ab.some(a => a.k === 'static' && a.r === 'uncounterable' && a.to === 'self') || !e.soft && g.rules('uncounterable', k.by).some(({ st, id }) => st.f && g.match(k.card!, { ...st.f, ctrl: undefined }, k.by, id))) { g.log(k.by, `${k.name} can’t be countered`, k.def); return; }
      const tax = e.x !== undefined ? N(e.x) : e.unless;
      if (!e.soft && g.s.inst[k.card!]?.eot.cant.includes('countered')) { g.log(k.by, `${k.name} can’t be countered`, k.def); return; }
      if (tax && g.plan(k.by, { pips: [], generic: tax, x: 0 })) { await g.pay(k.by, { pips: [], generic: tax, x: 0 }); g.log(k.by, `${pname(g.P(k.by))} pay${g.P(k.by).human ? '' : 's'} ${tax}`); return; }
      if (e.x !== undefined && !tax) return;
      k.countered = true; k.to = e.to; c.did = true; g.log(me, `${k.name} ${e.soft ? 'goes back to its owner' : 'is countered'}`, k.def); g.touch(); return;
    }
    case 'mana': {
      const P = g.P(me), opts = [...new Set(e.opts.flatMap(o => (g.s.inst[c.src] ? g.paint(o, me, c.src, e.among) : [o])))]; if (!opts.length) return;
      const n = N(e.n), pick = async () => (opts.length === 1 ? opts[0] : opts[(await A.ask(g, me, { t: 'mode', labels: opts.map(o => [...o].map(x => `{${x}}`).join('')), min: 1, max: 1, card, list: [], src: c.src, hint: 'mine' }))?.[0] ?? 0]);
      if (e.combo && n <= 3) for (let k = 0; k < n; k++) for (const x of await pick()) P.mana[x] = (P.mana[x] ?? 0) + 1;
      else { const o = await pick(); for (let k = n; k > 0; k--) for (const x of o) P.mana[x] = (P.mana[x] ?? 0) + 1; }
      g.touch(); return;
    }
    case 'control': {
      const to = e.who ? g.whos(e.who, c)[0] ?? me : me;
      for (const id of await ids(e.o)) { const i = g.i(id); if (i.ctrl === to && !e.eot) continue; if (e.eot && i.eot.ctrlBack === undefined) i.eot.ctrlBack = i.ctrl; if (e.src) (i.while ??= []).push({ p: 0, t: 0, kw: [], cant: [], src: c.src, ctrlBack: i.ctrl }); i.ctrl = to; i.sick = true; i.atk = -1; i.blk = 0; } c.did = true; g.touch(); return;
    }
    case 'that': c.that = g.whos(e.who, c)[0]; return;
    case 'exchange': { const [a, a2] = g.objs(g.sel(e.a, c)), [b0] = g.objs(g.sel(e.b, c)), b = b0 === a ? a2 : b0; if (a === undefined || b === undefined) return; const x = g.i(a).ctrl, y = g.i(b).ctrl; for (const [id, to] of [[a, y], [b, x]] as const) if (g.i(id).ctrl !== to) { Object.assign(g.i(id), { ctrl: to, sick: true, atk: -1, blk: 0 }); } g.touch(); return; }
    case 'blink': { const l: number[] = []; for (const id of await ids(e.o, true)) { if (g.i(id).token) { g.move(id, 'exile'); continue; } const cm = g.i(id).cmdr; g.i(id).cmdr = false; g.move(id, 'exile'); g.i(id).cmdr = cm; g.enter(id, e.mine ? me : g.i(id).owner, { tapped: e.tapped }); l.push(id); } now(l); return; }
    case 'attach': { const [to] = g.objs(await g.pickSel(e.o, c, true)), l = e.what ? g.objs(g.sel(e.what, c)) : [c.src]; for (const x of l) if (to !== undefined && x !== to && g.s.inst[x]?.zone === 'bf' && g.i(to).zone === 'bf') g.i(x).attached = to; g.touch(); return; }
    case 'monstrous': if (g.s.inst[c.src]) { g.i(c.src).monstrous = true; g.emit('monstrous', c.src, { it: [g.ref(c.src)] }); } return;
    case 'cascade': return;
    case 'link': { const s = g.s.inst[c.src]; if (s) (s.link ??= []).push(...c.it.flatMap(r => ('o' in r ? [r.o] : []))); return; }
    case 'setamt': c.amt = N(e.n); return;
    case 'evolve': {
      // Exploit: an optional sacrifice that other abilities listen for.
      const from = g.creatures(me); if (!from.length) return; const v = (g.def(c.src).ab.some(a => a.k === 'trig' && a.on.some(q => q.e === 'exploits'))); const [x]: number[] = v || g.P(me).human ? await A.ask(g, me, { t: 'pick', from, min: 0, max: 1, why: 'sacrifice', card, good: false }) ?? [] : []; const y = x ?? (v && !g.P(me).human ? from.sort((p, q) => g.view(p).p + g.view(p).t - g.view(q).p - g.view(q).t)[0] : undefined);
      if (y !== undefined) { g.sacrifice(y); g.emit('exploits', c.src, { it: [g.ref(y)] }); } return;
    }
    case 'devour': { const from = g.s.bf.filter(x => g.match(x, e.f, me, c.src)); if (!from.length) return; const l: number[] = await A.ask(g, me, { t: 'pick', from, min: 0, max: from.length, why: 'sacrifice', card, good: false }) ?? []; for (const x of l) g.sacrifice(x); g.addCtr(c.src, '+1/+1', l.length * e.n, me); return; }
    case 'tribute': { const o = g.opps(me)[0]; if (!o) return; const yes = await g.agents[o.id].ask(g, o.id, { t: 'yes', text: `Put ${e.n} +1/+1 counters on ${g.def(c.src).name}? If not, it does something else.`, card, body: { targets: [], do: [] } }); if (yes) { g.addCtr(c.src, '+1/+1', e.n, o.id); g.i(c.src).monstrous = true; } return; }
    case 'clone': {
      let id: number | undefined; if (e.o) id = g.objs(g.sel(e.o, c))[0]; else { const from = g.s.bf.filter(x => x !== c.src && g.match(x, e.f, me, c.src)); if (from.length) id = (await A.ask(g, me, { t: 'pick', from, min: 0, max: 1, why: 'copy', card, good: true }) ?? [])[0]; }
      if (id !== undefined && e.on) { const d = variant(g, g.def(id), e.mods, c); for (const x of g.objs(g.sel(e.on, c))) if (g.i(x).zone === 'bf') { const i = g.i(x); i.orig ??= i.def; i.def = d.id; g.s.defs[d.id] ??= d; if (e.until === 'eot') i.forever.kw.push('eot-copy'); } g.touch(); return; }
      if (id === undefined || g.s.inst[c.src]?.zone !== 'bf') return; const i = g.i(c.src), d = variant(g, g.def(id), e.mods, c); g.s.defs[d.id] ??= d; i.orig ??= i.def; i.def = d.id; if (e.until === 'eot') i.forever.kw.push('eot-copy'); g.touch();
      if (!e.o) { g.arrive(c.src, { ...g.ctx(me, c.src) }); for (const a of d.ab) if (a.k === 'trig' && !a.first && a.on.some(w => w.e === 'enters' && 'self' in w && w.self)) g.queueUp(a, c.src, me, { it: [g.ref(c.src)], that: me }); }
      return;
    }
    case 'soulbond': {
      const s = g.i(c.src), n = c.it.find(r => 'o' in r), other = n && 'o' in n && n.o !== c.src ? n.o : undefined; if (s.zone !== 'bf' || s.pair) return;
      const from = other !== undefined ? [other] : g.creatures(me).filter(x => x !== c.src && !g.i(x).pair); if (!from.length || from.some(x => g.i(x).pair)) return; const [x]: number[] = from.length === 1 ? from : await A.ask(g, me, { t: 'pick', from, min: 0, max: 1, why: 'choose', card, good: true }) ?? []; if (x) { s.pair = x; g.i(x).pair = c.src; g.touch(); } return;
    }
    case 'cipher': {
      const from = g.creatures(me); if (!from.length || !g.s.inst[c.src]) return; const [x]: number[] = await A.ask(g, me, { t: 'pick', from, min: 1, max: 1, why: 'choose', card, good: true }) ?? []; if (!x) return; g.move(c.src, 'exile');
      g.alter(x, { p: 0, t: 0, kw: [], cant: [], ab: [{ k: 'trig', on: [{ e: 'hits', self: true }], text: `Cast a copy of ${g.def(c.src).name}`, targets: [], do: [{ op: 'castcopy', o: { k: 'linked' } }] }] }, 'ever', c); (g.i(x).link ??= []).push(c.src); return;
    }
    case 'hide': case 'unhide': return;

    /* ---------- choices and conditions ---------- */
    case 'may': {
      if (e.cost && !(g.costOk(me, c.src, e.cost) && (!e.cost.mana || g.plan(me, readCost(e.cost.mana), { convoke: e.cost.helpers ? 'both' : undefined })))) { c.did = false; if (e.else) await g.run(e.else, c); return; }
      if (e.do.length === 0 && !e.cost) return;
      if (e.cost?.mana?.includes('{X}')) { const base = readCost(e.cost.mana); let max = 0; while (max < 30 && g.plan(me, { ...base, generic: base.generic + base.x * (max + 1) })) max++; const x: number | null = max ? await A.ask(g, me, { t: 'x', max, card, id: c.src, title: 'Pay how much for X?' }) : 0; if (!x) { c.did = false; if (e.else) await g.run(e.else, c); return; } if ((await g.pay(me, { ...base, generic: base.generic + base.x * x })) === null) return; c.x = x; c.did = true; return g.run(e.do, c); }
      const yes = await A.ask(g, me, { t: 'yes', text: c.body && 'text' in c.body ? String((c.body as { text: string }).text) : g.s.inst[c.src] ? g.def(c.src).text : '', card, body: { targets: c.body?.targets ?? [], do: e.cost ? [{ op: 'may', do: e.do, cost: e.cost }] : e.do } });
      if (!yes) { c.did = false; if (e.else) await g.run(e.else, c); return; }
      if (e.cost) { if (e.cost.mana && (await g.pay(me, readCost(e.cost.mana), { convoke: e.cost.helpers ? 'both' : undefined })) === null) return; const r = await g.payExtras(me, c.src, e.cost, card); if (!r.ok) { c.did = false; return; } if (r.it) c.it = c.paid = r.it; if (r.amt) c.amt = r.amt; }
      c.did = true; await g.run(e.do, c);
      // Saying yes and then not finding anything counts as not doing it.
      if (e.else && !e.cost && !c.did && ['take', 'handto', 'edict', 'discard', 'put', 'search', 'gy'].includes(e.do[0]?.op)) await g.run(e.else, c);
      return;
    }
    case 'if': if (g.check(e.c, c) !== !!e.not) return g.run(e.do, c); if (e.else) return g.run(e.else, c); if (e.c.c !== 'did') c.did = false; return;
    case 'unlesspay': {
      const [p] = g.whos(e.who, c); if (p === undefined) return g.run(e.do, c);
      if (e.x !== undefined) { const n = N(e.x); if (!n) { c.did = false; return; } return more(g, { ...e, x: undefined, mana: `{${n}}` }, c); }
      let k = e.cost; const age = k?.helpers ? g.i(c.src)?.ctr.age ?? 1 : 1; if (k?.helpers) k = { mana: k.mana ? k.mana.repeat(age) : undefined, life: k.life ? k.life * age : undefined };
      const n = readCost(e.mana ?? k?.mana ?? ''), able = g.plan(p, n) && (!k || g.costOk(p, c.src, { ...k, mana: undefined }));
      if (able && await g.agents[p].ask(g, p, { t: 'yes', text: `${e.mana ?? k?.mana ? `Pay ${e.mana ?? k?.mana}` : 'Pay the cost'} to stop ${g.s.inst[c.src] ? g.def(c.src).name : 'this'}?`, card, body: { targets: [], do: [] } })) { if ((await g.pay(p, n)) !== null && (!k || (await g.payExtras(p, c.src, { ...k, mana: undefined }, card)).ok)) { c.did = false; return; } }
      c.did = true; return g.run(e.do, c);
    }
    case 'foreach': { for (const r of g.sel(e.o, c)) { if ('o' in r && !g.ok(r)) continue; await g.run(e.do, { ...c, it: [r], that: 'o' in r ? g.i(r.o).ctrl : r.p }); if (g.s.over) return; } return; }
    case 'times': for (let k = Math.min(N(e.n), 40); k > 0; k--) await g.run(e.do, c); return;
    case 'aim': { const q: Ctx = { ...c, tg: [], body: e.b }, t = await g.aim(e.b, q, g.s.inst[c.src] ? g.def(c.src).text : '', false); if (!t) return; q.tg = t; g.pointed(t, me, false); return g.run(e.b.do, q); }
    case 'modal': { const b = await g.pickModes({ min: e.min, max: e.max, list: e.list, labels: e.labels, again: e.again }, c); if (!b) return; const q: Ctx = { ...c, body: b, tg: [] }, t = await g.aim(b, q, g.s.inst[c.src] ? g.def(c.src).text : '', false); if (!t) return; q.tg = t; return g.run(b.do, q); }
    case 'flip': { const won = g.rnd() < 0.5; g.log(me, `${pname(g.P(me))} ${won ? 'win' : 'lose'}${g.P(me).human ? '' : 's'} the flip`); g.emit('coin', null, { pl: me }); if (won) g.emit('flipwin', null, { pl: me }); c.did = won; return g.run(won ? e.win : e.lose, c); }
    case 'clash': { const o = g.opps(me)[0]; const a = g.P(me).lib[0], b = o?.lib[0], won = a !== undefined && g.def(a).cmc > (b === undefined ? -1 : g.def(b).cmc); g.log(me, `Clash: ${a === undefined ? 'nothing' : g.def(a).name} against ${b === undefined ? 'nothing' : g.def(b).name}`); g.emit('clashed', null, { pl: me }); c.did = won; for (const p of [me, o?.id]) { if (p === undefined || !g.P(p).lib.length) continue; const t = g.P(p).lib[0], away: number[] = await g.agents[p].ask(g, p, { t: 'top', cards: [t], to: 'bottom' }) ?? []; if (away.length) g.move(t, 'lib', { bottom: true }); } return won ? g.run(e.win, c) : undefined; }
    case 'roll': { const n = 1 + Math.floor(g.rnd() * e.sides); g.log(me, `${pname(g.P(me))} roll${g.P(me).human ? '' : 's'} ${n}`); c.amt = n; const r = e.table.find(q => n >= q.lo && n <= q.hi); return r ? g.run(r.do, c) : undefined; }
  }
}

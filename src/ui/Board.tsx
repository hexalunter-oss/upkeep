import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MARKS, type Act } from '../engine/game';
import type { CardDef, Ref } from '../engine/types';
import { goalDone, GOALS, goalText, TWISTS, type Door } from '../game/run';
import { Dots, Face, MatPick, Rules, Sheet, useFlip } from './bits';
import { Lines, type Link } from './lines';
import { extra } from './preview';
import { ME, PREFS, setPrefs, useTable, type Table } from './table';

type Menu = { id?: number; pid?: number; x: number; y: number };

type MatProps = { mat?: string; pickMat: (f: File | null) => Promise<void> };

export function Board({ t, door, floor, onLeave, mat, pickMat }: { t: Table; door: Door; floor: number; onLeave: () => void } & MatProps) {
  useTable(t);
  const root = useRef<HTMLDivElement>(null);
  useFlip(root, t.tick);
  const g = t.g, me = g.P(ME), p = t.prompt, q = p?.t === 'ask' ? p.q : null;
  const [menu, setMenu] = useState<Menu | null>(null);
  const [pile, setPile] = useState<{ p: number; z: 'gy' | 'exile' | 'lib' } | null>(null);
  const [panel, setPanel] = useState<'log' | 'options' | 'token' | 'keys' | 'pause' | null>(null);
  useEffect(() => { t.pause(!!panel); return () => t.pause(false); }, [t, panel]);
  const [near, setNear] = useState(1);
  const [pays, setPays] = useState<number[]>([]);
  const [drag, setDrag] = useState<{ id: number; x: number; y: number } | null>(null);
  const down = useRef<{ id: number; x: number; y: number; hold: number; on: boolean; held: boolean } | null>(null);

  /* What can be picked right now */
  const hot = useMemo(() => {
    const s = new Set<string>();
    if (q?.t === 'targets') q.from.forEach(r => s.add('p' in r ? `p${r.p}` : `o${r.o}`));
    if (q?.t === 'pick') q.from.forEach(o => s.add(`o${o}`));
    if (q?.t === 'block') { if (t.blocker) q.attackers.filter(a => g.canBlock(t.blocker, a)).forEach(a => s.add(`o${a}`)); else g.creatures(ME).filter(b => q.attackers.some(a => g.canBlock(b, a))).forEach(b => s.add(`o${b}`)); }
    return s;
  }, [q, t.tick]);
  const chosen = new Set(p?.t === 'ask' ? p.picked.map(r => ('p' in r ? `p${r.p}` : `o${r.o}`)) : []);

  /* ---------- pointer: tap, hold, drag ---------- */
  const openMenu = (id: number, x: number, y: number) => setMenu({ id, x, y });
  const tap = (id: number, x: number, y: number) => {
    const i = g.i(id); if (!i) return;
    if (q) { t.choose({ o: id, z: i.zc }); return; }
    if (!t.free) return;
    // Something you can't cast yet may still be cycled, foretold and so on.
    if (i.zone !== 'bf') { if (g.whyNot(ME, id) && t.acts(id).length) openMenu(id, x, y); else t.play(id); return; }
    if (i.ctrl !== ME) { if (t.attack.size) aim(i.ctrl); else openMenu(id, x, y); return; }
    const acts = g.ab(id).map((a, n) => ({ a, n })).filter(({ a, n }) => a.k === 'act' && !a.mana && !a.from && !g.whyNotAct(ME, id, n));
    const canHit = t.myTurn && !g.s.attackDone && g.canAttack(id);
    if (canHit && (!acts.length || t.attack.has(id))) return t.toggleAttack(id);
    if (canHit || acts.length > 1) return openMenu(id, x, y);
    if (acts.length) return t.use(id, acts[0].n);
    const mana = g.ab(id).findIndex((a, n) => a.k === 'act' && a.mana && !g.whyNotAct(ME, id, n));
    if (mana >= 0) return t.use(id, mana);
    if (g.isType(id, 'creature') && t.myTurn) t.toggleAttack(id);
  };
  const aim = (pid: number) => { t.aimAt = pid; for (const k of t.attack.keys()) t.attack.set(k, pid); t.bump(); };
  const tapPlayer = (pid: number, e: React.MouseEvent) => {
    setNear(pid);
    if (q && t.choose({ p: pid })) return;
    if (pid !== ME && t.attack.size) return aim(pid);
    if (pid === ME || near === pid || innerWidth > 720) setMenu({ pid, x: e.clientX, y: e.clientY });
  };
  const drop = (id: number, x: number, y: number) => {
    const els = document.elementsFromPoint(x, y) as HTMLElement[];
    const find = (a: string) => els.map(e => e.closest<HTMLElement>(`[data-${a}]`)).find(e => e && !e.closest('.ghost') && !(a === 'cid' && e.dataset.cid === String(id)))?.dataset[a];
    const i = g.i(id), pl = find('pile'), on = find('cid'), pid = find('pid'), zone = find('zone');
    if (pl?.endsWith(`-${ME}`)) return t.shift(id, pl.split('-')[0] as 'gy');
    const ref: Ref | undefined = on ? { o: +on, z: g.i(+on)?.zc ?? 0 } : pid !== undefined ? { p: +pid } : undefined;
    if (i.zone !== 'bf') { if (zone === 'hand') return; if (t.free) t.play(id, { aim: ref }); return; }
    if (i.ctrl !== ME) return;
    if (zone === 'hand') return t.shift(id, 'hand');
    const eq = g.ab(id).findIndex(a => a.k === 'act' && a.targets.length === 1);
    if (eq >= 0 && on && g.i(+on).zone === 'bf' && ref) return t.use(id, eq, ref);
    if (pid !== undefined && +pid !== ME && t.myTurn) { if (t.attack.get(id) !== +pid) t.toggleAttack(id, +pid); }
  };
  const onDown = (e: React.PointerEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-cid]');
    if (!el || e.button !== 0 || (e.target as HTMLElement).closest('.sheet,.menu')) return;
    const id = +el.dataset.cid!, x = e.clientX, y = e.clientY;
    const hold = window.setTimeout(() => { if (down.current && !down.current.on) { down.current.held = true; openMenu(id, x, y); } }, 480);
    down.current = { id, x, y, hold, on: false, held: false };
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const d = down.current; if (!d || d.held) return;
      if (!d.on && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 9) {
        clearTimeout(d.hold);
        const i = t.g.i(d.id);
        if (!i || (i.zone === 'bf' ? i.ctrl : i.owner) !== ME || t.prompt?.t === 'ask') { down.current = null; return; }
        d.on = true; setPays([]);
      }
      if (d.on) setDrag({ id: d.id, x: e.clientX, y: e.clientY });
    };
    const up = (e: PointerEvent) => {
      const d = down.current; down.current = null; setDrag(null); if (!d) return;
      clearTimeout(d.hold);
      if (d.held) return;
      if (d.on) latest.current.drop(d.id, e.clientX, e.clientY); else if (e.type === 'pointerup') latest.current.tap(d.id, e.clientX, e.clientY);
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    return () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };
  }, [t]);
  const latest = useRef({ tap, drop }); latest.current = { tap, drop };

  // Resting on a card in hand shows which lands would pay for it.
  const onOver = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse') return;
    const id = +((e.target as HTMLElement).closest<HTMLElement>('.hand [data-cid]')?.dataset.cid ?? 0);
    const ids = id && !down.current && t.free ? t.payFor(id) : [];
    setPays(p => (p.join() === ids.join() ? p : ids));
  };
  useEffect(() => {
    extra.current = cid => {
      const i = g.s.inst[cid]; if (!i || i.zone !== 'bf') return null;
      const d = g.def(cid), v = g.view(cid), ctr = Object.entries(i.ctr).filter(([, n]) => n > 0), more = [...v.kw].filter(k => !d.kw.includes(k) && !MARKS.has(k)).map(k => k.replace(':', ' '));
      const gear = g.s.bf.filter(x => g.i(x).attached === cid).map(x => g.def(x).name), size = g.isType(cid, 'creature') && `${v.p}/${v.t - i.dmg}` !== `${d.power}/${d.tough}` ? `Now ${v.p}/${v.t - i.dmg}` : '';
      const bits = [size, ctr.map(([k, n]) => `${n} ${k} counter${n > 1 ? 's' : ''}`).join(', '), more.length ? `Also has ${more.join(', ')}` : '', gear.length ? `With ${gear.join(', ')}` : '', i.stun ? 'Stays tapped next turn' : ''].filter(Boolean);
      return bits.length ? <p className="now">{bits.join('. ')}</p> : null;
    };
    return () => { extra.current = null; };
  }, [g]);

  /* ---------- the one button ---------- */
  const incoming = q?.t === 'block' ? q.attackers.filter(a => ![...t.blocks.values()].includes(a)).reduce((n, a) => n + Math.max(0, g.view(a).p) * (g.has(a, 'double strike') ? 2 : 1), 0) : 0;
  const punch = [...t.attack.keys()].reduce((n, a) => n + Math.max(0, g.view(a).p) * (g.has(a, 'double strike') ? 2 : 1), 0);
  let main: { label: string; go: () => void } | null = null, alt: { label: string; go: () => void } | null = null, off: (() => void) | null = null, hint = '';
  const onBoard = q && (q.t === 'targets' ? q.from.every(r => 'p' in r || g.i(r.o).zone === 'bf' || g.i(r.o).zone === 'stack') : q.t === 'pick' ? q.from.every(o => g.i(o).zone === 'bf') : false);
  if (p?.t === 'window' && p.when === 'hand') {
    main = { label: 'Done', go: () => t.pass() }; hint = 'Your part: do this by hand';
  } else if (p?.t === 'window') {
    const who = g.P(g.s.active).name, it = p.item, by = it ? g.P(it.by).name : who, aimed = it?.tg.flat().map(r => ('p' in r ? (r.p === ME ? 'you' : g.P(r.p).name) : g.s.inst[r.o] ? g.def(r.o).name : '')).filter(Boolean).join(', ');
    main = { label: g.s.active === ME && p.when === 'blocks' ? 'Deal damage' : 'Pass', go: () => t.pass() };
    if (g.s.active !== ME) alt = { label: 'Pass until my turn', go: () => t.passTurn() };
    hint = { spell: `${by} casts ${it?.name}${aimed ? ` on ${aimed}` : ''}. Respond?`, ability: `${by} uses ${it?.name}${aimed ? ` on ${aimed}` : ''}. Respond?`, upkeep: `${who}’s upkeep. Act now?`, draw: `${who}’s draw step. Act now?`, combat: `${who} is about to attack. Act now?`,
      attacks: `${who} attacks for ${g.attackers().filter(x => g.i(x).atk === ME).reduce((n, x) => n + Math.max(0, g.view(x).p), 0)}. Respond before blocks?`, blocks: 'Blocks are set. Respond before damage?', end: `${who}’s turn is ending. Act now?` }[p.when];
  } else if (q?.t === 'block') {
    main = { label: t.blocks.size ? `Block with ${t.blocks.size}` : 'No blocks', go: () => t.confirm() };
    alt = { label: 'Suggest', go: () => t.auto() };
    hint = t.blocker ? `${g.def(t.blocker).name} blocks which attacker?` : incoming ? `${incoming} damage coming in. Tap creatures to block${t.canRespond ? ', or play an instant' : ''}.` : 'All covered.';
  } else if (q && onBoard) {
    const n = p!.t === 'ask' ? p!.picked.length : 0, max = q.t === 'targets' ? q.spec.max : (q as { max: number }).max, min = q.t === 'targets' ? q.spec.min : (q as { min: number }).min;
    if (max > 1 || min === 0) main = { label: n ? `Done (${n})` : min === 0 ? 'None' : `Pick ${min}`, go: () => t.confirm() };
    alt = { label: 'Pick for me', go: () => t.auto() };
    if (q.t === 'targets' && q.cancel) off = () => t.cancel();
    const from = 'card' in q ? q.card : '', name = from ? g.s.defs[from]?.name : '';
    hint = q.t === 'targets' ? `${name}: choose ${max > 1 ? `up to ${max} targets` : 'a target'}` : `${name ? name + ': ' : ''}choose ${(q as { why: string }).why === 'sacrifice' ? `${max === 1 ? 'one' : max} to sacrifice` : max === 1 ? 'one' : max}`;
  } else if (t.myTurn && !q) {
    if (t.attack.size) {
      main = { label: `Attack for ${punch}`, go: () => t.strike() }; off = () => t.cancel();
      const foe = g.P(t.aimAt), after = foe.life - punch;
      hint = g.opps(ME).length > 1 ? `Attacking ${foe.name}. Tap another player to switch.` : after <= 0 ? `Enough to finish ${foe.name} if nothing blocks` : `${foe.name} goes to ${after} if nothing blocks`;
    }
    else { main = { label: 'End turn', go: () => t.end() }; if (t.ready.some(x => g.view(x).p > 0)) alt = { label: 'Attack with all', go: () => t.attackAll() }; }
  }
  const usable = PREFS.nudge ? t.usable : new Map<number, { n: number; tap: boolean; mana?: string }>(), taps = [...usable.values()].filter(u => u.tap).length;
  const nudge = PREFS.nudge && main?.label === 'End turn' ? t.landLeft && taps ? `Land and ${taps} ${taps > 1 ? 'abilities' : 'ability'} left` : t.landLeft ? 'Land to play' : taps ? `${taps} ${taps > 1 ? 'abilities' : 'ability'} ready` : '' : '';
  const sheet = q && !onBoard && q.t !== 'block';
  const keys = useRef({ main, alt }); keys.current = { main: sheet ? null : main, alt };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === '?') setPanel(x => (x === 'keys' ? null : 'keys'));
      if ((e.target as HTMLElement).matches('input,select,textarea') || e.metaKey || e.ctrlKey) return;
      if (e.key === ' ' && !(e.target as HTMLElement).matches('button')) { e.preventDefault(); keys.current.main?.go(); }
      else if (e.key === 'a') keys.current.alt?.go(); else if (e.key === 'z') t.undo(); else if (e.key === 'l') setPanel(x => (x === 'log' ? null : 'log')); else if (e.key === 'p') setPanel(x => (x === 'pause' ? null : 'pause'));
      else if (e.key === 'Escape') { if (menu || panel || pile) { setMenu(null); setPanel(null); setPile(null); } else if (t.prompt || t.attack.size || t.blocker) t.cancel(); else setPanel('pause'); }
    };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, [t, menu, panel, pile]);

  /* ---------- drawing ---------- */
  const card = (id: number, from: string, small = false, apart = false) => {
    const i = g.i(id), d = g.def(id), bf = i.zone === 'bf', v = bf ? g.view(id) : null, cr = bf && g.isType(id, 'creature');
    const base = cr ? [parseInt(d.power ?? '0') || 0, parseInt(d.tough ?? '0') || 0] : [0, 0];
    const at = t.attack.get(id), ctr = Object.entries(i.ctr).filter(([, n]) => n > 0);
    const yours = !bf && t.free && (i.zone === 'cmd' ? i.ctrl : i.owner) === ME, playable = !bf && t.free && !g.whyNot(ME, id) || (yours && t.acts(id).length > 0), use = bf ? usable.get(id) : undefined;
    const cls = ['card', i.tapped && 'tapped', cr && i.sick && !v!.kw.has('haste') && i.ctrl === g.s.active && 'sick', hot.has(`o${id}`) && 'hot', chosen.has(`o${id}`) && 'chosen', (at !== undefined || i.atk >= 0) && 'attacking', (t.blocks.has(id) || i.blk) && 'blocking', t.blocker === id && 'chosen', !bf && (t.myTurn || p?.t === 'window') && !playable && 'dim', playable && PREFS.nudge && (t.myTurn || p?.t === 'window') && 'play', use?.tap && 'can', pays.includes(id) && 'pays', t.focus?.id === id && 'glow'].filter(Boolean).join(' ');
    const many = g.s.players.length > 2, facing = at ?? (i.atk >= 0 ? i.atk : undefined), blk = t.blocks.get(id) ?? (i.blk || 0);
    return (
      <div key={id} className={apart ? `${cls} apart` : cls} data-cid={id} data-from={from} onContextMenu={e => { e.preventDefault(); clearTimeout(down.current?.hold); down.current = null; openMenu(id, e.clientX, e.clientY); }}>
        <div className="inner">
          <Face d={d} small={small} />
          {cr && <span className={`pt${v!.p + v!.t > base[0] + base[1] ? ' up' : v!.p + v!.t < base[0] + base[1] || i.dmg ? ' down' : ''}`}>{v!.p}/{v!.t - i.dmg}</span>}
          {use && <span className={`act${use.tap ? '' : ' quiet'}`} title="Has an ability you can use"><Rules text={`${use.tap ? '{T}' : ''}${use.tap ? '' : use.mana ?? ''}` || '{T}'} /></span>}
          {!bf && i.hold !== undefined && i.ctr.time > 0 ? <span className="ctr">in {i.ctr.time} turn{i.ctr.time > 1 ? 's' : ''}</span> : ctr.length > 0 && <span className="ctr">{ctr.map(([k, n]) => (/^[+-]/.test(k) ? `${n}×${k}` : `${n} ${k}`)).join(' ')}</span>}
          {many && facing !== undefined && facing !== ME && <span className="tag">to {g.P(facing).name}</span>}
          {blk > 0 && g.s.inst[blk] && <span className="tag">blocks {g.def(blk).name}</span>}
        </div>
      </div>
    );
  };
  const rows = (pid: number) => {
    const ids = g.bf(pid), host = new Map<number, number[]>();
    for (const x of g.s.bf) { const a = g.i(x).attached; if (a && g.i(a)?.zone === 'bf' && g.i(a).ctrl === pid) host.set(a, [...(host.get(a) ?? []), x]); }
    const free = ids.filter(x => !(g.i(x).attached && g.i(g.i(x).attached)?.zone === 'bf'));
    const front = free.filter(x => g.isType(x, 'creature')), rest = free.filter(x => !g.isType(x, 'creature') && !g.def(x).types.includes('land')), lands = free.filter(x => !g.isType(x, 'creature') && g.def(x).types.includes('land'));
    const from = `hand-${pid}`;
    // Matching lands stack up to save room.
    const stacks = new Map<string, number[]>();
    for (const l of lands) { const k = g.i(l).def + g.i(l).tapped + Object.keys(g.i(l).ctr).length; stacks.set(k, [...(stacks.get(k) ?? []), l]); }
    const order = [...stacks.values()].sort((a, b) => g.def(a[0]).name.localeCompare(g.def(b[0]).name) || Number(g.i(a[0]).tapped) - Number(g.i(b[0]).tapped));
    const withGear = (x: number) => { const a = host.get(x); return a ? <div className="geared" key={x} style={{ '--n': a.length } as React.CSSProperties}>{a.map((y, k) => <div className="gear" key={y} style={{ '--k': k } as React.CSSProperties}>{card(y, from)}</div>)}{card(x, from)}</div> : card(x, from); };
    return <>
      <div className="row front">{front.map(withGear)}</div>
      <div className="row back">{rest.map(withGear)}{rest.length > 0 && lands.length > 0 && <span className="gap" />}{order.map(l => <div className="stack" key={l[0]} style={{ '--n': l.length } as React.CSSProperties}>{l.map(x => card(x, from, true))}</div>)}</div>
    </>;
  };
  const foes = g.s.players.filter(x => x.id !== ME), shown = foes.some(f => f.id === near && !f.lost) ? near : g.opps(ME)[0]?.id ?? 1;
  const last = g.s.log[g.s.log.length - 1];
  const f = t.focus && g.s.inst[t.focus.id] ? t.focus : null;
  const want = door.goal, goal = want && GOALS[want.id], done = !!want && goalDone(g, ME, want);
  // Who blocks whom, and what the spell being cast is pointed at.
  const links: Link[] = [], at = (id: number) => `.table [data-cid="${id}"] .inner`;
  for (const b of g.s.bf) { const a = t.blocks.get(b) ?? g.i(b).blk; if (a && g.s.inst[a]?.zone === 'bf') links.push({ from: at(b), to: at(a), kind: 'block' }); }
  const cast = g.s.stack[g.s.stack.length - 1];
  if (cast?.card && f?.id === cast.card) for (const r of cast.tg.flat()) links.push({ from: f.by === ME ? '.hand' : '.focus .face', to: 'p' in r ? `[data-pid="${r.p}"] .life` : at(r.o), kind: 'aim' });
  const pool = Object.entries(me.mana).filter(([, n]) => n > 0), reach = t.reach;

  return (
    <div className="table" ref={root} onPointerDown={onDown} onPointerOver={onOver} onPointerLeave={() => setPays([])} data-asking={!!q || undefined} data-foes={foes.length} data-mat={mat ? '' : undefined}>
      {mat && <div className="mat" style={{ backgroundImage: `url(${mat})` }} />}
      <section className="foes">
        {foes.map(o => (
          <div key={o.id} className={`seat foe${o.lost ? ' out' : ''}${g.s.active === o.id ? ' active' : ''}${shown === o.id ? ' near' : ''}`} data-pid={o.id}>
            <header className={hot.has(`p${o.id}`) ? 'hot' : t.attack.size && t.aimAt === o.id && foes.length > 1 ? 'aimed' : ''} data-pile={`hand-${o.id}`}>
              <button className="who" onClick={e => tapPlayer(o.id, e)}>
                <Life g={g} pid={o.id} d={t.hits.get(o.id)} /><span className="name"><span>{o.name}{g.s.active === o.id && <em className="on" />}</span><small>{o.lost ? 'Out' : [`${o.hand.length} in hand`, ...standing(g, o.id)].join(', ')}</small></span>
              </button>
              <button className="link quiet" onClick={() => setPile({ p: o.id, z: 'gy' })}>Graveyard {o.gy.length}</button>
              {o.cmd.map(c => <div className="cmd" key={c}>{card(c, `hand-${o.id}`)}</div>)}
            </header>
            <div className="field">{rows(o.id)}</div>
          </div>
        ))}
      </section>

      <section className="strip">
        <div className="spot"><button className="pause" aria-label="Pause" title="Pause" onClick={() => setPanel('pause')} /><button className="link quiet" onClick={() => setPanel('options')}>Floor {floor}{me.turns > 0 && <small> Turn {me.turns}</small>}</button></div>
        <p className={hint ? 'ask' : ''} data-def={hint ? undefined : last?.card} aria-live="polite" onClick={() => !hint && setPanel('log')}>{hint || (last ? last.text : `Playing first: ${g.P(g.s.active).name}`)}</p>
        {want && goal ? <button className={`link quiet goal${done && !goal.atEnd ? ' met' : ''}`} onClick={() => setPanel('options')}>{goalText(want)}{!goal.atEnd && !done ? <small> {Math.min(goal.at(g, ME), want.n)}/{want.n}</small> : null}</button> : <span className="soft goal">Last floor</span>}
      </section>

      <section className={`seat mine${t.myTurn ? ' active' : ''}`} data-zone="mine"><div className="field">{rows(ME)}</div></section>

      <section className="deck">
        <div className="self" >
          <button className={`who${hot.has(`p${ME}`) ? ' hot' : ''}`} data-pid={ME} onClick={e => tapPlayer(ME, e)}><Life g={g} pid={ME} d={t.hits.get(ME)} /></button>
          <div className="mana">{pool.length ? <Rules text={pool.map(([c, n]) => `{${c}}`.repeat(Math.min(n, 6))).join('')} /> : <Lands t={t} />}{standing(g, ME).length > 0 && <small className="standing">{standing(g, ME).join(', ')}</small>}</div>
          <div className="piles">
            <button data-pile={`lib-${ME}`} onClick={() => setPile({ p: ME, z: 'lib' })}>Library <b>{me.lib.length}</b></button>
            <button data-pile={`gy-${ME}`} onClick={() => setPile({ p: ME, z: 'gy' })}>Graveyard <b>{me.gy.length}</b></button>
            <button data-pile={`exile-${ME}`} onClick={() => setPile({ p: ME, z: 'exile' })}>Exile <b>{me.exile.length}</b></button>
          </div>
        </div>
        <div className="hand" data-zone="hand">
          {me.cmd.map(c => <div className="cmd" key={c}>{card(c, `lib-${ME}`)}<small>Commander{me.tax[c] && g.s.start.twist !== 'notax' ? ` +${me.tax[c] * 2}` : ''}</small></div>)}
          <div className="fan">{me.hand.map(h => card(h, `lib-${ME}`))}{reach.map((x, k) => card(x, g.i(x).zone === 'gy' ? `gy-${ME}` : `lib-${ME}`, false, !k))}{reach.length > 0 && <small className="whence">{whence(g, reach)}</small>}</div>
        </div>
        <div className="acts">
          {main ? <button className="btn main" onClick={main.go} disabled={t.busy && !p}>{main.label}{nudge && <small>{nudge}</small>}</button> : <span className="wait">{g.s.over ? '' : q ? 'Your pick' : `${g.P(g.s.active).human ? 'Resolving' : `${g.P(g.s.active).name}’s turn`}`}</span>}
          <div>
            {alt && <button className="link" onClick={alt.go}>{alt.label}</button>}
            {off && <button className="link" onClick={off}>Cancel</button>}
            {!q && t.canUndo && <button className="link quiet" onClick={() => t.undo()}>Undo</button>}
            {!q && t.canRedeal && <button className="link quiet" onClick={() => t.redeal()}>New hand</button>}
          </div>
        </div>
      </section>

      {f && f.by !== ME && <div className="focus" key={f.id + f.kind}><Face d={g.def(f.id)} eager /><p>{g.P(f.by).name} {f.kind === 'cast' ? 'casts' : f.kind === 'countered' ? 'loses' : f.kind === 'activate' ? 'uses' : 'triggers'} {g.def(f.id).name}</p></div>}
      <Lines links={links} tick={t.tick} />
      {drag && <div className="ghost" style={{ left: drag.x, top: drag.y }}><Face d={g.def(drag.id)} /></div>}
      {p?.t === 'window' && p.when === 'hand' && !menu && !panel && <Guide t={t} text={p.text} src={p.src} token={() => setPanel('token')} />}
      {t.toast && <div className="toast" role="status">{t.toast.text}{t.toast.card && <button className="link" onClick={() => { const c = t.toast!.card!; t.toast = null; t.play(c, { free: true }); }}>Play it anyway</button>}</div>}
      {sheet && <Asking t={t} />}
      {menu && <CardMenu t={t} m={menu} close={() => setMenu(null)} look={(pid, z) => { setMenu(null); setPile({ p: pid, z }); }} token={() => { setMenu(null); setPanel('token'); }} />}
      {pile && <Pile t={t} {...pile} close={() => setPile(null)} menu={openMenu} />}
      {panel === 'log' && <Sheet title="What happened" onClose={() => setPanel(null)}><ol className="log">{[...g.s.log].reverse().slice(0, 120).map((l, i) => <li key={i} data-me={l.by === ME || undefined} data-turn={/(^Your|’s) turn$/.test(l.text) || undefined} data-def={l.card}>{l.text}</li>)}</ol></Sheet>}
      {panel === 'pause' && <Paused t={t} floor={floor} turn={me.turns} resume={() => setPanel(null)} settings={() => setPanel('options')} exit={onLeave} quit={() => { setPanel(null); t.concede(); }} />}
      {panel === 'keys' && <Sheet title="Shortcuts" onClose={() => setPanel(null)}><Keys /></Sheet>}
      {panel === 'token' && <TokenMaker t={t} close={() => setPanel(null)} />}
      {panel === 'options' && <Options door={door} floor={floor} met={done} mat={mat} pickMat={pickMat} onLog={() => setPanel('log')} close={() => { setPanel(null); t.bump(); }} />}
    </div>
  );
}

/** Where the cards beside your hand really are. */
function whence(g: Table['g'], ids: number[]): string {
  const held = (x: number) => g.i(x).hold !== undefined && g.i(x).ctr.time > 0;
  const zones = new Set(ids.map(x => (held(x) ? 'suspended' : ({ gy: 'graveyard', exile: 'exile', lib: 'top of library' } as Record<string, string>)[g.i(x).zone] ?? 'elsewhere')));
  const s = [...zones].join(', '); return s[0].toUpperCase() + s.slice(1);
}
/** What a player has besides life: counters, the crown, and spells still waiting. */
function standing(g: Table['g'], pid: number): string[] {
  const P = g.P(pid), n = (k: string, one = k, many = one) => { const c = P.ctr?.[k] ?? 0; return c > 0 ? [`${c} ${c > 1 ? many : one}`] : []; };
  return [...n('poison'), ...n('energy'), ...n('experience'), ...n('rad', 'rad'), ...n('ticket', 'ticket', 'tickets'), g.s.monarch === pid ? 'Monarch' : '', P.blessed ? 'City’s blessing' : '', P.speed ? `Speed ${P.speed}` : '',
    ...(pid === ME ? [] : P.exile.filter(x => g.i(x).hold !== undefined && g.i(x).ctr.time > 0).map(x => `${g.def(x).name} in ${g.i(x).ctr.time}`))].filter(Boolean);
}
/** The mana you could make, one dot per source. A split dot can be either color. */
function Lands({ t }: { t: Table }) {
  const all = t.g.sources(ME).flatMap(s => Array.from({ length: s.opts[0].length }, () => [...new Set(s.opts.flatMap(o => [...o]))])), n = t.g.ready(ME);
  const order = 'WUBRGC', rank = (o: string[]) => (o.length > 1 ? 9 : order.indexOf(o[0]));
  return <span title="Mana you can make">{n} mana{n > 0 && <span className="lands">{all.sort((a, b) => rank(a) - rank(b)).slice(0, 9).map((o, i) => <i key={i} style={{ background: o.length > 4 ? 'conic-gradient(var(--W) 20%, var(--U) 0 40%, var(--B) 0 60%, var(--R) 0 80%, var(--G) 0)' : o.length > 1 ? `conic-gradient(${o.map((c, k) => `var(--${c}) ${(k / o.length) * 100}% ${((k + 1) / o.length) * 100}%`).join(', ')})` : `var(--${o[0]})` }} />)}</span>}</span>;
}

const Keys = () => <dl className="keys">{[['Space', 'Press the main button'], ['A', 'Attack with all, or the second button'], ['Z', 'Undo'], ['P', 'Pause'], ['L', 'What happened'], ['Esc', 'Close or cancel, or pause'], ['?', 'Shortcuts']].map(([k, w]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{w}</dd></div>)}</dl>;

function Life({ g, pid, d }: { g: Table['g']; pid: number; d?: number }) { const n = g.P(pid).life; return <span className="life"><b key={n}>{n}</b>{d ? <i key={`${d}/${n}`} className={d > 0 ? 'plus' : 'minus'}>{d > 0 ? `+${d}` : `−${-d}`}</i> : null}</span>; }

/* ---------- questions that need more than a tap on the table ---------- */
function Asking({ t }: { t: Table }) {
  const p = t.prompt; const [x, setX] = useState<number | null>(null);
  if (p?.t !== 'ask') return null;
  const q = p.q, g = t.g, title = q.t !== 'top' && q.t !== 'block' && q.card ? g.s.defs[q.card]?.name ?? '' : '';
  const picked = new Set(p.picked.map(r => ('o' in r ? r.o : -1)));
  const grid = (ids: number[], on: (id: number) => void, sel: Set<number>) => <div className="grid">{ids.map(id => <button key={id} className={`pickable${sel.has(id) ? ' chosen' : ''}`} onClick={() => on(id)} aria-pressed={sel.has(id)}><Face d={g.def(id)} eager /></button>)}</div>;
  if (q.t === 'yes') return <Sheet title={title || 'Your call'} sub={<Rules text={q.text.replace(/~/g, title)} />} foot={<><button className="btn main" onClick={() => p.done(true)}>Yes</button><button className="btn" onClick={() => p.done(false)}>No</button></>} />;
  if (q.t === 'mode') return <Sheet title={title || 'Choose'} sub={q.max > 1 ? (q.min === q.max ? `Choose ${q.max}` : `Choose up to ${q.max}`) : q.title} foot={q.max > 1 ? <button className="btn main" disabled={p.picked.length < q.min} onClick={() => p.done(p.picked.map(r => (r as { p: number }).p))}>Done</button> : undefined}>
    <div className="choices">{q.labels.map((l, i) => { const on = p.picked.some(r => 'p' in r && r.p === i); return <button key={i} className={on ? 'chosen' : ''} onClick={() => { if (q.max === 1) return p.done([i]); const k = p.picked.findIndex(r => 'p' in r && r.p === i); if (k >= 0) p.picked.splice(k, 1); else if (p.picked.length < q.max) p.picked.push({ p: i }); t.bump(); }}><Rules text={l.replace(/~/g, title)} /></button>; })}</div>
  </Sheet>;
  if (q.t === 'x') { const v = x ?? q.max; return <Sheet title={title} sub={q.title ?? 'Choose X'} foot={<><button className="btn main" onClick={() => p.done(v)}>{q.title ? 'Choose' : 'Use'} {v}</button><button className="link" onClick={() => p.done(null)}>Cancel</button></>}><div className="stepper"><button className="btn" onClick={() => setX(Math.max(0, v - 1))} aria-label="Less">−</button><b>{v}</b><button className="btn" onClick={() => setX(Math.min(q.max, v + 1))} aria-label="More">+</button></div></Sheet>; }
  if (q.t === 'top') return <Sheet title={q.to === 'gy' ? 'Top of your library' : 'Top of your library'} sub={`Tap any you’d rather put ${q.to === 'gy' ? 'in the graveyard' : 'on the bottom'}.`} foot={<><button className="btn main" onClick={() => p.done([...picked])}>{picked.size ? `Move ${picked.size}, keep the rest` : 'Keep on top'}</button><button className="link" onClick={() => t.auto()}>Decide for me</button></>}>{grid(q.cards, id => { const k = p.picked.findIndex(r => 'o' in r && r.o === id); if (k >= 0) p.picked.splice(k, 1); else p.picked.push({ o: id, z: 0 }); t.bump(); }, picked)}</Sheet>;
  if (q.t === 'targets' || q.t === 'pick') {
    const ids = q.t === 'pick' ? q.from : q.from.flatMap(r => ('o' in r ? [r.o] : [])), min = q.t === 'pick' ? q.min : q.spec.min, max = q.t === 'pick' ? q.max : q.spec.max;
    const verb = q.t === 'targets' ? 'Choose' : ({ discard: 'Discard', search: 'Find', land: 'Find', take: 'Take', seize: 'Choose', sacrifice: 'Sacrifice', legend: 'Keep', choose: 'Choose', exile: 'Exile', tap: 'Tap', return: 'Return to hand', copy: 'Copy', look: 'Look at', pile: 'Make a first pile of' } as Record<string, string>)[q.why];
    if (q.t === 'pick' && q.why === 'look') return <Sheet wide title={title || 'Have a look'} sub={ids.length === 1 ? 'Just this card' : `These ${ids.length} cards`} foot={<button className="btn main" onClick={() => p.done([])}>Done</button>}>{grid(ids, () => {}, new Set())}</Sheet>;
    return <Sheet wide title={title || (q.t === 'pick' && q.why === 'discard' ? 'Down to seven' : 'Choose')} sub={`${verb} ${min === max ? max : `up to ${max}`}`} foot={<>{(max > 1 || min === 0) && <button className="btn main" disabled={p.picked.length < min} onClick={() => t.confirm()}>{p.picked.length ? `Done (${p.picked.length})` : min === 0 ? 'None' : 'Done'}</button>}<button className="link" onClick={() => t.auto()}>Pick for me</button>{q.t === 'targets' && q.cancel && <button className="link" onClick={() => t.cancel()}>Cancel</button>}</>}>
      {grid([...ids].sort((a, b) => g.def(a).cmc - g.def(b).cmc || g.def(a).name.localeCompare(g.def(b).name)), id => t.choose({ o: id, z: g.i(id).zc }), picked)}
    </Sheet>;
  }
  return null;
}

/* ---------- right-click or hold: everything you can do to a card or player ---------- */
function CardMenu({ t, m, close, look, token }: { t: Table; m: Menu; close: () => void; look: (p: number, z: 'gy' | 'exile' | 'lib') => void; token: () => void }) {
  const g = t.g, box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | undefined>();
  useEffect(() => { const r = box.current!.getBoundingClientRect(); if (innerWidth > 720) setPos({ left: Math.max(12, Math.min(m.x + 8, innerWidth - r.width - 12)), top: Math.max(12, Math.min(m.y - 20, innerHeight - r.height - 12)) }); }, [m]);
  const go = (f: () => void) => () => { close(); f(); };
  const B = ({ on, children, why }: { on: () => void; children: React.ReactNode; why?: string | null }) => <button onClick={go(on)} disabled={!!why} title={why ?? undefined}>{children}</button>;
  let inner: React.ReactNode, d: CardDef | undefined;
  if (m.pid !== undefined) {
    const P = g.P(m.pid), me = m.pid === ME;
    const life = (n: number) => <button className="step" onClick={() => t.hand(x => { x.P(m.pid!).life += n; }, `${P.name} life ${n > 0 ? '+' : ''}${n}`)}>{n > 0 ? `+${n}` : `−${-n}`}</button>;
    inner = <><h3>{P.human ? 'You' : P.name}, {P.life} life</h3><div className="steps">{life(-5)}{life(-1)}{life(1)}{life(5)}</div>
      {Object.values(P.cdmg).some(Boolean) && <p>Commander damage taken: {Object.entries(P.cdmg).filter(([, n]) => n).map(([k, n]) => `${g.def(+k).name} ${n}`).join(', ')}</p>}
      <B on={() => look(m.pid!, 'gy')}>See graveyard</B><B on={() => look(m.pid!, 'exile')}>See exile</B>
      {me && <><hr /><B on={() => t.hand(x => x.draw(ME, 1), 'You draw by hand')}>Draw a card</B><B on={() => t.hand(x => { if (x.P(ME).lib[0]) x.move(x.P(ME).lib[0], 'gy'); }, 'You mill by hand')}>Mill a card</B><B on={() => t.hand(x => { x.P(ME).landsLeft++; }, 'You take an extra land play')}>Extra land play</B><B on={() => t.hand(x => x.bf(ME).forEach(i => (x.i(i).tapped = false)), 'You untap everything')}>Untap everything</B><B on={() => t.hand(x => { x.shuffle(x.P(ME).lib); }, 'You shuffle')}>Shuffle library</B><B on={token}>Create a token…</B></>}
    </>;
  } else {
    const id = m.id!, i = g.i(id); if (!i) return null; d = g.def(id);
    const mine = (i.zone === 'bf' ? i.ctrl : i.owner) === ME, bf = i.zone === 'bf', name = d.name;
    const acts = mine ? (bf ? g.ab(id) : d.ab).map((a, n) => ({ a, n })).filter(({ a }) => a.k === 'act' && !a.only && a.way !== 'up' && (a.from ?? 'bf') === i.zone) : [];
    const ctr = (n: number) => t.hand(x => { const c = x.i(id).ctr; c['+1/+1'] = Math.max(0, (c['+1/+1'] ?? 0) + n); if (!c['+1/+1']) delete c['+1/+1']; }, `You change counters on ${name}`);
    const to = (z: Parameters<Table['shift']>[1], label: string) => <B on={() => t.shift(id, z)}>{label}</B>;
    inner = <>
      {mine && !bf && <><B on={() => t.play(id)} why={g.whyNot(ME, id)}>Play</B><B on={() => t.play(id, { free: true })} why={g.whyNot(ME, id, { free: true, anytime: true })}>Play for free</B></>}
      {mine && bf && g.canAttack(id) && t.myTurn && !g.s.attackDone && g.opps(ME).map(o => <B key={o.id} on={() => t.toggleAttack(id, o.id)}>Attack{g.opps(ME).length > 1 ? ` ${o.name}` : ''}</B>)}
      {acts.map(({ a, n }) => <B key={n} on={() => t.use(id, n)} why={g.whyNotAct(ME, id, n)}><Rules text={(a as Act).text.replace(/~/g, 'this')} /></B>)}
      {(mine || bf) && <hr />}
      {bf && <B on={() => t.hand(x => { x.i(id).tapped = !x.i(id).tapped; }, `You ${i.tapped ? 'untap' : 'tap'} ${name}`)}>{i.tapped ? 'Untap' : 'Tap'}</B>}
      {bf && g.isType(id, 'creature') && <div className="steps two"><button className="step" onClick={() => ctr(-1)}>− counter</button><button className="step" onClick={() => ctr(1)}>+ counter</button></div>}
      {bf && <B on={() => t.hand(x => { x.createToken(x.def(id), ME); }, `You copy ${name}`)}>Make a copy</B>}
      {bf && !mine && <B on={() => t.hand(x => { x.i(id).ctrl = ME; x.i(id).sick = true; }, `You take ${name}`)}>Take control</B>}
      {bf && mine && i.owner !== ME && <B on={() => t.hand(x => { x.i(id).ctrl = x.i(id).owner; }, `You give back ${name}`)}>Give back</B>}
      {(mine || bf) && <div className="moves"><span>Move to</span>{i.zone !== 'hand' && to('hand', 'Hand')}{!bf && to('bf', 'Table')}{i.zone !== 'gy' && to('gy', 'Graveyard')}{i.zone !== 'exile' && to('exile', 'Exile')}{to('lib', 'Top of library')}{to('bottom', 'Bottom')}{i.cmdr && i.zone !== 'cmd' && to('cmd', 'Command')}</div>}
      {d.uri && <a href={d.uri} target="_blank" rel="noreferrer">View on Scryfall</a>}
    </>;
  }
  return <div className="menuveil" onPointerDown={e => { if (e.target === e.currentTarget) close(); }} onContextMenu={e => { e.preventDefault(); close(); }}>
    <div className="menu" data-still="" ref={box} style={pos}>{d && <Face d={d} eager />}<div className="items">{inner}</div></div>
  </div>;
}

function Pile({ t, p, z, close, menu }: { t: Table; p: number; z: 'gy' | 'exile' | 'lib'; close: () => void; menu: (id: number, x: number, y: number) => void }) {
  const g = t.g, ids = g.zone(p, z).filter(id => !g.i(id).token), name = { gy: 'Graveyard', exile: 'Exile', lib: 'Library' }[z];
  const list = z === 'lib' ? [...ids].sort((a, b) => g.def(a).name.localeCompare(g.def(b).name)) : [...ids].reverse();
  return <Sheet wide title={`${p === ME ? 'Your' : `${g.P(p).name}’s`} ${name.toLowerCase()}`} sub={list.length ? (z === 'lib' ? `${list.length} cards, shown in name order` : `${list.length} cards, newest first`) : 'Nothing here.'} onClose={close} foot={z === 'lib' && p === ME ? <button className="btn" onClick={() => { t.hand(x => { x.shuffle(x.P(ME).lib); }, 'You shuffle'); close(); }}>Shuffle and close</button> : undefined}>
    <div className="grid">{list.map(id => <button key={id} className="pickable" onClick={e => { const { clientX, clientY } = e; close(); menu(id, clientX, clientY); }}><Face d={g.def(id)} /></button>)}</div>
  </Sheet>;
}

function TokenMaker({ t, close }: { t: Table; close: () => void }) {
  const [name, setName] = useState('Soldier'), [p, setP] = useState(1), [h, setH] = useState(1), [n, setN] = useState(1), [c, setC] = useState('W');
  return <Sheet title="Create a token" onClose={close} foot={<button className="btn main" onClick={() => { t.token({ name: name || 'Token', p, t: h, n, color: c === 'C' ? undefined : c }); close(); }}>Create</button>}>
    <div className="form">
      <label>Name<input id="tk-name" value={name} onChange={e => setName(e.target.value)} /></label>
      <label>Power<input id="tk-p" type="number" min={0} max={99} value={p} onChange={e => setP(+e.target.value)} /></label>
      <label>Toughness<input id="tk-t" type="number" min={0} max={99} value={h} onChange={e => setH(+e.target.value)} /></label>
      <label>How many<input id="tk-n" type="number" min={1} max={20} value={n} onChange={e => setN(Math.max(1, Math.min(20, +e.target.value)))} /></label>
      <label>Color<select id="tk-c" value={c} onChange={e => setC(e.target.value)}><option value="W">White</option><option value="U">Blue</option><option value="B">Black</option><option value="R">Red</option><option value="G">Green</option><option value="C">Colorless</option></select></label>
    </div>
  </Sheet>;
}

/** An ability the game can't run: its words, and the usual tools for doing it yourself. */
function Guide({ t, text, src, token }: { t: Table; text: string; src: number; token: () => void }) {
  const foe = t.g.opps(ME)[0], life = (id: number, n: number) => t.hand(g => { g.P(id).life += n; }, `${id === ME ? 'Your' : `${t.g.P(id).name}’s`} life ${n > 0 ? '+' : ''}${n}`);
  return <div className="guide" role="dialog" aria-label="Do this by hand"><h3>{t.g.def(src).name}</h3><p><Rules text={text} /></p>
    <div className="tools"><button onClick={() => t.hand(g => g.draw(ME, 1), 'You draw by hand')}>Draw a card</button><button onClick={token}>Make a token</button><button onClick={() => life(ME, 1)}>You +1</button><button onClick={() => life(ME, -1)}>You −1</button>{foe && <button onClick={() => life(foe.id, -1)}>{foe.name} −1</button>}</div>
    <small>Hold or right-click any card to tap, move, copy or add counters.</small><button className="btn main" onClick={() => t.pass()}>Done</button></div>;
}

function Paused({ t, floor, turn, resume, settings, exit, quit }: { t: Table; floor: number; turn: number; resume: () => void; settings: () => void; exit: () => void; quit: () => void }) {
  const [sure, setSure] = useState(false);
  const back = { here: 'If you exit, you’ll come back to exactly this point.', choice: 'If you exit, you’ll come back to just before this choice.', turn: 'If you exit, you’ll come back to your last turn, just before you ended it.', floor: 'If you exit now, this floor starts again when you come back.' }[t.savedAt];
  return <Sheet title="Paused" sub={`Floor ${floor}${turn ? `, turn ${turn}` : ''}`} onClose={resume} foot={<><button className="btn main" onClick={resume}>Resume</button><button className="btn" onClick={exit}>Save and exit</button></>}>
    <p>{back}</p>
    <p className="more"><button className="link" onClick={settings}>Settings</button><button className="link quiet" onClick={() => (sure ? quit() : setSure(true))}>{sure ? 'Tap again to lose a try and leave this floor' : 'Concede this floor'}</button></p>
  </Sheet>;
}

function Options({ door, floor, met, onLog, close, mat, pickMat }: MatProps & { door: Door; floor: number; met: boolean; onLog: () => void; close: () => void }) {
  const [, re] = useState(0), set = (p: Parameters<typeof setPrefs>[0]) => { setPrefs(p); re(x => x + 1); };
  const Seg = <T extends string>({ v, opts, on }: { v: T; opts: [T, string][]; on: (x: T) => void }) => <div className="seg">{opts.map(([k, l]) => <button key={k} aria-pressed={v === k} onClick={() => on(k)}>{l}</button>)}</div>;
  return <Sheet title={`Floor ${floor}`} sub={door.foes.map(f => f.name).join(', ')} onClose={close} foot={<><button className="btn" onClick={onLog}>What happened</button></>}>
    <dl className="facts"><dt>This table</dt><dd>{TWISTS[door.twist].name}. {TWISTS[door.twist].text}</dd>{door.goal && <><dt>Bonus</dt><dd>{goalText(door.goal)}, for an extra rare pick{met && !GOALS[door.goal.id].atEnd ? '. Done' : ''}</dd></>}</dl>
    <div className="set"><span>Opponents’ pace</span><Seg v={PREFS.pace} opts={[['calm', 'Calm'], ['normal', 'Normal'], ['quick', 'Quick']]} on={pace => set({ pace })} /></div>
    <div className="set"><span>Stop on their turn</span><Seg v={PREFS.stops} opts={[['smart', 'If I have an instant'], ['always', 'Every step'], ['never', 'Never']]} on={stops => set({ stops })} /></div>
    <div className="set"><span>“You may” effects</span><Seg v={PREFS.autoMay ? 'a' : 'b'} opts={[['a', 'Do the sensible thing'], ['b', 'Ask me']]} on={v => set({ autoMay: v === 'a' })} /></div>
    <div className="set"><span>Point out what I can do</span><Seg v={PREFS.nudge ? 'a' : 'b'} opts={[['a', 'On'], ['b', 'Off']]} on={v => set({ nudge: v === 'a' })} /></div>
    <div className="set"><span>Playmat</span><MatPick url={mat} pick={pickMat} /></div>
    <p className="tips">Tap a card to play it, or drag it onto a target. Hold or right-click anything for every other option.</p>
    <div className="mouse"><Keys /></div>
  </Sheet>;
}
export { Dots };

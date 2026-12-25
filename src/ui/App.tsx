import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { FORMATS } from '../engine/setup';
import type { CardDef, Color } from '../engine/types';
import { basics, commanders, poolSize, rest } from '../game/api';
import { canSignIn, forget, showButton, type Me } from '../game/google';
import { shrink } from '../game/mat';
import { BOONS, formatOf, GOALS, goalDone, goalText, isLand, lastPlayer, lean, load, loadMat, makeBoons, makeDoors, makeOffers, offerCommanders, openDoor, ready, save, saveMat, setPlayer, startRun, take, TOP, TWISTS, warm, weakest, type Run } from '../game/run';
import { Bar, COLOR_NAME, Dot, Dots, Face, MatPick, Sheet, Tower } from './bits';
import { Board } from './Board';
import { Preview } from './preview';
import { ME, Table } from './table';

const LIST = (cs: string[]) => (cs.length < 2 ? cs.join('') : `${cs.slice(0, -1).join(', ')} and ${cs[cs.length - 1]}`);
const why = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

export function App() { return <><Game /><Preview /></>; }

function Game() {
  const [run, setRun] = useState<Run | null>(null);
  const [screen, setScreen] = useState<'boot' | 'home' | 'setup' | 'run'>('boot');
  const [table, setTable] = useState<Table | null>(null);
  const [load_, setLoad] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [deck, setDeck] = useState(false);

  const [me, setMe] = useState<Me | null>(null);
  const [mat, setMat] = useState(''), shown = useRef('');

  /* ---------- the playmat ---------- */
  const lay = useCallback((blob: Blob | null) => {
    if (shown.current) URL.revokeObjectURL(shown.current);
    shown.current = blob ? URL.createObjectURL(blob) : '';
    setMat(shown.current);
  }, []);
  const pickMat = async (r: Run, file: File | null) => { const blob = file && await shrink(file); lay(blob); await saveMat(r, blob); };

  const home = useCallback(async () => { const r = await load(); lay(await loadMat(r)); setRun(r); setScreen('home'); }, [lay]);
  useEffect(() => { void lastPlayer().then(p => { setMe(p); return home(); }); }, [home]);
  const player = async (p: Me | null) => { if (!p) forget(); await setPlayer(p); setMe(p); await home(); };
  // The playmat goes the moment a climb ends.
  const put = useCallback((r: Run) => { setRun(r); void save(r); if (r.stage === 'over') { lay(null); void saveMat(r, null); } }, [lay]);

  /* ---------- a floor ---------- */
  const sit = useCallback((r: Run, t: Table) => {
    const live = { r };
    t.onIdle = s => { live.r = { ...live.r, fight: s }; void save(live.r); };
    t.onOver = async g => {
      const won = g.s.winner === ME, door = r.doors[r.door], met = won && !!door.goal && goalDone(g, ME, door.goal);
      t.stop();
      if (!won) {
        const tries = r.tries - 1;
        const n: Run = { ...r, tries, won: false, goalMet: false, fight: undefined, seats: undefined, stage: tries > 0 ? 'doors' : 'over' };
        if (tries > 0) n.doors = makeDoors(n);
        setTable(null); put(n); return;
      }
      if (r.floor >= TOP) { setTable(null); put({ ...r, won: true, fight: undefined, seats: undefined, stage: 'over', offers: [] }); return; }
      const n: Run = { ...r, won: true, goalMet: met, fight: undefined, seats: undefined, stage: 'reward', offers: [], rerolls: 1 + r.boons.filter(b => b === 'reroll').length };
      try { n.offers = await makeOffers(n, door, met); } catch (e) { setErr(why(e)); }
      setTable(null); put(n);
    };
    setTable(t); t.start();
  }, [put]);

  const enter = async (r: Run, k: number) => {
    let on = true;
    setErr(''); setLoad(0);
    try {
      const seats = await openDoor(r, k, f => on && setLoad(f)), basic = await basics(), n: Run = { ...r, door: k, seats, stage: 'fight', fight: undefined };
      put(n);
      sit(n, new Table(seats, { seed: (r.seed ^ (r.floor * 7717) ^ (r.tries * 131) ^ k) >>> 0, twist: r.doors[k].twist, basics: basic }));
    } catch (e) { setErr(why(e)); }
    on = false; setLoad(null);
  };
  const resume = async () => {
    setScreen('run');
    if (run?.stage !== 'fight' || !run.seats) return;
    if (run.fight) sit(run, new Table(run.seats, { seed: 1, twist: run.doors[run.door].twist, basics: {} }, run.fight)); else await enter(run, run.door);
  };
  const leave = () => { table?.stop(); setTable(null); void home(); };
  useEffect(() => { if (screen === 'run' && run?.stage === 'doors') void warm(run); }, [screen, run?.stage, run?.floor]);

  const next = (r: Run) => {
    const up = { ...r, floor: r.floor + 1, stage: 'doors' as const, offers: [], boonOffer: [] };
    put({ ...up, doors: makeDoors(up) });
  };
  const settle = (r: Run) => {
    // The last pick is in. Every second floor also gives a perk.
    if (r.floor >= TOP) return put({ ...r, stage: 'over', offers: [] });
    if (r.floor % 2 === 0) return put({ ...r, stage: 'boon', offers: [], boonOffer: makeBoons(r) });
    next(r);
  };

  if (screen === 'boot') return null;
  if (screen === 'home') return <Home run={run} go={resume} fresh={() => setScreen('setup')} me={me} player={player} />;
  if (screen === 'setup') return <Setup back={() => setScreen('home')} done={r => { lay(null); void saveMat(r, null); put(r); setScreen('run'); }} />;
  if (!run) return null;
  if (table) return <Board t={table} door={run.doors[run.door]} floor={run.floor} onLeave={leave} mat={mat} pickMat={f => pickMat(run, f)} />;

  return <main className="page">
    <nav><button className="link quiet" onClick={leave}>Upkeep</button><span>{run.stage === 'over' ? '' : `${run.tries} ${run.tries === 1 ? 'try' : 'tries'} left`}</span><button className="link" onClick={() => setDeck(true)}>Your deck</button></nav>
    {err && <p className="err" role="alert">{err} <button className="link" onClick={() => setErr('')}>Dismiss</button></p>}
    {load_ !== null ? <Loading f={load_} text="Shuffling up" /> : run.stage === 'doors' ? <Doors run={run} open={k => enter(run, k)}><MatPick url={mat} pick={f => pickMat(run, f)} /></Doors>
      : run.stage === 'reward' ? <Reward run={run} put={put} done={settle} fail={setErr} />
      : run.stage === 'boon' ? <Boon run={run} pick={b => next({ ...run, boons: b === 'try' ? run.boons : [...run.boons, b], tries: run.tries + (b === 'try' ? 1 : 0) })} />
      : run.stage === 'over' ? <Over run={run} fresh={() => { lay(null); setRun(null); void save(null); setScreen('setup'); }} />
      : <Loading f={0} text="Shuffling up" />}
    {deck && <DeckView run={run} put={put} close={() => setDeck(false)} />}
  </main>;
}

function Loading({ f, text }: { f: number; text: string }) {
  const resting = useSyncExternalStore(rest.watch, rest.on);
  return <div className="center"><h1>{text}</h1><Bar f={f} /><p className="soft">{resting ? 'The card database asked for a short break. Carrying on by itself in about half a minute.' : 'The first time in a new color takes a few seconds. After that it’s kept on this device.'}</p></div>;
}

function Home({ run, go, fresh, me, player }: { run: Run | null; go: () => void; fresh: () => void; me: Me | null; player: (p: Me | null) => Promise<void> }) {
  const [sheet, setSheet] = useState(false);
  const on = run && run.stage !== 'over';
  return <main className="home">
    {me ? <button className="me" onClick={() => setSheet(true)}><Photo me={me} />{me.name}</button> : canSignIn() && <button className="me link quiet" onClick={() => setSheet(true)}>Sign in</button>}
    {sheet && (me
      ? <Sheet title={me.name} sub="Signed in with Google" onClose={() => setSheet(false)} foot={<button className="btn" onClick={() => { setSheet(false); void player(null); }}>Sign out</button>}><p className="soft">Your climb stays in this browser and comes back when you sign in here again.</p></Sheet>
      : <SignIn close={() => setSheet(false)} done={p => { setSheet(false); void player(p); }} />)}
    <div className="pitch">
      <h1>Upkeep</h1>
      <p>Take one Commander deck up five floors. Beat whoever’s waiting, then make it better.</p>
      <div className="go">
        {on && <button className="btn main" onClick={go}>Continue on floor {run.floor}</button>}
        <button className={`btn${on ? '' : ' main'}`} onClick={fresh}>{on ? 'Start over' : 'Start climbing'}</button>
      </div>
      {on && <p className="soft"><Dots cs={run.colors} /> {run.commander.name}, {run.tries} {run.tries === 1 ? 'try' : 'tries'} left</p>}
    </div>
    <Tower floor={on ? run.floor : 0} top={TOP} big />
    <footer>Upkeep is unofficial Fan Content permitted under the Fan Content Policy. Not approved or endorsed by Wizards. Portions of the materials used are property of Wizards of the Coast. ©Wizards of the Coast LLC. Card data and images come from <a href="https://scryfall.com" target="_blank" rel="noreferrer">Scryfall</a>, which is not affiliated with this game.</footer>
  </main>;
}

function Photo({ me }: { me: Me }) {
  const [bad, setBad] = useState(!me.picture);
  return bad ? <i className="photo" aria-hidden>{me.name[0]?.toUpperCase()}</i> : <img className="photo" src={me.picture} alt="" referrerPolicy="no-referrer" onError={() => setBad(true)} />;
}

function SignIn({ close, done }: { close: () => void; done: (me: Me) => void }) {
  const box = useRef<HTMLDivElement>(null), [err, setErr] = useState(''), [ready, setReady] = useState(false);
  useEffect(() => {
    let on = true;
    showButton(box.current!, me => on && done(me), e => on && setErr(why(e))).then(() => on && setReady(true), e => on && setErr(why(e)));
    return () => { on = false; };
  }, []);
  return <Sheet title="Sign in" sub="Keeps your climb separate from anyone else’s in this browser." onClose={close}>
    <div className="google" ref={box} />
    {err ? <p className="bad" role="alert">{err}</p> : !ready && <p className="soft">Getting Google’s button…</p>}
    <p className="tips">Upkeep keeps your name and photo, only in this browser. Climbs don’t move between devices.</p>
  </Sheet>;
}

function Setup({ back, done }: { back: () => void; done: (r: Run) => void }) {
  const [cs, setCs] = useState<Color[]>([]), [format, setFormat] = useState('standard'), [byHand, setByHand] = useState(false);
  const [list, setList] = useState<CardDef[] | null>(null), [all, setAll] = useState<CardDef[]>([]), [find, setFind] = useState('');
  const [busy, setBusy] = useState<{ text: string; f: number } | null>(null), [err, setErr] = useState('');
  const seed = useRef(Math.floor(Math.random() * 1e9));
  const [size, setSize] = useState<number | null>(null);
  useEffect(() => { let on = true; void poolSize(cs, byHand).then(n => on && setSize(cs.length ? n : null)); return () => { on = false; }; }, [cs, byHand]);
  const flip = (c: Color) => setCs(x => (x.includes(c) ? x.filter(y => y !== c) : x.length < 3 ? (['W', 'U', 'B', 'R', 'G'] as Color[]).filter(y => x.includes(y) || y === c) : x));
  const offer = async () => {
    setErr(''); setBusy({ text: 'Finding commanders', f: 0.4 });
    try { seed.current++; const o = await offerCommanders(cs, byHand, seed.current); if (!o.length) throw new Error('No commanders in exactly those colors run on their own yet. Try other colors, or include cards you resolve by hand.'); setList(o); setAll((await commanders(cs, byHand)).filter(d => byHand || ready(d))); } catch (e) { setErr(why(e)); }
    setBusy(null);
  };
  const start = async (commander: CardDef) => {
    let on = true;
    setErr(''); setBusy({ text: 'Building your first deck', f: 0 });
    try { done(await startRun({ colors: cs, format, byHand, commander, seed: seed.current, onProgress: f => on && setBusy({ text: 'Building your first deck', f }) })); } catch (e) { on = false; setErr(why(e)); setBusy(null); }
  };
  if (busy) return <main className="page"><nav /><Loading f={busy.f} text={busy.text} /></main>;
  const F = FORMATS.find(f => f.id === format)!, hits = find.length > 1 ? all.filter(d => d.name.toLowerCase().includes(find.toLowerCase())).slice(0, 12) : list ?? [];
  return <main className="page">
    <nav><button className="link quiet" onClick={list ? () => { setList(null); setFind(''); } : back}>Back</button></nav>
    {err && <p className="err" role="alert">{err}</p>}
    {!list ? <div className="center setup">
      <h1>{cs.length ? LIST(cs.map((c, i) => (i ? COLOR_NAME[c].toLowerCase() : COLOR_NAME[c]))) : 'Pick your colors'}</h1>
      <p className="soft">{size ? `${size.toLocaleString()} cards to draw from. Everything you’re offered will fit these colors.` : 'One to three. Every card you’re offered on the way up will fit them.'}</p>
      <div className="colors">{(['W', 'U', 'B', 'R', 'G'] as Color[]).map(c => <button key={c} aria-pressed={cs.includes(c)} aria-label={COLOR_NAME[c]} onClick={() => flip(c)}><Dot c={c} big /></button>)}</div>
      <div className="seg">{FORMATS.map(f => <button key={f.id} aria-pressed={format === f.id} onClick={() => setFormat(f.id)}>{f.name}</button>)}</div>
      <p className="soft">{F.size} cards, {F.life} life{F.size < 100 ? '. A smaller deck means you see your upgrades more often.' : '. The full-size game.'}</p>
      <label className="check"><input id="byhand" type="checkbox" checked={byHand} onChange={e => setByHand(e.target.checked)} /><span>Include cards the game can’t run by itself<small>You’d play those parts by hand, like at a real table.</small></span></label>
      <button className="btn main" disabled={!cs.length} onClick={offer}>Choose a commander</button>
    </div> : <div className="center">
      <h1>Who’s leading?</h1>
      <div className="trio">{hits.map(d => <button key={d.id} className="offer" onClick={() => start(d)}><Face d={d} eager /><span>{lean(d).name}{d.left.length > 0 && <small>Partly by hand</small>}</span></button>)}{!hits.length && <p className="soft">No commander by that name in these colors.</p>}</div>
      <div className="under">{all.length > 3 && <button className="btn" onClick={offer}>Show three others</button>}<input id="find" type="search" placeholder={`Or search ${all.length} by name`} value={find} onChange={e => setFind(e.target.value)} /></div>
      <p className="soft touch">Hold a card to see it larger.</p>
    </div>}
  </main>;
}

function Doors({ run, open, children }: { run: Run; open: (k: number) => void; children?: ReactNode }) {
  const boss = run.doors[0]?.boss;
  return <div className="floor">
    <Tower floor={Math.min(run.floor, TOP)} top={TOP} />
    <div>
      <h1>Floor {run.floor}</h1>
      <p className="soft">{boss ? 'The last one. Win here and the climb is yours.' : 'Two tables. Pick one.'}</p>
      <div className="doors">{run.doors.map((d, k) => <button key={k} className="door" onClick={() => open(k)}>
        <div className="folk">{d.foes.map(f => { const S = STRATEGY(f.brain); return <div key={f.name}><h2>{f.name}</h2><p className="kind"><Dots cs={f.colors} />{S.name}</p><p>{S.plan}</p></div>; })}</div>
        <dl><dt>Table</dt><dd>{TWISTS[d.twist].text}</dd>{d.goal && <><dt>Bonus</dt><dd>{goalText(d.goal)}</dd><dt>Reward</dt><dd>{d.picks} cards. One more rare for the bonus</dd></>}</dl>
      </button>)}</div>
      {children}
    </div>
  </div>;
}

function Reward({ run, put, done, fail }: { run: Run; put: (r: Run) => void; done: (r: Run) => void; fail: (s: string) => void }) {
  const [out, setOut] = useState<number | null>(null), [swap, setSwap] = useState(false), [busy, setBusy] = useState(false);
  const door = run.doors[run.door], offer = run.offers[0], total = useRef(run.offers.length), at = total.current - run.offers.length + 1;
  useEffect(() => { if (!offer) void makeOffers(run, door, run.goalMet).then(o => { total.current = o.length; put({ ...run, offers: o }); }, e => fail(why(e))); }, []);
  if (!offer) return <Loading f={0.5} text="Picking out some cards" />;
  const lands = offer.cards.every(isLand), cut = out ?? weakest(run, run.deck, lands), gone = run.deck[cut];
  const step = (r: Run) => { setOut(null); const n = { ...r, offers: r.offers.slice(1) }; if (n.offers.length) put(n); else done(n); };
  const redo = async () => { setBusy(true); try { const o = await makeOffers(run, door, run.goalMet, 100 + run.rerolls * 7 + run.offers.length); const same = o.filter(x => x.cards.every(isLand) === lands); put({ ...run, rerolls: run.rerolls - 1, offers: [same[Math.min(at - 1, same.length - 1)] ?? offer, ...run.offers.slice(1)] }); } catch (e) { fail(why(e)); } setBusy(false); };
  return <div className="center">
    <h1>{lands ? 'Better land' : offer.rare ? 'Something rare' : 'Take a card'}</h1>
    <p className="soft">{at === 1 ? `Floor ${run.floor} is yours. ${run.goalMet ? 'Bonus done, so there’s an extra rare pick. ' : ''}` : ''}{at < total.current ? `${total.current - at} more pick${total.current - at > 1 ? 's' : ''} after this.` : 'Last pick.'}</p>
    <div className="trio">{offer.cards.map(d => <button key={d.id} className="offer" onClick={() => step(take(run, d, cut))}><Face d={d} eager />{d.left.length > 0 && <span><small>Partly by hand</small></span>}</button>)}</div>
    <p className="soft touch">Hold a card to see it larger.</p>
    {gone && <p className="swap">Takes the place of <b>{gone.name}</b> <button className="link" onClick={() => setSwap(true)}>Change</button></p>}
    <div className="under"><button className="btn" onClick={() => step(run)}>Skip</button><button className="btn" disabled={!run.rerolls || busy} onClick={redo}>Show three others{run.rerolls > 1 ? ` (${run.rerolls})` : ''}</button></div>
    {swap && <Sheet wide title="What should it replace?" onClose={() => setSwap(false)}><div className="grid">{run.deck.map((d, i) => ({ d, i })).filter(x => isLand(x.d) === lands).sort((a, b) => a.d.cmc - b.d.cmc).map(({ d, i }) => <button key={i} className={`pickable${i === cut ? ' chosen' : ''}`} onClick={() => { setOut(i); setSwap(false); }}><Face d={d} /></button>)}</div></Sheet>}
  </div>;
}

function Boon({ run, pick }: { run: Run; pick: (b: string) => void }) {
  return <div className="center"><h1>One for the road</h1><p className="soft">This stays with you for the rest of the climb.</p>
    <div className="boons">{run.boonOffer.map(b => <button key={b} onClick={() => pick(b)}><h2>{BOONS[b].name}</h2><p>{BOONS[b].text}</p></button>)}</div></div>;
}

function Over({ run, fresh }: { run: Run; fresh: () => void }) {
  return <div className="floor"><Tower floor={run.won ? TOP + 1 : Math.min(run.floor, TOP)} top={TOP} /><div>
    <h1>{run.won ? 'You made it to the top' : `The climb ends on floor ${run.floor}`}</h1>
    <p className="soft">{run.commander.name} led the whole way. You picked up {run.taken} {run.taken === 1 ? 'card' : 'cards'}{run.boons.length ? ` and ${run.boons.length} ${run.boons.length === 1 ? 'perk' : 'perks'}` : ''}.</p>
    <div className="go"><button className="btn main" onClick={fresh}>New climb</button></div>
  </div></div>;
}

/** How many cards cost what. */
function Curve({ deck }: { deck: CardDef[] }) {
  const n = Array(8).fill(0) as number[]; for (const d of deck) if (!isLand(d)) n[Math.min(7, Math.floor(d.cmc))]++;
  const top = Math.max(1, ...n);
  return <div className="curve" role="img" aria-label={`Mana costs: ${n.map((x, i) => `${x} at ${i}`).join(', ')}`}>{n.map((x, i) => <div key={i}><small>{x || ''}</small><i style={{ height: `${(x / top) * 54}px` }} /><span>{i === 7 ? '7+' : i}</span></div>)}</div>;
}

function DeckView({ run, put, close }: { run: Run; put: (r: Run) => void; close: () => void }) {
  const size = formatOf(run).size, n = run.deck.length + 1;
  const groups = useMemo(() => {
    const g = new Map<string, { d: CardDef; i: number; n: number }[]>();
    run.deck.forEach((d, i) => { const k = isLand(d) ? 'Lands' : d.types.includes('creature') ? 'Creatures' : 'Everything else', l = g.get(k) ?? []; const e = l.find(x => x.d.name === d.name); if (e) e.n++; else l.push({ d, i, n: 1 }); g.set(k, l); });
    return ['Creatures', 'Everything else', 'Lands'].flatMap(k => (g.has(k) ? [[k, g.get(k)!.sort((a, b) => a.d.cmc - b.d.cmc || a.d.name.localeCompare(b.d.name))] as const] : []));
  }, [run.deck]);
  const out = (i: number) => { const deck = [...run.deck], [d] = deck.splice(i, 1); put({ ...run, deck, side: [...run.side, d] }); };
  const back = (i: number) => { const side = [...run.side], [d] = side.splice(i, 1); put({ ...run, side, deck: [...run.deck, d] }); };
  return <Sheet wide title="Your deck" sub={`${n} of ${size} cards${n < size ? '. Basic lands fill the gap when you sit down.' : n > size ? '. The weakest cards sit out when you sit down.' : '. Tap a card to bench it.'}`} onClose={close}>
    <Curve deck={run.deck} />
    <h3>Commander</h3><div className="grid"><div className="pickable"><Face d={run.commander} /></div></div>
    {run.side.length > 0 && <><h3>On the bench</h3><div className="grid">{run.side.map((d, i) => <button key={i} className="pickable benched" onClick={() => back(i)} title="Put back in"><Face d={d} /></button>)}</div></>}
    {groups.map(([k, l]) => <section key={k}><h3>{k} <small>{l.reduce((s, x) => s + x.n, 0)}</small></h3><div className="grid">{l.map(({ d, i, n }) => <button key={i} className="pickable" onClick={() => out(i)} title="Bench this"><Face d={d} />{n > 1 && <span className="count">{n}</span>}</button>)}</div></section>)}
    {run.boons.length > 0 && <><h3>Perks</h3><p>{run.boons.map(b => BOONS[b].name).join(', ')}</p></>}
  </Sheet>;
}

import { STRATEGIES } from '../engine/strategy';
const STRATEGY = (id: string) => STRATEGIES[id];
export { GOALS };

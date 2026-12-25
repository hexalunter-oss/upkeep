import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { CardDef, Color } from '../engine/types';
import { drawn } from './preview';

export const COLOR_NAME: Record<Color, string> = { W: 'White', U: 'Blue', B: 'Black', R: 'Red', G: 'Green' };

export function Dot({ c, big }: { c: string; big?: boolean }) { return <i className={`dot${big ? ' big' : ''}`} data-c={c} title={COLOR_NAME[c as Color] ?? 'Colorless'} />; }
export const Dots = ({ cs }: { cs: string[] }) => <span className="dots">{cs.length ? cs.map(c => <Dot key={c} c={c} />) : <Dot c="C" />}</span>;

/** Mana symbols, drawn as plain discs. */
export function Rules({ text }: { text: string }) {
  return <>{text.split(/(\{[^}]+\})/).map((p, i) => {
    const m = p.match(/^\{([^}]+)\}$/);
    if (!m) return p;
    if (m[1] === 'T') return <b key={i} className="pip tap" aria-label="tap">↷</b>;
    const c = m[1].split('/')[0];
    return <b key={i} className="pip" data-c={/^[WUBRG]$/.test(c) ? c : 'C'}>{/^[WUBRG]$/.test(m[1]) ? '' : m[1].replace('/', '')}</b>;
  })}</>;
}

const missing = new Set<string>();
/** A card face. Uses the published image, or a plain tile for tokens and when images can't load. */
export function Face({ d, small, eager }: { d: CardDef; small?: boolean; eager?: boolean }) {
  const src = small ? d.imgSmall || d.img : d.img;
  const [bad, setBad] = useState(missing.has(src));
  drawn.set(d.id, d);
  if (src && !bad) return <img className="face" data-def={d.id} src={src} alt={d.name} draggable={false} loading={eager ? 'eager' : 'lazy'} onError={() => { missing.add(src); setBad(true); }} />;
  return (
    <div className="face tile" data-def={d.id} data-c={d.colors.length > 1 ? 'M' : d.colors[0] ?? 'C'}>
      <strong>{d.name}</strong>
      {d.mana && <span className="cost"><Rules text={d.mana} /></span>}
      <small>{d.type}</small>
      <p><Rules text={d.text} /></p>
      {d.power !== undefined && <em>{d.power}/{d.tough}</em>}
    </div>
  );
}

export function Sheet({ title, sub, children, foot, onClose, wide }: { title: ReactNode; sub?: ReactNode; children?: ReactNode; foot?: ReactNode; onClose?: () => void; wide?: boolean }) {
  const [peek, setPeek] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  if (peek) return <button className="btn peek" onClick={() => setPeek(false)}>Back to choice</button>;
  return (
    <div className="veil" onClick={e => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className={`sheet${wide ? ' wide' : ''}`} role="dialog" aria-label={typeof title === 'string' ? title : undefined} tabIndex={-1} ref={box}>
        <header><div><h2>{title}</h2>{sub && <p>{sub}</p>}</div>{onClose ? <button className="link" onClick={onClose}>Close</button> : <button className="link" onClick={() => setPeek(true)}>See table</button>}</header>
        {children && <div className="body">{children}</div>}
        {foot && <footer>{foot}</footer>}
      </div>
    </div>
  );
}

/** Choose, change or take away the playmat. */
export function MatPick({ url, pick }: { url?: string; pick: (f: File | null) => Promise<void> }) {
  const file = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false), [err, setErr] = useState('');
  const go = async (f: File | null) => { setBusy(true); setErr(''); try { await pick(f); } catch (e) { setErr(e instanceof Error ? e.message : 'That didn’t work.'); } setBusy(false); };
  return <div className="matpick">
    {url && <img src={url} alt="Your playmat" />}
    <input ref={file} type="file" accept="image/*" hidden onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void go(f); }} />
    <button className="link" disabled={busy} onClick={() => file.current?.click()}>{busy ? 'One moment…' : url ? 'Change playmat' : 'Add a playmat'}</button>
    {url && <button className="link quiet" disabled={busy} onClick={() => void go(null)}>Remove</button>}
    <small className={err ? 'bad' : ''} role={err ? 'alert' : undefined}>{err || 'Any picture. It stays on this device and is deleted when the climb ends.'}</small>
  </div>;
}

/** One bar per floor; the one you're on is filled. The only ornament in the app. */
export function Tower({ floor, top, big }: { floor: number; top: number; big?: boolean }) {
  return <ol className={`tower${big ? ' big' : ''}`} aria-label={floor ? `Floor ${floor} of ${top}` : 'The tower'}>
    {Array.from({ length: top }, (_, i) => top - i).map(n => <li key={n} data-s={n < floor ? 'done' : n === floor ? 'here' : 'next'} data-boss={n === top || undefined} />)}
  </ol>;
}

export const Bar = ({ f }: { f: number }) => <div className="bar" role="progressbar" aria-valuenow={Math.round(f * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ transform: `scaleX(${f})` }} /></div>;

/** Slides anything marked data-cid from where it was to where it is now. */
export function useFlip(root: RefObject<HTMLElement | null>, tick: number) {
  const was = useRef(new Map<string, DOMRect>());
  useLayoutEffect(() => {
    const el = root.current; if (!el) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const nodes = [...el.querySelectorAll<HTMLElement>('[data-cid]')];
    // A card still sliding starts its next slide from where it is on screen, not where it was headed.
    for (const n of nodes) for (const a of n.getAnimations()) if (a.id === 'flip') { was.current.set(n.dataset.cid!, n.getBoundingClientRect()); a.cancel(); }
    const now = new Map<string, DOMRect>();
    for (const n of nodes) { const r = n.getBoundingClientRect(); if (r.width) now.set(n.dataset.cid!, r); }
    if (!calm) for (const n of nodes) {
      const id = n.dataset.cid!, r = now.get(id); if (!r) continue;
      const o = was.current.get(id);
      // Overlapped cards have squeezed widths, so heights are what tell the true scale.
      let dx: number, dy: number, sc: number;
      if (o) { dx = o.left - r.left; dy = o.top - r.top; sc = o.height / r.height; }
      else {
        const f = was.current.size && n.dataset.from ? el.querySelector(`[data-pile="${n.dataset.from}"]`)?.getBoundingClientRect() : undefined;
        if (!f) continue;
        sc = 0.5; dx = Math.min(f.left + f.width / 2, f.left + 60) - r.left - r.width * 0.25; dy = f.top + f.height / 2 - r.top - r.height * 0.25;
      }
      if (Math.abs(dx) < 2 && Math.abs(dy) < 2 && Math.abs(sc - 1) < 0.03) continue;
      n.animate([{ transform: `translate(${dx}px,${dy}px) scale(${sc})`, transformOrigin: '0 0', opacity: o ? 1 : 0 }, { transform: 'none', transformOrigin: '0 0', opacity: 1 }], { duration: 300, easing: 'cubic-bezier(.2,.8,.2,1)', id: 'flip' });
    }
    was.current = now;
  }, [tick, root]);
}

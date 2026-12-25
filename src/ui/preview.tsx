import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { CardDef } from '../engine/types';
import { Rules } from './bits';

/** Every card currently drawn somewhere, so anything marked data-def can be shown large. */
export const drawn = new Map<string, CardDef>();
/** The table adds what's true of a card right now: counters, current size, what it's blocking. */
export const extra: { current: ((cid: number) => ReactNode) | null } = { current: null };

/** Short reminders, in the game's own words. */
const REMIND: Record<string, string> = {
  flying: 'Only creatures with flying or reach can block it.', reach: 'Can block fliers.', trample: 'Extra damage carries over to the player.', deathtouch: 'Any damage it deals to a creature is enough to destroy it.',
  lifelink: 'You gain life equal to the damage it deals.', vigilance: 'Attacking doesn’t tap it.', haste: 'Can attack and tap right away.', 'first strike': 'Deals its combat damage before others.', 'double strike': 'Deals combat damage twice, first and then again.',
  menace: 'Needs two or more blockers.', hexproof: 'Opponents can’t target it.', shroud: 'No one can target it.', indestructible: 'Damage and “destroy” don’t remove it.', defender: 'Can’t attack.', flash: 'Can be played any time you could play an instant.',
  ward: 'Costs opponents extra to target.', prowess: 'Gets +1/+1 each time you cast a noncreature spell.', convoke: 'Your creatures can tap to help pay for it.', improvise: 'Your artifacts can tap to help pay for it.', delve: 'Cards in your graveyard can help pay for it.',
  cascade: 'Casting it also casts a cheaper card from your library for free.', storm: 'Repeats for each spell cast before it this turn.', undying: 'Comes back once, bigger.', persist: 'Comes back once, smaller.', exalted: 'A creature attacking alone gets +1/+1.',
  extort: 'Pay a little on each spell to drain opponents.', skulk: 'Bigger creatures can’t block it.', fear: 'Only artifact and black creatures can block it.', intimidate: 'Only artifacts and creatures sharing its color can block it.', shadow: 'Only fights creatures with shadow.',
  wither: 'Damages creatures with -1/-1 counters.', infect: 'Damages players with poison counters and creatures with -1/-1 counters.', toxic: 'Players it damages also get poison counters. Ten is a loss.', annihilator: 'When it attacks, the defender sacrifices permanents.', 'split second': 'Nothing can be played in answer to it.', rebound: 'Cast from your hand, it plays itself again next turn.', retrace: 'Can be cast from your graveyard by discarding a land.', changeling: 'Is every creature type.', crew: 'Tap creatures with enough power to turn it into a creature.', riot: 'Enters with a +1/+1 counter or haste, your choice.', vanishing: 'Leaves when its time counters run out.', fading: 'Leaves when its fade counters run out.',
};

type Shown = { d: CardDef; cid?: number; box?: DOMRect; held?: boolean };

/**
 * One large card, anywhere in the game. With a mouse it follows whatever card you rest on.
 * On a touch screen, holding a card shows it until you let go; the table has its own hold menu.
 */
export function Preview() {
  const [on, setOn] = useState<Shown | null>(null), last = useRef(0), live = useRef<Element | null>(null);
  useEffect(() => {
    let wait = 0, press = 0, from = { x: 0, y: 0 }, eat = false;
    const find = (e: Event) => (e.target as Element | null)?.closest?.<HTMLElement>('[data-def]') ?? null;
    const hide = () => { clearTimeout(wait); clearTimeout(press); live.current = null; setOn(o => { if (o) last.current = Date.now(); return null; }); };
    const over = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || e.buttons) return;
      const el = find(e);
      if (el === live.current) return;
      if (!el || el.closest('[data-still]')) return hide();
      live.current = el; clearTimeout(wait);
      const d = drawn.get(el.dataset.def!); if (!d) return hide();
      // Moving from card to card is instant; the first one waits a moment so it doesn't flicker past.
      const quick = Date.now() - last.current < 350 || !!document.querySelector('.preview');
      wait = window.setTimeout(() => { if (el.isConnected && live.current === el) setOn({ d, cid: +(el.closest<HTMLElement>('[data-cid]')?.dataset.cid ?? 0) || undefined, box: el.getBoundingClientRect() }); }, quick ? 30 : 160);
    };
    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return hide();
      const el = find(e); eat = false; if (!el || el.closest('[data-cid]')) return;
      const d = drawn.get(el.dataset.def!); if (!d) return;
      from = { x: e.clientX, y: e.clientY };
      press = window.setTimeout(() => { eat = true; setOn({ d, held: true }); }, 340);
    };
    const move = (e: PointerEvent) => { if (e.pointerType === 'mouse') return over(e); if (press && !eat && Math.hypot(e.clientX - from.x, e.clientY - from.y) > 10) clearTimeout(press); };
    const up = (e: PointerEvent) => { if (e.pointerType !== 'mouse') hide(); };
    // Letting go after a long look shouldn't also choose the card.
    const click = (e: MouseEvent) => { if (eat) { eat = false; e.preventDefault(); e.stopPropagation(); } };
    const menu = (e: Event) => { if (eat || (find(e) && matchMedia('(hover: none)').matches)) e.preventDefault(); };
    const o = { capture: true } as const, offs: (() => void)[] = [];
    const listen = (k: string, f: (e: never) => void) => { document.addEventListener(k, f as EventListener, o); offs.push(() => document.removeEventListener(k, f as EventListener, o)); };
    listen('pointerover', over); listen('pointerdown', down); listen('pointermove', move); listen('pointerup', up); listen('pointercancel', up); listen('click', click); listen('contextmenu', menu); listen('wheel', hide); listen('scroll', () => { if (!eat) hide(); }); listen('keydown', hide);
    const gone = () => hide(); document.documentElement.addEventListener('pointerleave', gone);
    // A card that moves away takes its preview with it.
    const tidy = window.setInterval(() => { if (live.current && !live.current.isConnected) hide(); }, 200);
    return () => { offs.forEach(f => f()); document.documentElement.removeEventListener('pointerleave', gone); clearInterval(tidy); };
  }, []);
  if (!on) return null;
  const { d, box, cid } = on, vw = innerWidth, vh = innerHeight;
  // On the table it sits to the side, clear of your hand and the main button. Elsewhere it sits beside the card.
  const side = !!cid && !on.held;
  const h = Math.min(side ? Math.max(340, vh - 258) : vh * 0.74, 620, (on.held ? vw * 0.88 : vw * 0.4) * 1.393), w = h / 1.393;
  // Nothing gained by showing a card barely bigger than it already is.
  if (box && box.width > w * 0.82) return null;
  const right = box ? box.right + w + 26 < vw && (vw - box.right > box.left || box.left < w + 26) : false;
  const at = side ? { top: 54, ...(box!.left + box!.width / 2 < vw / 2 ? { right: 16 } : { left: 16 }) } : box && !on.held ? { left: right ? box.right + 14 : Math.max(10, box.left - w - 14), top: Math.min(Math.max(10, box.top + box.height / 2 - h / 2), Math.max(10, vh - h - 74)) } : undefined;
  const kw = [...new Set(d.kw)].filter(k => REMIND[k]).slice(0, 4), now = cid ? extra.current?.(cid) : null;
  return <div className={`preview${on.held ? ' held' : ''}`} style={{ ...at, width: w }} aria-hidden>
    {d.img ? <img className="face" src={d.imgBig || d.img} style={{ backgroundImage: `url("${d.img}")`, backgroundSize: 'cover' }} alt="" /> : <Plain d={d} />}
    {(kw.length > 0 || now || d.left.length > 0) && <div className="notes">{now}{kw.map(k => <p key={k}><b>{k[0].toUpperCase() + k.slice(1)}</b> {REMIND[k]}</p>)}{d.left.length > 0 && <p><b>By hand</b> {d.left.join(' ').replace(/~/g, d.name.split(',')[0])}</p>}</div>}
  </div>;
}
const Plain = ({ d }: { d: CardDef }) => <div className="face tile" data-c={d.colors.length > 1 ? 'M' : d.colors[0] ?? 'C'}><strong>{d.name}</strong><small>{d.type}</small><p><Rules text={d.text} /></p>{d.power !== undefined && <em>{d.power}/{d.tough}</em>}</div>;

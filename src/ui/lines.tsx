import { useLayoutEffect, useState } from 'react';

export interface Link { from: string; to: string; kind: 'block' | 'aim' }
/** Curved lines between things on the table: who blocks whom, and what a spell is pointed at. */
export function Lines({ links, tick }: { links: Link[]; tick: number }) {
  const [paths, setPaths] = useState<{ d: string; x: number; y: number; kind: string }[]>([]);
  const key = links.map(l => l.from + l.to + l.kind).join('|');
  useLayoutEffect(() => {
    if (!key) { setPaths(p => (p.length ? [] : p)); return; }
    const mid = (q: string) => { const r = document.querySelector(q)?.getBoundingClientRect(); return r && r.width ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; };
    const draw = () => setPaths(links.flatMap(l => {
      const a = mid(l.from), b = mid(l.to); if (!a || !b) return [];
      const dx = b.x - a.x, dy = b.y - a.y, n = Math.hypot(dx, dy) || 1, bend = Math.min(46, n * 0.16);
      return [{ d: `M${a.x} ${a.y} Q${(a.x + b.x) / 2 - (dy / n) * bend} ${(a.y + b.y) / 2 + (dx / n) * bend} ${b.x} ${b.y}`, x: b.x, y: b.y, kind: l.kind }];
    }));
    draw();
    // Cards may still be sliding into place.
    const again = [120, 340].map(ms => setTimeout(draw, ms)); addEventListener('resize', draw);
    return () => { again.forEach(clearTimeout); removeEventListener('resize', draw); };
  }, [key, tick]);
  if (!paths.length) return null;
  return <svg className="lines" aria-hidden>{paths.map((p, i) => <g key={i} data-kind={p.kind}><path d={p.d} /><circle cx={p.x} cy={p.y} r="6" /></g>)}</svg>;
}

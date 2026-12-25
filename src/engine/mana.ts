/** Mana costs and automatic payment. */
export interface Need { pips: string[]; generic: number; x: number; /** Phyrexian mana: a color, or 2 life. */ phy?: string[] }

export function readCost(mana: string): Need {
  const n: Need = { pips: [], generic: 0, x: 0 };
  for (const [, s] of mana.matchAll(/\{([^}]+)\}/g)) {
    if (/^\d+$/.test(s)) n.generic += +s;
    else if (s === 'X') n.x++;
    else if (/^[WUBRGC]$/.test(s)) n.pips.push(s);
    else if (/^2\/[WUBRG]$/.test(s)) n.pips.push(s[2]);
    else if (s === 'S') n.pips.push('S');
    else if (/\/P$/.test(s)) (n.phy ??= []).push(s.replace(/\/P$/, '').replace(/\//g, ''));
    else if (/^C\/[WUBRG]$/.test(s)) n.pips.push('C' + s[2]);
    else if (/^[WUBRG]\/[WUBRG]/.test(s)) n.pips.push(s[0] + s[2]);
    else n.generic += 1;
  }
  return n;
}
export const total = (n: Need) => n.pips.length + n.generic + (n.phy?.length ?? 0);

export interface Source { id: number; ab: number; opts: string[]; /** Higher is spent later. */ hold: number; convoke?: boolean }
export interface Plan { use: { src: Source; opt: string }[]; spend: string[]; float: string[] }

/** Finds a way to pay, spending the least useful sources first. Null when it can't be done. */
export function solve(need: Need, pool: Record<string, number>, sources: Source[]): Plan | null {
  const list = [...sources].sort((a, b) => a.hold - b.hold || a.opts.length - b.opts.length);
  const pips = [...need.pips].sort((a, b) => a.length - b.length);
  const used = new Set<Source>();
  let left: string[] = Object.entries(pool).flatMap(([c, n]) => Array(Math.max(0, n)).fill(c));
  const use: Plan['use'] = [];
  let steps = 0;
  const go = (i: number): boolean => {
    if (i === pips.length) return true;
    if (++steps > 4000) return false;
    const want = pips[i];
    const j = left.findIndex(c => want.includes(c));
    if (j >= 0) {
      const [c] = left.splice(j, 1);
      if (go(i + 1)) return true;
      left.splice(j, 0, c);
    }
    const tried = new Set<string>();
    for (const s of list) {
      if (used.has(s)) continue;
      const key = s.opts.join('|') + s.hold;
      if (tried.has(key)) continue;
      tried.add(key);
      for (const o of s.opts) {
        const k = [...o].findIndex(c => want.includes(c));
        if (k < 0) continue;
        const extra = [...o]; extra.splice(k, 1);
        const before = left;
        used.add(s); left = [...left, ...extra]; use.push({ src: s, opt: o });
        if (go(i + 1)) return true;
        used.delete(s); left = before; use.pop();
      }
    }
    return false;
  };
  if (!go(0)) return null;
  let g = need.generic;
  left.sort((a, b) => (a === 'C' ? -1 : b === 'C' ? 1 : 0));
  const take = () => { while (g > 0 && left.length) { left.shift(); g--; } };
  take();
  const rest = list.filter(s => !used.has(s));
  while (g > 0 && rest.length) {
    // A two-mana source is only worth it when both halves get used.
    let k = rest.findIndex(s => s.opts[0].length === g && s.opts[0].length > 1);
    if (k < 0) k = rest.findIndex(s => s.opts[0].length <= g);
    if (k < 0) k = 0;
    const [s] = rest.splice(k, 1);
    use.push({ src: s, opt: s.opts[0] });
    left.push(...s.opts[0]);
    take();
  }
  return g > 0 ? null : { use, spend: [], float: left };
}

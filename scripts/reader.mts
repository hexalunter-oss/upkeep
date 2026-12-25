import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

/**
 * A short stamp of the rules engine as it is right now. The page and the card files are both marked with it.
 * When they match, the page uses the reading done at publishing time. When they don't, it reads the cards itself.
 */
export function readerStamp(): string {
  const dir = new URL('../src/engine/', import.meta.url), h = createHash('sha256');
  for (const f of readdirSync(dir).sort()) h.update(f).update(readFileSync(new URL(f, dir), 'utf8').replace(/\r\n/g, '\n'));
  return h.digest('hex').slice(0, 12);
}

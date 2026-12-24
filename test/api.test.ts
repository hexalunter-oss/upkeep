import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The card database is replaced by `answer`, and time by fake timers.
let answer: () => Response | Promise<Response>, sent: number[], api: typeof import('../src/game/api');
const page = () => new Response(JSON.stringify({ data: [], has_more: false }));
const busy = () => new Response('{}', { status: 429 });
beforeEach(async () => {
  vi.useFakeTimers(); vi.resetModules(); sent = []; answer = page;
  vi.stubGlobal('navigator', { onLine: true });
  vi.stubGlobal('fetch', async () => { sent.push(Date.now()); return answer(); });
  api = await import('../src/game/api');
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
const settle = (p: Promise<unknown>) => p.then(() => 'ok', (e: Error) => e.message);

it('never sends more than two searches a second', async () => {
  const all = Promise.all(['a', 'b', 'c', 'd'].map(q => api.search(q)));
  await vi.advanceTimersByTimeAsync(5000); await all;
  expect(sent.length).toBe(4);
  for (let k = 1; k < 4; k++) expect(sent[k] - sent[k - 1]).toBeGreaterThanOrEqual(500);
});
it('goes quiet for 30 seconds when told to slow down, says so, then carries on', async () => {
  let n = 0; answer = () => (++n === 2 ? busy() : page());
  const all = Promise.all(['a', 'b', 'c'].map(q => api.search(q)));
  await vi.advanceTimersByTimeAsync(5000); expect(sent.length).toBe(2); expect(api.rest.on()).toBe(true);
  await vi.advanceTimersByTimeAsync(60_000); expect(await settle(all)).toBe('ok'); expect(api.rest.on()).toBe(false);
  expect(sent[2] - sent[1]).toBeGreaterThanOrEqual(30_000); expect(sent[3] - sent[2]).toBeGreaterThanOrEqual(1000);
});
it('treats sudden silence partway through the same way', async () => {
  let n = 0; answer = () => { n++; if (n > 1 && n < 5) throw new TypeError('Failed to fetch'); return page(); };
  const all = settle(Promise.all(['a', 'b'].map(q => api.search(q))));
  await vi.advanceTimersByTimeAsync(60_000); expect(await all).toBe('ok');
});
it('drops everything still queued once it gives up, and works again later', async () => {
  answer = busy;
  const all = settle(Promise.all(['a', 'b', 'c', 'd', 'e'].map(q => api.search(q))));
  await vi.advanceTimersByTimeAsync(400_000); expect(await all).toMatch(/busy/); expect(sent.length).toBe(4);
  answer = page; const again = settle(api.search('a')); await vi.advanceTimersByTimeAsync(5000); expect(await again).toBe('ok');
});
it('says so quickly when there is no connection', async () => {
  answer = () => { throw new TypeError('Failed to fetch'); };
  const one = settle(api.search('a')); await vi.advanceTimersByTimeAsync(8000); expect(await one).toMatch(/Couldn’t reach/);
});

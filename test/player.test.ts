import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readReply } from '../src/game/google';
import type { Run } from '../src/game/run';

const reply = (c: object) => `x.${Buffer.from(JSON.stringify(c)).toString('base64url')}.x`;
const good = { iss: 'https://accounts.google.com', aud: 'game', sub: '42', exp: 2000, name: 'Zoë Tester', given_name: 'Zoë', email: 'someone@example.com', picture: 'https://example.com/a.jpg' };

describe('Google’s reply', () => {
  const read = (c: object) => readReply(reply(c), 1000_000, 'game');
  it('keeps the name and photo but not the email', () => expect(read(good)).toEqual({ id: '42', name: 'Zoë', picture: 'https://example.com/a.jpg' }));
  it.each([['another app', { aud: 'other' }], ['another sender', { iss: 'https://example.com' }], ['an old sign-in', { exp: 1 }], ['nobody', { sub: '' }]])('turns down %s', (_, x) => expect(() => read({ ...good, ...x })).toThrow());
  it('turns down nonsense', () => expect(() => readReply('hello')).toThrow());
  it('ignores a photo that isn’t a secure link', () => expect(read({ ...good, picture: 'javascript:alert(1)' }).picture).toBe(''));
});

describe('climbs and playmats', () => {
  let r: typeof import('../src/game/run');
  const climb = (seed: number, stage = 'doors') => ({ v: 1, seed, stage, floor: 1, commander: { name: 'Cap', type: 'Legendary Creature', text: '', mana: '', colors: [], ci: [] }, deck: [], side: [], offers: [], doors: [] }) as unknown as Run;
  const mat = new Blob(['picture']), ann = { id: 'a', name: 'Ann', picture: '' }, bo = { id: 'b', name: 'Bo', picture: '' };
  beforeEach(async () => { vi.resetModules(); r = await import('../src/game/run'); });

  it('brings the playmat back while the climb is going', async () => { await r.saveMat(climb(1), mat); expect(await r.loadMat(climb(1))).toBe(mat); });
  it.each([['is over', climb(1, 'over')], ['was replaced', climb(2)], ['is gone', null]])('deletes the playmat when its climb %s', async (_, now) => {
    await r.saveMat(climb(1), mat); expect(await r.loadMat(now)).toBeNull(); expect(await r.loadMat(climb(1))).toBeNull();
  });
  it('moves a guest’s climb and playmat to whoever signs in', async () => {
    await r.save(climb(1)); await r.saveMat(climb(1), mat); await r.setPlayer(ann);
    expect((await r.load())?.seed).toBe(1); expect(await r.loadMat(climb(1))).toBe(mat);
    await r.setPlayer(null); expect(await r.load()).toBeNull();
  });
  it('keeps each person’s climb apart, and remembers who was playing', async () => {
    await r.setPlayer(ann); await r.save(climb(1)); await r.setPlayer(bo); expect(await r.load()).toBeNull(); await r.save(climb(2));
    await r.setPlayer(ann); expect((await r.load())?.seed).toBe(1); expect((await r.lastPlayer())?.name).toBe('Ann');
  });
  it('never overwrites a climb you already had', async () => {
    await r.setPlayer(ann); await r.save(climb(1)); await r.setPlayer(null); await r.save(climb(9)); await r.setPlayer(ann);
    expect((await r.load())?.seed).toBe(1); await r.setPlayer(null); expect((await r.load())?.seed).toBe(9);
  });
});

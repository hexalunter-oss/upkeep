import { describe, expect, it } from 'vitest';
import { load, makeDoors, save, TOP, type Run } from '../src/game/run';

const climb = (o: Partial<Run>) => ({ v: 1, seed: 7, colors: ['G'], format: 'short', stage: 'doors', floor: 1, tries: 3, boons: [], door: 0, commander: { name: 'Cap', type: 'Legendary Creature', text: '', mana: '', colors: [], ci: [] }, deck: [], side: [], offers: [], doors: [], ...o }) as unknown as Run;
const foe = { name: 'Ann', colors: ['R'], brain: 'rush' }, crowd = { foes: [foe, foe], twist: 'none', goal: { id: 'busy', n: 3 }, picks: 2, boss: false, hard: true };
const again = async (o: Partial<Run>) => { await save(climb(o)); return (await load())!; };

describe('the tower', () => {
  it('has five floors, each against one opponent', () => {
    expect(TOP).toBe(5);
    for (let seed = 1; seed <= 200; seed++) for (let floor = 1; floor <= TOP; floor++) {
      const doors = makeDoors(climb({ seed, floor }));
      expect(doors.length).toBe(floor === TOP ? 1 : 2);
      for (const d of doors) expect(d.foes.length).toBe(1);
      if (floor === TOP) expect(doors[0]).toMatchObject({ boss: true, picks: 0 }); else expect(doors.every(d => d.goal && d.picks >= 3)).toBe(true);
    }
  });
});

describe('climbs saved in the ten-floor tower', () => {
  it('turns a table of three into one opponent, on the same floor', async () => {
    const r = await again({ floor: 3, stage: 'fight', doors: [crowd] as never, seats: [], fight: { defs: {} } as never });
    expect(r).toMatchObject({ floor: 3, stage: 'doors', tries: 3 }); expect(r.fight).toBeUndefined(); expect(r.doors.every(d => d.foes.length === 1)).toBe(true);
  });
  it('brings anyone higher up down to the last floor', async () => { const r = await again({ floor: 8 }); expect(r).toMatchObject({ floor: 5, stage: 'doors' }); expect(r.doors[0].boss).toBe(true); });
  it('counts a finished fifth floor as a win', async () => expect(await again({ floor: 5, stage: 'boon' })).toMatchObject({ stage: 'over', won: true }));
  it('leaves an ordinary climb alone', async () => { const doors = makeDoors(climb({ floor: 2 })); expect(await again({ floor: 2, doors })).toMatchObject({ floor: 2, doors }); });
});

it('starts a floor again, at no cost, when the game has changed since it was saved', async () => {
  const { kv } = await import('../src/game/store'), { READER } = await import('../src/game/rows'), fight = { defs: { x: { name: 'X' } } } as never;
  await kv.set('run', { ...climb({ floor: 2, stage: 'fight', fight, seats: [], doors: makeDoors(climb({ floor: 2 })) }), read: 'older' }); expect(await load()).toMatchObject({ floor: 2, stage: 'fight', tries: 3, fight: undefined });
  await kv.set('run', { ...climb({ floor: 2, stage: 'fight', fight, seats: [], doors: makeDoors(climb({ floor: 2 })) }), read: READER }); expect((await load())!.fight).toEqual(fight);
});

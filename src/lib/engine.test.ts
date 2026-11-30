import { describe, expect, it } from 'vitest';
import { allMatch, answerPool, compare, extendSchedule, nameRepeats, puzzleDate, puzzleForDate, puzzleNumber, puzzleStart, releaseGate, suggest, veiledTypeline } from './engine';
import type { Card } from './types';

// Made-up cards: the rules are tested against shapes, not real card data.
const SETS = ['First', 'Second', 'Third'];
const card = (over: Partial<Card> & { name: string }): Card => ({
  id: over.name.toLowerCase().replace(/ /g, '-'),
  type: 'Minion',
  elements: ['Fire'],
  cost: 3,
  power: 3,
  rarity: 'Ordinary',
  subtypes: [],
  set: 'First',
  image: null,
  typeline: null,
  ...over,
});
const answer = card({ name: 'Test Drake', elements: ['Fire', 'Water'], cost: 5, power: 4, rarity: 'Elite', set: 'Second' });

describe('puzzleNumber', () => {
  it('starts at 1 on launch day in Sydney', () => {
    // 28 Sep 2026 00:30 in Sydney (AEST, UTC+10) is still the 27th in UTC
    expect(puzzleNumber(new Date('2026-09-27T14:30:00Z'))).toBe(1);
    expect(puzzleNumber(new Date('2026-09-28T13:59:00Z'))).toBe(1);
    expect(puzzleNumber(new Date('2026-09-28T14:00:00Z'))).toBe(2);
  });

  it('follows the Sydney clock across daylight saving', () => {
    // DST starts 4 Oct 2026, so midnight moves from 14:00 to 13:00 UTC
    expect(puzzleNumber(new Date('2026-10-05T12:59:00Z'))).toBe(8);
    expect(puzzleNumber(new Date('2026-10-05T13:00:00Z'))).toBe(9);
  });

});

describe('answerPool', () => {
  it('never makes an avatar the answer, even one with a rarity', () => {
    expect(answerPool([card({ name: 'Rare Avatar', type: 'Avatar', rarity: 'Elite' })])).toEqual([]);
  });

  it('allows look-alikes: the last-guess hint tells them apart', () => {
    const twinA = card({ name: 'Twin A', type: 'Site', elements: [], cost: null, power: null });
    const twinB = card({ name: 'Twin B', type: 'Site', elements: [], cost: null, power: null });
    const loner = card({ name: 'Loner', cost: 9 });
    expect(answerPool([twinA, twinB, loner]).map((c) => c.name)).toEqual(['Twin A', 'Twin B', 'Loner']);
    expect(new Set(extendSchedule([twinA, twinB, loner], [], 20))).toEqual(new Set([twinA.id, twinB.id, loner.id]));
  });

  it('skips cards without a rarity', () => {
    expect(answerPool([card({ name: 'No Rarity', rarity: null })])).toEqual([]);
  });
});

describe('schedule', () => {
  const pool = Array.from({ length: 10 }, (_, i) => card({ name: `Card ${i}`, cost: i }));

  it('puts a pinned card on its day, and works the other rules around it', () => {
    const debut = card({ name: 'Debut', cost: 50, set: 'Second' });
    // the debut's set is not yet eligible: a pin overrides that too
    const gate = releaseGate(['First', 'Second'], ['2020-01-01', '2999-01-01']);
    const s = extendSchedule([...pool, debut], [], 12, { gap: 5, eligibleFrom: gate, pins: new Map([[4, debut.id]]) });
    expect(s[3]).toBe(debut.id);
    expect(s.filter((id) => id === debut.id)).toHaveLength(1);
    expect(nameRepeats([...pool, debut], s, 5)).toEqual([]);
  });

  it('keeps the days before a pin exactly as they would have been', () => {
    const plain = extendSchedule(pool, [], 10, { gap: 1 });
    const pinned = extendSchedule(pool, [], 10, { gap: 1, pins: new Map([[6, pool[0].id]]) });
    expect(pinned.slice(0, 5)).toEqual(plain.slice(0, 5));
    expect(pinned[5]).toBe(pool[0].id);
  });

  it('maps a Sydney date to its puzzle and back', () => {
    expect(puzzleForDate('2026-09-28')).toBe(1);
    expect(puzzleForDate('2026-12-02')).toBe(66);
    expect(puzzleDate(puzzleForDate('2027-02-14'))).toBe('2027-02-14');
  });


  it('uses every card once before any repeats', () => {
    const s = extendSchedule(pool, [], 25);
    expect(s).toHaveLength(25);
    expect(new Set(s.slice(0, 10)).size).toBe(10);
    expect(new Set(s.slice(10, 20)).size).toBe(10);
  });

  it('never changes days already scheduled, even when the pool changes', () => {
    const first = extendSchedule(pool, [], 12);
    const grown = [...pool, card({ name: 'Newcomer', cost: 42 })];
    const longer = extendSchedule(grown, first, 30);
    expect(longer.slice(0, 12)).toEqual(first);
    expect(longer).toContain('newcomer');
  });

  it('spaces out the copies of a card from different sets', () => {
    // five cards, each printed in two sets: ten entries, five names
    const twoSets = pool.slice(0, 5).flatMap((c) => [
      { ...c, id: `${c.id}-a`, set: 'First' },
      { ...c, id: `${c.id}-b`, set: 'Second' },
    ]);
    const s = extendSchedule(twoSets, [], 10);
    const names = s.map((id) => twoSets.find((c) => c.id === id)!.name);
    // every name once before any name comes back, then in the same order
    expect(new Set(names.slice(0, 5)).size).toBe(5);
    expect(names.slice(5)).toEqual(names.slice(0, 5));
  });

  it('never brings a name back within the gap, even with more entries than names', () => {
    // 8 names, 3 of them in two sets: 11 entries. With a gap of 5 days the
    // rule always has a free name, so it must hold over many cycles.
    const names = Array.from({ length: 8 }, (_, i) => card({ name: `Name ${i}`, cost: i }));
    const entries = [...names, ...names.slice(0, 3).map((c) => ({ ...c, id: `${c.id}-b`, set: 'Second' }))];
    const s = extendSchedule(entries, [], 200, { gap: 5 });
    expect(nameRepeats(entries, s, 5)).toEqual([]);
    // and every entry still gets its day
    expect(new Set(s).size).toBe(entries.length);
  });

  it('holds a new set back until its grace period is over', () => {
    const fresh = card({ name: 'Fresh', cost: 50, set: 'Second' });
    // Second released on puzzle 5's date: with 14 days' grace, eligible from puzzle 19
    const gate = releaseGate(['First', 'Second'], ['2020-01-01', puzzleDate(5)]);
    const s = extendSchedule([...pool, fresh], [], 40, { gap: 1, eligibleFrom: gate });
    expect(s.indexOf(fresh.id) + 1).toBeGreaterThanOrEqual(19);
  });

  it('gives a new set a fair share, level with the cards still waiting their turn', () => {
    // 10 old cards: one full round (10 days) and half of the next (5 days)
    const played = extendSchedule(pool, [], 15, { gap: 1 });
    const waiting = pool.filter((c) => !played.slice(10).includes(c.id)).map((c) => c.id);
    const fresh = Array.from({ length: 5 }, (_, i) => card({ name: `Fresh ${i}`, cost: 60 + i }));
    const next = extendSchedule([...pool, ...fresh], played, 25, { gap: 1 }).slice(15);
    // the next ten days are the five old cards still waiting plus the five new ones, in some mix
    expect(new Set(next)).toEqual(new Set([...waiting, ...fresh.map((c) => c.id)]));
    expect(next.slice(0, 5).some((id) => id.startsWith('fresh'))).toBe(true);
  });

  it('reports a name that comes back too soon', () => {
    const twins = [card({ name: 'Twin', id: 'twin-a', set: 'First' }), card({ name: 'Twin', id: 'twin-b', set: 'Second' })];
    expect(nameRepeats(twins, ['twin-a', 'twin-b'])).toEqual([[2, 'Twin']]);
  });

});

describe('compare', () => {
  it('marks an exact guess correct everywhere', () => {
    const f = compare(answer, answer, SETS);
    expect(Object.values(f).every((c) => c.verdict === 'correct')).toBe(true);
  });

  it('marks close (an element in common, or one away either side), with an arrow on mana only', () => {
    const f = compare(card({ name: 'Guess', elements: ['Fire'], cost: 4, power: 1, rarity: 'Ordinary', set: 'Third' }), answer, SETS);
    expect(f.elements).toEqual({ verdict: 'partial' });
    expect(f.type.verdict).toBe('correct');
    expect(f.cost).toEqual({ verdict: 'partial', direction: 'up' }); // 4 against 5: mana alone keeps its arrow
    expect(f.power).toEqual({ verdict: 'wrong' }); // 1 against 4
    expect(f.rarity).toEqual({ verdict: 'wrong' }); // Ordinary is two below Elite
    expect(f.set).toEqual({ verdict: 'partial' }); // Third is one after Second
    const above = compare(card({ name: 'Above', cost: 6, rarity: 'Unique', set: 'First' }), answer, SETS);
    expect([above.cost.verdict, above.rarity.verdict, above.set.verdict]).toEqual(['partial', 'partial', 'partial']);
    expect(above.cost.direction).toBe('down');
    expect([f.power, f.rarity, f.set, above.rarity].some((c) => 'direction' in c)).toBe(false);
  });

  it('never calls a card without a rarity close to Ordinary', () => {
    expect(compare(card({ name: 'An Avatar', rarity: null }), card({ name: 'Plain' }), SETS).rarity.verdict).toBe('wrong');
  });

  it('spots a look-alike: every clue green on another card', () => {
    const twin = card({ ...answer, id: 'twin', name: 'Test Twin Drake' });
    expect(allMatch(compare(twin, answer, SETS))).toBe(true);
    expect(allMatch(compare(card({ name: 'Other' }), answer, SETS))).toBe(false);
  });

  it('treats a variable (X) cost or power as its own value, never None and never close', () => {
    const barrage = card({ name: 'Test Barrage', type: 'Magic', cost: 'X', power: null });
    const site = card({ name: 'Test Site', type: 'Site', elements: [], cost: null, power: null });
    const twin = card({ name: 'Test Twin', cost: 4, power: 'X' });
    expect(compare(barrage, site, SETS).cost).toEqual({ verdict: 'wrong' });
    expect(compare(barrage, barrage, SETS).cost.verdict).toBe('correct');
    expect(compare(barrage, answer, SETS).cost).toEqual({ verdict: 'wrong' });
    expect(compare(twin, answer, SETS).power).toEqual({ verdict: 'wrong' });
    expect(compare(twin, barrage, SETS).power).toEqual({ verdict: 'wrong' });
  });

  it('treats a missing cost as its own value', () => {
    const site = card({ name: 'Test Site', type: 'Site', elements: [], cost: null, power: null });
    expect(compare(site, answer, SETS).cost).toEqual({ verdict: 'wrong' });
    expect(compare(site, site, SETS).elements.verdict).toBe('correct');
  });
});

describe('suggest', () => {
  const cards = [card({ name: 'Fire Drake' }), card({ name: 'Drake Rider' }), card({ name: 'Water Drake' })];
  it('lists prefix matches before other matches and leaves out guessed cards', () => {
    expect(suggest(cards, 'drake', new Set()).map((c) => c.name)).toEqual(['Drake Rider', 'Fire Drake', 'Water Drake']);
    expect(suggest(cards, 'drake', new Set(['fire-drake'])).map((c) => c.name)).toEqual(['Drake Rider', 'Water Drake']);
  });

  it('ignores case, spaces and punctuation', () => {
    const named = [card({ name: "King's Bridge" }), card({ name: 'Kingdom' })];
    expect(suggest(named, 'kings b', new Set()).map((c) => c.name)).toEqual(["King's Bridge"]);
    expect(suggest(named, 'KING', new Set()).map((c) => c.name)).toEqual(["King's Bridge", 'Kingdom']);
  });
});

describe('veiledTypeline', () => {
  const veil = (typeline: string, over: Partial<Card> = {}) => veiledTypeline(card({ name: 'X', typeline, ...over }));
  it('blanks rarity, type and subtype words, wherever they are', () => {
    expect(veil('A Unique Site at creation’s core', { type: 'Site' })).toBe('A ___ at creation’s core');
    expect(veil('Elite Magic of violent upheaval', { type: 'Magic' })).toBe('___ of violent upheaval');
    expect(veil('A cruel conspiracy of Ordinary Beasts', { subtypes: ['Beast'] })).toBe('A cruel conspiracy of ___');
    expect(veil('A Site where Ordinary families thrive', { type: 'Site' })).toBe('A ___ where ___ families thrive');
  });
  it('never gives away a vowel through "An"', () => {
    expect(veil('An Exceptional Monster, terminally transformed', { subtypes: ['Monster'] })).toBe('A ___, terminally transformed');
  });
  it('is null without a typeline', () => {
    expect(veiledTypeline(card({ name: 'X' }))).toBeNull();
  });
});

describe('puzzleStart', () => {
  it('is midnight in Sydney, in standard time and in daylight saving', () => {
    expect(new Date(puzzleStart(1)).toISOString()).toBe('2026-09-27T14:00:00.000Z'); // AEST, UTC+10
    expect(new Date(puzzleStart(13)).toISOString()).toBe('2026-10-09T13:00:00.000Z'); // AEDT, UTC+11
    expect(puzzleNumber(new Date(puzzleStart(13)))).toBe(13);
    expect(puzzleNumber(new Date(puzzleStart(13) - 1))).toBe(12);
  });
});

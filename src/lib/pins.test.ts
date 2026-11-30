// Checks data/pins.json, so a typo in a hand-picked answer fails CI rather
// than quietly doing nothing.
import { describe, expect, it } from 'vitest';
import cardData from '../../data/cards.json';
import pinData from '../../data/pins.json';
import { answerPool, puzzleDate, puzzleForDate } from './engine';
import type { CardData } from './types';

const { cards } = cardData as CardData;
const eligible = new Set(answerPool(cards).map((c) => c.id));
const pins = Object.entries(pinData.pins as Record<string, { card: string; name: string }>);

describe('data/pins.json', () => {
  it.each(pins)('%s names a real card that can be the answer', (date, pin) => {
    expect(puzzleDate(puzzleForDate(date))).toBe(date);
    const card = cards.find((c) => c.id === pin.card);
    expect(card?.name).toBe(pin.name);
    expect(eligible.has(pin.card)).toBe(true);
  });

  it('pins each card at most once', () => {
    const ids = pins.map(([, pin]) => pin.card);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

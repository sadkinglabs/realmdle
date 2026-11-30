import { describe, expect, it } from 'vitest';
import { normalise, type RegistryExport } from './adapter';

// Made-up records in the registry v3 export shape.
type RawCard = RegistryExport['cards'][number];
type RawPrinting = RegistryExport['printings'][number];

const record = (over: Partial<RawCard>): RawCard => ({
  codex_id: 'C000001',
  name: 'Test Imp',
  type: 'Minion',
  category: 'Spell',
  rarity: 'Ordinary',
  subtypes: ['Demon'],
  elements: ['Fire'],
  cost: 2,
  power: 1,
  set_codes: ['001'],
  image_urls: null,
  ...over,
});

let next = 0;
const printing = (codex_id: string, set_code: string, over: Partial<RawPrinting> = {}): RawPrinting => {
  next += 1;
  const printing_id = `P${String(next).padStart(6, '0')}`;
  return { printing_id, codex_id, set_code, product: 'Booster', finish: 'Standard', image_urls: { normal: `https://img.test/${printing_id}.webp` }, typeline: 'An Ordinary Demon of the tests', ...over };
};

const registry: RegistryExport = {
  sets: [
    { set_code: '002', set_name: 'Second', released_at: '2024-01-01', kind: 'release' },
    { set_code: '001', set_name: 'First', released_at: '2023-01-01', kind: 'release' },
    { set_code: '999', set_name: 'Promo', released_at: '2022-01-01', kind: 'promo' },
  ],
  cards: [
    record({}),
    record({ codex_id: 'C000002', name: 'Test Tower', type: 'Site', category: 'Site', subtypes: [], elements: ['None'], cost: null, power: null }),
    record({ codex_id: 'C000003', name: 'Test Token', category: 'Token' }),
    record({ codex_id: 'C000004', name: 'Promo Only' }),
    record({ codex_id: 'C000006', name: 'Test Barrage', type: 'Magic', cost: null, power: null }),
    record({ codex_id: 'C000007', name: 'Test Twin', type: 'Minion', cost: 4, power: null }),
    record({ codex_id: 'C000005', name: 'Test Avatar', type: 'Avatar', category: 'Avatar', rarity: null, elements: ['Water', 'Air'] }),
  ],
  printings: [
    // Test Imp: a foil listed first, then the standard copy, in both sets, plus a promo
    printing('C000001', '001', { finish: 'Foil' }),
    printing('C000001', '001'),
    printing('C000001', '002'),
    printing('C000001', '999'),
    printing('C000002', '002'),
    printing('C000003', '001'),
    printing('C000004', '999'),
    printing('C000005', '001', { image_urls: null }),
    printing('C000006', '001'),
    printing('C000007', '001'),
  ],
};

describe('normalise', () => {
  const data = normalise(registry, 'src', 'now', 'abc');
  const ids = data.cards.map((c) => c.id);

  it('orders release sets by date and leaves promos out', () => {
    expect(data.sets).toEqual(['First', 'Second']);
  });

  it('makes one entry per card per release set', () => {
    expect(ids).toEqual(['C000005-001', 'C000006-001', 'C000001-001', 'C000001-002', 'C000002-002', 'C000007-001']);
  });

  it('keeps the same stats across sets, with the set and art of that printing', () => {
    const [first, second] = data.cards.filter((c) => c.name === 'Test Imp');
    expect(first).toEqual({ id: 'C000001-001', name: 'Test Imp', type: 'Minion', elements: ['Fire'], cost: 2, power: 1, rarity: 'Ordinary', subtypes: ['Demon'], set: 'First', image: 'https://img.test/P000002.webp', typeline: 'An Ordinary Demon of the tests' });
    expect(second).toEqual({ ...first, id: 'C000001-002', set: 'Second', image: 'https://img.test/P000003.webp' });
  });

  it('takes power from attack when a row has only attack', () => {
    const only = normalise(
      { ...registry, cards: [record({ codex_id: 'C000009', name: 'Test Yeti', type: 'Minion', power: null, attack: 4 })], printings: [printing('C000009', '001')] },
      'src',
      'now',
      'abc',
    );
    expect(only.cards[0]).toMatchObject({ power: 4 });
  });

  it('marks a variable cost or power as X, unlike a site or avatar with none', () => {
    const byName = Object.fromEntries(data.cards.map((c) => [c.name, c]));
    expect(byName['Test Barrage']).toMatchObject({ cost: 'X', power: null });
    expect(byName['Test Twin']).toMatchObject({ cost: 4, power: 'X' });
    expect(byName['Test Tower']).toMatchObject({ cost: null, power: null });
    expect(byName['Test Avatar']).toMatchObject({ cost: 2, power: 1 });
  });

  it('leaves out tokens and promo printings, and reads colourless and avatars', () => {
    expect(ids.some((id) => id.startsWith('C000003') || id.startsWith('C000004') || id.endsWith('999'))).toBe(false);
    expect(data.cards.find((c) => c.name === 'Test Tower')).toMatchObject({ elements: [], subtypes: [] });
    expect(data.cards.find((c) => c.name === 'Test Avatar')).toMatchObject({ elements: ['Air', 'Water'], rarity: null, image: null });
  });

  it('keeps only the Beta entry of a card Beta reprinted, and Alpha-only cards as Alpha', () => {
    const alphaBeta: RegistryExport = {
      sets: [
        { set_code: '001', set_name: 'Alpha', released_at: '2023-06-22', kind: 'release' },
        { set_code: '002', set_name: 'Beta', released_at: '2023-10-06', kind: 'release' },
      ],
      cards: [record({ codex_id: 'C000010', name: 'Reprinted' }), record({ codex_id: 'C000011', name: 'Alpha Only' })],
      printings: [printing('C000010', '001'), printing('C000010', '002'), printing('C000011', '001')],
    };
    const cards = normalise(alphaBeta, 'test', '2026-01-01T00:00:00Z', null).cards;
    expect(cards.map((c) => `${c.id} ${c.set}`)).toEqual(['C000011-001 Alpha', 'C000010-002 Beta']);
  });
});

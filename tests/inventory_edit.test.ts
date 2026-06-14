import { describe, expect, it } from 'vitest';
import {
  validateInventoryPayload, MAX_STACK, MAX_BAG_SLOTS, MAX_COPPER,
} from '../server/inventory_edit';

// worn_sword = mainhand weapon, recruit_tunic = chest armor (see content/items).
const base = { copper: 0, inventory: [], equipment: {} };

describe('validateInventoryPayload', () => {
  it('accepts a well-formed payload and normalizes it', () => {
    const r = validateInventoryPayload({
      copper: 500,
      inventory: [{ itemId: 'worn_sword', count: 1 }, { itemId: 'recruit_tunic', count: 3 }],
      equipment: { mainhand: 'worn_sword', chest: 'recruit_tunic' },
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.copper).toBe(500);
      expect(r.value.inventory).toEqual([
        { itemId: 'worn_sword', count: 1 },
        { itemId: 'recruit_tunic', count: 3 },
      ]);
      expect(r.value.equipment).toEqual({ mainhand: 'worn_sword', chest: 'recruit_tunic' });
    }
  });

  it('rejects a non-object body', () => {
    expect(validateInventoryPayload(null).ok).toBe(false);
    expect(validateInventoryPayload([]).ok).toBe(false);
    expect(validateInventoryPayload('x').ok).toBe(false);
  });

  it('rejects bad copper values', () => {
    expect(validateInventoryPayload({ ...base, copper: -1 }).ok).toBe(false);
    expect(validateInventoryPayload({ ...base, copper: 1.5 }).ok).toBe(false);
    expect(validateInventoryPayload({ ...base, copper: MAX_COPPER + 1 }).ok).toBe(false);
    expect(validateInventoryPayload({ ...base, copper: '5' }).ok).toBe(false);
  });

  it('rejects unknown items and out-of-range counts', () => {
    expect(validateInventoryPayload({ ...base, inventory: [{ itemId: 'nope', count: 1 }] }).ok).toBe(false);
    expect(validateInventoryPayload({ ...base, inventory: [{ itemId: 'worn_sword', count: 0 }] }).ok).toBe(false);
    expect(validateInventoryPayload({ ...base, inventory: [{ itemId: 'worn_sword', count: MAX_STACK + 1 }] }).ok).toBe(false);
    expect(validateInventoryPayload({ ...base, inventory: [{ itemId: 'worn_sword', count: 2.5 }] }).ok).toBe(false);
  });

  it('rejects more than the bag-slot cap', () => {
    const inventory = Array.from({ length: MAX_BAG_SLOTS + 1 }, () => ({ itemId: 'worn_sword', count: 1 }));
    expect(validateInventoryPayload({ ...base, inventory }).ok).toBe(false);
  });

  it('treats empty/null equipment slot values as cleared', () => {
    const r = validateInventoryPayload({ ...base, equipment: { mainhand: '', chest: null } });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.equipment).toEqual({});
  });

  it('rejects an unknown equipment slot', () => {
    expect(validateInventoryPayload({ ...base, equipment: { head: 'worn_sword' } }).ok).toBe(false);
  });

  it('rejects an item placed in a slot it does not fit', () => {
    // recruit_tunic is chest armor — it must not be accepted into mainhand
    expect(validateInventoryPayload({ ...base, equipment: { mainhand: 'recruit_tunic' } }).ok).toBe(false);
  });
});

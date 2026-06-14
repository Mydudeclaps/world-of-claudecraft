import { ITEMS } from '../src/sim/data';
import type { EquipSlot, InvSlot } from '../src/sim/types';
import type { PlayerEquipment } from '../src/sim/entity';

// Validation for the admin inventory editor — a write path on the admin API.
// Both the live (in-sim) and offline (DB JSONB) edit routes run an edit through
// validateInventoryPayload first, so an admin can never inject an unknown item,
// an absurd stack, or an item into a slot it doesn't fit.

export const MAX_STACK = 999;
export const MAX_BAG_SLOTS = 50;
export const MAX_COPPER = 1_000_000_000;
export const EQUIP_SLOTS: EquipSlot[] = ['mainhand', 'chest', 'legs', 'feet'];

export interface InventoryEdit {
  copper: number;
  inventory: InvSlot[];
  equipment: PlayerEquipment;
}

export type ValidationResult =
  | { ok: true; value: InventoryEdit }
  | { ok: false; error: string };

export function validateInventoryPayload(raw: unknown): ValidationResult {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { ok: false, error: 'body must be a JSON object' };
  }
  const body = raw as Record<string, unknown>;

  const copper = body.copper;
  if (typeof copper !== 'number' || !Number.isInteger(copper) || copper < 0 || copper > MAX_COPPER) {
    return { ok: false, error: `copper must be an integer between 0 and ${MAX_COPPER}` };
  }

  if (!Array.isArray(body.inventory)) {
    return { ok: false, error: 'inventory must be an array' };
  }
  if (body.inventory.length > MAX_BAG_SLOTS) {
    return { ok: false, error: `inventory cannot exceed ${MAX_BAG_SLOTS} slots` };
  }
  const inventory: InvSlot[] = [];
  for (let i = 0; i < body.inventory.length; i++) {
    const slot = body.inventory[i];
    if (typeof slot !== 'object' || slot === null) {
      return { ok: false, error: `inventory slot ${i} must be an object` };
    }
    const s = slot as Record<string, unknown>;
    if (typeof s.itemId !== 'string' || !(s.itemId in ITEMS)) {
      return { ok: false, error: `inventory slot ${i}: unknown item "${String(s.itemId)}"` };
    }
    if (typeof s.count !== 'number' || !Number.isInteger(s.count) || s.count < 1 || s.count > MAX_STACK) {
      return { ok: false, error: `inventory slot ${i}: count must be an integer between 1 and ${MAX_STACK}` };
    }
    inventory.push({ itemId: s.itemId, count: s.count });
  }

  if (typeof body.equipment !== 'object' || body.equipment === null || Array.isArray(body.equipment)) {
    return { ok: false, error: 'equipment must be an object' };
  }
  const equipRaw = body.equipment as Record<string, unknown>;
  const equipment: PlayerEquipment = {};
  for (const key of Object.keys(equipRaw)) {
    if (!EQUIP_SLOTS.includes(key as EquipSlot)) {
      return { ok: false, error: `unknown equipment slot "${key}"` };
    }
    const itemId = equipRaw[key];
    // null / undefined / '' all mean "leave this slot empty"
    if (itemId === null || itemId === undefined || itemId === '') continue;
    if (typeof itemId !== 'string' || !(itemId in ITEMS)) {
      return { ok: false, error: `equipment ${key}: unknown item "${String(itemId)}"` };
    }
    if (ITEMS[itemId].slot !== key) {
      return { ok: false, error: `equipment ${key}: "${itemId}" cannot be equipped in that slot` };
    }
    equipment[key as EquipSlot] = itemId;
  }

  return { ok: true, value: { copper, inventory, equipment } };
}

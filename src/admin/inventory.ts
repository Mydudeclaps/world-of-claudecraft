import { apiGet, apiPost, ApiError } from './api';
import { escapeHtml } from './format';
import type { CharacterInventory, ItemCatalogEntry } from './types';

// Modal inventory editor. Loads the item catalog once, fetches a character's
// current bags/equipment/copper (live if they're online, else from the DB),
// lets an admin edit them, and POSTs the result back. The server re-validates
// everything — the dropdowns are a convenience, not the security boundary.

const EQUIP_SLOTS: { key: string; label: string }[] = [
  { key: 'mainhand', label: 'Main hand' },
  { key: 'chest', label: 'Chest' },
  { key: 'legs', label: 'Legs' },
  { key: 'feet', label: 'Feet' },
];

const MAX_STACK = 999;
const MAX_BAG_SLOTS = 50;
const MAX_COPPER = 1_000_000_000;

let catalog: ItemCatalogEntry[] | null = null;

interface EditState {
  characterId: number;
  characterName: string;
  online: boolean;
  copper: number;
  inventory: { itemId: string; count: number }[];
  equipment: Record<string, string>;
}

let state: EditState | null = null;
let onSaved: (() => void) | null = null;

async function loadCatalog(): Promise<ItemCatalogEntry[]> {
  if (catalog) return catalog;
  const data = await apiGet<{ items: ItemCatalogEntry[] }>('/admin/api/items');
  catalog = data.items;
  return catalog;
}

function normalizeEquipment(eq: Record<string, string | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const { key } of EQUIP_SLOTS) {
    const v = eq[key];
    if (typeof v === 'string' && v) out[key] = v;
  }
  return out;
}

export async function openInventoryEditor(
  characterId: number,
  characterName: string,
  savedCallback: () => void,
): Promise<void> {
  closeEditor();
  onSaved = savedCallback;
  try {
    await loadCatalog();
    const inv = await apiGet<CharacterInventory>(`/admin/api/characters/${characterId}/inventory`);
    state = {
      characterId,
      characterName,
      online: inv.online,
      copper: inv.copper,
      inventory: inv.inventory.map((i) => ({ ...i })),
      equipment: normalizeEquipment(inv.equipment),
    };
  } catch (err) {
    window.alert(err instanceof ApiError ? err.message : 'failed to load inventory');
    return;
  }
  mountModal();
}

function itemOptions(selected: string, filterSlot?: string): string {
  const items = filterSlot ? (catalog ?? []).filter((i) => i.slot === filterSlot) : (catalog ?? []);
  return items
    .map((i) => `<option value="${escapeHtml(i.id)}"${i.id === selected ? ' selected' : ''}>${escapeHtml(i.name)}</option>`)
    .join('');
}

function renderEditor(s: EditState): string {
  const equipRows = EQUIP_SLOTS.map(({ key, label }) => `
    <div class="inv-row">
      <label class="inv-slot-label">${label}</label>
      <select data-equip="${key}">
        <option value=""${!s.equipment[key] ? ' selected' : ''}>— empty —</option>
        ${itemOptions(s.equipment[key] ?? '', key)}
      </select>
    </div>`).join('');

  const bagRows = s.inventory.length === 0
    ? '<div class="empty">no items — use “add item” below</div>'
    : s.inventory.map((slot, i) => `
      <div class="inv-row">
        <select data-bag-item="${i}">${itemOptions(slot.itemId)}</select>
        <input type="number" data-bag-count="${i}" min="1" max="${MAX_STACK}" value="${slot.count}" />
        <button class="inv-del" data-bag-del="${i}" title="remove">✕</button>
      </div>`).join('');

  return `
    <div class="inv-panel panel">
      <div class="panel-title">
        Edit inventory — ${escapeHtml(s.characterName)}
        <span class="hint">${s.online ? 'online — applies live' : 'offline — saved to character'}</span>
      </div>
      <div class="inv-section">
        <h4>Copper</h4>
        <input type="number" id="inv-copper" min="0" max="${MAX_COPPER}" value="${s.copper}" />
      </div>
      <div class="inv-section">
        <h4>Equipped</h4>
        ${equipRows}
      </div>
      <div class="inv-section">
        <h4>Bags <span class="hint">${s.inventory.length}/${MAX_BAG_SLOTS} slots</span></h4>
        <div id="inv-bags">${bagRows}</div>
        <button class="inv-add" id="inv-add"${s.inventory.length >= MAX_BAG_SLOTS ? ' disabled' : ''}>+ add item</button>
      </div>
      <div id="inv-error" class="inv-error"></div>
      <div class="inv-actions">
        <button id="inv-cancel">Cancel</button>
        <button id="inv-save" class="primary">Save changes</button>
      </div>
    </div>`;
}

// Pull the current DOM field values into state before any re-render or save, so
// edits to copper / dropdowns / counts aren't lost when rows are added/removed.
function syncFromDom(root: HTMLElement, s: EditState): void {
  const copper = Number((root.querySelector('#inv-copper') as HTMLInputElement | null)?.value);
  if (Number.isFinite(copper)) s.copper = Math.max(0, Math.min(MAX_COPPER, Math.floor(copper)));

  for (const { key } of EQUIP_SLOTS) {
    const sel = root.querySelector(`[data-equip="${key}"]`) as HTMLSelectElement | null;
    if (!sel) continue;
    if (sel.value) s.equipment[key] = sel.value;
    else delete s.equipment[key];
  }

  s.inventory = s.inventory.map((slot, i) => {
    const itemSel = root.querySelector(`[data-bag-item="${i}"]`) as HTMLSelectElement | null;
    const countInp = root.querySelector(`[data-bag-count="${i}"]`) as HTMLInputElement | null;
    const itemId = itemSel?.value || slot.itemId;
    const count = countInp
      ? Math.max(1, Math.min(MAX_STACK, Math.floor(Number(countInp.value) || 1)))
      : slot.count;
    return { itemId, count };
  });
}

function mountModal(): void {
  const modal = document.createElement('div');
  modal.id = 'inv-modal';
  modal.className = 'inv-modal';
  modal.innerHTML = renderEditor(state!);
  modal.addEventListener('click', onModalClick);
  document.body.appendChild(modal);
}

function rerender(): void {
  const modal = document.getElementById('inv-modal');
  if (modal && state) modal.innerHTML = renderEditor(state);
}

function closeEditor(): void {
  document.getElementById('inv-modal')?.remove();
  state = null;
}

function onModalClick(e: MouseEvent): void {
  const modal = document.getElementById('inv-modal') as HTMLElement | null;
  if (!modal || !state) return;
  const target = e.target as HTMLElement;

  if (target.id === 'inv-modal') return closeEditor(); // click on the backdrop
  if (target.closest('#inv-cancel')) return closeEditor();

  if (target.closest('#inv-add')) {
    syncFromDom(modal, state);
    if (state.inventory.length >= MAX_BAG_SLOTS) return;
    state.inventory.push({ itemId: catalog?.[0]?.id ?? '', count: 1 });
    return rerender();
  }

  const del = target.closest('[data-bag-del]') as HTMLElement | null;
  if (del) {
    syncFromDom(modal, state);
    state.inventory.splice(Number(del.dataset.bagDel), 1);
    return rerender();
  }

  if (target.closest('#inv-save')) {
    syncFromDom(modal, state);
    void save();
  }
}

async function save(): Promise<void> {
  if (!state) return;
  const errEl = document.getElementById('inv-error');
  if (errEl) errEl.textContent = '';
  try {
    await apiPost(`/admin/api/characters/${state.characterId}/inventory`, {
      copper: state.copper,
      inventory: state.inventory,
      equipment: state.equipment,
    });
    closeEditor();
    onSaved?.();
  } catch (err) {
    if (errEl) errEl.textContent = err instanceof ApiError ? err.message : 'save failed';
  }
}

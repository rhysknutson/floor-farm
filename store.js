import {
  CROPS,
  CROP_MAP,
  DEFAULT_DAIRY_MONTHLY_PER_COW,
  getLocalDateStr,
  getMonthKey,
  listElapsedMonths,
} from './market.js';
import { calculateResalePrice } from './equipment.js';
import { getAuctionLotsForSlot, resolveAuctionLotState, mergeAuctionBidLists } from './auctions.js';
import { normalizeRoomCode } from './auction-sync.js';

export const DEFAULT_BUSHELS = 1100;
export const DEFAULT_BIN_CAPACITY = 5500;
export const LAND_PRICE_PER_ACRE = 24000;
export const MIN_BINS = 1;
export const MAX_BINS = 30;
export const STORAGE_KEY = 'floor-farm-tracker.v1';

function round2(val) {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

function cloneState(state) {
  return JSON.parse(JSON.stringify(state));
}

function makeId(prefix = 'id') {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function createBins(count, capacityBu = DEFAULT_BIN_CAPACITY) {
  const bins = [];
  for (let i = 1; i <= count; i++) {
    bins.push({
      id: `bin-${i}`,
      name: `Bin ${i}`,
      capacityBu,
      cropId: null,
      bushels: 0,
      loads: 0,
    });
  }
  return bins;
}

function normalizeDairy(rawDairy) {
  const src = rawDairy && typeof rawDairy === 'object' ? rawDairy : {};
  const rateRaw = Number(src.monthlyRatePerCow);
  const monthlyRatePerCow = Number.isFinite(rateRaw) && rateRaw > 0
    ? round2(rateRaw)
    : DEFAULT_DAIRY_MONTHLY_PER_COW;
  const lastPaid = typeof src.lastPaidMonth === 'string' && /^\d{4}-\d{2}$/.test(src.lastPaidMonth)
    ? src.lastPaidMonth
    : null;
  return {
    enabled: Boolean(src.enabled),
    cows: Math.max(0, Math.round(Number(src.cows) || 0)),
    monthlyRatePerCow,
    lastPaidMonth: lastPaid,
  };
}

function createFarm(id, name, startingCash = 0, binCount = 4) {
  const clampedBins = Math.min(MAX_BINS, Math.max(MIN_BINS, Math.round(binCount || 4)));
  return {
    id,
    name: String(name || 'Farm').trim() || 'Farm',
    cash: round2(Number.isFinite(Number(startingCash)) ? Number(startingCash) : 0),
    acres: 0,
    defaultBushels: DEFAULT_BUSHELS,
    bins: createBins(clampedBins, DEFAULT_BIN_CAPACITY),
    equipment: [],
    dairy: normalizeDairy(null),
    ledger: [],
  };
}

function normalizeAuctions(rawAuctions) {
  const src = rawAuctions && typeof rawAuctions === 'object' ? rawAuctions : {};
  const roomCode = normalizeRoomCode(src.roomCode);
  const bids = {};
  if (src.bids && typeof src.bids === 'object' && !Array.isArray(src.bids)) {
    for (const [lotId, list] of Object.entries(src.bids)) {
      if (Array.isArray(list)) {
        bids[lotId] = list
          .filter((b) => b && typeof b === 'object' && Number(b.amount) > 0 && Number(b.atMs) > 0)
          .map((b) => ({
            clientId: String(b.clientId || 'local'),
            farmId: String(b.farmId || 'farm-1'),
            farmName: String(b.farmName || 'My Farm'),
            amount: round2(Number(b.amount)),
            atMs: Math.round(Number(b.atMs)),
          }));
      }
    }
  }
  const settled = {};
  if (src.settled && typeof src.settled === 'object' && !Array.isArray(src.settled)) {
    for (const [lotId, rec] of Object.entries(src.settled)) {
      if (rec && typeof rec === 'object') {
        settled[lotId] = { ...rec };
      }
    }
  }
  return { roomCode, bids, settled };
}

export function createDefaultState() {
  return {
    version: 1,
    activeFarmId: 'farm-1',
    passcodeHash: null,
    auctions: normalizeAuctions(null),
    farms: [
      createFarm('farm-1', 'My Farm', 0, 4),
      createFarm('farm-2', "Brother's Farm", 0, 4),
    ],
  };
}

export function normalizeState(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.farms) || raw.farms.length === 0) {
    return createDefaultState();
  }
  const farms = raw.farms.map((f, idx) => {
    const bins = Array.isArray(f.bins) && f.bins.length > 0
      ? f.bins.map((b, bIdx) => ({
          id: String(b.id || `bin-${bIdx + 1}`),
          name: String(b.name || `Bin ${bIdx + 1}`).trim() || `Bin ${bIdx + 1}`,
          capacityBu: Math.max(100, Number(b.capacityBu) || DEFAULT_BIN_CAPACITY),
          cropId: b.cropId && CROP_MAP[b.cropId] ? b.cropId : null,
          bushels: Math.max(0, round2(Number(b.bushels) || 0)),
          loads: Math.max(0, Math.round(Number(b.loads) || 0)),
        }))
      : createBins(4, DEFAULT_BIN_CAPACITY);

    const farm = {
      id: String(f.id || `farm-${idx + 1}`),
      name: String(f.name || `Farm ${idx + 1}`).trim() || `Farm ${idx + 1}`,
      cash: round2(Number(f.cash) || 0),
      acres: Math.max(0, round2(Number(f.acres) || 0)),
      defaultBushels: Math.max(1, Math.round(Number(f.defaultBushels) || DEFAULT_BUSHELS)),
      bins,
      equipment: Array.isArray(f.equipment) ? f.equipment : [],
      dairy: normalizeDairy(f.dairy),
      ledger: Array.isArray(f.ledger) ? f.ledger : [],
    };
    rebalanceOverflowBins(farm);
    return farm;
  });

  const hasActive = farms.some((f) => f.id === raw.activeFarmId);
  return {
    version: 1,
    activeFarmId: hasActive ? raw.activeFarmId : farms[0].id,
    passcodeHash: typeof raw.passcodeHash === 'string' && raw.passcodeHash.length > 0
      ? raw.passcodeHash
      : null,
    auctions: normalizeAuctions(raw.auctions),
    farms,
  };
}

function binFreeBu(bin) {
  return Math.max(0, round2((Number(bin.capacityBu) || DEFAULT_BIN_CAPACITY) - (Number(bin.bushels) || 0)));
}

function isBinCompatible(bin, cropId) {
  return bin.bushels <= 0 || !bin.cropId || bin.cropId === cropId;
}

/**
 * Returns ordered bin indices starting from `startIdx` (wrapping around) that have free
 * capacity and are either empty or currently hold `cropId`.
 */
export function findCompatibleTargetBins(bins, startIdx, cropId) {
  const n = Array.isArray(bins) ? bins.length : 0;
  if (!n) return [];
  const safeStart = Math.max(0, Math.min(n - 1, startIdx | 0));
  const out = [];
  for (let offset = 0; offset < n; offset++) {
    const idx = (safeStart + offset) % n;
    const bin = bins[idx];
    if (!bin) continue;
    if (binFreeBu(bin) > 0.001 && isBinCompatible(bin, cropId)) {
      out.push(idx);
    }
  }
  return out;
}

/**
 * Returns the best open bin id for `cropId`:
 *   1. `preferredBinId` if compatible and not full
 *   2. next partially-filled bin holding the same crop with free space
 *   3. next empty bin with free space
 *   4. falls back to `preferredBinId` or first bin
 */
export function findNextAvailableBinId(farm, cropId, preferredBinId = null) {
  const bins = (farm && farm.bins) || [];
  if (!bins.length) return null;
  const prefIdx = preferredBinId ? bins.findIndex((b) => b.id === preferredBinId) : -1;
  if (prefIdx >= 0 && binFreeBu(bins[prefIdx]) > 0.001 && isBinCompatible(bins[prefIdx], cropId)) {
    return bins[prefIdx].id;
  }
  const start = prefIdx >= 0 ? (prefIdx + 1) % bins.length : 0;
  for (let offset = 0; offset < bins.length; offset++) {
    const b = bins[(start + offset) % bins.length];
    if (b.bushels > 0 && b.cropId === cropId && binFreeBu(b) > 0.001) return b.id;
  }
  for (let offset = 0; offset < bins.length; offset++) {
    const b = bins[(start + offset) % bins.length];
    if ((b.bushels <= 0 || !b.cropId) && binFreeBu(b) > 0.001) return b.id;
  }
  return prefIdx >= 0 ? bins[prefIdx].id : bins[0].id;
}

/**
 * Moves excess bushels out of any overfilled bin into the next compatible bin(s) in order
 * (wrapping around), keeping total bushels 100% intact even if every bin is completely full.
 */
export function rebalanceOverflowBins(farm) {
  const moved = [];
  const bins = (farm && farm.bins) || [];
  for (let i = 0; i < bins.length; i++) {
    const bin = bins[i];
    const cap = Math.max(100, Number(bin.capacityBu) || DEFAULT_BIN_CAPACITY);
    bin.capacityBu = cap;
    if (!(bin.bushels > cap + 0.001)) continue;

    let excess = round2(bin.bushels - cap);
    const cropId = bin.cropId;
    const targets = [];
    for (let offset = 1; offset < bins.length; offset++) {
      const idx = (i + offset) % bins.length;
      const target = bins[idx];
      if (binFreeBu(target) > 0.001 && isBinCompatible(target, cropId)) {
        targets.push(target);
      }
    }

    for (const target of targets) {
      if (excess <= 0.001) break;
      const free = binFreeBu(target);
      const put = round2(Math.min(excess, free));
      if (put <= 0.001) continue;
      target.bushels = round2(target.bushels + put);
      if (cropId) target.cropId = cropId;
      target.loads = Math.max(1, Math.round(target.bushels / DEFAULT_BUSHELS));
      excess = round2(excess - put);
      moved.push({
        farmId: farm.id,
        farmName: farm.name,
        fromBinName: bin.name,
        toBinName: target.name,
        bushels: put,
        cropId,
      });
    }

    // Never drop grain even if every bin on the farm is 100% full
    bin.bushels = round2(cap + Math.max(0, excess));
    bin.loads = bin.bushels > 0 ? Math.max(1, Math.round(bin.bushels / DEFAULT_BUSHELS)) : 0;
  }
  return moved;
}

/**
 * Inspects a raw/loaded state for any overfilled bins, migrates overflow into the next
 * compatible bin(s) before returning the normalized state, and reports every move.
 */
export function rebalanceStateOverflow(rawState) {
  if (!rawState || typeof rawState !== 'object' || !Array.isArray(rawState.farms) || rawState.farms.length === 0) {
    return { state: createDefaultState(), moved: [] };
  }
  const working = cloneState(rawState);
  const moved = [];
  for (let i = 0; i < working.farms.length; i++) {
    const f = working.farms[i];
    if (!f || !Array.isArray(f.bins)) continue;
    f.bins = f.bins.map((b, bIdx) => ({
      id: String(b.id || `bin-${bIdx + 1}`),
      name: String(b.name || `Bin ${bIdx + 1}`).trim() || `Bin ${bIdx + 1}`,
      capacityBu: Math.max(100, Number(b.capacityBu) || DEFAULT_BIN_CAPACITY),
      cropId: b.cropId && CROP_MAP[b.cropId] ? b.cropId : null,
      bushels: Math.max(0, round2(Number(b.bushels) || 0)),
      loads: Math.max(0, Math.round(Number(b.loads) || 0)),
    }));
    moved.push(...rebalanceOverflowBins(f));
  }
  return { state: normalizeState(working), moved };
}

export function getActiveFarm(state) {
  if (!state || !Array.isArray(state.farms) || state.farms.length === 0) return null;
  return state.farms.find((f) => f.id === state.activeFarmId) || state.farms[0];
}

function findFarm(next, farmId) {
  return next.farms.find((f) => f.id === farmId) || null;
}

export function selectFarm(state, farmId) {
  const next = cloneState(state);
  if (!findFarm(next, farmId)) {
    return { ok: false, state, error: 'Farm not found.' };
  }
  next.activeFarmId = farmId;
  return { ok: true, state: next };
}

export function addFarm(state, name, startingCash = 0, binCount = 4) {
  const cleanName = String(name || '').trim();
  if (!cleanName) {
    return { ok: false, state, error: 'Please enter a farm name.' };
  }
  const cashNum = Number(startingCash);
  if (!Number.isFinite(cashNum)) {
    return { ok: false, state, error: 'Starting cash must be a valid number.' };
  }
  const next = cloneState(state);
  const newFarm = createFarm(makeId('farm'), cleanName, cashNum, binCount);
  if (cashNum !== 0) {
    newFarm.ledger.unshift({
      id: makeId('entry'),
      type: 'cash_set',
      dateStr: getLocalDateStr(),
      createdAt: new Date().toISOString(),
      amount: round2(cashNum),
      prevCash: 0,
      newCash: round2(cashNum),
      category: 'Starting Cash',
      note: 'Initial farm cash',
    });
  }
  next.farms.push(newFarm);
  next.activeFarmId = newFarm.id;
  return { ok: true, state: next, farm: newFarm };
}

export function renameFarm(state, farmId, newName) {
  const cleanName = String(newName || '').trim();
  if (!cleanName) {
    return { ok: false, state, error: 'Farm name cannot be empty.' };
  }
  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };
  farm.name = cleanName;
  return { ok: true, state: next };
}

export function deleteFarm(state, farmId) {
  const next = cloneState(state);
  if (next.farms.length <= 1) {
    return { ok: false, state, error: 'You must keep at least one farm.' };
  }
  const idx = next.farms.findIndex((f) => f.id === farmId);
  if (idx === -1) return { ok: false, state, error: 'Farm not found.' };
  next.farms.splice(idx, 1);
  if (next.activeFarmId === farmId) {
    next.activeFarmId = next.farms[0].id;
  }
  return { ok: true, state: next };
}

export function setCashBalance(state, farmId, amount, note = 'Starting / adjusted balance') {
  const value = Number(amount);
  if (!Number.isFinite(value)) {
    return { ok: false, state, error: 'Please enter a valid cash amount.' };
  }
  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  const prevCash = round2(farm.cash);
  const newCash = round2(value);
  const delta = round2(newCash - prevCash);
  farm.cash = newCash;

  const entry = {
    id: makeId('entry'),
    type: 'cash_set',
    dateStr: getLocalDateStr(),
    createdAt: new Date().toISOString(),
    amount: delta,
    prevCash,
    newCash,
    category: 'Set Balance',
    note: String(note || 'Starting / adjusted balance').trim(),
  };
  farm.ledger.unshift(entry);
  return { ok: true, state: next, entry };
}

export function adjustCash(state, farmId, amount, kind, category = 'Equipment', note = '') {
  const absAmt = Math.abs(Number(amount));
  if (!Number.isFinite(absAmt) || absAmt <= 0) {
    return { ok: false, state, error: 'Enter an amount greater than $0.' };
  }
  if (kind !== 'add' && kind !== 'spend') {
    return { ok: false, state, error: 'Invalid transaction type.' };
  }
  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  const signed = kind === 'add' ? round2(absAmt) : round2(-absAmt);
  farm.cash = round2(farm.cash + signed);

  const entry = {
    id: makeId('entry'),
    type: kind === 'add' ? 'equip_add' : 'equip_spend',
    dateStr: getLocalDateStr(),
    createdAt: new Date().toISOString(),
    amount: signed,
    category: String(category || (kind === 'add' ? 'Sell Equipment' : 'Buy Equipment')).trim(),
    note: String(note || '').trim(),
  };
  farm.ledger.unshift(entry);
  return { ok: true, state: next, entry };
}

export function buyLand(
  state,
  farmId,
  { acres, pricePerAcre = LAND_PRICE_PER_ACRE, dateStr, note = '' }
) {
  const cleanAcres = round2(Number(acres));
  const cleanPrice = round2(Number(pricePerAcre));
  if (!Number.isFinite(cleanAcres) || cleanAcres <= 0) {
    return { ok: false, state, error: 'Enter an acre amount greater than 0.' };
  }
  if (!Number.isFinite(cleanPrice) || cleanPrice <= 0) {
    return { ok: false, state, error: 'Price per acre must be greater than $0.' };
  }

  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  const totalCost = round2(cleanAcres * cleanPrice);
  farm.cash = round2(farm.cash - totalCost);
  farm.acres = round2((Number(farm.acres) || 0) + cleanAcres);

  const entry = {
    id: makeId('entry'),
    type: 'land_buy',
    dateStr: dateStr || getLocalDateStr(),
    createdAt: new Date().toISOString(),
    acres: cleanAcres,
    pricePerAcre: cleanPrice,
    amount: round2(-totalCost),
    category: 'Buy Land',
    note: String(note || '').trim(),
  };
  farm.ledger.unshift(entry);
  return { ok: true, state: next, entry };
}

export function getOwnedResalePrice(eq) {
  if (!eq) return 0;
  const purchase = Math.abs(Number(eq.purchasePrice) || 0);
  const stored = Number(eq.resalePrice);
  if (Number.isFinite(stored) && stored > 0 && (purchase <= 0 || stored < purchase)) {
    return round2(stored);
  }
  return calculateResalePrice(purchase, eq.condition);
}

export function buyEquipment(
  state,
  farmId,
  {
    listingId = null,
    modelId = null,
    title,
    brand = '',
    category = 'Buy Equipment',
    year = null,
    condition = 'Used',
    specs = '',
    price,
    dateStr,
  }
) {
  const cleanTitle = String(title || '').trim();
  const absPrice = round2(Math.abs(Number(price)));
  if (!cleanTitle) {
    return { ok: false, state, error: 'Equipment name is required.' };
  }
  if (!Number.isFinite(absPrice) || absPrice <= 0) {
    return { ok: false, state, error: 'Price must be greater than $0.' };
  }

  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };
  if (!Array.isArray(farm.equipment)) farm.equipment = [];

  const today = dateStr || getLocalDateStr();
  const item = {
    id: makeId('eq'),
    listingId: listingId || null,
    modelId: modelId || null,
    title: cleanTitle,
    brand: String(brand || '').trim(),
    category: String(category || 'Equipment').trim(),
    year: year ? Number(year) : null,
    condition: String(condition || 'Used').trim(),
    specs: String(specs || '').trim(),
    purchasePrice: absPrice,
    resalePrice: calculateResalePrice(absPrice, String(condition || 'Used').trim()),
    purchasedAt: today,
  };

  farm.cash = round2(farm.cash - absPrice);
  farm.equipment.unshift(item);

  const entry = {
    id: makeId('entry'),
    type: 'equip_spend',
    dateStr: today,
    createdAt: new Date().toISOString(),
    amount: round2(-absPrice),
    category: `Bought ${item.category}`,
    note: cleanTitle,
    equipmentId: item.id,
    listingId: item.listingId,
    modelId: item.modelId,
  };
  farm.ledger.unshift(entry);
  return { ok: true, state: next, entry, item };
}

export function sellEquipment(
  state,
  farmId,
  {
    listingId = null,
    modelId = null,
    ownedId = null,
    title,
    brand = '',
    category = 'Sell Equipment',
    year = null,
    condition = 'Used',
    specs = '',
    price,
    dateStr,
  }
) {
  const cleanTitle = String(title || '').trim();
  const absPrice = round2(Math.abs(Number(price)));
  if (!cleanTitle) {
    return { ok: false, state, error: 'Equipment name is required.' };
  }
  if (!Number.isFinite(absPrice) || absPrice <= 0) {
    return { ok: false, state, error: 'Price must be greater than $0.' };
  }

  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };
  if (!Array.isArray(farm.equipment)) farm.equipment = [];

  let removeIdx = -1;
  if (ownedId) {
    removeIdx = farm.equipment.findIndex((eq) => eq.id === ownedId);
  }
  if (removeIdx === -1 && listingId) {
    removeIdx = farm.equipment.findIndex((eq) => eq.listingId === listingId);
  }
  if (removeIdx === -1 && modelId) {
    removeIdx = farm.equipment.findIndex((eq) => eq.modelId === modelId);
  }

  let removedEquipment = null;
  if (removeIdx >= 0) {
    [removedEquipment] = farm.equipment.splice(removeIdx, 1);
  }

  const today = dateStr || getLocalDateStr();
  farm.cash = round2(farm.cash + absPrice);

  const entry = {
    id: makeId('entry'),
    type: 'equip_add',
    dateStr: today,
    createdAt: new Date().toISOString(),
    amount: absPrice,
    category: `Sold ${String(category || 'Equipment').trim()}`,
    note: cleanTitle,
    listingId: listingId || removedEquipment?.listingId || null,
    modelId: modelId || removedEquipment?.modelId || null,
    removedEquipment,
  };
  farm.ledger.unshift(entry);
  return { ok: true, state: next, entry, removedEquipment };
}

export function setBinCount(state, farmId, targetCount) {
  const parsed = Math.round(Number(targetCount));
  if (!Number.isFinite(parsed)) {
    return { ok: false, state, error: 'Enter a valid number of bins.' };
  }
  const desired = Math.min(MAX_BINS, Math.max(MIN_BINS, parsed));
  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  const current = farm.bins.length;
  if (desired > current) {
    for (let i = current + 1; i <= desired; i++) {
      let num = i;
      let candidateId = `bin-${num}`;
      while (farm.bins.some((b) => b.id === candidateId)) {
        num++;
        candidateId = `bin-${num}`;
      }
      farm.bins.push({
        id: candidateId,
        name: `Bin ${num}`,
        capacityBu: DEFAULT_BIN_CAPACITY,
        cropId: null,
        bushels: 0,
        loads: 0,
      });
    }
  } else if (desired < current) {
    const toRemove = farm.bins.slice(desired);
    const nonEmpty = toRemove.find((b) => b.bushels > 0);
    if (nonEmpty) {
      return {
        ok: false,
        state,
        error: `Cannot remove ${nonEmpty.name} because it still holds ${nonEmpty.bushels.toLocaleString()} bu. Empty or haul it out first.`,
      };
    }
    farm.bins = farm.bins.slice(0, desired);
  }

  return { ok: true, state: next };
}

export function updateBinMeta(state, farmId, binId, { name, capacityBu }) {
  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };
  const bin = farm.bins.find((b) => b.id === binId);
  if (!bin) return { ok: false, state, error: 'Bin not found.' };

  if (typeof name === 'string' && name.trim().length > 0) {
    bin.name = name.trim();
  }
  if (capacityBu !== undefined && capacityBu !== null && capacityBu !== '') {
    const cap = Number(capacityBu);
    if (!Number.isFinite(cap) || cap < 100) {
      return { ok: false, state, error: 'Bin capacity must be at least 100 bushels.' };
    }
    const roundedCap = Math.round(cap);
    if (roundedCap < bin.bushels) {
      return {
        ok: false,
        state,
        error: `${bin.name} currently holds ${bin.bushels.toLocaleString()} bu. Haul out grain before lowering its capacity below ${bin.bushels.toLocaleString()} bu.`,
      };
    }
    bin.capacityBu = roundedCap;
  }

  return { ok: true, state: next };
}

export function logElevatorLoad(state, farmId, { cropId, bushels, pricePerBu, dateStr, note = '' }) {
  if (!CROP_MAP[cropId]) return { ok: false, state, error: 'Unknown crop.' };
  const bu = round2(Number(bushels));
  const price = round2(Number(pricePerBu));
  if (!Number.isFinite(bu) || bu <= 0) {
    return { ok: false, state, error: 'Bushels must be greater than 0.' };
  }
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, state, error: 'Price per bushel must be greater than $0.' };
  }

  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  const payout = round2(bu * price);
  farm.cash = round2(farm.cash + payout);

  const entry = {
    id: makeId('entry'),
    type: 'elevator',
    dateStr: dateStr || getLocalDateStr(),
    createdAt: new Date().toISOString(),
    cropId,
    bushels: bu,
    pricePerBu: price,
    amount: payout,
    category: 'Elevator Sale',
    note: String(note || '').trim(),
  };
  farm.ledger.unshift(entry);
  return { ok: true, state: next, entry };
}

/**
 * Plans how a home-bin truckload fills the chosen bin and automatically spills over into
 * subsequent compatible bins when a bin reaches its bushel capacity.
 */
export function planHomeBinLoad(farm, { cropId, bushels, binId, allowMix = false } = {}) {
  if (!CROP_MAP[cropId]) return { ok: false, error: 'Unknown crop.' };
  const bu = round2(Number(bushels));
  if (!Number.isFinite(bu) || bu <= 0) {
    return { ok: false, error: 'Bushels must be greater than 0.' };
  }
  const bins = (farm && farm.bins) || [];
  if (!bins.length) return { ok: false, error: 'No home bins available.' };

  let startIdx = bins.findIndex((b) => b.id === binId);
  if (startIdx === -1) startIdx = 0;

  const startBin = bins[startIdx];
  const startFree = binFreeBu(startBin);

  // Only warn about crop mismatch if the chosen bin actually has space left;
  // if it is already FULL, skip cleanly to the next compatible bin!
  if (startFree > 0.001 && startBin.bushels > 0 && startBin.cropId && startBin.cropId !== cropId && !allowMix) {
    return {
      ok: false,
      conflictCrop: startBin.cropId,
      error: `${startBin.name} already holds ${CROP_MAP[startBin.cropId].name}. Confirm if you want to mix crops or pick another bin.`,
    };
  }

  const targetIndices = findCompatibleTargetBins(bins, startIdx, cropId);
  const freeTotal = round2(targetIndices.reduce((sum, idx) => sum + binFreeBu(bins[idx]), 0));

  let remaining = bu;
  const allocations = [];
  for (const idx of targetIndices) {
    if (remaining <= 0.001) break;
    const b = bins[idx];
    const free = binFreeBu(b);
    const put = round2(Math.min(remaining, free));
    if (put <= 0.001) continue;
    allocations.push({
      binId: b.id,
      binName: b.name,
      bushels: put,
      loadsAdded: 1,
      prevBinCropId: b.cropId,
      prevBinLoads: b.loads,
    });
    remaining = round2(remaining - put);
  }

  if (remaining > 0.001) {
    const cropName = CROP_MAP[cropId].name;
    return {
      ok: false,
      freeTotal,
      error: `Not enough space in your home bins for ${bu.toLocaleString()} bu of ${cropName} (only ${freeTotal.toLocaleString()} bu open). Add another bin, haul to the Grain Elevator, or reduce bushels.`,
    };
  }

  const switchedFromFull = allocations.length > 0 && allocations[0].binId !== startBin.id && startFree <= 0.001;
  return { ok: true, allocations, switchedFromFull, freeTotal };
}

export function logHomeBinLoad(
  state,
  farmId,
  { cropId, bushels, binId, dateStr, note = '', allowMix = false }
) {
  if (!CROP_MAP[cropId]) return { ok: false, state, error: 'Unknown crop.' };
  const bu = round2(Number(bushels));
  if (!Number.isFinite(bu) || bu <= 0) {
    return { ok: false, state, error: 'Bushels must be greater than 0.' };
  }

  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  const plan = planHomeBinLoad(farm, { cropId, bushels: bu, binId, allowMix });
  if (!plan.ok) {
    return {
      ok: false,
      state,
      ...(plan.conflictCrop ? { conflictCrop: plan.conflictCrop } : {}),
      ...(plan.freeTotal !== undefined ? { freeTotal: plan.freeTotal } : {}),
      error: plan.error,
    };
  }

  for (const alloc of plan.allocations) {
    const bin = farm.bins.find((b) => b.id === alloc.binId);
    if (!bin) continue;
    bin.bushels = round2(bin.bushels + alloc.bushels);
    bin.loads = Math.max(0, Math.round(bin.loads + alloc.loadsAdded));
    bin.cropId = cropId;
  }

  const first = plan.allocations[0];
  const combinedBinName = plan.allocations.map((a) => a.binName).join(' + ');
  const entry = {
    id: makeId('entry'),
    type: 'bin_in',
    dateStr: dateStr || getLocalDateStr(),
    createdAt: new Date().toISOString(),
    cropId,
    bushels: bu,
    pricePerBu: 0,
    amount: 0,
    binId: first.binId,
    binName: combinedBinName,
    prevBinCropId: first.prevBinCropId,
    prevBinLoads: first.prevBinLoads,
    allocations: plan.allocations.map((a) => ({
      binId: a.binId,
      binName: a.binName,
      bushels: a.bushels,
      loadsAdded: a.loadsAdded,
      prevBinCropId: a.prevBinCropId,
    })),
    category: 'Stored in Bin',
    note: String(note || '').trim(),
  };
  farm.ledger.unshift(entry);
  return {
    ok: true,
    state: next,
    entry,
    allocations: plan.allocations,
    switchedFromFull: plan.switchedFromFull,
  };
}

export function sellFromBin(state, farmId, { binId, bushels, pricePerBu, dateStr, note = '' }) {
  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };
  const bin = farm.bins.find((b) => b.id === binId);
  if (!bin) return { ok: false, state, error: 'Bin not found.' };
  if (bin.bushels <= 0 || !bin.cropId) {
    return { ok: false, state, error: `${bin.name} is empty.` };
  }

  const requested = round2(Number(bushels));
  const price = round2(Number(pricePerBu));
  if (!Number.isFinite(requested) || requested <= 0) {
    return { ok: false, state, error: 'Bushels must be greater than 0.' };
  }
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, state, error: 'Price per bushel must be greater than $0.' };
  }

  const sold = round2(Math.min(requested, bin.bushels));
  const payout = round2(sold * price);
  const cropId = bin.cropId;
  const prevLoads = bin.loads;
  const prevBushels = bin.bushels;

  bin.bushels = round2(Math.max(0, bin.bushels - sold));
  if (bin.bushels <= 0) {
    bin.bushels = 0;
    bin.loads = 0;
    bin.cropId = null;
  } else {
    const loadsRemoved = Math.max(1, Math.round(sold / DEFAULT_BUSHELS));
    bin.loads = Math.max(1, bin.loads - loadsRemoved);
  }
  const loadsDelta = prevLoads - bin.loads;

  farm.cash = round2(farm.cash + payout);

  const entry = {
    id: makeId('entry'),
    type: 'bin_sell',
    dateStr: dateStr || getLocalDateStr(),
    createdAt: new Date().toISOString(),
    cropId,
    bushels: sold,
    pricePerBu: price,
    amount: payout,
    binId: bin.id,
    binName: bin.name,
    prevBinCropId: cropId,
    prevBinLoads: prevLoads,
    prevBinBushels: prevBushels,
    loadsDelta,
    category: 'Bin → Elevator',
    note: String(note || '').trim(),
  };
  farm.ledger.unshift(entry);
  return { ok: true, state: next, entry };
}

export function emptyBin(state, farmId, binId) {
  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };
  const bin = farm.bins.find((b) => b.id === binId);
  if (!bin) return { ok: false, state, error: 'Bin not found.' };
  bin.bushels = 0;
  bin.loads = 0;
  bin.cropId = null;
  return { ok: true, state: next };
}

export function sellLogs(state, farmId, { count, pricePerLog, dateStr, note = '' }) {
  const qty = Math.round(Number(count));
  const price = round2(Number(pricePerLog));
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, state, error: 'Number of logs must be at least 1.' };
  }
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, state, error: 'Log price must be greater than $0.' };
  }
  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  const payout = round2(qty * price);
  farm.cash = round2(farm.cash + payout);

  const entry = {
    id: makeId('entry'),
    type: 'logs_sell',
    dateStr: dateStr || getLocalDateStr(),
    createdAt: new Date().toISOString(),
    count: qty,
    unitPrice: price,
    amount: payout,
    category: 'Timber Logs',
    note: String(note || '').trim(),
  };
  farm.ledger.unshift(entry);
  return { ok: true, state: next, entry };
}

export function sellBeefCows(state, farmId, { count, pricePerCow, dateStr, note = '' }) {
  const qty = Math.round(Number(count));
  const price = round2(Number(pricePerCow));
  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, state, error: 'Number of beef cows must be at least 1.' };
  }
  if (!Number.isFinite(price) || price <= 0) {
    return { ok: false, state, error: 'Beef cow price must be greater than $0.' };
  }
  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  const payout = round2(qty * price);
  farm.cash = round2(farm.cash + payout);

  const entry = {
    id: makeId('entry'),
    type: 'beef_sell',
    dateStr: dateStr || getLocalDateStr(),
    createdAt: new Date().toISOString(),
    count: qty,
    unitPrice: price,
    amount: payout,
    category: 'Beef Cows',
    note: String(note || '').trim(),
  };
  farm.ledger.unshift(entry);
  return { ok: true, state: next, entry };
}

export function updateDairyConfig(state, farmId, { enabled, cows, monthlyRatePerCow, currentMonth }) {
  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  farm.dairy = normalizeDairy(farm.dairy);
  if (typeof enabled === 'boolean') {
    const wasEnabled = farm.dairy.enabled;
    farm.dairy.enabled = enabled;
    if (enabled && (!wasEnabled || !farm.dairy.lastPaidMonth) && !farm.dairy.lastPaidMonth) {
      farm.dairy.lastPaidMonth = currentMonth || getMonthKey();
    }
  }
  if (cows !== undefined) {
    const parsedCows = Math.round(Number(cows));
    if (!Number.isFinite(parsedCows) || parsedCows < 0) {
      return { ok: false, state, error: 'Dairy cow count must be 0 or more.' };
    }
    farm.dairy.cows = parsedCows;
  }
  if (monthlyRatePerCow !== undefined) {
    const parsedRate = round2(Number(monthlyRatePerCow));
    if (!Number.isFinite(parsedRate) || parsedRate <= 0) {
      return { ok: false, state, error: 'Monthly milk income per cow must be greater than $0.' };
    }
    farm.dairy.monthlyRatePerCow = parsedRate;
  }

  return { ok: true, state: next, dairy: farm.dairy };
}

export function collectDairyMilk(state, farmId, { dateStr, monthKey, note = '', auto = false } = {}) {
  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  farm.dairy = normalizeDairy(farm.dairy);
  if (!farm.dairy.enabled || farm.dairy.cows <= 0) {
    return { ok: false, state, error: 'Enable dairy cows and add at least 1 cow first.' };
  }

  const targetDate = dateStr || getLocalDateStr();
  const targetMonth = monthKey || getMonthKey(targetDate);
  const cows = farm.dairy.cows;
  const rate = farm.dairy.monthlyRatePerCow;
  const payout = round2(cows * rate);
  const prevLastPaidMonth = farm.dairy.lastPaidMonth;

  farm.cash = round2(farm.cash + payout);
  farm.dairy.lastPaidMonth = targetMonth;

  const entry = {
    id: makeId('entry'),
    type: 'dairy_milk',
    dateStr: targetDate,
    createdAt: new Date().toISOString(),
    monthKey: targetMonth,
    prevLastPaidMonth,
    cows,
    monthlyRatePerCow: rate,
    auto: Boolean(auto),
    amount: payout,
    category: auto ? 'Auto Milk Cheque' : 'Monthly Milk Cheque',
    note: String(note || '').trim(),
  };
  farm.ledger.unshift(entry);
  return { ok: true, state: next, entry };
}

export function processAutoDairyPayouts(state, dateStr = getLocalDateStr()) {
  const currentMonth = getMonthKey(dateStr);
  let next = cloneState(state);
  const paid = [];

  for (let i = 0; i < next.farms.length; i++) {
    const farm = next.farms[i];
    farm.dairy = normalizeDairy(farm.dairy);
    if (!farm.dairy.enabled || farm.dairy.cows <= 0) continue;

    if (!farm.dairy.lastPaidMonth) {
      farm.dairy.lastPaidMonth = currentMonth;
      continue;
    }

    const elapsed = listElapsedMonths(farm.dairy.lastPaidMonth, currentMonth);
    for (const mKey of elapsed) {
      const res = collectDairyMilk(next, farm.id, {
        dateStr,
        monthKey: mKey,
        note: `Automatic monthly payout (${mKey})`,
        auto: true,
      });
      if (res.ok) {
        next = res.state;
        paid.push({
          farmId: farm.id,
          farmName: farm.name,
          monthKey: mKey,
          cows: res.entry.cows,
          amount: res.entry.amount,
        });
      }
    }
  }

  return { state: next, paid };
}

export function sellDairyCows(
  state,
  farmId,
  { count, cowPrice, includeQuota = true, quotaPerCow = 1, quotaPricePerKg = 35000, dateStr, note = '' }
) {
  const qty = Math.round(Number(count));
  const cPrice = round2(Number(cowPrice));
  const qPerCow = Number(quotaPerCow) > 0 ? Number(quotaPerCow) : 1;
  const qPrice = round2(Number(quotaPricePerKg) || 0);

  if (!Number.isFinite(qty) || qty <= 0) {
    return { ok: false, state, error: 'Number of dairy cows must be at least 1.' };
  }
  if (!Number.isFinite(cPrice) || cPrice <= 0) {
    return { ok: false, state, error: 'Dairy cow price must be greater than $0.' };
  }

  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  farm.dairy = normalizeDairy(farm.dairy);
  const cowsDeducted = Math.min(qty, farm.dairy.cows);
  farm.dairy.cows = Math.max(0, farm.dairy.cows - cowsDeducted);

  const cowTotal = round2(qty * cPrice);
  const quotaIncluded = Boolean(includeQuota);
  const quotaKg = quotaIncluded ? round2(qty * qPerCow) : 0;
  const quotaTotal = quotaIncluded ? round2(quotaKg * qPrice) : 0;
  const payout = round2(cowTotal + quotaTotal);

  farm.cash = round2(farm.cash + payout);

  const entry = {
    id: makeId('entry'),
    type: 'dairy_sell',
    dateStr: dateStr || getLocalDateStr(),
    createdAt: new Date().toISOString(),
    count: qty,
    cowsDeducted,
    cowPrice: cPrice,
    cowTotal,
    includeQuota: quotaIncluded,
    quotaKg,
    quotaPricePerKg: quotaIncluded ? qPrice : 0,
    quotaTotal,
    amount: payout,
    category: quotaIncluded ? 'Dairy Cows + Quota' : 'Dairy Cows Sold',
    note: String(note || '').trim(),
  };
  farm.ledger.unshift(entry);
  return { ok: true, state: next, entry };
}

export function setAuctionRoomCode(state, roomCode) {
  const next = cloneState(state);
  next.auctions = normalizeAuctions(next.auctions);
  next.auctions.roomCode = normalizeRoomCode(roomCode);
  return { ok: true, state: next, roomCode: next.auctions.roomCode };
}

export function mergeRemoteAuctionBids(state, remoteRows = [], localClientId = 'local') {
  const next = cloneState(state);
  next.auctions = normalizeAuctions(next.auctions);
  const byLot = {};
  for (const row of Array.isArray(remoteRows) ? remoteRows : []) {
    if (!row || typeof row !== 'object' || !row.lot_id) continue;
    const lotId = String(row.lot_id);
    if (!byLot[lotId]) byLot[lotId] = [];
    byLot[lotId].push({
      clientId: String(row.bidder_client_id || row.clientId || 'remote'),
      farmId: String(row.farm_id || row.farmId || 'farm-1'),
      farmName: String(row.farm_name || row.farmName || 'Other Farm'),
      amount: Math.round(Number(row.amount) || 0),
      atMs: Math.round(Number(row.at_ms || row.atMs) || 0),
    });
  }

  let changed = false;
  for (const [lotId, incoming] of Object.entries(byLot)) {
    const prev = next.auctions.bids[lotId] || [];
    const merged = mergeAuctionBidLists(prev, incoming, localClientId);
    if (merged.length !== prev.length) {
      changed = true;
    }
    next.auctions.bids[lotId] = merged;
  }

  return { state: next, changed };
}

export function placeAuctionBid(state, farmId, lot, amount, nowMs = Date.now(), clientId = 'local') {
  if (!lot || !lot.lotId) {
    return { ok: false, state, error: 'Auction lot not found.' };
  }
  const ts = Number(nowMs) || Date.now();
  if (ts >= lot.endMs) {
    return { ok: false, state, error: 'This auction has already closed.' };
  }
  const bidAmt = Math.round(Number(amount));
  if (!Number.isFinite(bidAmt) || bidAmt <= 0) {
    return { ok: false, state, error: 'Enter a valid bid amount.' };
  }

  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  const safeClientId = String(clientId || 'local');
  next.auctions = normalizeAuctions(next.auctions);
  const existing = Array.isArray(next.auctions.bids[lot.lotId]) ? next.auctions.bids[lot.lotId] : [];
  const current = resolveAuctionLotState(lot, existing, ts, safeClientId);

  if (
    current.highBidder &&
    current.highBidder.isUser &&
    (current.highBidder.clientId || safeClientId) === safeClientId &&
    current.highBidder.farmId === farm.id
  ) {
    return { ok: false, state, error: `${farm.name} is already the highest bidder on this lot.` };
  }
  if (bidAmt < current.minNextBid) {
    return {
      ok: false,
      state,
      error: `Minimum bid is $${current.minNextBid.toLocaleString()}.`,
    };
  }

  const bidRecord = {
    clientId: safeClientId,
    farmId: farm.id,
    farmName: farm.name,
    amount: bidAmt,
    atMs: ts,
  };
  next.auctions.bids[lot.lotId] = mergeAuctionBidLists(existing, [bidRecord], safeClientId);
  const resolved = resolveAuctionLotState(lot, next.auctions.bids[lot.lotId], ts, safeClientId);
  return { ok: true, state: next, resolved, bid: bidRecord };
}

export function settleExpiredAuctions(state, nowMs = Date.now(), localClientId = 'local') {
  const ts = Number(nowMs) || Date.now();
  const safeClientId = String(localClientId || 'local');
  let next = cloneState(state);
  next.auctions = normalizeAuctions(next.auctions);
  const settledNow = [];

  for (const [lotId, userBids] of Object.entries(next.auctions.bids)) {
    if (next.auctions.settled[lotId]) continue;
    // Only settle lots where THIS computer actually placed at least one bid
    const localParticipated = Array.isArray(userBids) && userBids.some(
      (b) => (b.clientId || safeClientId) === safeClientId
    );
    if (!localParticipated) continue;

    const dashIdx = lotId.indexOf('-');
    if (dashIdx <= 0) continue;
    const slotIdx = Number(lotId.slice(0, dashIdx));
    if (!Number.isFinite(slotIdx) || slotIdx < 0) continue;

    const lots = getAuctionLotsForSlot(slotIdx);
    const lot = lots.find((l) => l.lotId === lotId);
    if (!lot || ts < lot.endMs) continue;

    const finalState = resolveAuctionLotState(lot, userBids, lot.endMs, safeClientId);
    const localWon = Boolean(
      finalState.highBidder &&
      finalState.highBidder.isUser &&
      (finalState.highBidder.clientId || safeClientId) === safeClientId
    );
    if (localWon) {
      const winnerFarm = findFarm(next, finalState.highBidder.farmId) || getActiveFarm(next);
      const winnerFarmId = winnerFarm.id;
      const winDate = getLocalDateStr(new Date(lot.endMs));
      const buyRes = buyEquipment(next, winnerFarmId, {
        listingId: lot.lotId,
        modelId: lot.modelId,
        title: lot.title,
        brand: lot.brand,
        category: lot.category,
        year: lot.year,
        condition: lot.condition,
        specs: lot.specs,
        price: finalState.currentBid,
        dateStr: winDate,
      });
      if (buyRes.ok) {
        next = buyRes.state;
        const winFarm = findFarm(next, winnerFarmId);
        if (winFarm && winFarm.ledger[0] && winFarm.ledger[0].id === buyRes.entry.id) {
          winFarm.ledger[0].category = 'Won Auction';
          winFarm.ledger[0].note = `${lot.title} (12-hr auction win)`;
        }
        const record = {
          lotId,
          slotIdx,
          title: lot.title,
          brand: lot.brand,
          category: lot.category,
          outcome: 'won',
          winnerName: finalState.highBidder.name || winnerFarm.name,
          farmId: winnerFarmId,
          finalBid: finalState.currentBid,
          marketPrice: lot.marketPrice,
          settledAt: new Date(ts).toISOString(),
          entryId: buyRes.entry.id,
        };
        next.auctions.settled[lotId] = record;
        settledNow.push(record);
      }
    } else {
      const record = {
        lotId,
        slotIdx,
        title: lot.title,
        brand: lot.brand,
        category: lot.category,
        outcome: 'lost',
        winnerName: finalState.highBidder ? finalState.highBidder.name : 'No Winner',
        farmId: null,
        finalBid: finalState.currentBid,
        marketPrice: lot.marketPrice,
        settledAt: new Date(ts).toISOString(),
        entryId: null,
      };
      next.auctions.settled[lotId] = record;
      settledNow.push(record);
    }
  }

  // Keep latest 30 settled records to keep localStorage tidy
  const settledEntries = Object.entries(next.auctions.settled);
  if (settledEntries.length > 30) {
    settledEntries.sort((a, b) => String(b[1].settledAt || '').localeCompare(String(a[1].settledAt || '')));
    next.auctions.settled = Object.fromEntries(settledEntries.slice(0, 30));
  }

  return { state: next, settledNow };
}

export function deleteLedgerEntry(state, farmId, entryId) {
  const next = cloneState(state);
  const farm = findFarm(next, farmId);
  if (!farm) return { ok: false, state, error: 'Farm not found.' };

  const idx = farm.ledger.findIndex((e) => e.id === entryId);
  if (idx === -1) return { ok: false, state, error: 'Entry not found.' };
  const entry = farm.ledger[idx];

  switch (entry.type) {
    case 'elevator':
    case 'cash_set':
    case 'logs_sell':
    case 'beef_sell':
      farm.cash = round2(farm.cash - (Number(entry.amount) || 0));
      break;

    case 'dairy_milk':
      farm.cash = round2(farm.cash - (Number(entry.amount) || 0));
      farm.dairy = normalizeDairy(farm.dairy);
      if (farm.dairy.lastPaidMonth === entry.monthKey) {
        farm.dairy.lastPaidMonth = entry.prevLastPaidMonth || null;
      }
      break;

    case 'dairy_sell':
      farm.cash = round2(farm.cash - (Number(entry.amount) || 0));
      farm.dairy = normalizeDairy(farm.dairy);
      farm.dairy.cows = Math.max(0, farm.dairy.cows + (Number(entry.cowsDeducted) || 0));
      break;

    case 'equip_spend':
      farm.cash = round2(farm.cash - (Number(entry.amount) || 0));
      if (entry.equipmentId && Array.isArray(farm.equipment)) {
        const eqIdx = farm.equipment.findIndex((eq) => eq.id === entry.equipmentId);
        if (eqIdx >= 0) farm.equipment.splice(eqIdx, 1);
      }
      break;

    case 'land_buy':
      farm.cash = round2(farm.cash - (Number(entry.amount) || 0));
      farm.acres = round2(Math.max(0, (Number(farm.acres) || 0) - (Number(entry.acres) || 0)));
      break;

    case 'equip_add':
      farm.cash = round2(farm.cash - (Number(entry.amount) || 0));
      if (entry.removedEquipment) {
        if (!Array.isArray(farm.equipment)) farm.equipment = [];
        const already = farm.equipment.some((eq) => eq.id === entry.removedEquipment.id);
        if (!already) farm.equipment.unshift(entry.removedEquipment);
      }
      break;

    case 'bin_in': {
      const allocs = Array.isArray(entry.allocations) && entry.allocations.length > 0
        ? entry.allocations
        : [{
            binId: entry.binId,
            bushels: Number(entry.bushels) || 0,
            loadsAdded: 1,
            prevBinCropId: entry.prevBinCropId,
          }];

      for (const a of allocs) {
        const bin = farm.bins.find((b) => b.id === a.binId);
        if (!bin) continue;
        bin.bushels = round2(Math.max(0, bin.bushels - (Number(a.bushels) || 0)));
        if (bin.bushels <= 0) {
          bin.bushels = 0;
          bin.loads = 0;
          bin.cropId = null;
        } else {
          bin.loads = Math.max(0, (Number(bin.loads) || 0) - (Number(a.loadsAdded) || 1));
          if (a.prevBinCropId) {
            bin.cropId = a.prevBinCropId;
          }
        }
      }
      break;
    }

    case 'bin_sell': {
      farm.cash = round2(farm.cash - (Number(entry.amount) || 0));
      const bin = farm.bins.find((b) => b.id === entry.binId);
      if (bin) {
        bin.bushels = round2(bin.bushels + (Number(entry.bushels) || 0));
        const restoreLoads = Number.isFinite(entry.loadsDelta)
          ? Math.max(1, entry.loadsDelta)
          : Math.max(1, Math.round((Number(entry.bushels) || 0) / DEFAULT_BUSHELS));
        bin.loads = Math.max(0, bin.loads + restoreLoads);
        if (!bin.cropId && entry.cropId) {
          bin.cropId = entry.cropId;
        }
      }
      break;
    }

    default:
      break;
  }

  farm.ledger.splice(idx, 1);
  return { ok: true, state: next, removed: entry };
}

export function getFarmStats(farm, dailyPrices = {}) {
  const byCrop = {};
  for (const crop of CROPS) {
    byCrop[crop.id] = {
      cropId: crop.id,
      elevatorLoads: 0,
      elevatorBushels: 0,
      elevatorRevenue: 0,
      binLoadsHauled: 0,
      binBushelsHauled: 0,
      storedBushels: 0,
      storedLoads: 0,
    };
  }

  let elevatorLoads = 0;
  let elevatorBushels = 0;
  let elevatorRevenue = 0;
  let binLoadsHauled = 0;
  let binBushelsHauled = 0;

  for (const e of farm.ledger || []) {
    if (e.type === 'elevator' || e.type === 'bin_sell') {
      elevatorLoads += 1;
      elevatorBushels += Number(e.bushels) || 0;
      elevatorRevenue += Number(e.amount) || 0;
      if (e.cropId && byCrop[e.cropId]) {
        byCrop[e.cropId].elevatorLoads += 1;
        byCrop[e.cropId].elevatorBushels += Number(e.bushels) || 0;
        byCrop[e.cropId].elevatorRevenue += Number(e.amount) || 0;
      }
    } else if (e.type === 'bin_in') {
      binLoadsHauled += 1;
      binBushelsHauled += Number(e.bushels) || 0;
      if (e.cropId && byCrop[e.cropId]) {
        byCrop[e.cropId].binLoadsHauled += 1;
        byCrop[e.cropId].binBushelsHauled += Number(e.bushels) || 0;
      }
    }
  }

  let binBushelsCurrent = 0;
  let binLoadsCurrent = 0;
  let storedValue = 0;

  for (const b of farm.bins || []) {
    const bu = Number(b.bushels) || 0;
    const ld = Number(b.loads) || 0;
    binBushelsCurrent += bu;
    binLoadsCurrent += ld;
    if (bu > 0 && b.cropId && byCrop[b.cropId]) {
      byCrop[b.cropId].storedBushels += bu;
      byCrop[b.cropId].storedLoads += ld;
      const p = dailyPrices[b.cropId]?.price || 0;
      storedValue += bu * p;
    }
  }

  return {
    elevatorLoads,
    elevatorBushels: round2(elevatorBushels),
    elevatorRevenue: round2(elevatorRevenue),
    binLoadsHauled,
    binBushelsHauled: round2(binBushelsHauled),
    binBushelsCurrent: round2(binBushelsCurrent),
    binLoadsCurrent,
    totalLoads: elevatorLoads + binLoadsHauled,
    storedValue: round2(storedValue),
    byCrop,
  };
}

export async function hashPasscode(passcode) {
  const clean = String(passcode || '').trim();
  if (!clean) return null;
  const salted = `floor-farm-tracker-v1::${clean}`;

  if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
    try {
      const data = new TextEncoder().encode(salted);
      const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    } catch {
      // Fallback below for restricted file:// environments
    }
  }

  // Deterministic 64-bit FNV-1a style fallback when crypto.subtle is unavailable
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x1000193 >>> 0;
  for (let i = 0; i < salted.length; i++) {
    const ch = salted.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return `fb-${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

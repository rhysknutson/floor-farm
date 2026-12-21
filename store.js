import { CROPS, CROP_MAP, getLocalDateStr } from './market.js';

export const DEFAULT_BUSHELS = 1100;
export const DEFAULT_BIN_CAPACITY = 5500;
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

function createFarm(id, name, startingCash = 0, binCount = 4) {
  const clampedBins = Math.min(MAX_BINS, Math.max(MIN_BINS, Math.round(binCount || 4)));
  return {
    id,
    name: String(name || 'Farm').trim() || 'Farm',
    cash: round2(Number.isFinite(Number(startingCash)) ? Number(startingCash) : 0),
    defaultBushels: DEFAULT_BUSHELS,
    bins: createBins(clampedBins, DEFAULT_BIN_CAPACITY),
    equipment: [],
    ledger: [],
  };
}

export function createDefaultState() {
  return {
    version: 1,
    activeFarmId: 'farm-1',
    passcodeHash: null,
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

    return {
      id: String(f.id || `farm-${idx + 1}`),
      name: String(f.name || `Farm ${idx + 1}`).trim() || `Farm ${idx + 1}`,
      cash: round2(Number(f.cash) || 0),
      defaultBushels: Math.max(1, Math.round(Number(f.defaultBushels) || DEFAULT_BUSHELS)),
      bins,
      equipment: Array.isArray(f.equipment) ? f.equipment : [],
      ledger: Array.isArray(f.ledger) ? f.ledger : [],
    };
  });

  const hasActive = farms.some((f) => f.id === raw.activeFarmId);
  return {
    version: 1,
    activeFarmId: hasActive ? raw.activeFarmId : farms[0].id,
    passcodeHash: typeof raw.passcodeHash === 'string' && raw.passcodeHash.length > 0
      ? raw.passcodeHash
      : null,
    farms,
  };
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
    bin.capacityBu = Math.round(cap);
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
  const bin = farm.bins.find((b) => b.id === binId);
  if (!bin) return { ok: false, state, error: 'Please select a valid home bin.' };

  if (bin.bushels > 0 && bin.cropId && bin.cropId !== cropId && !allowMix) {
    return {
      ok: false,
      state,
      conflictCrop: bin.cropId,
      error: `${bin.name} already holds ${CROP_MAP[bin.cropId].name}. Confirm if you want to mix crops or pick another bin.`,
    };
  }

  const prevCropId = bin.cropId;
  const prevLoads = bin.loads;
  bin.bushels = round2(bin.bushels + bu);
  bin.loads = Math.max(0, Math.round(bin.loads + 1));
  bin.cropId = cropId;

  const entry = {
    id: makeId('entry'),
    type: 'bin_in',
    dateStr: dateStr || getLocalDateStr(),
    createdAt: new Date().toISOString(),
    cropId,
    bushels: bu,
    pricePerBu: 0,
    amount: 0,
    binId: bin.id,
    binName: bin.name,
    prevBinCropId: prevCropId,
    prevBinLoads: prevLoads,
    category: 'Stored in Bin',
    note: String(note || '').trim(),
  };
  farm.ledger.unshift(entry);
  return { ok: true, state: next, entry };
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
      farm.cash = round2(farm.cash - (Number(entry.amount) || 0));
      break;

    case 'equip_spend':
      farm.cash = round2(farm.cash - (Number(entry.amount) || 0));
      if (entry.equipmentId && Array.isArray(farm.equipment)) {
        const eqIdx = farm.equipment.findIndex((eq) => eq.id === entry.equipmentId);
        if (eqIdx >= 0) farm.equipment.splice(eqIdx, 1);
      }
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
      const bin = farm.bins.find((b) => b.id === entry.binId);
      if (bin) {
        bin.bushels = round2(Math.max(0, bin.bushels - (Number(entry.bushels) || 0)));
        if (bin.bushels <= 0) {
          bin.bushels = 0;
          bin.loads = 0;
          bin.cropId = null;
        } else {
          bin.loads = Math.max(0, (Number(bin.loads) || 0) - 1);
          if (entry.prevBinCropId) {
            bin.cropId = entry.prevBinCropId;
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

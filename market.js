export const EPOCH_DATE = '2025-01-01';
export const PRICE_MULTIPLIER = 1.75;

export const CROPS = [
  {
    id: 'soybeans',
    name: 'Soybeans',
    short: 'Beans',
    realAvg: 13.0,
    basePrice: 22.75,
    color: '#84cc16',
    seed: 101,
  },
  {
    id: 'corn',
    name: 'Corn',
    short: 'Corn',
    realAvg: 5.5,
    basePrice: 9.63,
    color: '#facc15',
    seed: 202,
  },
  {
    id: 'wheat',
    name: 'Wheat',
    short: 'Wheat',
    realAvg: 7.5,
    basePrice: 13.13,
    color: '#f59e0b',
    seed: 303,
  },
  {
    id: 'canola',
    name: 'Canola',
    short: 'Canola',
    realAvg: 15.5,
    basePrice: 27.13,
    color: '#fde047',
    seed: 404,
  },
  {
    id: 'oats',
    name: 'Oats',
    short: 'Oats',
    realAvg: 4.5,
    basePrice: 7.88,
    color: '#d6b37c',
    seed: 505,
  },
  {
    id: 'flax',
    name: 'Flax',
    short: 'Flax',
    realAvg: 17.0,
    basePrice: 29.75,
    color: '#60a5fa',
    seed: 606,
  },
];

export const CROP_MAP = Object.fromEntries(CROPS.map((c) => [c.id, c]));

const MS_PER_DAY = 86400000;
const EPOCH_UTC_MS = Date.UTC(2025, 0, 1);

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function getLocalDateStr(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDateStrUTC(dateStr) {
  const parts = String(dateStr || '').split('-').map(Number);
  if (parts.length !== 3 || parts.some((p) => !Number.isFinite(p))) {
    const today = getLocalDateStr();
    return parseDateStrUTC(today);
  }
  return Date.UTC(parts[0], parts[1] - 1, parts[2]);
}

export function addDays(dateStr, deltaDays) {
  const ms = parseDateStrUTC(dateStr) + Math.round(deltaDays) * MS_PER_DAY;
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

export function dayIndexFromDateStr(dateStr) {
  const ms = parseDateStrUTC(dateStr);
  return Math.round((ms - EPOCH_UTC_MS) / MS_PER_DAY);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashSeed(dayIdx, cropSeed) {
  let h = (Math.imul(dayIdx | 0, 0x9e3779b1) ^ Math.imul(cropSeed | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function roundToQuarter(val) {
  return Math.round(val * 4) / 4;
}

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function computeCropSeries(crop, maxDayIdx) {
  const target = Math.max(0, maxDayIdx);
  const minP = roundToQuarter(crop.basePrice * 0.68);
  const maxP = roundToQuarter(crop.basePrice * 1.36);
  const nudgeStep = crop.basePrice >= 30 ? 0.5 : 0.25;

  const prices = new Array(target + 1);
  let prev = crop.basePrice;

  for (let day = 0; day <= target; day++) {
    const rng = mulberry32(hashSeed(day, crop.seed));
    // Sum of 3 uniforms centered at 0 approximates a bell curve in [-1.5, 1.5]
    const approxNormal = (rng() + rng() + rng() - 1.5) * 1.15;
    const raw =
      crop.basePrice +
      0.52 * (prev - crop.basePrice) +
      approxNormal * 0.17 * crop.basePrice;

    let price = roundToQuarter(clamp(raw, minP, maxP));

    if (day > 0 && price === prev) {
      const dir = rng() >= 0.5 ? 1 : -1;
      let nudged = roundToQuarter(prev + dir * nudgeStep);
      if (nudged > maxP || nudged < minP) {
        nudged = roundToQuarter(prev - dir * nudgeStep);
      }
      price = clamp(nudged, minP, maxP);
    }

    prices[day] = Number(price.toFixed(2));
    prev = prices[day];
  }

  return prices;
}

function getSignal(price, basePrice) {
  if (price >= basePrice * 1.12) return 'HOT';
  if (price >= basePrice * 1.04) return 'HIGH';
  if (price <= basePrice * 0.88) return 'LOW';
  return 'NORMAL';
}

export const SLOT_EPOCH_UTC_MS = Date.UTC(2025, 0, 1, 6, 0, 0, 0);
export const TWELVE_HOURS_MS = 12 * 3600 * 1000;

export function getMarketSlotBounds(slotIdx) {
  const safeSlot = Math.max(0, Math.floor(Number(slotIdx) || 0));
  const dayIdx = Math.floor(safeSlot / 2);
  const half = safeSlot % 2;
  const dateStr = addDays(EPOCH_DATE, dayIdx);
  const startMs = SLOT_EPOCH_UTC_MS + safeSlot * TWELVE_HOURS_MS;
  const endMs = startMs + TWELVE_HOURS_MS;
  return {
    slotIdx: safeSlot,
    dateStr,
    half,
    label: half === 0 ? 'AM Market' : 'PM Market',
    windowLabel: half === 0 ? '12:00 AM – 12:00 PM' : '12:00 PM – 12:00 AM',
    startMs,
    endMs,
  };
}

export function getMarketSlotInfo(now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const slotIdx = Math.max(0, Math.floor((safeNowMs - SLOT_EPOCH_UTC_MS) / TWELVE_HOURS_MS));
  return getMarketSlotBounds(slotIdx);
}

export function resolveMarketSlotIdx(slotOrDate) {
  if (typeof slotOrDate === 'number' && Number.isFinite(slotOrDate)) {
    return Math.max(1, Math.floor(slotOrDate));
  }
  if (slotOrDate instanceof Date) {
    return Math.max(1, getMarketSlotInfo(slotOrDate).slotIdx);
  }
  if (typeof slotOrDate === 'string') {
    const trimmed = slotOrDate.trim();
    const match = trimmed.match(/^(\d{4}-\d{2}-\d{2})-(AM|PM)$/i);
    if (match) {
      const half = match[2].toUpperCase() === 'PM' ? 1 : 0;
      return Math.max(1, dayIndexFromDateStr(match[1]) * 2 + half);
    }
    return Math.max(1, dayIndexFromDateStr(trimmed) * 2);
  }
  return Math.max(1, getMarketSlotInfo(new Date()).slotIdx);
}

export function msUntilNext12HourSlot(now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const safeNowMs = Number.isFinite(nowMs) ? nowMs : Date.now();
  const info = getMarketSlotInfo(safeNowMs);
  return Math.max(0, info.endMs - safeNowMs);
}

export function getDailyPrices(slotOrDate = getMarketSlotInfo().slotIdx) {
  const effectiveIdx = resolveMarketSlotIdx(slotOrDate);
  const result = {};

  for (const crop of CROPS) {
    const series = computeCropSeries(crop, effectiveIdx);
    const price = series[effectiveIdx];
    const prevPrice = series[effectiveIdx - 1];
    const delta = Number((price - prevPrice).toFixed(2));
    const pctChange = prevPrice > 0 ? Number(((delta / prevPrice) * 100).toFixed(1)) : 0;

    result[crop.id] = {
      cropId: crop.id,
      price,
      prevPrice,
      delta,
      pctChange,
      signal: getSignal(price, crop.basePrice),
      load1100Value: Number((price * 1100).toFixed(2)),
    };
  }

  return result;
}

export function getPriceHistory(slotOrDate = getMarketSlotInfo().slotIdx, periods = 14) {
  const count = Math.max(2, Math.round(periods));
  const endIdx = resolveMarketSlotIdx(slotOrDate);
  const result = {};

  for (const crop of CROPS) {
    const series = computeCropSeries(crop, endIdx);
    const points = [];
    for (let i = 0; i < count; i++) {
      const targetSlotIdx = endIdx - (count - 1 - i);
      const safeIdx = Math.max(0, targetSlotIdx);
      const dStr = addDays(EPOCH_DATE, Math.floor(safeIdx / 2));
      const half = safeIdx % 2;
      points.push({
        slotIdx: safeIdx,
        dateStr: dStr,
        half,
        price: series[safeIdx],
      });
    }
    result[crop.id] = points;
  }

  return result;
}

export function msUntilNextDay(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const nextMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 0, 0, 0, 50);
  return Math.max(0, nextMidnight.getTime() - d.getTime());
}

export const LOGS_MULTIPLIER = 2;
export const BEEF_MULTIPLIER = 2;
export const DEFAULT_DAIRY_MONTHLY_PER_COW = 1500;

export const COMMODITIES = [
  {
    id: 'logs',
    name: 'Timber Logs',
    unit: 'log',
    realAvg: 65,
    multiplier: LOGS_MULTIPLIER,
    basePrice: 130,
    step: 1,
    minRatio: 0.72,
    maxRatio: 1.32,
    vol: 0.14,
    seed: 707,
  },
  {
    id: 'beef',
    name: 'Beef Cows',
    unit: 'cow',
    realAvg: 3000,
    multiplier: BEEF_MULTIPLIER,
    basePrice: 6000,
    step: 50,
    minRatio: 0.72,
    maxRatio: 1.32,
    vol: 0.14,
    seed: 808,
  },
  {
    id: 'dairyCow',
    name: 'Dairy Cows',
    unit: 'cow',
    realAvg: 3200,
    multiplier: 1,
    basePrice: 3200,
    step: 50,
    minRatio: 0.78,
    maxRatio: 1.25,
    vol: 0.11,
    seed: 909,
  },
  {
    id: 'dairyQuota',
    name: 'Dairy Quota',
    unit: 'kg/day',
    realAvg: 35000,
    multiplier: 1,
    basePrice: 35000,
    step: 250,
    minRatio: 0.90,
    maxRatio: 1.10,
    vol: 0.05,
    seed: 1010,
  },
];

export const COMMODITY_MAP = Object.fromEntries(COMMODITIES.map((c) => [c.id, c]));

function roundToStep(val, step) {
  const s = step > 0 ? step : 1;
  return Math.round(val / s) * s;
}

function computeCommoditySeries(cfg, maxDayIdx) {
  const target = Math.max(0, maxDayIdx);
  const minP = roundToStep(cfg.basePrice * cfg.minRatio, cfg.step);
  const maxP = roundToStep(cfg.basePrice * cfg.maxRatio, cfg.step);
  const prices = new Array(target + 1);
  let prev = cfg.basePrice;

  for (let day = 0; day <= target; day++) {
    const rng = mulberry32(hashSeed(day, cfg.seed));
    const approxNormal = (rng() + rng() + rng() - 1.5) * 1.15;
    const raw =
      cfg.basePrice +
      0.55 * (prev - cfg.basePrice) +
      approxNormal * cfg.vol * cfg.basePrice;

    let price = roundToStep(clamp(raw, minP, maxP), cfg.step);

    if (day > 0 && price === prev) {
      const dir = rng() >= 0.5 ? 1 : -1;
      let nudged = roundToStep(prev + dir * cfg.step, cfg.step);
      if (nudged > maxP || nudged < minP) {
        nudged = roundToStep(prev - dir * cfg.step, cfg.step);
      }
      price = clamp(nudged, minP, maxP);
    }

    prices[day] = Number(price.toFixed(2));
    prev = prices[day];
  }

  return prices;
}

export function getDailyCommodityPrices(slotOrDate = getMarketSlotInfo().slotIdx) {
  const effectiveIdx = resolveMarketSlotIdx(slotOrDate);
  const result = {};

  for (const cfg of COMMODITIES) {
    const series = computeCommoditySeries(cfg, effectiveIdx);
    const price = series[effectiveIdx];
    const prevPrice = series[effectiveIdx - 1];
    const delta = Number((price - prevPrice).toFixed(2));
    result[cfg.id] = {
      id: cfg.id,
      name: cfg.name,
      unit: cfg.unit,
      realAvg: cfg.realAvg,
      multiplier: cfg.multiplier,
      basePrice: cfg.basePrice,
      price,
      prevPrice,
      delta,
      signal: getSignal(price, cfg.basePrice),
    };
  }

  return result;
}

export function getMonthKey(dateStr = getLocalDateStr()) {
  const clean = String(dateStr || '').trim();
  if (/^\d{4}-\d{2}/.test(clean)) return clean.slice(0, 7);
  return getLocalDateStr().slice(0, 7);
}

function parseMonthKey(monthKey) {
  const m = String(monthKey || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return null;
  return year * 12 + (month - 1);
}

function formatMonthIndex(idx) {
  const year = Math.floor(idx / 12);
  const month = (idx % 12) + 1;
  return `${year}-${pad2(month)}`;
}

export function listElapsedMonths(lastPaidMonth, currentMonth) {
  const startIdx = parseMonthKey(lastPaidMonth);
  const endIdx = parseMonthKey(currentMonth);
  if (startIdx === null || endIdx === null || endIdx <= startIdx) return [];
  const total = Math.min(24, endIdx - startIdx);
  const out = [];
  for (let i = total; i >= 1; i--) {
    out.push(formatMonthIndex(endIdx - i + 1));
  }
  return out;
}

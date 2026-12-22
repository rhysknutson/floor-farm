export const EPOCH_DATE = '2025-01-01';
export const PRICE_MULTIPLIER = 2.25;

export const CROPS = [
  {
    id: 'soybeans',
    name: 'Soybeans',
    short: 'Beans',
    realAvg: 13.0,
    basePrice: 29.25,
    color: '#84cc16',
    seed: 101,
  },
  {
    id: 'corn',
    name: 'Corn',
    short: 'Corn',
    realAvg: 5.5,
    basePrice: 12.38,
    color: '#facc15',
    seed: 202,
  },
  {
    id: 'wheat',
    name: 'Wheat',
    short: 'Wheat',
    realAvg: 7.5,
    basePrice: 16.88,
    color: '#f59e0b',
    seed: 303,
  },
  {
    id: 'canola',
    name: 'Canola',
    short: 'Canola',
    realAvg: 15.5,
    basePrice: 34.88,
    color: '#fde047',
    seed: 404,
  },
  {
    id: 'oats',
    name: 'Oats',
    short: 'Oats',
    realAvg: 4.5,
    basePrice: 10.13,
    color: '#d6b37c',
    seed: 505,
  },
  {
    id: 'flax',
    name: 'Flax',
    short: 'Flax',
    realAvg: 17.0,
    basePrice: 38.25,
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

export function getDailyPrices(dateStr = getLocalDateStr()) {
  const idx = dayIndexFromDateStr(dateStr);
  const effectiveIdx = Math.max(1, idx);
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

export function getPriceHistory(dateStr = getLocalDateStr(), days = 14) {
  const count = Math.max(2, Math.round(days));
  const endIdx = Math.max(1, dayIndexFromDateStr(dateStr));
  const startIdx = Math.max(0, endIdx - (count - 1));
  const result = {};

  for (const crop of CROPS) {
    const series = computeCropSeries(crop, endIdx);
    const points = [];
    for (let i = 0; i < count; i++) {
      const targetDayIdx = endIdx - (count - 1 - i);
      const safeIdx = Math.max(0, targetDayIdx);
      const dStr = addDays(EPOCH_DATE, safeIdx);
      points.push({
        dateStr: dStr,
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

import { dayIndexFromDateStr, getLocalDateStr, mulberry32 } from './market.js';
import { EQUIPMENT_MODELS } from './equipment.js';

export const AUCTION_LOT_COUNT = 5;
export const AUCTION_WINDOW_MS = 12 * 3600 * 1000;

export const AI_FARM_NAMES = [
  'Prairie Creek Farms',
  'Red River Ag',
  'Pembina Valley Grain',
  'Assiniboine Acres',
  'Winkler Custom Harvesting',
  'Swan River Cattle Co.',
  'Portage Plains Farm',
  'Souris Valley Grain',
  'Dakota Border Farms',
  'Riding Mountain Ag',
  'Minnedosa Ag',
  'Steinbach Dairy & Grain',
];

const AUCTION_LOCATIONS = [
  'Brandon, MB',
  'Winnipeg, MB',
  'Portage la Prairie, MB',
  'Steinbach, MB',
  'Winkler, MB',
  'Morden, MB',
  'Neepawa, MB',
  'Dauphin, MB',
  'Regina, SK',
  'Saskatoon, SK',
  'Yorkton, SK',
  'Fargo, ND',
  'Grand Forks, ND',
  'Lethbridge, AB',
];

const _auctionSlotModelsCache = new Map();

function auctionHashPair(a, b) {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function auctionPad2(n) {
  return String(n).padStart(2, '0');
}

export function getBidIncrement(marketPrice) {
  const p = Number(marketPrice) || 0;
  if (p < 15000) return 250;
  if (p < 50000) return 500;
  if (p < 150000) return 1000;
  if (p < 400000) return 2500;
  return 5000;
}

function auctionRoundPrice(price, step = null) {
  const p = Math.max(0, Number(price) || 0);
  if (step && step > 0) {
    return Math.max(step, Math.round(p / step) * step);
  }
  if (p < 15000) return Math.max(250, Math.round(p / 250) * 250);
  if (p < 100000) return Math.round(p / 500) * 500;
  return Math.round(p / 1000) * 1000;
}

function auctionFormatDateFromDayIdx(dayIdx) {
  const ms = Date.UTC(2025, 0, 1) + dayIdx * 86400000;
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${auctionPad2(d.getUTCMonth() + 1)}-${auctionPad2(d.getUTCDate())}`;
}

export function getSlotBoundsFromIdx(slotIdx) {
  const safeSlot = Math.max(0, Math.floor(Number(slotIdx) || 0));
  const dayIdx = Math.floor(safeSlot / 2);
  const half = safeSlot % 2;
  const dateStr = auctionFormatDateFromDayIdx(dayIdx);
  const [y, m, day] = dateStr.split('-').map(Number);
  const startHour = half === 0 ? 0 : 12;
  const startMs = new Date(y, m - 1, day, startHour, 0, 0, 0).getTime();
  const endMs = new Date(y, m - 1, day, startHour + 12, 0, 0, 0).getTime();
  const label = half === 0 ? '12:00 AM – 12:00 PM' : '12:00 PM – 12:00 AM';
  return { slotIdx: safeSlot, dateStr, half, startMs, endMs, label };
}

export function getAuctionSlotInfo(now = new Date()) {
  const d = now instanceof Date ? now : new Date(now);
  const dateStr = getLocalDateStr(d);
  const dayIdx = dayIndexFromDateStr(dateStr);
  const half = d.getHours() >= 12 ? 1 : 0;
  const slotIdx = Math.max(0, dayIdx * 2 + half);
  return getSlotBoundsFromIdx(slotIdx);
}

export function msUntilAuctionSlotEnd(now = new Date()) {
  const nowMs = now instanceof Date ? now.getTime() : Number(now);
  const info = getAuctionSlotInfo(new Date(nowMs));
  return Math.max(0, info.endMs - nowMs);
}

function pickAuctionModelIndices(slotIdx, totalModels, count, excludeSet = new Set()) {
  const rng = mulberry32(auctionHashPair(slotIdx, 0x4a7c10));
  const pool = [];
  for (let i = 0; i < totalModels; i++) {
    if (!excludeSet.has(i)) pool.push(i);
  }
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, Math.min(count, pool.length));
}

function getSlotModelIndices(slotIdx) {
  const target = Math.max(0, Math.floor(Number(slotIdx) || 0));
  if (_auctionSlotModelsCache.has(target)) return _auctionSlotModelsCache.get(target);

  const count = EQUIPMENT_MODELS.length;
  let startSlot = 0;
  let prevSet = new Set();

  for (let s = target - 1; s >= 0; s--) {
    if (_auctionSlotModelsCache.has(s)) {
      startSlot = s + 1;
      prevSet = new Set(_auctionSlotModelsCache.get(s));
      break;
    }
  }

  for (let s = startSlot; s <= target; s++) {
    const picked = pickAuctionModelIndices(s, count, AUCTION_LOT_COUNT, prevSet);
    _auctionSlotModelsCache.set(s, picked);
    prevSet = new Set(picked);
  }

  return _auctionSlotModelsCache.get(target);
}

function auctionFormatUsage(model, condition, rng) {
  if (condition === 'New') {
    if (model.usageUnit === 'hrs') return '0 hrs (New)';
    if (model.usageUnit === 'sep hrs') return '0 sep hrs (New)';
  }
  const unit = model.usageUnit;
  if (unit === 'hrs') {
    const n = model.isClassic
      ? Math.round((4200 + rng() * 4800) / 50) * 50
      : Math.round((400 + rng() * 3400) / 50) * 50;
    return `${n.toLocaleString()} hrs`;
  }
  if (unit === 'sep hrs') {
    const n = model.isClassic
      ? Math.round((2400 + rng() * 2800) / 50) * 50
      : Math.round((300 + rng() * 2200) / 50) * 50;
    return `${n.toLocaleString()} sep hrs`;
  }
  if (unit === 'km') {
    const n = Math.round((90000 + rng() * 360000) / 5000) * 5000;
    return `${n.toLocaleString()} km`;
  }
  if (unit === 'acres') {
    return `${Math.round((2000 + rng() * 11000) / 100) * 100} acres`;
  }
  return 'Auction Unit';
}

function buildAiCheckIns(startMs, endMs, count, tier, isTopDesperate, rng) {
  const durationMs = Math.max(60000, endMs - startMs);
  const times = [];
  for (let i = 0; i < count; i++) {
    let frac;
    if (tier === 'casual') {
      // Mostly early to mid-window check-ins (hours 0.3 to 7.2)
      frac = 0.025 + rng() * 0.58;
    } else if (tier === 'active') {
      // Spread throughout the 12 hours
      frac = 0.03 + rng() * 0.90;
    } else if (isTopDesperate && i >= count - 2) {
      // Desperate top buyer often checks back late in the window (hours 9 to 11.9)
      frac = 0.75 + rng() * 0.24;
    } else {
      frac = 0.02 + rng() * 0.93;
    }
    times.push(Math.round(startMs + durationMs * frac));
  }
  times.sort((a, b) => a - b);
  return times;
}

export function getAuctionLotsForSlot(slotIdx) {
  const bounds = getSlotBoundsFromIdx(slotIdx);
  const modelIndices = getSlotModelIndices(bounds.slotIdx);
  const lots = [];

  for (let i = 0; i < modelIndices.length; i++) {
    const mIdx = modelIndices[i];
    const model = EQUIPMENT_MODELS[mIdx];
    const rng = mulberry32(auctionHashPair(bounds.slotIdx, mIdx * 31 + 911));
    const [minYr, maxYr] = model.yearRange;
    const span = Math.max(0, maxYr - minYr);
    const year = minYr + Math.floor(rng() * (span + 1));

    const condRoll = rng();
    const condition = !model.isClassic && year >= 2023 && condRoll < 0.28
      ? 'New'
      : condRoll < 0.58
        ? 'Used - Excellent'
        : condRoll < 0.86
          ? 'Used - Good'
          : 'Used - Fair';

    const yearRatio = span > 0 ? (year - minYr) / span : 0.5;
    const condMult = condition === 'New'
      ? 1.12
      : condition === 'Used - Excellent'
        ? 1.02
        : condition === 'Used - Good'
          ? 0.88
          : 0.75;
    const marketMult = (0.86 + yearRatio * 0.22) * condMult * (0.95 + rng() * 0.1);
    const marketPrice = auctionRoundPrice(model.basePrice * marketMult);
    const bidIncrement = getBidIncrement(marketPrice);

    // Demand tier rolled strictly from (slotIdx, modelIdx) — NEVER affected by user bids
    const tierRoll = rng();
    let demandTier;
    if (tierRoll < 0.20) demandTier = 'sleeper';
    else if (tierRoll < 0.55) demandTier = 'casual';
    else if (tierRoll < 0.85) demandTier = 'active';
    else demandTier = 'desperate';

    const startRatio = demandTier === 'sleeper'
      ? 0.36 + rng() * 0.10
      : demandTier === 'casual'
        ? 0.40 + rng() * 0.10
        : demandTier === 'active'
          ? 0.44 + rng() * 0.12
          : 0.48 + rng() * 0.12;
    const openingBid = Math.max(bidIncrement, auctionRoundPrice(marketPrice * startRatio, bidIncrement));

    // Pick unique AI farm bidders with predetermined secret max budgets
    const namePool = [...AI_FARM_NAMES];
    for (let k = namePool.length - 1; k > 0; k--) {
      const j = Math.floor(rng() * (k + 1));
      [namePool[k], namePool[j]] = [namePool[j], namePool[k]];
    }

    const aiBidders = [];
    if (demandTier === 'casual') {
      const aiCount = rng() < 0.5 ? 1 : 2;
      for (let a = 0; a < aiCount; a++) {
        const maxRatio = 0.52 + rng() * 0.20;
        const maxBid = Math.max(openingBid, auctionRoundPrice(marketPrice * maxRatio, bidIncrement));
        const checkInCount = 2 + Math.floor(rng() * 3); // 2-4
        aiBidders.push({
          id: `ai-${bounds.slotIdx}-${mIdx}-${a}`,
          name: namePool[a],
          maxBid,
          checkIns: buildAiCheckIns(bounds.startMs, bounds.endMs, checkInCount, 'casual', false, rng),
        });
      }
    } else if (demandTier === 'active') {
      const aiCount = rng() < 0.45 ? 2 : 3;
      for (let a = 0; a < aiCount; a++) {
        const maxRatio = 0.72 + rng() * 0.18;
        const maxBid = Math.max(openingBid, auctionRoundPrice(marketPrice * maxRatio, bidIncrement));
        const checkInCount = 3 + Math.floor(rng() * 3); // 3-5 per AI
        aiBidders.push({
          id: `ai-${bounds.slotIdx}-${mIdx}-${a}`,
          name: namePool[a],
          maxBid,
          checkIns: buildAiCheckIns(bounds.startMs, bounds.endMs, checkInCount, 'active', false, rng),
        });
      }
    } else if (demandTier === 'desperate') {
      const aiCount = rng() < 0.4 ? 2 : 3;
      for (let a = 0; a < aiCount; a++) {
        const isTop = a === 0;
        const maxRatio = isTop ? 0.92 + rng() * 0.20 : 0.70 + rng() * 0.20;
        const maxBid = Math.max(openingBid, auctionRoundPrice(marketPrice * maxRatio, bidIncrement));
        const checkInCount = isTop ? 5 + Math.floor(rng() * 4) : 3 + Math.floor(rng() * 3);
        aiBidders.push({
          id: `ai-${bounds.slotIdx}-${mIdx}-${a}`,
          name: namePool[a],
          maxBid,
          checkIns: buildAiCheckIns(bounds.startMs, bounds.endMs, checkInCount, 'desperate', isTop, rng),
        });
      }
    }

    const loc = AUCTION_LOCATIONS[Math.floor(rng() * AUCTION_LOCATIONS.length)];
    const usage = auctionFormatUsage(model, condition, rng);

    lots.push({
      lotId: `${bounds.slotIdx}-${model.modelId}`,
      slotIdx: bounds.slotIdx,
      startMs: bounds.startMs,
      endMs: bounds.endMs,
      modelId: model.modelId,
      title: `${year} ${model.name}`,
      modelName: model.name,
      brand: model.brand,
      category: model.category,
      year,
      condition,
      usage,
      specs: model.specs,
      location: loc,
      marketPrice,
      openingBid,
      bidIncrement,
      demandTier,
      aiBidders,
    });
  }

  return lots;
}

export function mergeAuctionBidLists(localList = [], remoteList = [], defaultClientId = 'local') {
  const seen = new Set();
  const merged = [];
  for (const list of [localList, remoteList]) {
    if (!Array.isArray(list)) continue;
    for (const b of list) {
      if (!b || typeof b !== 'object') continue;
      const amt = Math.round(Number(b.amount) || 0);
      const atMs = Math.round(Number(b.atMs) || 0);
      if (amt <= 0 || atMs <= 0) continue;
      const clientId = String(b.clientId || b.bidder_client_id || defaultClientId);
      const farmId = String(b.farmId || b.farm_id || 'farm-1');
      const farmName = String(b.farmName || b.farm_name || 'My Farm');
      const key = `${clientId}|${farmId}|${amt}|${atMs}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push({ clientId, farmId, farmName, amount: amt, atMs });
    }
  }
  merged.sort((a, b) => a.atMs - b.atMs);
  return merged;
}

export function resolveAuctionLotState(lot, userBids = [], nowMs = Date.now(), defaultClientId = 'local') {
  const cutoff = Math.min(Number(nowMs) || Date.now(), lot.endMs);
  const events = [];

  for (const ai of lot.aiBidders || []) {
    for (const atMs of ai.checkIns || []) {
      if (atMs <= cutoff && atMs >= lot.startMs) {
        events.push({ kind: 'ai', atMs, ai });
      }
    }
  }

  for (const ub of Array.isArray(userBids) ? userBids : []) {
    if (!ub || typeof ub !== 'object') continue;
    const rawAtMs = Number(ub.atMs) || 0;
    const amt = Number(ub.amount) || 0;
    // Allow small clock skew across two PCs so a live player bid is never hidden
    if (amt > 0 && rawAtMs > 0 && rawAtMs <= lot.endMs + 60000) {
      const clampedAtMs = Math.max(lot.startMs, Math.min(rawAtMs, cutoff));
      events.push({ kind: 'user', atMs: clampedAtMs, rawAtMs, bid: ub });
    }
  }

  // Chronological order; user bids break exact millisecond ties first
  events.sort((a, b) => {
    if (a.atMs !== b.atMs) return a.atMs - b.atMs;
    if (a.kind === b.kind) {
      if (a.kind === 'user') return (a.rawAtMs || 0) - (b.rawAtMs || 0);
      return 0;
    }
    return a.kind === 'user' ? -1 : 1;
  });

  let currentBid = 0;
  let highBidder = null;
  const history = [];
  const userHighestBidByFarm = {};
  const userHighestBidByKey = {};

  for (const ev of events) {
    const minNext = currentBid === 0 ? lot.openingBid : currentBid + lot.bidIncrement;

    if (ev.kind === 'user') {
      const b = ev.bid;
      const amt = Math.round(Number(b.amount) || 0);
      const clientId = String(b.clientId || defaultClientId);
      const farmId = String(b.farmId || 'farm-1');
      const bidderKey = `${clientId}:${farmId}`;
      if (amt < minNext) continue;
      if (highBidder && highBidder.isUser && highBidder.clientId === clientId && highBidder.farmId === farmId) {
        continue;
      }

      currentBid = amt;
      highBidder = {
        name: String(b.farmName || 'My Farm'),
        isUser: true,
        farmId,
        clientId,
      };
      userHighestBidByFarm[farmId] = Math.max(userHighestBidByFarm[farmId] || 0, amt);
      userHighestBidByKey[bidderKey] = Math.max(userHighestBidByKey[bidderKey] || 0, amt);
      history.push({
        atMs: ev.atMs,
        amount: amt,
        bidderName: highBidder.name,
        isUser: true,
        farmId,
        clientId,
      });
    } else {
      const ai = ev.ai;
      // Never bid against self
      if (highBidder && !highBidder.isUser && highBidder.aiId === ai.id) continue;
      // Strict anti-cheat ceiling: never exceed predetermined secret maxBid
      if (minNext > ai.maxBid) continue;

      currentBid = minNext;
      highBidder = {
        name: ai.name,
        isUser: false,
        farmId: null,
        clientId: null,
        aiId: ai.id,
      };
      history.push({
        atMs: ev.atMs,
        amount: currentBid,
        bidderName: ai.name,
        isUser: false,
        farmId: null,
        clientId: null,
      });
    }
  }

  const minNextBid = currentBid === 0 ? lot.openingBid : currentBid + lot.bidIncrement;
  const cleanHighBidder = highBidder
    ? {
        name: highBidder.name,
        isUser: highBidder.isUser,
        farmId: highBidder.farmId,
        clientId: highBidder.clientId || null,
      }
    : null;

  return {
    lotId: lot.lotId,
    closed: Number(nowMs) >= lot.endMs,
    bidCount: history.length,
    currentBid,
    minNextBid,
    highBidder: cleanHighBidder,
    history,
    userParticipated: Object.keys(userHighestBidByKey).length > 0,
    userHighestBidByFarm,
    userHighestBidByKey,
  };
}

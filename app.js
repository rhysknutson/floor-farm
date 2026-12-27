import {
  PRICE_MULTIPLIER,
  CROPS,
  CROP_MAP,
  COMMODITIES,
  getLocalDateStr,
  getMarketSlotInfo,
  msUntilNext12HourSlot,
  getMonthKey,
  getDailyPrices,
  getDailyCommodityPrices,
  getPriceHistory,
  msUntilNextDay,
} from './market.js';

import {
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_BRANDS,
  BRAND_COLORS,
  DAILY_SALE_COUNT,
  getResaleRate,
  getDailyEquipmentListings,
  searchEquipmentListings,
} from './equipment.js';

import {
  getAuctionSlotInfo,
  getAuctionLotsForSlot,
  resolveAuctionLotState,
  msUntilAuctionSlotEnd,
} from './auctions.js';

import {
  APP_SYNC_VERSION,
  AUCTION_SYNC_CONFIG,
  normalizeRoomCode,
  getOrCreateClientId,
  fetchRemoteAuctionBids,
  pushRemoteAuctionBid,
} from './auction-sync.js';

import {
  DEFAULT_BUSHELS,
  DEFAULT_BIN_CAPACITY,
  LAND_PRICE_PER_ACRE,
  STORAGE_KEY,
  createDefaultState,
  normalizeState,
  rebalanceStateOverflow,
  findNextAvailableBinId,
  planHomeBinLoad,
  getActiveFarm,
  selectFarm,
  addFarm,
  renameFarm,
  deleteFarm,
  setCashBalance,
  adjustCash,
  buyLand,
  buyEquipment,
  sellEquipment,
  getOwnedResalePrice,
  setBinCount,
  updateBinMeta,
  logElevatorLoad,
  logHomeBinLoad,
  sellFromBin,
  emptyBin,
  sellLogs,
  sellBeefCows,
  updateDairyConfig,
  collectDairyMilk,
  processAutoDairyPayouts,
  sellDairyCows,
  setAuctionRoomCode,
  mergeRemoteAuctionBids,
  placeAuctionBid,
  settleExpiredAuctions,
  deleteLedgerEntry,
  getFarmStats,
  hashPasscode,
} from './store.js';

const SESSION_UNLOCK_KEY = 'floor-farm-tracker.unlocked';

const CATEGORIES = {
  spend: ['Buy Equipment', 'Land / Rent', 'Seed / Fuel', 'Grain Bin', 'Repairs / Parts'],
  add: ['Sell Equipment', 'Custom Work', 'Cash Crop Bonus', 'Other Income'],
};

let startupOverflowMoves = [];
let startupAutoDairyPaid = [];
let appState = loadState();
let todayStr = getLocalDateStr();
let currentMarketSlot = getMarketSlotInfo();
let dailyPrices = getDailyPrices(currentMarketSlot.slotIdx);
let dailyCommodities = getDailyCommodityPrices(currentMarketSlot.slotIdx);
let priceHistory = getPriceHistory(currentMarketSlot.slotIdx, 14);
let dailyListings = getDailyEquipmentListings(currentMarketSlot.slotIdx);
let localClientId = getOrCreateClientId();
let auctionSyncState = 'connecting'; // 'connecting' | 'online' | 'offline'
let lastSyncError = '';
let serverClockOffsetMs = 0;
let auctionSyncInFlight = false;
let lastRemoteSyncMs = 0;
let hasCompletedInitialSync = false;
const inFlightPushKeys = new Set();

function makeBidSyncKey(lotId, clientId, farmId, amount, atMs) {
  return `${lotId}|${clientId}|${farmId}|${Math.round(Number(amount) || 0)}|${Math.round(Number(atMs) || 0)}`;
}

function getSyncedNowMs() {
  return Date.now() + serverClockOffsetMs;
}
let currentAuctionSlot = getAuctionSlotInfo();
let currentAuctionLots = getAuctionLotsForSlot(currentAuctionSlot.slotIdx);
let lastAuctionCheckMs = Date.now();
let prevOutbidLotIds = new Set();
{
  let changed = false;
  try {
    const params = new URLSearchParams(window.location.search);
    const urlRoom = params.get('room');
    if (urlRoom && urlRoom.trim().length >= 3) {
      const normalized = normalizeRoomCode(urlRoom);
      if (normalized !== appState.auctions?.roomCode) {
        appState = setAuctionRoomCode(appState, normalized).state;
        changed = true;
      }
    }
  } catch {
    // Ignore URL parse error
  }
  const autoRes = processAutoDairyPayouts(appState, todayStr);
  if (autoRes.paid.length > 0) {
    startupAutoDairyPaid = autoRes.paid;
    appState = autoRes.state;
    changed = true;
  }
  if (changed) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch {
      // Ignore storage error
    }
  }
}

let activeTab = 'elevator';
let selectedCropId = 'soybeans';
let selectedDest = 'elevator';
let selectedAdjKind = 'spend';
let selectedAdjCategory = CATEGORIES.spend[0];
let ledgerFilter = 'all';
let equipView = 'browse';
let equipQuery = '';
let equipCategory = 'all';
let equipBrand = 'all';
let equipCondition = 'all';
let equipOnSaleOnly = false;
let equipSort = 'sale-first';
let pendingSellBinId = null;
let pendingEditBinId = null;
let pendingSharedState = null;
let toastTimer = null;

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fmtMoney(val, showSign = false) {
  const num = Number(val) || 0;
  const abs = Math.abs(num);
  const str = abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (num < 0) return `-$${str}`;
  if (showSign && num > 0) return `+$${str}`;
  return `$${str}`;
}

function fmtMoneyShort(val) {
  const num = Number(val) || 0;
  const abs = Math.abs(num);
  const str = Math.round(abs).toLocaleString('en-US');
  return num < 0 ? `-$${str}` : `$${str}`;
}

function fmtBu(val) {
  return Math.round(Number(val) || 0).toLocaleString('en-US');
}

function fmtAcres(val) {
  return Number((Number(val) || 0).toFixed(2)).toLocaleString('en-US', {
    maximumFractionDigits: 2,
  });
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const { state, moved } = rebalanceStateOverflow(JSON.parse(raw));
    if (moved.length > 0) {
      startupOverflowMoves = moved;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Ignore storage quota errors cleanly
      }
    }
    return state;
  } catch {
    return createDefaultState();
  }
}

function saveState(nextState) {
  appState = nextState;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

function showToast(msg, isError = false) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.toggle('error', isError);
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 3200);
}

function openModal(id) {
  document.getElementById(id)?.classList.remove('hidden');
}

function closeModal(id) {
  document.getElementById(id)?.classList.add('hidden');
}

function formatReadableDate(dateStr) {
  const parts = String(dateStr).split('-').map(Number);
  if (parts.length !== 3) return dateStr;
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function buildSparklineSvg(points, color) {
  if (!points || points.length < 2) return '';
  const w = 180;
  const h = 36;
  const pad = 4;
  const values = points.map((p) => p.price);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(0.5, max - min);

  const coords = points.map((p, idx) => {
    const x = pad + (idx / (points.length - 1)) * (w - pad * 2);
    const y = h - pad - ((p.price - min) / range) * (h - pad * 2);
    return [x, y];
  });

  const line = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const last = coords[coords.length - 1];
  const area = `${pad},${h - pad} ${line} ${(w - pad).toFixed(1)},${h - pad}`;

  return `
    <svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <polygon points="${area}" fill="${color}" fill-opacity="0.14"></polygon>
      <polyline points="${line}" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"></polyline>
      <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="3.4" fill="${color}"></circle>
    </svg>
  `;
}

function bytesToBase64Url(bytes) {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str) {
  const b64 = String(str).replace(/-/g, '+').replace(/_/g, '/');
  const pad = b64 + '==='.slice((b64.length + 3) % 4);
  const bin = atob(pad);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function compactStateForShare(stateObj) {
  const farms = (stateObj.farms || []).map((f) => ({
    ...f,
    ledger: (f.ledger || []).map((e) => {
      const { createdAt, prevBinCropId, prevBinLoads, prevBinBushels, removedEquipment, ...rest } = e;
      return rest;
    }),
  }));
  return {
    version: 1,
    activeFarmId: stateObj.activeFarmId,
    farms,
  };
}

async function encodeSharePayload(stateObj) {
  const json = JSON.stringify(compactStateForShare(stateObj));
  const rawBytes = new TextEncoder().encode(json);

  if (typeof CompressionStream === 'function') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(rawBytes);
      writer.close();
      const buf = await new Response(cs.readable).arrayBuffer();
      return `z:${bytesToBase64Url(new Uint8Array(buf))}`;
    } catch {
      // Fallback below
    }
  }
  return bytesToBase64Url(rawBytes);
}

async function decodeSharePayload(encoded) {
  const raw = String(encoded || '');
  let bytes;

  if (raw.startsWith('z:')) {
    const compressed = base64UrlToBytes(raw.slice(2));
    if (typeof DecompressionStream !== 'function') {
      throw new Error('Browser cannot decompress sync link.');
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(compressed);
    writer.close();
    const buf = await new Response(ds.readable).arrayBuffer();
    bytes = new Uint8Array(buf);
  } else {
    bytes = base64UrlToBytes(raw);
  }

  const json = new TextDecoder().decode(bytes);
  return normalizeState(JSON.parse(json));
}

function getShortShareUrl() {
  if (window.location.protocol === 'file:') {
    return 'Open the published link or send floor-farm-tracker.html';
  }
  return window.location.origin + window.location.pathname;
}

function updateShortLinkBox() {
  const box = document.getElementById('shortLinkBox');
  if (box) box.value = getShortShareUrl();
}

async function checkIncomingShareHash() {
  const hash = window.location.hash || '';
  if (!hash.startsWith('#share=')) return;
  try {
    const encoded = hash.slice('#share='.length);
    const parsed = await decodeSharePayload(encoded);
    pendingSharedState = parsed;
    const names = parsed.farms.map((f) => f.name).join(', ');
    document.getElementById('shareImportText').textContent =
      `Shared snapshot opened (${parsed.farms.length} farm${parsed.farms.length === 1 ? '' : 's'}: ${names}).`;
    document.getElementById('shareImportBanner').classList.remove('hidden');
  } catch {
    showToast('Could not read the shared farm link.', true);
  }
}

function checkLockState() {
  const isProtected = Boolean(appState.passcodeHash);
  const dot = document.getElementById('lockStatusDot');
  dot?.classList.toggle('locked', isProtected);

  const badge = document.getElementById('passcodeBadge');
  const lockNowBtn = document.getElementById('btnLockNow');
  const removeBtn = document.getElementById('btnRemovePasscode');
  if (badge) {
    badge.textContent = isProtected ? 'Passcode On' : 'Unlocked';
    badge.className = isProtected ? 'badge badge-amber' : 'badge';
  }
  lockNowBtn?.classList.toggle('hidden', !isProtected);
  removeBtn?.classList.toggle('hidden', !isProtected);

  if (!isProtected) {
    document.getElementById('lockScreen')?.classList.add('hidden');
    return;
  }

  let unlocked = false;
  try {
    unlocked = sessionStorage.getItem(SESSION_UNLOCK_KEY) === appState.passcodeHash;
  } catch {
    unlocked = false;
  }
  document.getElementById('lockScreen')?.classList.toggle('hidden', unlocked);
}

function refreshMarketIfNewSlot() {
  const nextSlot = getMarketSlotInfo(new Date(getSyncedNowMs()));
  if (nextSlot.slotIdx !== currentMarketSlot.slotIdx) {
    const newDay = nextSlot.dateStr !== todayStr;
    currentMarketSlot = nextSlot;
    todayStr = nextSlot.dateStr;
    dailyPrices = getDailyPrices(currentMarketSlot.slotIdx);
    dailyCommodities = getDailyCommodityPrices(currentMarketSlot.slotIdx);
    priceHistory = getPriceHistory(currentMarketSlot.slotIdx, 14);
    dailyListings = getDailyEquipmentListings(currentMarketSlot.slotIdx);
    if (newDay) {
      const autoRes = processAutoDairyPayouts(appState, todayStr);
      if (autoRes.paid.length > 0) {
        saveState(autoRes.state);
        const total = autoRes.paid.reduce((s, p) => s + p.amount, 0);
        showToast(`Monthly milk cheque auto-paid: +${fmtMoney(total)} (${autoRes.paid.length} payout${autoRes.paid.length === 1 ? '' : 's'})!`);
      }
    }
    renderAll();
    showToast(`New 12-hour market! Grain prices, livestock prices, and equipment sales updated (${currentMarketSlot.windowLabel}).`);
  }
}

function fmtAuctionTime(ms) {
  return new Date(ms).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

function isMyWinningBid(st, farmId) {
  return Boolean(
    st.highBidder?.isUser &&
    (st.highBidder.clientId || localClientId) === localClientId &&
    st.highBidder.farmId === farmId
  );
}

function getAuctionStatusCounts(farm, nowMs = Date.now()) {
  let outbidCount = 0;
  let winningCount = 0;
  const outbidIds = new Set();
  const myKey = `${localClientId}:${farm.id}`;
  for (const lot of currentAuctionLots) {
    const bids = appState.auctions?.bids?.[lot.lotId] || [];
    const st = resolveAuctionLotState(lot, bids, nowMs, localClientId);
    const myBid = st.userHighestBidByKey?.[myKey] || 0;
    if (isMyWinningBid(st, farm.id)) {
      winningCount++;
    } else if (myBid > 0) {
      outbidCount++;
      outbidIds.add(lot.lotId);
    }
  }
  return { outbidCount, winningCount, outbidIds };
}

function updateAuctionSyncPill() {
  const pill = document.getElementById('auctionSyncStatus');
  if (!pill) return;
  const room = appState.auctions?.roomCode || AUCTION_SYNC_CONFIG.defaultRoom;
  const slotTag = `#${currentAuctionSlot.slotIdx}`;
  pill.classList.remove('online', 'offline');
  if (auctionSyncState === 'online') {
    pill.textContent = `● Live Sync (${room}) • ${slotTag} • ${APP_SYNC_VERSION}`;
    pill.classList.add('online');
  } else if (auctionSyncState === 'offline') {
    pill.textContent = `Offline (${lastSyncError || 'Local Only'}) • ${slotTag} • ${APP_SYNC_VERSION}`;
    pill.classList.add('offline');
  } else {
    pill.textContent = `Connecting… • ${slotTag} • ${APP_SYNC_VERSION}`;
  }
}

function renderAfterAuctionSettlement() {
  renderHeader();
  renderBankTab();
  renderEquipmentTab();
  const activeEl = document.activeElement;
  const typingInAuction = activeEl && (
    activeEl.matches('[data-custom-bid-input]') ||
    activeEl.id === 'auctionRoomInput'
  );
  if (activeTab === 'auctions' && !typingInAuction) {
    renderAuctionsTab();
  }
}

function announceSettledAuctions(settledNow) {
  for (const s of settledNow) {
    if (s.outcome === 'won') {
      showToast(`Auction won! ${s.title} — -${fmtMoneyShort(s.finalBid)} deducted from cash & added to Shed!`);
    } else {
      showToast(`Auction ended: ${s.title} sold to ${s.winnerName} for ${fmtMoneyShort(s.finalBid)} (no charge).`);
    }
  }
}

async function syncAuctionBidsFromServer({ silent = false } = {}) {
  if (auctionSyncInFlight) return;
  auctionSyncInFlight = true;
  lastRemoteSyncMs = Date.now();
  const roomCode = appState.auctions?.roomCode || AUCTION_SYNC_CONFIG.defaultRoom;
  const minSlotIdx = Math.max(0, currentAuctionSlot.slotIdx - 6);

  try {
    const res = await fetchRemoteAuctionBids(roomCode, minSlotIdx);
    if (!res.ok) {
      hasCompletedInitialSync = true;
      auctionSyncState = 'offline';
      lastSyncError = res.error || 'Error';
      updateAuctionSyncPill();
      const offlineSettled = settleExpiredAuctions(appState, getSyncedNowMs(), localClientId);
      if (offlineSettled.settledNow.length > 0) {
        saveState(offlineSettled.state);
        announceSettledAuctions(offlineSettled.settledNow);
        renderAfterAuctionSettlement();
      }
      if (!silent) showToast(`Auction sync offline (${res.error}). Local bidding still works.`, true);
      return;
    }
    hasCompletedInitialSync = true;
    const prevOffset = serverClockOffsetMs;
    if (Number.isFinite(res.serverNowMs)) {
      serverClockOffsetMs = res.serverNowMs - Date.now();
    }
    const clockShifted = Math.abs(serverClockOffsetMs - prevOffset) > 2000;
    auctionSyncState = 'online';
    lastSyncError = '';

    const remoteRows = Array.isArray(res.rows) ? res.rows.slice() : [];
    const remoteKeys = new Set(
      remoteRows.map((r) =>
        makeBidSyncKey(r.lot_id, r.bidder_client_id, r.farm_id, r.amount, r.at_ms)
      )
    );
    // Auto-upload any unsynced local bids for current lots placed by this PC
    for (const lot of currentAuctionLots) {
      const localBids = appState.auctions?.bids?.[lot.lotId] || [];
      for (const b of localBids) {
        const cid = String(b.clientId || localClientId);
        if (cid !== localClientId) continue;
        const fid = String(b.farmId || 'farm-1');
        const key = makeBidSyncKey(lot.lotId, cid, fid, b.amount, b.atMs);
        if (remoteKeys.has(key) || inFlightPushKeys.has(key)) continue;
        inFlightPushKeys.add(key);
        try {
          const pushRes = await pushRemoteAuctionBid(roomCode, lot, { ...b, clientId: cid, farmId: fid });
          if (pushRes.ok) {
            remoteKeys.add(key);
            if (pushRes.row) remoteRows.push(pushRes.row);
          }
        } finally {
          inFlightPushKeys.delete(key);
        }
      }
    }

    if (clockShifted) {
      refreshMarketIfNewSlot();
      checkAuctionProgress();
    }

    const mergeRes = mergeRemoteAuctionBids(appState, remoteRows, localClientId);
    let nextState = mergeRes.state;
    const nowMs = getSyncedNowMs();
    const settledRes = settleExpiredAuctions(nextState, nowMs, localClientId);
    const stateChanged = mergeRes.changed || settledRes.settledNow.length > 0;

    if (!silent) {
      showToast(`Synced live bids for room "${roomCode}"!`);
    }

    if (stateChanged || clockShifted) {
      if (stateChanged) {
        saveState(settledRes.state);
        announceSettledAuctions(settledRes.settledNow);
      }
      const farm = getActiveFarm(appState);
      const { outbidIds } = getAuctionStatusCounts(farm, nowMs);
      for (const lotId of outbidIds) {
        if (!prevOutbidLotIds.has(lotId)) {
          const lot = currentAuctionLots.find((l) => l.lotId === lotId);
          if (lot) {
            const st = resolveAuctionLotState(lot, appState.auctions?.bids?.[lotId] || [], nowMs, localClientId);
            if (st.highBidder) {
              showToast(`Outbid on ${lot.title}! ${st.highBidder.name} bid ${fmtMoneyShort(st.currentBid)}.`, true);
            }
          }
        }
      }
      prevOutbidLotIds = outbidIds;
      if (settledRes.settledNow.length > 0) {
        renderAfterAuctionSettlement();
      } else {
        renderHeader();
        const activeEl = document.activeElement;
        const typingInAuction = activeEl && (
          activeEl.matches('[data-custom-bid-input]') ||
          activeEl.id === 'auctionRoomInput'
        );
        if (activeTab === 'auctions' && !typingInAuction) {
          renderAuctionsTab();
        }
      }
    }
    updateAuctionSyncPill();
  } finally {
    auctionSyncInFlight = false;
  }
}

function checkAuctionProgress() {
  const localNowMs = Date.now();
  const nowMs = getSyncedNowMs();
  const nextSlot = getAuctionSlotInfo(new Date(nowMs));
  let needsRender = false;
  let settledChanged = false;

  if (nextSlot.slotIdx !== currentAuctionSlot.slotIdx) {
    currentAuctionSlot = nextSlot;
    currentAuctionLots = getAuctionLotsForSlot(currentAuctionSlot.slotIdx);
    prevOutbidLotIds = new Set();
    needsRender = true;
    showToast(`5 new auction lots are now live (${currentAuctionSlot.label})!`);
    syncAuctionBidsFromServer({ silent: true });
  }

  if (hasCompletedInitialSync && auctionSyncState === 'offline') {
    const settledRes = settleExpiredAuctions(appState, nowMs, localClientId);
    if (settledRes.settledNow.length > 0) {
      saveState(settledRes.state);
      settledChanged = true;
      needsRender = true;
      announceSettledAuctions(settledRes.settledNow);
    }
  }

  if (localNowMs - lastAuctionCheckMs >= 10000) {
    lastAuctionCheckMs = localNowMs;
    const farm = getActiveFarm(appState);
    const { outbidIds } = getAuctionStatusCounts(farm, nowMs);
    for (const lotId of outbidIds) {
      if (!prevOutbidLotIds.has(lotId)) {
        const lot = currentAuctionLots.find((l) => l.lotId === lotId);
        if (lot) {
          const st = resolveAuctionLotState(lot, appState.auctions?.bids?.[lotId] || [], nowMs, localClientId);
          if (st.highBidder && !isMyWinningBid(st, farm.id)) {
            showToast(`Outbid on ${lot.title}! ${st.highBidder.name} bid ${fmtMoneyShort(st.currentBid)}.`, true);
          }
        }
      }
    }
    prevOutbidLotIds = outbidIds;
    needsRender = true;
  }

  const pollInterval = activeTab === 'auctions' ? 5000 : 20000;
  if (localNowMs - lastRemoteSyncMs >= pollInterval) {
    syncAuctionBidsFromServer({ silent: true });
  }

  if (settledChanged) {
    renderAfterAuctionSettlement();
  } else if (needsRender) {
    renderHeader();
    const activeEl = document.activeElement;
    const typingInAuction = activeEl && (
      activeEl.matches('[data-custom-bid-input]') ||
      activeEl.id === 'auctionRoomInput'
    );
    if (activeTab === 'auctions' && !typingInAuction) {
      renderAuctionsTab();
    }
  }
}

function updateCountdown() {
  refreshMarketIfNewSlot();
  const syncedNowMs = getSyncedNowMs();
  const label = document.getElementById('marketDateLabel');
  if (label) label.textContent = `${formatReadableDate(todayStr)} • ${currentMarketSlot.label}`;

  const ms = msUntilNext12HourSlot(syncedNowMs);
  const totalSec = Math.floor(ms / 1000);
  const hh = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  const cd = document.getElementById('marketCountdown');
  if (cd) cd.textContent = `New prices in ${hh}:${mm}:${ss}`;

  const aucMs = msUntilAuctionSlotEnd(syncedNowMs);
  const aucSec = Math.floor(aucMs / 1000);
  const ah = String(Math.floor(aucSec / 3600)).padStart(2, '0');
  const am = String(Math.floor((aucSec % 3600) / 60)).padStart(2, '0');
  const as = String(aucSec % 60).padStart(2, '0');
  const aucCd = document.getElementById('auctionCountdown');
  if (aucCd) aucCd.textContent = `Closes in ${ah}:${am}:${as}`;
  const aucLbl = document.getElementById('auctionSlotLabel');
  if (aucLbl) aucLbl.textContent = currentAuctionSlot.label;

  checkAuctionProgress();
}

function renderHeader() {
  const farm = getActiveFarm(appState);
  const select = document.getElementById('farmSelect');
  if (select) {
    select.innerHTML = appState.farms
      .map((f) => `<option value="${esc(f.id)}" ${f.id === farm.id ? 'selected' : ''}>${esc(f.name)}</option>`)
      .join('');
  }
  const cashEl = document.getElementById('headerCashValue');
  if (cashEl) cashEl.textContent = fmtMoney(farm.cash);

  const cashPill = document.getElementById('cashPill');
  if (cashPill) cashPill.classList.toggle('negative', farm.cash < 0);

  const binBadge = document.getElementById('tabBinBadge');
  if (binBadge) binBadge.textContent = String(farm.bins.length);

  const dairyBadge = document.getElementById('tabDairyBadge');
  if (dairyBadge) {
    const dairyCows = farm.dairy?.enabled ? Number(farm.dairy.cows) || 0 : 0;
    dairyBadge.textContent = String(dairyCows);
    dairyBadge.classList.toggle('hidden', dairyCows <= 0);
  }

  const equipBadge = document.getElementById('tabEquipBadge');
  if (equipBadge) equipBadge.textContent = String((farm.equipment || []).length);

  const auctionBadge = document.getElementById('tabAuctionBadge');
  if (auctionBadge) {
    const { outbidCount, winningCount } = getAuctionStatusCounts(farm, getSyncedNowMs());
    auctionBadge.classList.remove('outbid-badge', 'winning-badge');
    if (outbidCount > 0) {
      auctionBadge.textContent = `OUTBID ×${outbidCount}`;
      auctionBadge.classList.add('outbid-badge');
    } else if (winningCount > 0) {
      auctionBadge.textContent = `WIN ×${winningCount}`;
      auctionBadge.classList.add('winning-badge');
    } else {
      auctionBadge.textContent = String(currentAuctionLots.length);
    }
  }
}

function renderCropBoard() {
  const grid = document.getElementById('cropBoardGrid');
  if (!grid) return;

  grid.innerHTML = CROPS.map((crop) => {
    const info = dailyPrices[crop.id];
    const isSelected = crop.id === selectedCropId;
    const isUp = info.delta >= 0;
    const arrow = isUp ? '▲' : '▼';
    const deltaText = info.delta < 0
      ? `-$${Math.abs(info.delta).toFixed(2)}`
      : `${info.delta > 0 ? '+' : ''}$${info.delta.toFixed(2)}`;
    const spark = buildSparklineSvg(priceHistory[crop.id], isUp ? '#4ade80' : '#f87171');

    return `
      <button type="button" class="crop-card ${isSelected ? 'selected' : ''}" data-crop-card="${esc(crop.id)}">
        <div class="crop-card-top">
          <div class="crop-name-wrap">
            <span class="crop-swatch" style="background:${crop.color}"></span>
            <div>
              <div class="crop-name">${esc(crop.name)}</div>
              <div class="crop-base">$${crop.realAvg.toFixed(2)} avg × ${PRICE_MULTIPLIER} = $${crop.basePrice.toFixed(2)} base</div>
            </div>
          </div>
          <span class="signal-badge signal-${info.signal}">${info.signal}</span>
        </div>

        <div class="crop-price-row">
          <div class="crop-price">$${info.price.toFixed(2)}<small>/bu</small></div>
          <div class="delta ${isUp ? 'up' : 'down'}">${deltaText} ${arrow}</div>
        </div>

        <div class="sparkline-wrap">${spark}</div>

        <div class="crop-card-foot">
          <span>7-day trend (12h)</span>
          <span>1,100 bu = <strong>${fmtMoneyShort(info.load1100Value)}</strong></span>
        </div>
      </button>
    `;
  }).join('');
}

function renderDispatchForm() {
  const farm = getActiveFarm(appState);

  const pills = document.getElementById('cropSelectPills');
  if (pills) {
    pills.innerHTML = CROPS.map((crop) => {
      const p = dailyPrices[crop.id].price;
      return `
        <button type="button" class="crop-pill ${crop.id === selectedCropId ? 'active' : ''}" data-crop-pill="${esc(crop.id)}">
          ${esc(crop.short)}
          <span>$${p.toFixed(2)}</span>
        </button>
      `;
    }).join('');
  }

  document.querySelectorAll('.dest-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.dest === selectedDest);
  });

  const binGroup = document.getElementById('binPickerGroup');
  const binLabel = document.getElementById('binPickerLabel');
  const binSelect = document.getElementById('loadBinSelect');
  binGroup?.classList.toggle('hidden', selectedDest === 'elevator');
  if (binLabel) {
    binLabel.textContent = selectedDest === 'bin_to_elevator'
      ? 'Choose Home Bin to Haul From'
      : 'Choose Home Bin';
  }

  if (binSelect) {
    const prevVal = binSelect.value;
    if (selectedDest === 'bin_to_elevator') {
      const filledBins = farm.bins.filter((b) => b.bushels > 0 && b.cropId && CROP_MAP[b.cropId]);
      binSelect.innerHTML = farm.bins
        .map((b) => {
          const hasGrain = b.bushels > 0 && b.cropId && CROP_MAP[b.cropId];
          const label = hasGrain
            ? `${CROP_MAP[b.cropId].name} • ${fmtBu(b.bushels)} bu stored`
            : 'Empty';
          return `<option value="${esc(b.id)}" ${hasGrain ? '' : 'disabled'}>${esc(b.name)} — ${esc(label)}</option>`;
        })
        .join('');

      const prevBin = filledBins.find((b) => b.id === prevVal);
      const chosenBin =
        (prevBin && prevBin.cropId === selectedCropId ? prevBin : null) ||
        filledBins.find((b) => b.cropId === selectedCropId) ||
        prevBin ||
        filledBins[0] ||
        null;

      if (chosenBin) {
        binSelect.value = chosenBin.id;
        if (chosenBin.cropId !== selectedCropId) {
          selectedCropId = chosenBin.cropId;
          document.querySelectorAll('.crop-pill').forEach((p) => {
            p.classList.toggle('active', p.dataset.cropPill === selectedCropId);
          });
          renderCropBoard();
        }
      }
    } else {
      binSelect.innerHTML = farm.bins
        .map((b) => {
          const free = Math.max(0, Math.round(b.capacityBu - b.bushels));
          const capStr = `${fmtBu(b.bushels)} / ${fmtBu(b.capacityBu)} bu`;
          const cropLabel = b.bushels > 0 && b.cropId
            ? `${CROP_MAP[b.cropId].name} • ${capStr}${free <= 0 ? ' (FULL)' : ` (${fmtBu(free)} bu free)`}`
            : `Empty (${fmtBu(free)} bu free)`;
          return `<option value="${esc(b.id)}">${esc(b.name)} — ${esc(cropLabel)}</option>`;
        })
        .join('');
      const bestId = findNextAvailableBinId(farm, selectedCropId, prevVal || null);
      if (bestId && farm.bins.some((b) => b.id === bestId)) {
        binSelect.value = bestId;
      }
    }
  }

  updateLoadPreview();
}

function updateLoadPreview() {
  const farm = getActiveFarm(appState);
  const buInput = document.getElementById('loadBushels');
  const bu = Math.max(0, Number(buInput?.value) || 0);
  const crop = CROP_MAP[selectedCropId];
  const price = dailyPrices[selectedCropId].price;

  document.querySelectorAll('#loadForm .chip[data-bu]').forEach((c) => {
    c.classList.toggle('active', Number(c.dataset.bu) === bu);
  });

  const titleEl = document.getElementById('loadPreviewTitle');
  const subEl = document.getElementById('loadPreviewSub');
  const amtEl = document.getElementById('loadPreviewAmount');
  const submitBtn = document.getElementById('btnRecordLoad');
  const warnEl = document.getElementById('binMixWarning');
  const confirmWrap = document.getElementById('binMixConfirmWrap');
  const confirmCb = document.getElementById('binMixConfirm');

  if (selectedDest === 'elevator') {
    const payout = bu * price;
    titleEl.textContent = `Payout to ${farm.name}`;
    subEl.textContent = `${fmtBu(bu)} bu ${crop.name} @ $${price.toFixed(2)}/bu`;
    amtEl.textContent = fmtMoney(payout, true);
    amtEl.classList.remove('bin-mode');
    submitBtn.disabled = false;
    submitBtn.textContent = 'Deliver Load to Elevator';
    warnEl?.classList.add('hidden');
    confirmWrap?.classList.add('hidden');
  } else if (selectedDest === 'bin_to_elevator') {
    confirmWrap?.classList.add('hidden');
    if (confirmCb) confirmCb.checked = false;
    const binSelect = document.getElementById('loadBinSelect');
    const selectedBinId = binSelect?.value;
    const bin = farm.bins.find((b) => b.id === selectedBinId);
    if (!bin || bin.bushels <= 0 || !bin.cropId || !CROP_MAP[bin.cropId]) {
      titleEl.textContent = 'No Grain in Home Bins';
      subEl.textContent = "Haul a load with 'Truck to Farm' first, or switch to 'Truck to Elevator'.";
      amtEl.textContent = '$0.00';
      amtEl.classList.add('bin-mode');
      submitBtn.textContent = 'No Grain in Home Bins';
      submitBtn.disabled = true;
      if (warnEl) {
        warnEl.textContent = 'All of your home bins are currently empty. Store grain in a bin first before hauling from your farm to the elevator.';
        warnEl.classList.remove('hidden');
      }
    } else {
      const binCrop = CROP_MAP[bin.cropId];
      const binPrice = dailyPrices[bin.cropId].price;
      const actualSold = Math.min(bu, bin.bushels);
      const payout = actualSold * binPrice;
      const leftAfter = Math.max(0, bin.bushels - actualSold);
      titleEl.textContent = `Haul from ${bin.name} to Elevator`;
      subEl.textContent = `${fmtBu(actualSold)} bu ${binCrop.name} @ $${binPrice.toFixed(2)}/bu • ${
        leftAfter > 0 ? `${fmtBu(leftAfter)} bu left in ${bin.name}` : `${bin.name} will be empty`
      }`;
      amtEl.textContent = fmtMoney(payout, true);
      amtEl.classList.remove('bin-mode');
      submitBtn.disabled = actualSold <= 0;
      submitBtn.textContent = `Deliver from ${bin.name} to Elevator`;
      if (warnEl) {
        if (bu > bin.bushels) {
          warnEl.textContent = `${bin.name} has ${fmtBu(bin.bushels)} bu left — this load will haul all ${fmtBu(bin.bushels)} bu and empty the bin.`;
          warnEl.classList.remove('hidden');
        } else {
          warnEl.classList.add('hidden');
        }
      }
    }
  } else {
    const binSelect = document.getElementById('loadBinSelect');
    const selectedBinId = binSelect?.value || farm.bins[0]?.id;
    const allowMix = Boolean(confirmCb?.checked);
    const plan = planHomeBinLoad(farm, {
      cropId: selectedCropId,
      bushels: bu,
      binId: selectedBinId,
      allowMix,
    });
    amtEl.textContent = '$0.00 (Stored)';
    amtEl.classList.add('bin-mode');
    submitBtn.disabled = false;

    if (!plan.ok && plan.conflictCrop) {
      const bin = farm.bins.find((b) => b.id === selectedBinId) || farm.bins[0];
      titleEl.textContent = `Store in ${bin ? bin.name : 'Home Bin'} (No Payout)`;
      subEl.textContent = `${fmtBu(bu)} bu ${crop.name} • Worth ${fmtMoneyShort(bu * price)} at today's price`;
      submitBtn.textContent = `Haul Load to ${bin ? bin.name : 'Bin'}`;
      warnEl.textContent = `Heads up: ${bin.name} currently holds ${CROP_MAP[plan.conflictCrop].name} (${fmtBu(bin.bushels)} bu). Pick an empty bin or confirm mixing below.`;
      warnEl.classList.remove('hidden');
      confirmWrap.classList.remove('hidden');
    } else if (!plan.ok) {
      titleEl.textContent = 'Not Enough Bin Space';
      subEl.textContent = `${fmtBu(bu)} bu ${crop.name} exceeds open home bin capacity`;
      submitBtn.textContent = 'Not Enough Room in Bins';
      submitBtn.disabled = bu > 0;
      warnEl.textContent = plan.error;
      warnEl.classList.remove('hidden');
      confirmWrap.classList.add('hidden');
      if (confirmCb) confirmCb.checked = false;
    } else if (plan.allocations.length > 1) {
      const splitDesc = plan.allocations.map((a) => `${a.binName} (+${fmtBu(a.bushels)} bu)`).join(' → ');
      titleEl.textContent = splitDesc;
      subEl.textContent = `Splits cleanly across ${plan.allocations.length} bins • Worth ${fmtMoneyShort(bu * price)} at today's price`;
      submitBtn.textContent = `Haul Load (${plan.allocations.map((a) => a.binName).join(' + ')})`;
      warnEl.classList.add('hidden');
      confirmWrap.classList.add('hidden');
      if (confirmCb) confirmCb.checked = false;
    } else {
      const alloc = plan.allocations[0];
      const bin = farm.bins.find((b) => b.id === alloc.binId);
      const afterBu = bin ? bin.bushels + alloc.bushels : alloc.bushels;
      const capBu = bin ? bin.capacityBu : DEFAULT_BIN_CAPACITY;
      titleEl.textContent = plan.switchedFromFull
        ? `Store in ${alloc.binName} (Previous Bin Full)`
        : `Store in ${alloc.binName} (No Payout)`;
      subEl.textContent = `${fmtBu(bu)} bu ${crop.name} • ${fmtBu(afterBu)} / ${fmtBu(capBu)} bu after load`;
      submitBtn.textContent = `Haul Load to ${alloc.binName}`;
      warnEl.classList.add('hidden');
      confirmWrap.classList.add('hidden');
      if (confirmCb) confirmCb.checked = false;
    }
  }
}

function renderSummaryAndBreakdown() {
  const farm = getActiveFarm(appState);
  const stats = getFarmStats(farm, dailyPrices);

  document.getElementById('summaryFarmTitle').textContent = `${farm.name} — Haul Summary`;
  document.getElementById('kpiElevLoads').textContent = String(stats.elevatorLoads);
  document.getElementById('kpiElevBu').textContent = `${fmtBu(stats.elevatorBushels)} bu sold`;
  document.getElementById('kpiBinLoads').textContent = String(stats.binLoadsHauled);
  document.getElementById('kpiBinBu').textContent = `${fmtBu(stats.binBushelsHauled)} bu hauled home`;
  document.getElementById('kpiRevenue').textContent = fmtMoneyShort(stats.elevatorRevenue);
  document.getElementById('kpiTotalLoads').textContent = `${stats.totalLoads} total load${stats.totalLoads === 1 ? '' : 's'}`;
  document.getElementById('kpiStoredValue').textContent = fmtMoneyShort(stats.storedValue);
  document.getElementById('kpiStoredBu').textContent = `${fmtBu(stats.binBushelsCurrent)} bu in bins now`;

  const tbody = document.getElementById('cropBreakdownBody');
  if (tbody) {
    tbody.innerHTML = CROPS.map((crop) => {
      const c = stats.byCrop[crop.id];
      return `
        <tr>
          <td>
            <span class="crop-swatch" style="background:${crop.color};display:inline-block;margin-right:6px"></span>
            ${esc(crop.short)}
          </td>
          <td class="num">${c.elevatorLoads} <span class="muted">(${fmtBu(c.elevatorBushels)})</span></td>
          <td class="num">${c.binLoadsHauled}</td>
          <td class="num">${c.storedLoads > 0 ? `<strong>${c.storedLoads}</strong> <span class="muted">(${fmtBu(c.storedBushels)})</span>` : '—'}</td>
        </tr>
      `;
    }).join('');
  }
}

function renderBinsTab() {
  const farm = getActiveFarm(appState);
  const stats = getFarmStats(farm, dailyPrices);

  const countInput = document.getElementById('binCountInput');
  if (countInput && document.activeElement !== countInput) {
    countInput.value = String(farm.bins.length);
  }
  document.getElementById('binsTotalBushels').textContent = `${fmtBu(stats.binBushelsCurrent)} bu`;
  document.getElementById('binsTotalLoads').textContent = `${stats.binLoadsCurrent} load${stats.binLoadsCurrent === 1 ? '' : 's'}`;
  document.getElementById('binsTotalValue').textContent = fmtMoney(stats.storedValue);

  const grid = document.getElementById('binsGrid');
  if (!grid) return;

  grid.innerHTML = farm.bins.map((bin) => {
    const hasGrain = bin.bushels > 0 && bin.cropId;
    const isFull = bin.bushels >= bin.capacityBu;
    const free = Math.max(0, Math.round(bin.capacityBu - bin.bushels));
    const crop = hasGrain ? CROP_MAP[bin.cropId] : null;
    const pct = hasGrain ? Math.min(100, Math.max(8, (bin.bushels / Math.max(1, bin.capacityBu)) * 100)) : 0;
    const estValue = hasGrain ? bin.bushels * dailyPrices[bin.cropId].price : 0;

    return `
      <article class="bin-card ${hasGrain ? 'filled' : ''} ${isFull ? 'full' : ''}">
        <div class="bin-card-head">
          <div class="bin-title">${esc(bin.name)}</div>
          <div class="bin-card-actions-head">
            ${isFull ? '<span class="badge badge-amber">FULL</span>' : ''}
            <button type="button" class="btn btn-ghost btn-sm" data-edit-bin="${esc(bin.id)}">Edit</button>
          </div>
        </div>

        <div class="bin-visual">
          <div class="bin-roof"></div>
          <div class="bin-fill" style="height:${pct.toFixed(1)}%;background:${crop ? crop.color : 'transparent'}"></div>
          <div class="bin-visual-label">
            <div class="bin-visual-bu">${fmtBu(bin.bushels)} bu</div>
            <div class="bin-visual-crop" style="color:${crop ? crop.color : 'var(--muted)'}">${crop ? esc(crop.name) : 'Empty'}</div>
          </div>
        </div>

        <div class="stack-sm">
          <div class="bin-meta-row">
            <span>Loads in bin</span>
            <strong>${bin.loads} load${bin.loads === 1 ? '' : 's'}</strong>
          </div>
          <div class="bin-meta-row">
            <span>Capacity</span>
            <strong>${fmtBu(bin.bushels)} / ${fmtBu(bin.capacityBu)} bu</strong>
          </div>
          <div class="bin-meta-row">
            <span>Space left</span>
            <strong class="${isFull ? 'error-text' : ''}">${isFull ? 'FULL' : `${fmtBu(free)} bu free`}</strong>
          </div>
          <div class="bin-meta-row">
            <span>Value today</span>
            <strong class="${hasGrain ? 'accent-green' : ''}">${hasGrain ? fmtMoney(estValue) : '$0.00'}</strong>
          </div>
        </div>

        ${
          hasGrain
            ? `<div class="btn-row">
                 <button type="button" class="btn btn-primary btn-sm" style="flex:1" data-sell-bin="${esc(bin.id)}">Haul to Elevator</button>
                 <button type="button" class="btn btn-ghost btn-sm" data-empty-bin="${esc(bin.id)}">Empty</button>
               </div>`
            : `<button type="button" class="btn btn-secondary btn-sm full-width" data-fill-bin="${esc(bin.id)}">Haul a Load Here</button>`
        }
      </article>
    `;
  }).join('');
}

function updateLogsPreview() {
  const qty = Math.max(0, Math.round(Number(document.getElementById('logsCount')?.value) || 0));
  const price = dailyCommodities.logs.price;
  const sub = document.getElementById('logsPreviewSub');
  const amt = document.getElementById('logsPreviewAmount');
  if (sub) sub.textContent = `${qty.toLocaleString()} log${qty === 1 ? '' : 's'} @ $${price.toFixed(2)}/log`;
  if (amt) amt.textContent = fmtMoney(qty * price, true);
  document.querySelectorAll('[data-logs-qty]').forEach((c) => {
    c.classList.toggle('active', Number(c.dataset.logsQty) === qty);
  });
}

function updateBeefPreview() {
  const qty = Math.max(0, Math.round(Number(document.getElementById('beefCount')?.value) || 0));
  const price = dailyCommodities.beef.price;
  const sub = document.getElementById('beefPreviewSub');
  const amt = document.getElementById('beefPreviewAmount');
  if (sub) sub.textContent = `${qty.toLocaleString()} cow${qty === 1 ? '' : 's'} @ ${fmtMoney(price)}/cow`;
  if (amt) amt.textContent = fmtMoney(qty * price, true);
  document.querySelectorAll('[data-beef-qty]').forEach((c) => {
    c.classList.toggle('active', Number(c.dataset.beefQty) === qty);
  });
}

function updateSellDairyPreview() {
  const farm = getActiveFarm(appState);
  const qty = Math.max(0, Math.round(Number(document.getElementById('sellDairyCount')?.value) || 0));
  const includeQuota = Boolean(document.getElementById('sellDairyIncludeQuota')?.checked);
  const cowPrice = dailyCommodities.dairyCow.price;
  const quotaPrice = dailyCommodities.dairyQuota.price;
  const cowTotal = qty * cowPrice;
  const quotaTotal = includeQuota ? qty * quotaPrice : 0;
  const total = cowTotal + quotaTotal;

  const bd = document.getElementById('sellDairyBreakdown');
  if (bd) {
    bd.innerHTML = includeQuota
      ? `<span>${qty} cow${qty === 1 ? '' : 's'} × ${fmtMoneyShort(cowPrice)} = <strong>${fmtMoneyShort(cowTotal)}</strong></span>
         <span>${qty} kg/day quota × ${fmtMoneyShort(quotaPrice)} = <strong>${fmtMoneyShort(quotaTotal)}</strong></span>`
      : `<span>${qty} cow${qty === 1 ? '' : 's'} × ${fmtMoneyShort(cowPrice)} = <strong>${fmtMoneyShort(cowTotal)}</strong></span>
         <span>Quota not included ($0)</span>`;
  }
  const amt = document.getElementById('sellDairyPreviewAmount');
  if (amt) amt.textContent = fmtMoney(total, true);
  const btn = document.getElementById('btnSellDairy');
  if (btn) btn.textContent = includeQuota ? 'Sell Dairy Cows & Quota' : 'Sell Dairy Cows Only';

  const ownedCows = farm.dairy?.cows || 0;
  document.querySelectorAll('[data-dairy-sell-qty]').forEach((c) => {
    if (c.dataset.dairySellQty === 'all') {
      c.classList.toggle('active', ownedCows > 0 && qty === ownedCows);
    } else {
      c.classList.toggle('active', Number(c.dataset.dairySellQty) === qty);
    }
  });
}

function renderLivestockTab() {
  const farm = getActiveFarm(appState);
  const grid = document.getElementById('commodityBoardGrid');
  if (grid) {
    grid.innerHTML = COMMODITIES.map((cfg) => {
      const info = dailyCommodities[cfg.id];
      const isUp = info.delta >= 0;
      const arrow = isUp ? '▲' : '▼';
      const deltaText = info.delta < 0
        ? `-${fmtMoneyShort(Math.abs(info.delta))}`
        : `${info.delta > 0 ? '+' : ''}${fmtMoneyShort(info.delta)}`;
      const baseNote = cfg.multiplier > 1
        ? `${fmtMoneyShort(cfg.realAvg)} avg × ${cfg.multiplier} = ${fmtMoneyShort(cfg.basePrice)} base`
        : `Avg ≈ ${fmtMoneyShort(cfg.basePrice)}/${cfg.unit}`;

      return `
        <div class="crop-card">
          <div class="crop-card-top">
            <div>
              <div class="crop-name">${esc(cfg.name)}</div>
              <div class="crop-base">${esc(baseNote)}</div>
            </div>
            <span class="signal-badge signal-${info.signal}">${info.signal}</span>
          </div>
          <div class="crop-price-row">
            <div class="crop-price">${fmtMoneyShort(info.price)}<small>/${esc(cfg.unit)}</small></div>
            <div class="delta ${isUp ? 'up' : 'down'}">${deltaText} ${arrow}</div>
          </div>
        </div>
      `;
    }).join('');
  }

  updateLogsPreview();
  updateBeefPreview();

  const dairy = farm.dairy || { enabled: false, cows: 0, monthlyRatePerCow: 1500, lastPaidMonth: null };
  const farmNameLbl = document.getElementById('dairyFarmNameLabel');
  if (farmNameLbl) farmNameLbl.textContent = farm.name;
  const toggle = document.getElementById('dairyEnabledToggle');
  if (toggle) toggle.checked = Boolean(dairy.enabled);

  document.getElementById('dairyOffNotice')?.classList.toggle('hidden', Boolean(dairy.enabled));
  document.getElementById('dairyOnContent')?.classList.toggle('hidden', !dairy.enabled);

  if (dairy.enabled) {
    const monthly = dairy.cows * dairy.monthlyRatePerCow;
    const herdEl = document.getElementById('dairyHerdKpi');
    if (herdEl) herdEl.textContent = String(dairy.cows);
    const moEl = document.getElementById('dairyMonthlyKpi');
    if (moEl) moEl.textContent = fmtMoneyShort(monthly);
    const lpEl = document.getElementById('dairyLastPaidKpi');
    if (lpEl) lpEl.textContent = dairy.lastPaidMonth || 'Not yet';

    const cowsInput = document.getElementById('dairyCowsInput');
    if (cowsInput && document.activeElement !== cowsInput) cowsInput.value = String(dairy.cows);
    const rateInput = document.getElementById('dairyMonthlyRateInput');
    if (rateInput && document.activeElement !== rateInput) rateInput.value = String(dairy.monthlyRatePerCow);

    const collectBtn = document.getElementById('btnCollectMilk');
    if (collectBtn) {
      collectBtn.disabled = dairy.cows <= 0;
      collectBtn.textContent = `Collect Monthly Milk Cheque (+${fmtMoney(monthly)})`;
    }

    updateSellDairyPreview();
  }
}

function updateLandPreview() {
  const acres = Math.max(0, Number(document.getElementById('landAcresInput')?.value) || 0);
  const cost = acres * LAND_PRICE_PER_ACRE;
  const sub = document.getElementById('landPreviewSub');
  const amt = document.getElementById('landPreviewAmount');
  const btn = document.getElementById('btnBuyLand');
  const unit = acres === 1 ? 'acre' : 'acres';
  if (sub) sub.textContent = `${fmtAcres(acres)} ${unit} @ $${LAND_PRICE_PER_ACRE.toLocaleString('en-US')}/acre`;
  if (amt) amt.textContent = cost > 0 ? fmtMoney(-cost) : '$0.00';
  if (btn) {
    btn.textContent = cost > 0
      ? `− Buy ${fmtAcres(acres)} ${acres === 1 ? 'Acre' : 'Acres'} (${fmtMoneyShort(-cost)})`
      : '− Buy Land';
  }
  document.querySelectorAll('[data-land-acres]').forEach((chip) => {
    chip.classList.toggle('active', Number(chip.dataset.landAcres) === acres);
  });
}

function renderBankTab() {
  const farm = getActiveFarm(appState);
  document.getElementById('bankBalanceBadge').textContent = fmtMoney(farm.cash);
  const acresBadge = document.getElementById('bankOwnedAcresBadge');
  if (acresBadge) {
    const ownedAcres = Number(farm.acres) || 0;
    acresBadge.textContent = `${fmtAcres(ownedAcres)} ${ownedAcres === 1 ? 'acre' : 'acres'} owned`;
  }
  updateLandPreview();

  const cats = CATEGORIES[selectedAdjKind];
  if (!cats.includes(selectedAdjCategory)) selectedAdjCategory = cats[0];

  const chips = document.getElementById('categoryChips');
  if (chips) {
    chips.innerHTML = cats
      .map((cat) => `<button type="button" class="chip ${cat === selectedAdjCategory ? 'active' : ''}" data-cat="${esc(cat)}">${esc(cat)}</button>`)
      .join('');
  }

  document.querySelectorAll('.adj-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.kind === selectedAdjKind);
  });

  const submitBtn = document.getElementById('btnAdjSubmit');
  if (submitBtn) {
    if (selectedAdjKind === 'spend') {
      submitBtn.textContent = '− Record Expense';
      submitBtn.className = 'btn btn-danger';
    } else {
      submitBtn.textContent = '+ Record Income';
      submitBtn.className = 'btn btn-primary';
    }
  }

  document.querySelectorAll('#ledgerFilters .chip').forEach((c) => {
    c.classList.toggle('active', c.dataset.filter === ledgerFilter);
  });

  const body = document.getElementById('ledgerBody');
  if (!body) return;

  const filtered = (farm.ledger || []).filter((e) => {
    if (ledgerFilter === 'all') return true;
    if (ledgerFilter === 'elevator') return e.type === 'elevator' || e.type === 'bin_sell';
    if (ledgerFilter === 'bins') return e.type === 'bin_in' || e.type === 'bin_sell';
    if (ledgerFilter === 'livestock') return e.type === 'logs_sell' || e.type === 'beef_sell' || e.type === 'dairy_milk' || e.type === 'dairy_sell';
    if (ledgerFilter === 'money') return e.type === 'equip_add' || e.type === 'equip_spend' || e.type === 'land_buy' || e.type === 'cash_set';
    return true;
  });

  if (filtered.length === 0) {
    body.innerHTML = `<tr><td colspan="5" class="muted" style="text-align:center;padding:20px">No entries yet. Log a truckload or adjust cash to get started.</td></tr>`;
    return;
  }

  body.innerHTML = filtered.map((e) => {
    let badgeClass = 'badge';
    let typeLabel = e.category || e.type;
    let details = '';
    let amtText = '';
    let amtClass = '';

    if (e.type === 'elevator' || e.type === 'bin_sell') {
      badgeClass = 'badge badge-green';
      typeLabel = e.type === 'bin_sell' ? 'Bin → Elevator' : 'Elevator Sale';
      const cropName = CROP_MAP[e.cropId]?.name || e.cropId;
      details = `${fmtBu(e.bushels)} bu ${cropName} @ $${Number(e.pricePerBu).toFixed(2)}/bu`;
      if (e.binName) details += ` (from ${e.binName})`;
      if (e.note) details += ` — ${e.note}`;
      amtText = fmtMoney(e.amount, true);
      amtClass = 'accent-green';
    } else if (e.type === 'bin_in') {
      badgeClass = 'badge badge-amber';
      typeLabel = 'Stored in Bin';
      const cropName = CROP_MAP[e.cropId]?.name || e.cropId;
      details = `${fmtBu(e.bushels)} bu ${cropName} → ${e.binName || 'Bin'}`;
      if (e.note) details += ` — ${e.note}`;
      amtText = '$0.00 (Stored)';
    } else if (e.type === 'logs_sell') {
      badgeClass = 'badge badge-green';
      typeLabel = 'Timber Logs';
      details = `${Number(e.count || 0).toLocaleString()} logs @ $${Number(e.unitPrice || 0).toFixed(2)}/log`;
      if (e.note) details += ` — ${e.note}`;
      amtText = fmtMoney(e.amount, true);
      amtClass = 'accent-green';
    } else if (e.type === 'beef_sell') {
      badgeClass = 'badge badge-green';
      typeLabel = 'Beef Cows';
      details = `${Number(e.count || 0).toLocaleString()} cow${e.count === 1 ? '' : 's'} @ ${fmtMoney(e.unitPrice)}/cow`;
      if (e.note) details += ` — ${e.note}`;
      amtText = fmtMoney(e.amount, true);
      amtClass = 'accent-green';
    } else if (e.type === 'dairy_milk') {
      badgeClass = 'badge badge-green';
      typeLabel = e.auto ? 'Auto Milk Cheque' : 'Milk Cheque';
      details = `${e.cows} dairy cow${e.cows === 1 ? '' : 's'} × ${fmtMoneyShort(e.monthlyRatePerCow)}/mo (${e.monthKey || e.dateStr})`;
      if (e.note) details += ` — ${e.note}`;
      amtText = fmtMoney(e.amount, true);
      amtClass = 'accent-green';
    } else if (e.type === 'dairy_sell') {
      badgeClass = 'badge badge-green';
      typeLabel = e.includeQuota ? 'Dairy + Quota' : 'Dairy Cows';
      details = `${e.count} cow${e.count === 1 ? '' : 's'} (${fmtMoneyShort(e.cowTotal)})`;
      if (e.includeQuota) {
        details += ` + ${e.quotaKg} kg/day quota (${fmtMoneyShort(e.quotaTotal)})`;
      }
      if (e.note) details += ` — ${e.note}`;
      amtText = fmtMoney(e.amount, true);
      amtClass = 'accent-green';
    } else if (e.type === 'equip_add') {
      badgeClass = 'badge badge-green';
      details = e.note || e.category || 'Added money';
      amtText = fmtMoney(e.amount, true);
      amtClass = 'accent-green';
    } else if (e.type === 'land_buy') {
      badgeClass = 'badge badge-red';
      typeLabel = 'Buy Land';
      const a = Number(e.acres) || 0;
      const ppa = Number(e.pricePerAcre || LAND_PRICE_PER_ACRE);
      details = `${fmtAcres(a)} ${a === 1 ? 'acre' : 'acres'} @ $${ppa.toLocaleString('en-US')}/acre`;
      if (e.note) details += ` — ${e.note}`;
      amtText = fmtMoney(e.amount);
      amtClass = 'error-text';
    } else if (e.type === 'equip_spend') {
      badgeClass = 'badge badge-red';
      details = e.note || e.category || 'Spent money';
      amtText = fmtMoney(e.amount);
      amtClass = 'error-text';
    } else if (e.type === 'cash_set') {
      badgeClass = 'badge';
      details = `${e.note || 'Balance set'} (${fmtMoney(e.prevCash)} → ${fmtMoney(e.newCash)})`;
      amtText = fmtMoney(e.amount, true);
    }

    return `
      <tr>
        <td style="white-space:nowrap">${esc(e.dateStr || '')}</td>
        <td><span class="${badgeClass}">${esc(typeLabel)}</span></td>
        <td>${esc(details)}</td>
        <td class="num ${amtClass}" style="font-weight:700">${esc(amtText)}</td>
        <td class="num"><button type="button" class="btn btn-ghost btn-sm" data-undo-entry="${esc(e.id)}">Undo</button></td>
      </tr>
    `;
  }).join('');
}

function renderFarmsModal() {
  const list = document.getElementById('farmsList');
  if (!list) return;
  list.innerHTML = appState.farms.map((f) => `
    <div class="farm-row">
      <input type="text" value="${esc(f.name)}" data-rename-input="${esc(f.id)}" aria-label="Farm name" />
      <button type="button" class="btn btn-secondary btn-sm" data-save-rename="${esc(f.id)}">Save</button>
      <button type="button" class="btn btn-ghost btn-sm" data-delete-farm="${esc(f.id)}" ${appState.farms.length <= 1 ? 'disabled' : ''}>Delete</button>
    </div>
  `).join('');
}

function getConditionBadgeClass(condition) {
  if (condition === 'New') return 'cond-new';
  if (condition === 'Used - Excellent') return 'cond-excellent';
  if (condition === 'Used - Good') return 'cond-good';
  return 'cond-fair';
}

function populateBrandFilter() {
  const select = document.getElementById('equipBrandFilter');
  if (!select || select.options.length > 0) return;
  select.innerHTML = [
    '<option value="all">All Brands</option>',
    ...EQUIPMENT_BRANDS.map((b) => `<option value="${esc(b)}">${esc(b)}</option>`),
  ].join('');
}

function renderEquipmentTab() {
  const farm = getActiveFarm(appState);
  const owned = farm.equipment || [];

  populateBrandFilter();

  const ownedByModel = new Map();
  const ownedByListing = new Map();
  for (const eq of owned) {
    if (eq.modelId) {
      ownedByModel.set(eq.modelId, (ownedByModel.get(eq.modelId) || 0) + 1);
    } else if (eq.listingId) {
      ownedByListing.set(eq.listingId, (ownedByListing.get(eq.listingId) || 0) + 1);
    }
  }

  const saleCountToday = dailyListings.filter((l) => l.onSale).length;
  document.getElementById('equipBrowseCount').textContent = String(dailyListings.length);
  document.getElementById('equipShedCount').textContent = String(owned.length);

  const saleTitle = document.getElementById('dailySalesTitle');
  if (saleTitle) {
    saleTitle.textContent = `12-Hour Equipment Sales (${formatReadableDate(todayStr)} • ${currentMarketSlot.label})`;
  }
  const saleSub = document.getElementById('dailySalesSub');
  if (saleSub) {
    saleSub.textContent = `${saleCountToday} vehicles are discounted 15%–35% right now — rotates every 12 hours at noon & midnight.`;
  }
  const saleBtn = document.getElementById('btnToggleSaleOnly');
  if (saleBtn) {
    saleBtn.classList.toggle('active', equipOnSaleOnly);
    saleBtn.textContent = equipOnSaleOnly
      ? `Showing Current Sales Only (${saleCountToday}) — Show All`
      : `Show Only Current Sales (${saleCountToday})`;
  }

  document.querySelectorAll('[data-equip-view]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.equipView === equipView);
  });
  document.getElementById('equipBrowseView')?.classList.toggle('hidden', equipView !== 'browse');
  document.getElementById('equipShedView')?.classList.toggle('hidden', equipView !== 'shed');

  // Search clear button
  document.getElementById('btnClearEquipSearch')?.classList.toggle('hidden', !equipQuery.trim());

  // Category chips
  const catWrap = document.getElementById('equipCategoryChips');
  if (catWrap) {
    const allCats = ['all', ...EQUIPMENT_CATEGORIES];
    catWrap.innerHTML = allCats
      .map((cat) => {
        const label = cat === 'all' ? 'All Categories' : cat;
        return `<button type="button" class="chip ${equipCategory === cat ? 'active' : ''}" data-equip-cat="${esc(cat)}">${esc(label)}</button>`;
      })
      .join('');
  }

  // Listings grid
  const matches = searchEquipmentListings(dailyListings, {
    query: equipQuery,
    category: equipCategory,
    brand: equipBrand,
    condition: equipCondition,
    onSaleOnly: equipOnSaleOnly,
    sort: equipSort,
  });

  const countEl = document.getElementById('equipResultCount');
  if (countEl) {
    countEl.textContent = `Showing ${matches.length} of ${dailyListings.length} listings`;
  }

  const grid = document.getElementById('equipGrid');
  if (grid) {
    if (matches.length === 0) {
      grid.innerHTML = `
        <div class="equip-empty">
          <h3>No matching equipment listings</h3>
          <p class="muted">Try clearing your search or choosing another brand or category.</p>
          <button type="button" class="btn btn-secondary btn-sm" id="btnResetEquipFilters">Reset All Filters</button>
        </div>
      `;
    } else {
      grid.innerHTML = matches
        .map((item) => {
          const brandColor = BRAND_COLORS[item.brand] || '#4ade80';
          const ownedCount =
            (item.modelId ? ownedByModel.get(item.modelId) || 0 : 0) +
            (ownedByListing.get(item.id) || 0);
          return `
            <article class="equip-card ${item.onSale ? 'on-sale' : ''}" style="--brand-color:${brandColor}">
              <div class="equip-card-top">
                <span class="equip-brand-tag">${esc(item.brand)} • ${esc(item.category)}</span>
                <div class="equip-badges">
                  ${item.onSale ? `<span class="sale-badge">ON SALE • ${item.discountPct}% OFF</span>` : ''}
                  ${ownedCount > 0 ? `<span class="badge badge-green">Owned ×${ownedCount}</span>` : ''}
                  <span class="cond-badge ${getConditionBadgeClass(item.condition)}">${esc(item.condition)}</span>
                </div>
              </div>

              <h4 class="equip-title">${esc(item.title)}</h4>
              <div class="equip-specs">${esc(item.specs)}</div>

              <div class="equip-meta-strip">
                <span>${esc(item.year)} • ${esc(item.usage)}</span>
                <span>${esc(item.location)}</span>
              </div>

              <div class="equip-price-row">
                <div class="equip-price-stack">
                  <div class="equip-price ${item.onSale ? 'sale-price' : ''}">${fmtMoneyShort(item.price)}</div>
                  ${item.onSale ? `<span class="equip-old-price">${fmtMoneyShort(item.regularPrice)}</span>` : ''}
                </div>
                <span class="muted small">${item.onSale ? "Today's Deal" : 'Lot Price'} • −${item.depreciationPct}% off lot</span>
              </div>

              <div class="equip-actions">
                <button type="button" class="btn btn-danger btn-sm" data-buy-listing="${esc(item.id)}">
                  Buy (−${fmtMoneyShort(item.price)})
                </button>
                <button type="button" class="btn btn-primary btn-sm" data-sell-listing="${esc(item.id)}">
                  Sell (+${fmtMoneyShort(item.sellPrice)})
                </button>
              </div>
            </article>
          `;
        })
        .join('');
    }
  }

  // My Equipment Shed view
  const totalValue = owned.reduce((sum, eq) => sum + getOwnedResalePrice(eq), 0);
  document.getElementById('shedTotalUnits').textContent = `${owned.length} unit${owned.length === 1 ? '' : 's'}`;
  document.getElementById('shedTotalValue').textContent = fmtMoneyShort(totalValue);

  const shedGrid = document.getElementById('shedGrid');
  if (shedGrid) {
    if (owned.length === 0) {
      shedGrid.innerHTML = `
        <div class="equip-empty">
          <h3>Your equipment shed is empty</h3>
          <p class="muted">Buy tractors, combines, grain semis, or augers from the MarketBook listings to build out ${esc(farm.name)}'s fleet.</p>
          <button type="button" class="btn btn-primary btn-sm" id="btnEmptyShedBrowse">Browse MarketBook</button>
        </div>
      `;
    } else {
      shedGrid.innerHTML = owned
        .map((eq) => {
          const brandColor = BRAND_COLORS[eq.brand] || '#4ade80';
          const resale = getOwnedResalePrice(eq);
          const dropPct = eq.purchasePrice > 0
            ? Math.round((1 - resale / eq.purchasePrice) * 100)
            : Math.round((1 - getResaleRate(eq.condition)) * 100);
          return `
            <article class="equip-card" style="--brand-color:${brandColor}">
              <div class="equip-card-top">
                <span class="equip-brand-tag">${esc(eq.brand || 'Equipment')} • ${esc(eq.category || 'Farm Gear')}</span>
                <span class="cond-badge ${getConditionBadgeClass(eq.condition)}">${esc(eq.condition || 'Used')}</span>
              </div>

              <h4 class="equip-title">${esc(eq.title)}</h4>
              <div class="equip-specs">${esc(eq.specs || '')}</div>

              <div class="equip-meta-strip">
                <span>${eq.year ? esc(eq.year) : '—'}</span>
                <span>Bought ${esc(eq.purchasedAt || '')}</span>
              </div>

              <div class="equip-price-row">
                <div class="equip-price-stack">
                  <div class="equip-price">${fmtMoneyShort(resale)}</div>
                  <span class="muted small">Paid ${fmtMoneyShort(eq.purchasePrice)}</span>
                </div>
                <span class="muted small">Resale (−${dropPct}% off lot)</span>
              </div>

              <button type="button" class="btn btn-primary btn-sm full-width" data-sell-owned="${esc(eq.id)}">
                Sell from Shed (+${fmtMoneyShort(resale)})
              </button>
            </article>
          `;
        })
        .join('');
    }
  }
}

function renderAuctionsTab() {
  const farm = getActiveFarm(appState);
  const nowMs = getSyncedNowMs();
  const roomInput = document.getElementById('auctionRoomInput');
  if (roomInput && document.activeElement !== roomInput) {
    roomInput.value = appState.auctions?.roomCode || AUCTION_SYNC_CONFIG.defaultRoom;
  }
  updateAuctionSyncPill();

  const myKey = `${localClientId}:${farm.id}`;
  const grid = document.getElementById('auctionGrid');
  if (grid) {
    grid.innerHTML = currentAuctionLots
      .map((lot) => {
        const brandColor = BRAND_COLORS[lot.brand] || '#eab308';
        const userBids = appState.auctions?.bids?.[lot.lotId] || [];
        const st = resolveAuctionLotState(lot, userBids, nowMs, localClientId);
        const myBid = st.userHighestBidByKey?.[myKey] || 0;
        const isWinning = isMyWinningBid(st, farm.id);
        const isOutbid = !isWinning && myBid > 0;
        const isOtherPlayerLeading = Boolean(st.highBidder?.isUser && !isWinning);

        let cardClass = 'auction-card';
        let statusBadge = '<span class="badge">NO BIDS YET</span>';
        if (isWinning) {
          cardClass += ' is-winning';
          statusBadge = '<span class="badge badge-green">WINNING (YOU)</span>';
        } else if (isOutbid) {
          cardClass += ' is-outbid';
          statusBadge = '<span class="badge badge-red">OUTBID!</span>';
        } else if (isOtherPlayerLeading) {
          statusBadge = '<span class="badge badge-blue">PLAYER LEADING</span>';
        } else if (st.highBidder) {
          statusBadge = '<span class="badge badge-amber">AI LEADING</span>';
        }

        const displayPrice = st.currentBid > 0 ? st.currentBid : lot.openingBid;
        const priceLabel = st.currentBid > 0 ? `Current Bid (${st.bidCount})` : 'Opening Bid';
        const leaderLine = st.highBidder
          ? `High bidder: <strong>${esc(st.highBidder.name)}</strong>`
          : 'No bids yet — open cheap!';

        const recentBids = st.history.slice(-4).reverse();
        const historyHtml = recentBids.length > 0
          ? `<div class="auction-history">
               ${recentBids.map((h) => {
                 const isMine = h.isUser && (h.clientId || localClientId) === localClientId && h.farmId === farm.id;
                 const rowCls = isMine ? 'is-user' : '';
                 const tag = h.isUser && !isMine ? ' (Player)' : '';
                 return `
                 <div class="auction-history-row ${rowCls}">
                   <span>${esc(h.bidderName)}${tag} • ${esc(fmtAuctionTime(h.atMs))}</span>
                   <strong>${fmtMoneyShort(h.amount)}</strong>
                 </div>`;
               }).join('')}
             </div>`
          : `<div class="auction-history"><div class="auction-history-row"><span>Be the first bidder on this lot!</span><span>+${fmtMoneyShort(lot.bidIncrement)} inc</span></div></div>`;

        return `
          <article class="${cardClass}" style="--brand-color:${brandColor}">
            <div class="equip-card-top">
              <span class="equip-brand-tag">${esc(lot.brand)} • ${esc(lot.category)}</span>
              <div class="equip-badges">
                ${statusBadge}
                <span class="cond-badge ${getConditionBadgeClass(lot.condition)}">${esc(lot.condition)}</span>
              </div>
            </div>

            <h4 class="equip-title">${esc(lot.title)}</h4>
            <div class="equip-specs">${esc(lot.specs)}</div>

            <div class="equip-meta-strip">
              <span>${esc(lot.year)} • ${esc(lot.usage)}</span>
              <span>${esc(lot.location)} • Est. ${fmtMoneyShort(lot.marketPrice)}</span>
            </div>

            <div class="auction-bid-box">
              <div>
                <div class="kpi-label">${esc(priceLabel)}</div>
                <div class="auction-current-price">${fmtMoneyShort(displayPrice)}</div>
              </div>
              <div style="text-align:right">
                <div class="small muted">${leaderLine}</div>
                <div class="small muted">Next min: <strong>${fmtMoneyShort(st.minNextBid)}</strong> (+${fmtMoneyShort(lot.bidIncrement)})</div>
              </div>
            </div>

            ${historyHtml}

            <button
              type="button"
              class="btn ${isWinning ? 'btn-secondary' : 'btn-primary'} btn-sm full-width"
              data-quick-bid="${esc(lot.lotId)}"
              ${isWinning ? 'disabled' : ''}
            >
              ${isWinning ? "You're Winning!" : `Quick Bid ${fmtMoneyShort(st.minNextBid)}`}
            </button>

            <form class="auction-bid-form" data-custom-bid-form="${esc(lot.lotId)}">
              <input
                type="number"
                min="${st.minNextBid}"
                step="1"
                placeholder="Custom bid ($${st.minNextBid.toLocaleString()}+)"
                data-custom-bid-input="${esc(lot.lotId)}"
                aria-label="Custom bid for ${esc(lot.title)}"
                ${isWinning ? 'disabled' : ''}
              />
              <button type="submit" class="btn btn-secondary btn-sm" ${isWinning ? 'disabled' : ''}>Bid</button>
            </form>
          </article>
        `;
      })
      .join('');
  }

  const resultsSection = document.getElementById('auctionResultsSection');
  const resultsList = document.getElementById('auctionResultsList');
  const settledRecords = Object.values(appState.auctions?.settled || {})
    .sort((a, b) => String(b.settledAt || '').localeCompare(String(a.settledAt || '')));

  resultsSection?.classList.toggle('hidden', settledRecords.length === 0);
  if (resultsList && settledRecords.length > 0) {
    resultsList.innerHTML = settledRecords
      .map((rec) => {
        const won = rec.outcome === 'won';
        const badge = won
          ? '<span class="badge badge-green">WON</span>'
          : '<span class="badge badge-red">LOST</span>';
        const info = won
          ? `Won by <strong>${esc(rec.winnerName)}</strong> — <strong class="error-text">-${fmtMoneyShort(rec.finalBid)}</strong> deducted from bank &amp; added to Shed (est. ${fmtMoneyShort(rec.marketPrice)})`
          : `Sold to <strong>${esc(rec.winnerName)}</strong> for ${fmtMoneyShort(rec.finalBid)} (no charge to you)`;
        return `
          <div class="auction-result-row">
            <div>
              ${badge}
              <strong style="margin-left:6px">${esc(rec.title)}</strong>
              <span class="muted small" style="margin-left:8px">${esc(rec.category || '')}</span>
            </div>
            <div class="small muted">${info}</div>
          </div>
        `;
      })
      .join('');
  }
}

function renderAll() {
  checkLockState();
  renderHeader();
  renderCropBoard();
  renderDispatchForm();
  renderSummaryAndBreakdown();
  renderBinsTab();
  renderLivestockTab();
  renderEquipmentTab();
  renderAuctionsTab();
  renderBankTab();
}

function switchTab(tabId) {
  activeTab = tabId;
  document.querySelectorAll('.tab').forEach((t) => {
    const active = t.dataset.tab === tabId;
    t.classList.toggle('active', active);
    t.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabId}`);
  });
  if (tabId === 'bins') renderBinsTab();
  if (tabId === 'livestock') renderLivestockTab();
  if (tabId === 'equipment') renderEquipmentTab();
  if (tabId === 'auctions') {
    renderAuctionsTab();
    syncAuctionBidsFromServer({ silent: true });
  }
  if (tabId === 'bank') renderBankTab();
}

function updateSellBinPreview() {
  if (!pendingSellBinId) return;
  const farm = getActiveFarm(appState);
  const bin = farm.bins.find((b) => b.id === pendingSellBinId);
  if (!bin || !bin.cropId) return;
  const raw = Math.max(0, Number(document.getElementById('sellBinBushels').value) || 0);
  const sold = Math.min(raw, bin.bushels);
  const price = dailyPrices[bin.cropId].price;
  document.getElementById('sellBinPreviewSub').textContent =
    `${fmtBu(sold)} bu ${CROP_MAP[bin.cropId].name} @ $${price.toFixed(2)}/bu`;
  document.getElementById('sellBinPreviewAmount').textContent = fmtMoney(sold * price, true);
}

function wireEvents() {
  // Tabs
  document.querySelectorAll('.tab').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Header controls
  document.getElementById('farmSelect').addEventListener('change', (e) => {
    const res = selectFarm(appState, e.target.value);
    if (res.ok) {
      saveState(res.state);
      renderAll();
      showToast(`Switched to ${getActiveFarm(appState).name}.`);
    }
  });

  document.getElementById('cashPill').addEventListener('click', () => switchTab('bank'));

  document.getElementById('btnManageFarms').addEventListener('click', () => {
    document.getElementById('farmsModalError').classList.add('hidden');
    renderFarmsModal();
    openModal('farmsModal');
  });

  document.getElementById('btnOpenShare').addEventListener('click', () => {
    checkLockState();
    updateShortLinkBox();
    openModal('shareModal');
  });

  document.getElementById('btnCopyShortLink').addEventListener('click', async () => {
    const shortUrl = getShortShareUrl();
    const box = document.getElementById('shortLinkBox');
    if (box) box.value = shortUrl;
    if (window.location.protocol === 'file:') {
      box?.select();
      showToast('Send floor-farm-tracker.html or use the published link.');
      return;
    }
    try {
      await navigator.clipboard.writeText(shortUrl);
      showToast('Short link copied!');
    } catch {
      box?.select();
      showToast('Select and copy the short link above.');
    }
  });

  // Close modal buttons & backdrop click
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
  });
  document.querySelectorAll('.modal').forEach((modal) => {
    modal.addEventListener('click', (e) => {
      if (e.target === modal) modal.classList.add('hidden');
    });
  });

  // Crop cards & pills
  document.getElementById('cropBoardGrid').addEventListener('click', (e) => {
    const card = e.target.closest('[data-crop-card]');
    if (!card) return;
    selectedCropId = card.dataset.cropCard;
    renderCropBoard();
    renderDispatchForm();
  });

  document.getElementById('cropSelectPills').addEventListener('click', (e) => {
    const pill = e.target.closest('[data-crop-pill]');
    if (!pill) return;
    selectedCropId = pill.dataset.cropPill;
    renderCropBoard();
    renderDispatchForm();
  });

  // Truckload form
  document.getElementById('loadBushels').addEventListener('input', updateLoadPreview);
  document.querySelectorAll('#loadForm .chip[data-bu]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('loadBushels').value = chip.dataset.bu;
      updateLoadPreview();
    });
  });

  document.querySelectorAll('.dest-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedDest = btn.dataset.dest;
      renderDispatchForm();
    });
  });

  document.getElementById('loadBinSelect').addEventListener('change', (e) => {
    if (selectedDest === 'bin_to_elevator') {
      const farm = getActiveFarm(appState);
      const bin = farm.bins.find((b) => b.id === e.target.value);
      if (bin && bin.bushels > 0 && bin.cropId && CROP_MAP[bin.cropId] && bin.cropId !== selectedCropId) {
        selectedCropId = bin.cropId;
        document.querySelectorAll('.crop-pill').forEach((p) => {
          p.classList.toggle('active', p.dataset.cropPill === selectedCropId);
        });
        renderCropBoard();
      }
    }
    updateLoadPreview();
  });
  document.getElementById('binMixConfirm').addEventListener('change', updateLoadPreview);

  document.getElementById('loadForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const farm = getActiveFarm(appState);
    const bushels = Number(document.getElementById('loadBushels').value);
    const note = document.getElementById('loadNote').value;

    if (selectedDest === 'elevator') {
      const price = dailyPrices[selectedCropId].price;
      const res = logElevatorLoad(appState, farm.id, {
        cropId: selectedCropId,
        bushels,
        pricePerBu: price,
        dateStr: todayStr,
        note,
      });
      if (!res.ok) {
        showToast(res.error, true);
        return;
      }
      saveState(res.state);
      document.getElementById('loadNote').value = '';
      renderAll();
      showToast(`Sold ${fmtBu(bushels)} bu ${CROP_MAP[selectedCropId].name} for ${fmtMoney(res.entry.amount)}!`);
    } else if (selectedDest === 'bin_to_elevator') {
      const binId = document.getElementById('loadBinSelect').value;
      const bin = farm.bins.find((b) => b.id === binId);
      if (!bin || bin.bushels <= 0 || !bin.cropId || !CROP_MAP[bin.cropId]) {
        showToast('No grain in the selected home bin.', true);
        return;
      }
      const price = dailyPrices[bin.cropId].price;
      const res = sellFromBin(appState, farm.id, {
        binId: bin.id,
        bushels,
        pricePerBu: price,
        dateStr: todayStr,
        note,
      });
      if (!res.ok) {
        showToast(res.error, true);
        return;
      }
      saveState(res.state);
      document.getElementById('loadNote').value = '';
      renderAll();
      showToast(`Hauled ${fmtBu(res.entry.bushels)} bu ${CROP_MAP[res.entry.cropId].name} from ${bin.name} to Elevator for +${fmtMoney(res.entry.amount)}!`);
    } else {
      const binId = document.getElementById('loadBinSelect').value;
      const allowMix = document.getElementById('binMixConfirm').checked;
      const res = logHomeBinLoad(appState, farm.id, {
        cropId: selectedCropId,
        bushels,
        binId,
        dateStr: todayStr,
        note,
        allowMix,
      });
      if (!res.ok) {
        showToast(res.error, true);
        return;
      }
      saveState(res.state);
      document.getElementById('loadNote').value = '';
      document.getElementById('binMixConfirm').checked = false;
      renderAll();
      if (res.allocations && res.allocations.length > 1) {
        const desc = res.allocations.map((a) => `${fmtBu(a.bushels)} bu → ${a.binName}`).join(', ');
        showToast(`Stored ${fmtBu(bushels)} bu ${CROP_MAP[selectedCropId].name} (${desc}).`);
      } else {
        showToast(`Stored ${fmtBu(bushels)} bu ${CROP_MAP[selectedCropId].name} in ${res.entry.binName} ($0 payout).`);
      }
    }
  });

  // Home Bins controls
  document.getElementById('btnBinMinus').addEventListener('click', () => {
    const inp = document.getElementById('binCountInput');
    inp.value = String(Math.max(1, (Number(inp.value) || 1) - 1));
  });
  document.getElementById('btnBinPlus').addEventListener('click', () => {
    const inp = document.getElementById('binCountInput');
    inp.value = String(Math.min(30, (Number(inp.value) || 1) + 1));
  });
  document.getElementById('btnApplyBinCount').addEventListener('click', () => {
    const farm = getActiveFarm(appState);
    const errEl = document.getElementById('binToolbarError');
    const desired = Number(document.getElementById('binCountInput').value);
    const res = setBinCount(appState, farm.id, desired);
    if (!res.ok) {
      errEl.textContent = res.error;
      errEl.classList.remove('hidden');
      showToast(res.error, true);
      return;
    }
    errEl.classList.add('hidden');
    saveState(res.state);
    renderAll();
    showToast(`Updated home bins to ${getActiveFarm(appState).bins.length}.`);
  });

  document.getElementById('binsGrid').addEventListener('click', (e) => {
    const farm = getActiveFarm(appState);
    const sellBtn = e.target.closest('[data-sell-bin]');
    if (sellBtn) {
      const bin = farm.bins.find((b) => b.id === sellBtn.dataset.sellBin);
      if (!bin || !bin.cropId) return;
      pendingSellBinId = bin.id;
      document.getElementById('sellBinTitle').textContent = `Haul from ${bin.name} to Elevator`;
      document.getElementById('sellBinInfo').textContent =
        `Currently storing ${fmtBu(bin.bushels)} bu of ${CROP_MAP[bin.cropId].name} (${bin.loads} load${bin.loads === 1 ? '' : 's'}).`;
      document.getElementById('sellBinBushels').value = String(Math.min(DEFAULT_BUSHELS, Math.round(bin.bushels)));
      document.getElementById('sellBinNote').value = '';
      updateSellBinPreview();
      openModal('sellBinModal');
      return;
    }

    const editBtn = e.target.closest('[data-edit-bin]');
    if (editBtn) {
      const bin = farm.bins.find((b) => b.id === editBtn.dataset.editBin);
      if (!bin) return;
      pendingEditBinId = bin.id;
      document.getElementById('editBinName').value = bin.name;
      document.getElementById('editBinCap').value = String(bin.capacityBu);
      openModal('editBinModal');
      return;
    }

    const emptyBtn = e.target.closest('[data-empty-bin]');
    if (emptyBtn) {
      const bin = farm.bins.find((b) => b.id === emptyBtn.dataset.emptyBin);
      if (!bin) return;
      const res = emptyBin(appState, farm.id, bin.id);
      if (res.ok) {
        saveState(res.state);
        renderAll();
        showToast(`${bin.name} cleared.`);
      }
      return;
    }

    const fillBtn = e.target.closest('[data-fill-bin]');
    if (fillBtn) {
      selectedDest = 'bin';
      switchTab('elevator');
      renderDispatchForm();
      document.getElementById('loadBinSelect').value = fillBtn.dataset.fillBin;
      updateLoadPreview();
    }
  });

  // Sell Bin modal
  document.getElementById('sellBinBushels').addEventListener('input', updateSellBinPreview);
  document.getElementById('sellBinQuickLoad').addEventListener('click', () => {
    const farm = getActiveFarm(appState);
    const bin = farm.bins.find((b) => b.id === pendingSellBinId);
    if (!bin) return;
    document.getElementById('sellBinBushels').value = String(Math.min(DEFAULT_BUSHELS, Math.round(bin.bushels)));
    updateSellBinPreview();
  });
  document.getElementById('sellBinQuickAll').addEventListener('click', () => {
    const farm = getActiveFarm(appState);
    const bin = farm.bins.find((b) => b.id === pendingSellBinId);
    if (!bin) return;
    document.getElementById('sellBinBushels').value = String(Math.round(bin.bushels));
    updateSellBinPreview();
  });
  document.getElementById('sellBinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const farm = getActiveFarm(appState);
    const bin = farm.bins.find((b) => b.id === pendingSellBinId);
    if (!bin || !bin.cropId) return;
    const bushels = Number(document.getElementById('sellBinBushels').value);
    const note = document.getElementById('sellBinNote').value;
    const price = dailyPrices[bin.cropId].price;
    const res = sellFromBin(appState, farm.id, {
      binId: bin.id,
      bushels,
      pricePerBu: price,
      dateStr: todayStr,
      note,
    });
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    closeModal('sellBinModal');
    renderAll();
    showToast(`Sold ${fmtBu(res.entry.bushels)} bu from ${bin.name} for ${fmtMoney(res.entry.amount)}!`);
  });

  // Edit Bin modal
  document.getElementById('editBinForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const farm = getActiveFarm(appState);
    const res = updateBinMeta(appState, farm.id, pendingEditBinId, {
      name: document.getElementById('editBinName').value,
      capacityBu: document.getElementById('editBinCap').value,
    });
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    closeModal('editBinModal');
    renderAll();
    showToast('Bin updated.');
  });

  // Logs & Livestock Tab Events
  document.getElementById('logsCount')?.addEventListener('input', updateLogsPreview);
  document.querySelectorAll('[data-logs-qty]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('logsCount').value = chip.dataset.logsQty;
      updateLogsPreview();
    });
  });
  document.getElementById('logsForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const farm = getActiveFarm(appState);
    const count = Number(document.getElementById('logsCount').value);
    const note = document.getElementById('logsNote').value;
    const res = sellLogs(appState, farm.id, {
      count,
      pricePerLog: dailyCommodities.logs.price,
      dateStr: todayStr,
      note,
    });
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    document.getElementById('logsNote').value = '';
    renderAll();
    showToast(`Sold ${res.entry.count} logs for +${fmtMoney(res.entry.amount)}!`);
  });

  document.getElementById('beefCount')?.addEventListener('input', updateBeefPreview);
  document.querySelectorAll('[data-beef-qty]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.getElementById('beefCount').value = chip.dataset.beefQty;
      updateBeefPreview();
    });
  });
  document.getElementById('beefForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const farm = getActiveFarm(appState);
    const count = Number(document.getElementById('beefCount').value);
    const note = document.getElementById('beefNote').value;
    const res = sellBeefCows(appState, farm.id, {
      count,
      pricePerCow: dailyCommodities.beef.price,
      dateStr: todayStr,
      note,
    });
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    document.getElementById('beefNote').value = '';
    renderAll();
    showToast(`Sold ${res.entry.count} beef cow${res.entry.count === 1 ? '' : 's'} for +${fmtMoney(res.entry.amount)}!`);
  });

  document.getElementById('dairyEnabledToggle')?.addEventListener('change', (e) => {
    const farm = getActiveFarm(appState);
    const res = updateDairyConfig(appState, farm.id, {
      enabled: e.target.checked,
      currentMonth: getMonthKey(todayStr),
    });
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    renderAll();
    showToast(e.target.checked ? `Dairy cows enabled for ${farm.name}!` : `Dairy cows disabled for ${farm.name}.`);
  });

  document.getElementById('btnDairyAdd5')?.addEventListener('click', () => {
    const inp = document.getElementById('dairyCowsInput');
    inp.value = String((Number(inp.value) || 0) + 5);
  });
  document.getElementById('btnDairyAdd10')?.addEventListener('click', () => {
    const inp = document.getElementById('dairyCowsInput');
    inp.value = String((Number(inp.value) || 0) + 10);
  });

  document.getElementById('dairyConfigForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const farm = getActiveFarm(appState);
    const res = updateDairyConfig(appState, farm.id, {
      enabled: true,
      cows: document.getElementById('dairyCowsInput').value,
      monthlyRatePerCow: document.getElementById('dairyMonthlyRateInput').value,
      currentMonth: getMonthKey(todayStr),
    });
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    renderAll();
    showToast(`Saved dairy herd: ${res.dairy.cows} cows @ ${fmtMoneyShort(res.dairy.monthlyRatePerCow)}/mo.`);
  });

  document.getElementById('btnCollectMilk')?.addEventListener('click', () => {
    const farm = getActiveFarm(appState);
    const res = collectDairyMilk(appState, farm.id, {
      dateStr: todayStr,
      monthKey: getMonthKey(todayStr),
    });
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    renderAll();
    showToast(`Collected milk cheque: +${fmtMoney(res.entry.amount)} for ${res.entry.cows} cows!`);
  });

  document.getElementById('sellDairyCount')?.addEventListener('input', updateSellDairyPreview);
  document.getElementById('sellDairyIncludeQuota')?.addEventListener('change', updateSellDairyPreview);
  document.querySelectorAll('[data-dairy-sell-qty]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const farm = getActiveFarm(appState);
      const val = chip.dataset.dairySellQty === 'all'
        ? Math.max(1, farm.dairy?.cows || 0)
        : Number(chip.dataset.dairySellQty);
      document.getElementById('sellDairyCount').value = String(val);
      updateSellDairyPreview();
    });
  });

  document.getElementById('sellDairyForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const farm = getActiveFarm(appState);
    const count = Number(document.getElementById('sellDairyCount').value);
    const includeQuota = Boolean(document.getElementById('sellDairyIncludeQuota').checked);
    const note = document.getElementById('sellDairyNote').value;
    const res = sellDairyCows(appState, farm.id, {
      count,
      cowPrice: dailyCommodities.dairyCow.price,
      includeQuota,
      quotaPerCow: 1,
      quotaPricePerKg: dailyCommodities.dairyQuota.price,
      dateStr: todayStr,
      note,
    });
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    document.getElementById('sellDairyNote').value = '';
    renderAll();
    const qText = res.entry.includeQuota ? ` + ${res.entry.quotaKg} kg/day quota` : '';
    showToast(`Sold ${res.entry.count} dairy cow${res.entry.count === 1 ? '' : 's'}${qText} for +${fmtMoney(res.entry.amount)}!`);
  });

  // Equipment Market (MarketBook-style)
  document.querySelectorAll('[data-equip-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      equipView = btn.dataset.equipView;
      renderEquipmentTab();
    });
  });

  document.getElementById('btnBackToMarket').addEventListener('click', () => {
    equipView = 'browse';
    renderEquipmentTab();
  });

  document.getElementById('btnToggleSaleOnly').addEventListener('click', () => {
    equipOnSaleOnly = !equipOnSaleOnly;
    renderEquipmentTab();
  });

  document.getElementById('equipSearch').addEventListener('input', (e) => {
    equipQuery = e.target.value;
    renderEquipmentTab();
  });

  document.getElementById('btnClearEquipSearch').addEventListener('click', () => {
    equipQuery = '';
    document.getElementById('equipSearch').value = '';
    renderEquipmentTab();
  });

  document.getElementById('equipBrandFilter').addEventListener('change', (e) => {
    equipBrand = e.target.value;
    renderEquipmentTab();
  });

  document.getElementById('equipConditionFilter').addEventListener('change', (e) => {
    equipCondition = e.target.value;
    renderEquipmentTab();
  });

  document.getElementById('equipSort').addEventListener('change', (e) => {
    equipSort = e.target.value;
    renderEquipmentTab();
  });

  document.getElementById('equipCategoryChips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-equip-cat]');
    if (!chip) return;
    equipCategory = chip.dataset.equipCat;
    renderEquipmentTab();
  });

  document.getElementById('equipGrid').addEventListener('click', (e) => {
    const resetBtn = e.target.closest('#btnResetEquipFilters');
    if (resetBtn) {
      equipQuery = '';
      equipCategory = 'all';
      equipBrand = 'all';
      equipCondition = 'all';
      equipOnSaleOnly = false;
      equipSort = 'sale-first';
      document.getElementById('equipSearch').value = '';
      document.getElementById('equipBrandFilter').value = 'all';
      document.getElementById('equipConditionFilter').value = 'all';
      document.getElementById('equipSort').value = 'sale-first';
      renderEquipmentTab();
      return;
    }

    const buyBtn = e.target.closest('[data-buy-listing]');
    if (buyBtn) {
      const item = dailyListings.find((l) => l.id === buyBtn.dataset.buyListing);
      if (!item) return;
      const farm = getActiveFarm(appState);
      const res = buyEquipment(appState, farm.id, {
        listingId: item.id,
        modelId: item.modelId,
        title: item.title,
        brand: item.brand,
        category: item.category,
        year: item.year,
        condition: item.condition,
        specs: item.specs,
        price: item.price,
        dateStr: todayStr,
      });
      if (!res.ok) {
        showToast(res.error, true);
        return;
      }
      saveState(res.state);
      renderAll();
      showToast(`Bought ${item.title} for ${fmtMoneyShort(item.price)} (resale value now ${fmtMoneyShort(res.item.resalePrice)}).`);
      return;
    }

    const sellBtn = e.target.closest('[data-sell-listing]');
    if (sellBtn) {
      const item = dailyListings.find((l) => l.id === sellBtn.dataset.sellListing);
      if (!item) return;
      const farm = getActiveFarm(appState);
      const res = sellEquipment(appState, farm.id, {
        listingId: item.id,
        modelId: item.modelId,
        title: item.title,
        brand: item.brand,
        category: item.category,
        year: item.year,
        condition: item.condition,
        specs: item.specs,
        price: item.sellPrice,
        dateStr: todayStr,
      });
      if (!res.ok) {
        showToast(res.error, true);
        return;
      }
      saveState(res.state);
      renderAll();
      const extra = res.removedEquipment ? ' (removed from shed)' : '';
      showToast(`Sold ${item.title} for +${fmtMoneyShort(item.sellPrice)}${extra}!`);
    }
  });

  document.getElementById('shedGrid').addEventListener('click', (e) => {
    if (e.target.closest('#btnEmptyShedBrowse')) {
      equipView = 'browse';
      renderEquipmentTab();
      return;
    }

    const sellOwnedBtn = e.target.closest('[data-sell-owned]');
    if (!sellOwnedBtn) return;
    const farm = getActiveFarm(appState);
    const owned = (farm.equipment || []).find((eq) => eq.id === sellOwnedBtn.dataset.sellOwned);
    if (!owned) return;
    const resale = getOwnedResalePrice(owned);
    const res = sellEquipment(appState, farm.id, {
      ownedId: owned.id,
      listingId: owned.listingId,
      modelId: owned.modelId,
      title: owned.title,
      brand: owned.brand,
      category: owned.category,
      year: owned.year,
      condition: owned.condition,
      specs: owned.specs,
      price: resale,
      dateStr: todayStr,
    });
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    renderAll();
    showToast(`Sold ${owned.title} from shed for +${fmtMoneyShort(resale)}!`);
  });

  // Live 12-Hour Auctions
  document.getElementById('auctionRoomForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const raw = document.getElementById('auctionRoomInput')?.value || '';
    const res = setAuctionRoomCode(appState, raw);
    saveState(res.state);
    prevOutbidLotIds = new Set();
    auctionSyncState = 'connecting';
    renderHeader();
    renderAuctionsTab();
    showToast(`Joined live auction room "${res.roomCode}"!`);
    syncAuctionBidsFromServer({ silent: false });
  });

  document.getElementById('btnSyncAuctionsNow')?.addEventListener('click', () => {
    syncAuctionBidsFromServer({ silent: false });
  });

  document.getElementById('btnCopyRoomLink')?.addEventListener('click', async () => {
    const room = appState.auctions?.roomCode || AUCTION_SYNC_CONFIG.defaultRoom;
    const base = window.location.href.split('?')[0].split('#')[0];
    const inviteUrl = `${base}?room=${encodeURIComponent(room)}`;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      showToast(`Copied invite link for room "${room}"!`);
    } catch {
      window.prompt('Copy this auction invite link:', inviteUrl);
    }
  });

  document.getElementById('auctionGrid')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-quick-bid]');
    if (!btn) return;
    const lotId = btn.dataset.quickBid;
    const lot = currentAuctionLots.find((l) => l.lotId === lotId);
    if (!lot) return;
    const nowMs = getSyncedNowMs();
    const st = resolveAuctionLotState(lot, appState.auctions?.bids?.[lotId] || [], nowMs, localClientId);
    const farm = getActiveFarm(appState);
    const res = placeAuctionBid(appState, farm.id, lot, st.minNextBid, nowMs, localClientId);
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    renderHeader();
    renderAuctionsTab();
    showToast(`Bid placed: ${fmtMoneyShort(res.bid.amount)} on ${lot.title}!`);
    const room = appState.auctions?.roomCode || AUCTION_SYNC_CONFIG.defaultRoom;
    const pushKey = makeBidSyncKey(lot.lotId, res.bid.clientId, res.bid.farmId, res.bid.amount, res.bid.atMs);
    inFlightPushKeys.add(pushKey);
    let pushRes;
    try {
      pushRes = await pushRemoteAuctionBid(room, lot, res.bid);
    } finally {
      inFlightPushKeys.delete(pushKey);
    }
    auctionSyncState = pushRes.ok ? 'online' : 'offline';
    updateAuctionSyncPill();
    if (pushRes.ok) syncAuctionBidsFromServer({ silent: true });
  });

  document.getElementById('auctionGrid')?.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-custom-bid-form]');
    if (!form) return;
    e.preventDefault();
    const lotId = form.dataset.customBidForm;
    const lot = currentAuctionLots.find((l) => l.lotId === lotId);
    if (!lot) return;
    const inp = form.querySelector('[data-custom-bid-input]');
    const amt = Number(inp?.value);
    const farm = getActiveFarm(appState);
    const res = placeAuctionBid(appState, farm.id, lot, amt, getSyncedNowMs(), localClientId);
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    renderHeader();
    renderAuctionsTab();
    showToast(`Custom bid placed: ${fmtMoneyShort(res.bid.amount)} on ${lot.title}!`);
    const room = appState.auctions?.roomCode || AUCTION_SYNC_CONFIG.defaultRoom;
    const pushKey = makeBidSyncKey(lot.lotId, res.bid.clientId, res.bid.farmId, res.bid.amount, res.bid.atMs);
    inFlightPushKeys.add(pushKey);
    let pushRes;
    try {
      pushRes = await pushRemoteAuctionBid(room, lot, res.bid);
    } finally {
      inFlightPushKeys.delete(pushKey);
    }
    auctionSyncState = pushRes.ok ? 'online' : 'offline';
    updateAuctionSyncPill();
    if (pushRes.ok) syncAuctionBidsFromServer({ silent: true });
  });

  // Bank & Equipment tab
  document.getElementById('landAcresInput')?.addEventListener('input', updateLandPreview);
  document.querySelectorAll('[data-land-acres]').forEach((chip) => {
    chip.addEventListener('click', () => {
      const inp = document.getElementById('landAcresInput');
      if (inp) inp.value = chip.dataset.landAcres;
      updateLandPreview();
    });
  });
  document.getElementById('buyLandForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const farm = getActiveFarm(appState);
    const acres = Number(document.getElementById('landAcresInput').value);
    const note = document.getElementById('landNoteInput').value;
    const res = buyLand(appState, farm.id, { acres, dateStr: todayStr, note });
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    document.getElementById('landNoteInput').value = '';
    renderAll();
    const a = res.entry.acres;
    showToast(`Bought ${fmtAcres(a)} ${a === 1 ? 'acre' : 'acres'} for ${fmtMoney(Math.abs(res.entry.amount))}!`);
  });

  document.getElementById('btnYearlyExpenses')?.addEventListener('click', () => {
    const farm = getActiveFarm(appState);
    const res = adjustCash(
      appState,
      farm.id,
      250000,
      'spend',
      'Yearly Expenses',
      'Yearly farm expenses (fertilizer, seed, etc.)'
    );
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    renderAll();
    showToast(`Deducted $250,000.00 for yearly farm expenses from ${farm.name}.`);
  });

  document.getElementById('setCashForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const farm = getActiveFarm(appState);
    const val = document.getElementById('setCashInput').value;
    const note = document.getElementById('setCashNote').value;
    const res = setCashBalance(appState, farm.id, val, note);
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    document.getElementById('setCashInput').value = '';
    renderAll();
    showToast(`${farm.name} cash set to ${fmtMoney(res.entry.newCash)}.`);
  });

  document.querySelectorAll('.adj-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedAdjKind = btn.dataset.kind;
      selectedAdjCategory = CATEGORIES[selectedAdjKind][0];
      renderBankTab();
    });
  });

  document.getElementById('categoryChips').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-cat]');
    if (!chip) return;
    selectedAdjCategory = chip.dataset.cat;
    renderBankTab();
  });

  document.getElementById('cashAdjustForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const farm = getActiveFarm(appState);
    const amount = document.getElementById('adjAmount').value;
    const note = document.getElementById('adjNote').value;
    const res = adjustCash(appState, farm.id, amount, selectedAdjKind, selectedAdjCategory, note);
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    document.getElementById('adjAmount').value = '';
    document.getElementById('adjNote').value = '';
    renderAll();
    showToast(
      selectedAdjKind === 'add'
        ? `Added ${fmtMoney(res.entry.amount)} to ${farm.name}.`
        : `Recorded expense of ${fmtMoney(Math.abs(res.entry.amount))}.`
    );
  });

  document.getElementById('ledgerFilters').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-filter]');
    if (!chip) return;
    ledgerFilter = chip.dataset.filter;
    renderBankTab();
  });

  document.getElementById('ledgerBody').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-undo-entry]');
    if (!btn) return;
    const farm = getActiveFarm(appState);
    const res = deleteLedgerEntry(appState, farm.id, btn.dataset.undoEntry);
    if (!res.ok) {
      showToast(res.error, true);
      return;
    }
    saveState(res.state);
    renderAll();
    showToast('Entry undone and balances updated.');
  });

  // Farms modal
  document.getElementById('farmsList').addEventListener('click', (e) => {
    const errEl = document.getElementById('farmsModalError');
    const saveBtn = e.target.closest('[data-save-rename]');
    if (saveBtn) {
      const id = saveBtn.dataset.saveRename;
      const inp = document.querySelector(`[data-rename-input="${CSS.escape(id)}"]`);
      const res = renameFarm(appState, id, inp?.value || '');
      if (!res.ok) {
        errEl.textContent = res.error;
        errEl.classList.remove('hidden');
        return;
      }
      errEl.classList.add('hidden');
      saveState(res.state);
      renderAll();
      renderFarmsModal();
      showToast('Farm renamed.');
      return;
    }

    const delBtn = e.target.closest('[data-delete-farm]');
    if (delBtn) {
      const res = deleteFarm(appState, delBtn.dataset.deleteFarm);
      if (!res.ok) {
        errEl.textContent = res.error;
        errEl.classList.remove('hidden');
        return;
      }
      errEl.classList.add('hidden');
      saveState(res.state);
      renderAll();
      renderFarmsModal();
      showToast('Farm removed.');
    }
  });

  document.getElementById('addFarmForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const errEl = document.getElementById('farmsModalError');
    const name = document.getElementById('newFarmName').value;
    const cash = Number(document.getElementById('newFarmCash').value) || 0;
    const bins = Number(document.getElementById('newFarmBins').value) || 4;
    const res = addFarm(appState, name, cash, bins);
    if (!res.ok) {
      errEl.textContent = res.error;
      errEl.classList.remove('hidden');
      return;
    }
    errEl.classList.add('hidden');
    saveState(res.state);
    document.getElementById('newFarmName').value = '';
    document.getElementById('newFarmCash').value = '0';
    renderAll();
    renderFarmsModal();
    showToast(`Added ${res.farm.name}!`);
  });

  // Passcode Lock / Unlock
  document.getElementById('passcodeForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = document.getElementById('passcodeInput').value.trim();
    if (!val) {
      showToast('Enter a passcode first.', true);
      return;
    }
    const digest = await hashPasscode(val);
    const next = { ...appState, passcodeHash: digest };
    saveState(next);
    try {
      sessionStorage.setItem(SESSION_UNLOCK_KEY, digest);
    } catch {
      // Ignore
    }
    document.getElementById('passcodeInput').value = '';
    checkLockState();
    showToast('Private passcode saved.');
  });

  document.getElementById('btnLockNow').addEventListener('click', () => {
    try {
      sessionStorage.removeItem(SESSION_UNLOCK_KEY);
    } catch {
      // Ignore
    }
    closeModal('shareModal');
    checkLockState();
  });

  document.getElementById('btnRemovePasscode').addEventListener('click', () => {
    const next = { ...appState, passcodeHash: null };
    saveState(next);
    try {
      sessionStorage.removeItem(SESSION_UNLOCK_KEY);
    } catch {
      // Ignore
    }
    checkLockState();
    showToast('Passcode removed.');
  });

  document.getElementById('unlockForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = document.getElementById('unlockInput').value;
    const digest = await hashPasscode(val);
    const errEl = document.getElementById('unlockError');
    if (digest === appState.passcodeHash) {
      try {
        sessionStorage.setItem(SESSION_UNLOCK_KEY, digest);
      } catch {
        // Ignore
      }
      errEl.classList.add('hidden');
      document.getElementById('unlockInput').value = '';
      checkLockState();
      showToast('Unlocked!');
    } else {
      errEl.textContent = 'Wrong passcode. Try again.';
      errEl.classList.remove('hidden');
    }
  });

  // Share Link & Backup JSON
  document.getElementById('btnGenShareLink').addEventListener('click', async () => {
    const encoded = await encodeSharePayload(appState);
    const baseUrl = window.location.href.split('#')[0];
    const url = `${baseUrl}#share=${encoded}`;
    const box = document.getElementById('shareLinkBox');
    box.value = url;
    box.classList.remove('hidden');
    document.getElementById('shareLinkHint').classList.toggle('hidden', window.location.protocol !== 'file:');

    try {
      await navigator.clipboard.writeText(url);
      showToast('Compact sync link copied to clipboard!');
    } catch {
      box.select();
      showToast('Compact sync link generated — copy it from the box.');
    }
  });

  document.getElementById('btnExportJson').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `floor-farm-backup-${todayStr}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup JSON downloaded.');
  });

  document.getElementById('importJsonInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = normalizeState(JSON.parse(text));
      saveState(parsed);
      renderAll();
      closeModal('shareModal');
      showToast(`Imported ${parsed.farms.length} farm(s)!`);
    } catch {
      showToast('Invalid backup JSON file.', true);
    } finally {
      e.target.value = '';
    }
  });

  // Incoming shared snapshot banner actions
  document.getElementById('btnDismissShared').addEventListener('click', () => {
    pendingSharedState = null;
    document.getElementById('shareImportBanner').classList.add('hidden');
    history.replaceState(null, '', window.location.pathname + window.location.search);
  });

  document.getElementById('btnImportSharedReplace').addEventListener('click', () => {
    if (!pendingSharedState) return;
    const merged = { ...pendingSharedState, passcodeHash: appState.passcodeHash };
    saveState(merged);
    pendingSharedState = null;
    document.getElementById('shareImportBanner').classList.add('hidden');
    history.replaceState(null, '', window.location.pathname + window.location.search);
    renderAll();
    showToast('Loaded shared farm snapshot!');
  });

  document.getElementById('btnImportSharedMerge').addEventListener('click', () => {
    if (!pendingSharedState) return;
    const next = JSON.parse(JSON.stringify(appState));
    for (const sf of pendingSharedState.farms) {
      const idx = next.farms.findIndex((f) => f.id === sf.id);
      if (idx >= 0) next.farms[idx] = sf;
      else next.farms.push(sf);
    }
    saveState(normalizeState(next));
    pendingSharedState = null;
    document.getElementById('shareImportBanner').classList.add('hidden');
    history.replaceState(null, '', window.location.pathname + window.location.search);
    renderAll();
    showToast('Merged shared farms into your tracker!');
  });
}

function init() {
  checkIncomingShareHash();
  wireEvents();
  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY && e.newValue) {
      try {
        const { state } = rebalanceStateOverflow(JSON.parse(e.newValue));
        appState = state;
        renderAll();
      } catch {
        // Ignore malformed cross-tab data
      }
    }
  });
  renderAll();
  updateCountdown();
  setInterval(updateCountdown, 1000);
  syncAuctionBidsFromServer({ silent: true });
  if (startupAutoDairyPaid.length > 0) {
    const total = startupAutoDairyPaid.reduce((s, p) => s + p.amount, 0);
    startupAutoDairyPaid = [];
    showToast(`Auto-paid monthly dairy milk cheque: +${fmtMoney(total)}!`);
  }
  if (startupOverflowMoves.length > 0) {
    const summary = startupOverflowMoves
      .map((m) => `${fmtBu(m.bushels)} bu${m.cropId && CROP_MAP[m.cropId] ? ` ${CROP_MAP[m.cropId].name}` : ''} from ${m.fromBinName} → ${m.toBinName}`)
      .join('; ');
    startupOverflowMoves = [];
    showToast(`Saved extra grain in next bin: ${summary}`);
  }
}

init();

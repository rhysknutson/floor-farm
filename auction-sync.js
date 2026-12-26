export const AUCTION_SYNC_CONFIG = {
  url: 'https://fsszxyoeaayhxxytnwue.supabase.co',
  publishableKey: 'sb_publishable_4MIhO6GBsqzor9Unvpw7Cw_ucO1oAKm',
  defaultRoom: 'prairie-64',
  roomHeader: 'x-room-code',
};

export const APP_SYNC_VERSION = 'v14';
export const CLIENT_ID_STORAGE_KEY = 'floor-farm-tracker.clientId';

export function normalizeRoomCode(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  if (cleaned.length < 3 || !/^[a-z0-9]/.test(cleaned)) {
    return AUCTION_SYNC_CONFIG.defaultRoom;
  }
  return cleaned;
}

export function getOrCreateClientId() {
  try {
    const existing = localStorage.getItem(CLIENT_ID_STORAGE_KEY);
    if (existing && existing.length >= 6) return existing;
    const generated = `pc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
    localStorage.setItem(CLIENT_ID_STORAGE_KEY, generated);
    return generated;
  } catch {
    return `pc-mem-${Math.random().toString(36).slice(2, 10)}`;
  }
}

function auctionSyncHeaders(roomCode, extra = {}) {
  const safeRoom = normalizeRoomCode(roomCode);
  return {
    apikey: AUCTION_SYNC_CONFIG.publishableKey,
    [AUCTION_SYNC_CONFIG.roomHeader]: safeRoom,
    ...extra,
  };
}

export async function fetchRemoteAuctionBids(roomCode, minSlotIdx = 0) {
  if (typeof fetch !== 'function') {
    return { ok: false, error: 'Fetch unavailable.' };
  }
  const safeRoom = normalizeRoomCode(roomCode);
  const safeMinSlot = Math.max(0, Math.floor(Number(minSlotIdx) || 0));
  const endpoint =
    `${AUCTION_SYNC_CONFIG.url}/rest/v1/auction_bids` +
    `?select=room_code,lot_id,slot_idx,bidder_client_id,farm_id,farm_name,amount,at_ms,created_at` +
    `&slot_idx=gte.${safeMinSlot}` +
    `&order=at_ms.asc`;

  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: auctionSyncHeaders(safeRoom),
      cache: 'no-store',
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const dateHdr = res.headers?.get?.('date');
    const parsedServerMs = dateHdr ? Date.parse(dateHdr) : NaN;
    const serverNowMs = Number.isFinite(parsedServerMs) ? parsedServerMs : null;
    const rows = await res.json();
    return { ok: true, rows: Array.isArray(rows) ? rows : [], serverNowMs };
  } catch (err) {
    return { ok: false, error: err?.message || 'Network error' };
  }
}

export async function pushRemoteAuctionBid(roomCode, lot, bidRecord) {
  if (typeof fetch !== 'function') {
    return { ok: false, error: 'Fetch unavailable.' };
  }
  const safeRoom = normalizeRoomCode(roomCode);
  const endpoint = `${AUCTION_SYNC_CONFIG.url}/rest/v1/auction_bids`;
  const payload = {
    room_code: safeRoom,
    lot_id: String(lot.lotId),
    slot_idx: Math.max(0, Math.floor(Number(lot.slotIdx) || 0)),
    bidder_client_id: String(bidRecord.clientId || 'local'),
    farm_id: String(bidRecord.farmId || 'farm-1'),
    farm_name: String(bidRecord.farmName || 'My Farm').slice(0, 80),
    amount: Math.round(Number(bidRecord.amount) || 0),
    at_ms: Math.round(Number(bidRecord.atMs) || Date.now()),
  };

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: auctionSyncHeaders(safeRoom, {
        'content-type': 'application/json',
        Prefer: 'return=representation',
      }),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const rows = await res.json();
    return { ok: true, row: Array.isArray(rows) ? rows[0] : rows };
  } catch (err) {
    return { ok: false, error: err?.message || 'Network error' };
  }
}

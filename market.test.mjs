import test from 'node:test';
import assert from 'node:assert/strict';

import {
  PRICE_MULTIPLIER,
  CROPS,
  CROP_MAP,
  COMMODITIES,
  LOGS_MULTIPLIER,
  BEEF_MULTIPLIER,
  DEFAULT_DAIRY_MONTHLY_PER_COW,
  addDays,
  getDailyPrices,
  getDailyCommodityPrices,
  getMarketSlotInfo,
  getMonthKey,
  listElapsedMonths,
  getPriceHistory,
  msUntilNextDay,
  msUntilNext12HourSlot,
} from './market.js';

import {
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_MODELS,
  DAILY_SALE_COUNT,
  RESALE_RATE_NEW,
  RESALE_RATE_USED,
  calculateResalePrice,
  getDailyEquipmentListings,
  searchEquipmentListings,
} from './equipment.js';

import {
  AUCTION_LOT_COUNT,
  getSlotBoundsFromIdx,
  getAuctionSlotInfo,
  getAuctionLotsForSlot,
  resolveAuctionLotState,
  msUntilAuctionSlotEnd,
} from './auctions.js';

import {
  createDefaultState,
  normalizeState,
  rebalanceStateOverflow,
  planHomeBinLoad,
  findNextAvailableBinId,
  updateBinMeta,
  addFarm,
  selectFarm,
  renameFarm,
  deleteFarm,
  setCashBalance,
  adjustCash,
  LAND_PRICE_PER_ACRE,
  buyLand,
  buyEquipment,
  sellEquipment,
  getOwnedResalePrice,
  setBinCount,
  logElevatorLoad,
  logHomeBinLoad,
  sellFromBin,
  sellLogs,
  sellBeefCows,
  updateDairyConfig,
  collectDairyMilk,
  processAutoDairyPayouts,
  sellDairyCows,
  placeAuctionBid,
  mergeRemoteAuctionBids,
  setAuctionRoomCode,
  settleExpiredAuctions,
  deleteLedgerEntry,
  getFarmStats,
  hashPasscode,
} from './store.js';

test('all 6 crops have exact realAvg * 1.75 base prices anchored to Soybeans = $22.75', () => {
  assert.equal(PRICE_MULTIPLIER, 1.75);
  assert.equal(CROPS.length, 6);
  const expected = {
    soybeans: [13.0, 22.75],
    corn: [5.5, 9.63],
    wheat: [7.5, 13.13],
    canola: [15.5, 27.13],
    oats: [4.5, 7.88],
    flax: [17.0, 29.75],
  };

  for (const [id, [avg, base]] of Object.entries(expected)) {
    const crop = CROP_MAP[id];
    assert.ok(crop, `missing crop ${id}`);
    assert.equal(crop.realAvg, avg);
    assert.equal(crop.basePrice, base);
    assert.equal(Number((crop.realAvg * PRICE_MULTIPLIER).toFixed(2)), crop.basePrice);
  }
});

test('12-hour crop prices are deterministic, stay within bounds, and shift every 12 hours (AM vs PM)', () => {
  const startSlot = getMarketSlotInfo(new Date(2026, 11, 1, 8, 0, 0)).slotIdx;
  const slotA = getDailyPrices(startSlot);
  const slotB = getDailyPrices(startSlot);
  assert.deepEqual(slotA, slotB);

  const uniqueByCrop = Object.fromEntries(CROPS.map((c) => [c.id, new Set()]));
  let prev = getDailyPrices(startSlot - 1);

  for (let i = 0; i < 30; i++) {
    const slotIdx = startSlot + i;
    const cur = getDailyPrices(slotIdx);

    for (const crop of CROPS) {
      const p = cur[crop.id].price;
      const min = crop.basePrice * 0.68 - 0.01;
      const max = crop.basePrice * 1.36 + 0.01;
      assert.ok(p >= min && p <= max, `${crop.id} out of bounds on slot ${slotIdx}: ${p}`);
      assert.notEqual(
        p,
        prev[crop.id].price,
        `${crop.id} stayed flat on consecutive 12-hour slot ${slotIdx}: ${p}`
      );
      assert.equal(cur[crop.id].prevPrice, prev[crop.id].price);
      assert.equal(
        cur[crop.id].delta,
        Number((cur[crop.id].price - prev[crop.id].price).toFixed(2))
      );
      uniqueByCrop[crop.id].add(p);
    }

    prev = cur;
  }

  for (const crop of CROPS) {
    assert.ok(
      uniqueByCrop[crop.id].size >= 10,
      `${crop.id} had too little spread across 30 slots: ${uniqueByCrop[crop.id].size}`
    );
  }
});

test('getPriceHistory matches getDailyPrices for every 12-hour slot in the window', () => {
  const targetSlot = getMarketSlotInfo(new Date(2026, 11, 21, 14, 0, 0)).slotIdx;
  const history = getPriceHistory(targetSlot, 14);
  for (const crop of CROPS) {
    const points = history[crop.id];
    assert.equal(points.length, 14);
    assert.equal(points[13].slotIdx, targetSlot);
    for (const pt of points) {
      const d = getDailyPrices(pt.slotIdx);
      assert.equal(pt.price, d[crop.id].price);
    }
  }
});

test('msUntilNextDay <= 24h and msUntilNext12HourSlot <= 12h', () => {
  const ms = msUntilNextDay(new Date(2026, 11, 21, 15, 30, 0));
  assert.ok(ms > 0 && ms <= 86400000 + 100);
  const ms12 = msUntilNext12HourSlot(new Date(2026, 11, 21, 15, 30, 0));
  assert.ok(ms12 > 0 && ms12 <= 43200000 + 100);
  const ms12Am = msUntilNext12HourSlot(new Date(2026, 11, 21, 8, 15, 0));
  assert.ok(ms12Am > 0 && ms12Am <= 43200000 + 100);
});

test('farm switching, starting cash, equipment +/-, elevator & home bins flow', () => {
  let state = createDefaultState();
  assert.equal(state.farms.length, 2);
  assert.equal(state.activeFarmId, 'farm-1');

  let res = setCashBalance(state, 'farm-1', 250000, 'Starting cash');
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms[0].cash, 250000);

  // Spend & add equipment money
  res = adjustCash(state, 'farm-1', 45000, 'spend', 'Buy Equipment', '1/64 Peterbilt Semi');
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms[0].cash, 205000);

  res = adjustCash(state, 'farm-1', 12000, 'add', 'Sell Equipment', 'Old auger');
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms[0].cash, 217000);

  // Deliver 1100 bu Soybeans to elevator at $40.00/bu -> +$44,000
  res = logElevatorLoad(state, 'farm-1', {
    cropId: 'soybeans',
    bushels: 1100,
    pricePerBu: 40,
    dateStr: '2026-12-21',
    note: 'North field',
  });
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms[0].cash, 261000);
  const elevEntryId = res.entry.id;

  // Haul 1100 bu Corn home to Bin 1 -> $0 cash change!
  res = logHomeBinLoad(state, 'farm-1', {
    cropId: 'corn',
    bushels: 1100,
    binId: 'bin-1',
    dateStr: '2026-12-21',
    note: 'Home yard',
  });
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms[0].cash, 261000);
  assert.equal(state.farms[0].bins[0].bushels, 1100);
  assert.equal(state.farms[0].bins[0].loads, 1);
  assert.equal(state.farms[0].bins[0].cropId, 'corn');

  // Mixing different crop without allowMix warns cleanly
  res = logHomeBinLoad(state, 'farm-1', {
    cropId: 'wheat',
    bushels: 1100,
    binId: 'bin-1',
    dateStr: '2026-12-21',
  });
  assert.equal(res.ok, false);
  assert.equal(res.conflictCrop, 'corn');

  // Resize bins up to 6
  res = setBinCount(state, 'farm-1', 6);
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms[0].bins.length, 6);

  // Move Corn to bin-6 then ensure shrinking below 6 is safely blocked
  res = logHomeBinLoad(state, 'farm-1', {
    cropId: 'wheat',
    bushels: 1100,
    binId: 'bin-6',
    dateStr: '2026-12-21',
  });
  assert.equal(res.ok, true);
  state = res.state;

  const blockedShrink = setBinCount(state, 'farm-1', 4);
  assert.equal(blockedShrink.ok, false);
  assert.match(blockedShrink.error, /Bin 6/);

  // Sell 1100 bu Corn from Bin 1 at $18.00/bu -> +$19,800
  res = sellFromBin(state, 'farm-1', {
    binId: 'bin-1',
    bushels: 1100,
    pricePerBu: 18,
    dateStr: '2026-12-21',
  });
  assert.equal(res.ok, true);
  state = res.state;
  const sellEntryId = res.entry.id;
  assert.equal(state.farms[0].cash, 280800);
  assert.equal(state.farms[0].bins[0].bushels, 0);
  assert.equal(state.farms[0].bins[0].cropId, null);

  // Stats check
  const stats = getFarmStats(state.farms[0], { wheat: { price: 20 } });
  assert.equal(stats.elevatorLoads, 2);
  assert.equal(stats.binLoadsHauled, 2);
  assert.equal(stats.binBushelsCurrent, 1100);
  assert.equal(stats.storedValue, 22000);

  // Undo bin sell -> restores bin and subtracts cash
  res = deleteLedgerEntry(state, 'farm-1', sellEntryId);
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms[0].cash, 261000);
  assert.equal(state.farms[0].bins[0].bushels, 1100);
  assert.equal(state.farms[0].bins[0].cropId, 'corn');

  // Undo elevator sale -> subtracts cash
  res = deleteLedgerEntry(state, 'farm-1', elevEntryId);
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms[0].cash, 217000);

  // Farm management
  res = addFarm(state, 'Dad Farm', 50000, 3);
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms.length, 3);
  res = renameFarm(state, state.activeFarmId, 'Third Farm');
  assert.equal(res.ok, true);
  state = res.state;
  res = selectFarm(state, 'farm-2');
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.activeFarmId, 'farm-2');
  res = deleteFarm(state, state.farms[2].id);
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms.length, 2);
});

test('hashPasscode returns stable non-empty digest', async () => {
  const h1 = await hashPasscode('1234');
  const h2 = await hashPasscode('1234');
  const h3 = await hashPasscode('5678');
  assert.ok(h1 && h1.length > 8);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.equal(await hashPasscode(''), null);
});

test('bin capacity limits, overflow migration on load, spillover, auto-switch, and undo', () => {
  // 1. Existing save with overfilled Bin 1 (7,700 bu / 7 loads Corn in a 5,500 bu bin)
  const rawSave = createDefaultState();
  rawSave.farms[0].bins[0] = {
    id: 'bin-1',
    name: 'Bin 1',
    capacityBu: 5500,
    cropId: 'corn',
    bushels: 7700,
    loads: 7,
  };
  const { state: migrated, moved } = rebalanceStateOverflow(rawSave);
  assert.equal(moved.length, 1);
  assert.equal(moved[0].fromBinName, 'Bin 1');
  assert.equal(moved[0].toBinName, 'Bin 2');
  assert.equal(moved[0].bushels, 2200);
  assert.equal(migrated.farms[0].bins[0].bushels, 5500);
  assert.equal(migrated.farms[0].bins[0].loads, 5);
  assert.equal(migrated.farms[0].bins[1].bushels, 2200);
  assert.equal(migrated.farms[0].bins[1].loads, 2);
  assert.equal(migrated.farms[0].bins[1].cropId, 'corn');

  // Auto-switch picks Bin 2 when Bin 1 is full
  assert.equal(findNextAvailableBinId(migrated.farms[0], 'corn', 'bin-1'), 'bin-2');

  // 2. Partial fill + spillover: put Bin 1 at 5,000/5,500 and Bin 2 empty, haul 1,100 bu -> 500 into Bin 1, 600 into Bin 2
  let s = createDefaultState();
  s.farms[0].bins[0] = { id: 'bin-1', name: 'Bin 1', capacityBu: 5500, cropId: 'soybeans', bushels: 5000, loads: 5 };
  let res = logHomeBinLoad(s, 'farm-1', { cropId: 'soybeans', bushels: 1100, binId: 'bin-1', dateStr: '2026-12-22' });
  assert.equal(res.ok, true);
  assert.equal(res.allocations.length, 2);
  assert.equal(res.allocations[0].binId, 'bin-1');
  assert.equal(res.allocations[0].bushels, 500);
  assert.equal(res.allocations[1].binId, 'bin-2');
  assert.equal(res.allocations[1].bushels, 600);
  s = res.state;
  const splitEntryId = res.entry.id;
  assert.equal(s.farms[0].bins[0].bushels, 5500);
  assert.equal(s.farms[0].bins[1].bushels, 600);
  assert.equal(s.farms[0].cash, 0);

  // 3. Targeting full Bin 1 skips cleanly to Bin 2 (even for another crop!)
  res = logHomeBinLoad(s, 'farm-1', { cropId: 'soybeans', bushels: 1100, binId: 'bin-1', dateStr: '2026-12-22' });
  assert.equal(res.ok, true);
  assert.equal(res.switchedFromFull, true);
  assert.equal(res.allocations[0].binId, 'bin-2');
  assert.equal(res.state.farms[0].bins[1].bushels, 1700);

  // 4. Undo split load cleanly reverses BOTH Bin 1 and Bin 2
  res = deleteLedgerEntry(s, 'farm-1', splitEntryId);
  assert.equal(res.ok, true);
  assert.equal(res.state.farms[0].bins[0].bushels, 5000);
  assert.equal(res.state.farms[0].bins[1].bushels, 0);
  assert.equal(res.state.farms[0].bins[1].cropId, null);

  // 5. Lowering capacity below stored bushels is blocked
  const badCap = updateBinMeta(s, 'farm-1', 'bin-1', { name: 'Bin 1', capacityBu: 4000 });
  assert.equal(badCap.ok, false);
  assert.match(badCap.error, /5,500/);

  // 6. Full farm capacity guard blocks overfilling all bins
  const almostFull = createDefaultState();
  almostFull.farms[0].bins = [{ id: 'bin-1', name: 'Bin 1', capacityBu: 5500, cropId: 'corn', bushels: 5000, loads: 5 }];
  const plan = planHomeBinLoad(almostFull.farms[0], { cropId: 'corn', bushels: 1100, binId: 'bin-1' });
  assert.equal(plan.ok, false);
  assert.match(plan.error, /500 bu open/);
});

test('equipment marketplace has all 114 models and 10 non-repeating daily sales', () => {
  assert.equal(EQUIPMENT_MODELS.length, 114);

  // Check all 10 explicitly requested additions + 5 NH/Chevy additions + key photo items
  const requiredNames = [
    'Case IH 8230 Combine',
    'John Deere 8520T',
    'John Deere 8200',
    'John Deere S690 w/ Tracks',
    'Fendt 1042',
    'Challenger 1042',
    'Gleaner S96 Combine',
    'Gleaner 35 ft Header',
    'Gleaner 12 Row Corn Head',
    'Brent Avalanche 1100 Bushel Grain Cart',
    'New Holland CR 8.90',
    'NH 40 ft Draper',
    'NH 12 Row Corn Head',
    'New Holland TJ530',
    'Chevy C70 Grain Truck',
    'Case Super M',
    'Case IH 580 4WD',
    'Case IH 595 Quadtrac',
    'Steiger Bearcat KM225',
    'Case 2670',
    'International 4156',
    'Case AF11 Combine',
    'John Deere 9RX 710',
    'John Deere X9 1100 w/ Tracks',
    'John Deere 612R Sprayer',
    'Versatile 620DT',
    'Cat 485',
    'Fendt 8T',
    'Ashland 2811E Scraper',
    'Old Flat Face Peterbilt Cabover',
  ];
  const namesSet = new Set(EQUIPMENT_MODELS.map((m) => m.name));
  for (const req of requiredNames) {
    assert.ok(namesSet.has(req), `Missing required model: ${req}`);
  }

  const m580 = EQUIPMENT_MODELS.find((m) => m.name === 'Case IH 580 4WD');
  const m595 = EQUIPMENT_MODELS.find((m) => m.name === 'Case IH 595 Quadtrac');
  assert.equal(m580.category, 'Tractors');
  assert.deepEqual(m580.yearRange, [2015, 2018]);
  assert.equal(m595.category, 'Tractors');
  assert.deepEqual(m595.yearRange, [2015, 2018]);

  for (const cat of EQUIPMENT_CATEGORIES) {
    const matches = EQUIPMENT_MODELS.filter((m) => m.category === cat);
    assert.ok(matches.length >= 3, `Category ${cat} has too few models`);
  }

  // Deterministic for same date
  const dayA = getDailyEquipmentListings('2026-12-21');
  const dayB = getDailyEquipmentListings('2026-12-21');
  assert.deepEqual(dayA, dayB);
  assert.equal(dayA.length, 228);
  assert.equal(RESALE_RATE_NEW, 0.75);
  assert.equal(RESALE_RATE_USED, 0.80);

  // Every listing (regular & on-sale) has resale strictly below lot price
  for (const item of dayA) {
    assert.ok(item.sellPrice > 0, `${item.title} sellPrice should be positive`);
    assert.ok(item.sellPrice < item.price, `${item.title} sellPrice (${item.sellPrice}) must be < buy price (${item.price})`);
    assert.equal(item.sellPrice, calculateResalePrice(item.price, item.condition));
    assert.equal(item.depreciationPct, item.condition === 'New' ? 25 : 20);
  }

  // Check 14 consecutive 12-hour slots: exactly DAILY_SALE_COUNT deals each slot and ZERO repeat back-to-back
  const saleStartSlot = getMarketSlotInfo(new Date(2026, 11, 15, 9, 0, 0)).slotIdx;
  let prevSaleModels = new Set();
  for (let i = 0; i < 14; i++) {
    const slotIdx = saleStartSlot + i;
    const listings = getDailyEquipmentListings(slotIdx);
    const sales = listings.filter((l) => l.onSale);
    assert.equal(sales.length, DAILY_SALE_COUNT, `Expected ${DAILY_SALE_COUNT} sales on slot ${slotIdx}`);

    const saleModels = new Set();
    for (const s of sales) {
      assert.ok(s.price < s.regularPrice, `${s.title} sale price should be below regular price`);
      assert.ok(s.discountPct >= 15 && s.discountPct <= 35);
      assert.ok(!prevSaleModels.has(s.modelId), `${s.modelId} repeated on consecutive 12-hour slot ${slotIdx}`);
      saleModels.add(s.modelId);
    }
    prevSaleModels = saleModels;
  }

  // Alias & multi-word searches
  const queries = [
    ['jd 8520t', '8520t'],
    ['case ih 8230', '8230'],
    ['gleaner', 'gleaner'],
    ['brent 1100', 'brent'],
    ['challenger 1042', 'challenger'],
    ['fendt 1042', 'fendt'],
    ['s690', 's690'],
    ['cr 8.90', 'cr 8.90'],
    ['nh 40ft', '40 ft'],
    ['nh 12 row', '12 row'],
    ['tj530', 'tj530'],
    ['chevy c70', 'c70'],
    ['580 4wd', '580'],
    ['595 quadtrac', '595'],
    ['km225', 'km225'],
    ['case 2670', '2670'],
    ['international 4156', '4156'],
  ];
  for (const [q, expected] of queries) {
    const found = searchEquipmentListings(dayA, { query: q });
    assert.ok(found.length >= 2, `Expected >= 2 listings for query "${q}", got ${found.length}`);
    assert.ok(found.every((i) => i.title.toLowerCase().includes(expected) || i.aliases.toLowerCase().includes(expected)));
  }

  // onSaleOnly filter returns exactly DAILY_SALE_COUNT items
  const onlySales = searchEquipmentListings(dayA, { onSaleOnly: true });
  assert.equal(onlySales.length, DAILY_SALE_COUNT);
  assert.ok(onlySales.every((l) => l.onSale));

  // Sorts
  const asc = searchEquipmentListings(dayA, { sort: 'price-asc' });
  assert.ok(asc[0].price <= asc[asc.length - 1].price);
  const desc = searchEquipmentListings(dayA, { sort: 'price-desc' });
  assert.ok(desc[0].price >= desc[desc.length - 1].price);
});

test('buyEquipment, sellEquipment, undo, and cross-day persistence work cleanly', () => {
  const day1 = '2026-12-21';
  const day2 = '2026-12-22';
  const day1Listings = getDailyEquipmentListings(day1);
  const day2Listings = getDailyEquipmentListings(day2);

  let state = createDefaultState();
  state = setCashBalance(state, 'farm-1', 500000, 'Start').state;

  const trailer = day1Listings.find((i) => i.modelId === 'average-grain-trailer');
  const jd8520t = day1Listings.find((i) => i.modelId === 'jd-8520t');

  // Buy trailer on Day 1 -> resale value drops immediately off the lot
  let res = buyEquipment(state, 'farm-1', { ...trailer, listingId: trailer.id, dateStr: day1 });
  assert.equal(res.ok, true);
  state = res.state;
  const buyEntryId = res.entry.id;
  const expectedTrailerResale = calculateResalePrice(trailer.price, trailer.condition);
  assert.equal(state.farms[0].cash, 500000 - trailer.price);
  assert.equal(state.farms[0].equipment.length, 1);
  assert.equal(state.farms[0].equipment[0].modelId, 'average-grain-trailer');
  assert.equal(res.item.resalePrice, expectedTrailerResale);
  assert.ok(res.item.resalePrice < trailer.price);

  // Sell unowned JD 8520T on Day 1 at its lower resale price
  assert.ok(jd8520t.sellPrice < jd8520t.price);
  res = sellEquipment(state, 'farm-1', { ...jd8520t, listingId: jd8520t.id, price: jd8520t.sellPrice, dateStr: day1 });
  assert.equal(res.ok, true);
  state = res.state;
  const sellUnownedId = res.entry.id;
  assert.equal(state.farms[0].cash, 500000 - trailer.price + jd8520t.sellPrice);
  assert.equal(res.removedEquipment, null);

  // Legacy saved shed item without resalePrice still depreciates properly
  const legacyItem = { purchasePrice: 100000, condition: 'New' };
  assert.equal(getOwnedResalePrice(legacyItem), calculateResalePrice(100000, 'New'));
  assert.equal(getOwnedResalePrice(legacyItem), 75000);

  // Simulate closing tab on Day 1 evening and reopening on Day 2 morning
  const reloaded = normalizeState(JSON.parse(JSON.stringify(state)));
  assert.equal(reloaded.farms[0].cash, state.farms[0].cash);
  assert.equal(reloaded.farms[0].equipment.length, 1);
  assert.equal(reloaded.farms[0].equipment[0].resalePrice, expectedTrailerResale);
  assert.equal(reloaded.farms[0].bins.length, 4);
  assert.equal(reloaded.farms[0].ledger.length, 3);

  // Sell owned trailer on Day 2 at its depreciated shed resale price -> net loss vs purchase
  const ownedResale = getOwnedResalePrice(reloaded.farms[0].equipment[0]);
  assert.ok(ownedResale < trailer.price);
  const day2Trailer = day2Listings.find((i) => i.modelId === 'average-grain-trailer');
  res = sellEquipment(reloaded, 'farm-1', { ...day2Trailer, listingId: day2Trailer.id, price: ownedResale, dateStr: day2 });
  assert.equal(res.ok, true);
  state = res.state;
  const sellOwnedId = res.entry.id;
  assert.equal(state.farms[0].equipment.length, 0);
  assert.ok(res.removedEquipment);
  assert.equal(
    state.farms[0].cash,
    500000 - trailer.price + jd8520t.sellPrice + ownedResale
  );

  // Undo Day 2 sell -> restores item into shed and reverses cash
  res = deleteLedgerEntry(state, 'farm-1', sellOwnedId);
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms[0].equipment.length, 1);
  assert.equal(state.farms[0].cash, 500000 - trailer.price + jd8520t.sellPrice);

  // Undo Day 1 sell unowned & buy trailer
  res = deleteLedgerEntry(state, 'farm-1', sellUnownedId);
  assert.equal(res.ok, true);
  state = res.state;
  res = deleteLedgerEntry(state, 'farm-1', buyEntryId);
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms[0].cash, 500000);
  assert.equal(state.farms[0].equipment.length, 0);
});

test('commodity daily prices (logs 2x, beef 2x, dairy cows & quota) are deterministic and shift daily', () => {
  assert.equal(LOGS_MULTIPLIER, 2);
  assert.equal(BEEF_MULTIPLIER, 2);
  assert.equal(DEFAULT_DAIRY_MONTHLY_PER_COW, 1500);
  assert.equal(COMMODITIES.length, 4);

  const day1A = getDailyCommodityPrices('2026-12-22');
  const day1B = getDailyCommodityPrices('2026-12-22');
  assert.deepEqual(day1A, day1B);

  assert.equal(day1A.logs.basePrice, 130);
  assert.equal(day1A.beef.basePrice, 6000);
  assert.equal(day1A.dairyCow.basePrice, 3200);
  assert.equal(day1A.dairyQuota.basePrice, 35000);

  const startComSlot = getMarketSlotInfo(new Date(2026, 11, 1, 9, 0, 0)).slotIdx;
  let prev = getDailyCommodityPrices(startComSlot - 1);
  for (let i = 0; i < 14; i++) {
    const cur = getDailyCommodityPrices(startComSlot + i);
    for (const cfg of COMMODITIES) {
      const p = cur[cfg.id].price;
      assert.ok(p >= cfg.basePrice * cfg.minRatio - cfg.step && p <= cfg.basePrice * cfg.maxRatio + cfg.step);
      assert.notEqual(p, prev[cfg.id].price, `${cfg.id} should change every 12-hour slot`);
    }
    prev = cur;
  }

  assert.deepEqual(listElapsedMonths('2026-10', '2026-12'), ['2026-11', '2026-12']);
  assert.deepEqual(listElapsedMonths('2026-12', '2026-12'), []);
});

test('sellLogs, sellBeefCows, dairy monthly payouts, dairy quota sales, and undo work cleanly', () => {
  // Legacy farm without dairy field normalizes safely
  const legacyRaw = {
    version: 1,
    activeFarmId: 'farm-1',
    farms: [{ id: 'farm-1', name: 'Old Farm', cash: 10000, bins: [], equipment: [], ledger: [] }],
  };
  let state = normalizeState(legacyRaw);
  assert.deepEqual(state.farms[0].dairy, {
    enabled: false,
    cows: 0,
    monthlyRatePerCow: 1500,
    lastPaidMonth: null,
  });

  // Sell logs & undo
  let res = sellLogs(state, 'farm-1', { count: 20, pricePerLog: 130, dateStr: '2026-12-22', note: 'Spruce' });
  assert.equal(res.ok, true);
  assert.equal(res.state.farms[0].cash, 12600);
  const logsUndo = deleteLedgerEntry(res.state, 'farm-1', res.entry.id);
  assert.equal(logsUndo.state.farms[0].cash, 10000);
  state = res.state;

  // Sell beef cows & undo
  res = sellBeefCows(state, 'farm-1', { count: 5, pricePerCow: 6000, dateStr: '2026-12-22', note: 'Steers' });
  assert.equal(res.ok, true);
  assert.equal(res.state.farms[0].cash, 42600);
  const beefUndo = deleteLedgerEntry(res.state, 'farm-1', res.entry.id);
  assert.equal(beefUndo.state.farms[0].cash, 12600);
  state = res.state;

  // Enable dairy cows (20 cows @ $1,500/mo starting Oct 2026) -> no immediate auto payout
  res = updateDairyConfig(state, 'farm-1', {
    enabled: true,
    cows: 20,
    monthlyRatePerCow: 1500,
    currentMonth: '2026-10',
  });
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms[0].dairy.lastPaidMonth, '2026-10');

  let auto = processAutoDairyPayouts(state, '2026-10-25');
  assert.equal(auto.paid.length, 0);

  // Advance to Dec 2026 -> 2 elapsed months auto-paid (Nov + Dec = $60,000)
  auto = processAutoDairyPayouts(state, '2026-12-22');
  assert.equal(auto.paid.length, 2);
  assert.equal(auto.state.farms[0].cash, 42600 + 60000);
  assert.equal(auto.state.farms[0].dairy.lastPaidMonth, '2026-12');
  state = auto.state;

  // Second run in same month is idempotent
  const auto2 = processAutoDairyPayouts(state, '2026-12-28');
  assert.equal(auto2.paid.length, 0);

  // Manual collect milk cheque + undo restores prevLastPaidMonth
  res = collectDairyMilk(state, 'farm-1', { dateStr: '2026-12-22', monthKey: '2027-01' });
  assert.equal(res.ok, true);
  assert.equal(res.state.farms[0].cash, 102600 + 30000);
  const milkUndo = deleteLedgerEntry(res.state, 'farm-1', res.entry.id);
  assert.equal(milkUndo.state.farms[0].cash, 102600);
  assert.equal(milkUndo.state.farms[0].dairy.lastPaidMonth, '2026-12');

  // Sell 2 dairy cows WITH quota
  res = sellDairyCows(state, 'farm-1', {
    count: 2,
    cowPrice: 3200,
    includeQuota: true,
    quotaPerCow: 1,
    quotaPricePerKg: 35000,
    dateStr: '2026-12-22',
  });
  assert.equal(res.ok, true);
  assert.equal(res.entry.cowTotal, 6400);
  assert.equal(res.entry.quotaTotal, 70000);
  assert.equal(res.entry.amount, 76400);
  assert.equal(res.state.farms[0].dairy.cows, 18);
  assert.equal(res.state.farms[0].cash, 102600 + 76400);

  // Undo dairy sale restores both cash and cows
  const dairyUndo = deleteLedgerEntry(res.state, 'farm-1', res.entry.id);
  assert.equal(dairyUndo.state.farms[0].dairy.cows, 20);
  assert.equal(dairyUndo.state.farms[0].cash, 102600);

  // Sell 2 dairy cows WITHOUT quota
  res = sellDairyCows(state, 'farm-1', {
    count: 2,
    cowPrice: 3200,
    includeQuota: false,
    quotaPricePerKg: 35000,
    dateStr: '2026-12-22',
  });
  assert.equal(res.ok, true);
  assert.equal(res.entry.quotaTotal, 0);
  assert.equal(res.entry.amount, 6400);
  assert.equal(res.state.farms[0].dairy.cows, 18);
  assert.equal(getMonthKey('2026-12-22'), '2026-12');
});

test('12-hour auctions rotate 5 unique lots with zero back-to-back repeats and strict anti-cheat AI budgets', () => {
  const sampleTs = Date.UTC(2026, 11, 24, 21, 30, 0);
  const slotInfo = getAuctionSlotInfo(new Date(sampleTs));
  const marketInfo = getMarketSlotInfo(new Date(sampleTs));
  const boundsFromIdx = getSlotBoundsFromIdx(slotInfo.slotIdx);
  assert.equal(slotInfo.half, 1);
  assert.equal(slotInfo.label, '12:00 PM – 12:00 AM');
  assert.equal(slotInfo.slotIdx, marketInfo.slotIdx);
  assert.equal(slotInfo.startMs, marketInfo.startMs);
  assert.equal(slotInfo.endMs, marketInfo.endMs);
  assert.equal(boundsFromIdx.startMs, slotInfo.startMs);
  assert.equal(boundsFromIdx.endMs, slotInfo.endMs);
  assert.equal(boundsFromIdx.endMs - boundsFromIdx.startMs, 12 * 3600 * 1000);
  assert.ok(msUntilAuctionSlotEnd(new Date(sampleTs)) > 0);

  const lotsA = getAuctionLotsForSlot(slotInfo.slotIdx);
  const lotsB = getAuctionLotsForSlot(slotInfo.slotIdx);
  assert.deepEqual(lotsA, lotsB);
  assert.equal(lotsA.length, AUCTION_LOT_COUNT);

  let prevModels = new Set();
  let sleeperLot = null;
  let activeLot = null;

  for (let offset = 0; offset < 20; offset++) {
    const lots = getAuctionLotsForSlot(slotInfo.slotIdx + offset);
    assert.equal(lots.length, 5);
    const curModels = new Set();
    for (const l of lots) {
      assert.ok(!prevModels.has(l.modelId), `model ${l.modelId} repeated back-to-back`);
      assert.ok(!curModels.has(l.modelId), `duplicate model ${l.modelId} in same slot`);
      curModels.add(l.modelId);

      if (l.demandTier === 'sleeper') {
        assert.equal(l.aiBidders.length, 0);
        if (!sleeperLot) sleeperLot = l;
      } else {
        assert.ok(l.aiBidders.length >= 1);
        const topMax = Math.max(...l.aiBidders.map((a) => a.maxBid));
        if (!activeLot && topMax >= l.openingBid + l.bidIncrement * 2 && l.aiBidders[0].checkIns.length >= 2) {
          activeLot = l;
        }
        // Strict anti-cheat check: bidding above every AI's secret maxBid guarantees NO AI ever outbids
        const aboveAll = topMax + l.bidIncrement;
        const userBid = [{ farmId: 'farm-1', farmName: 'My Farm', amount: aboveAll, atMs: l.startMs + 1000 }];
        const endState = resolveAuctionLotState(l, userBid, l.endMs);
        assert.equal(endState.highBidder.isUser, true);
        assert.equal(endState.currentBid, aboveAll);
      }
    }
    prevModels = curModels;
  }

  // Sleeper lot: 0 AIs, single opening bid wins cleanly
  assert.ok(sleeperLot, 'expected at least one sleeper lot across 20 slots');
  const sleeperEnd = resolveAuctionLotState(
    sleeperLot,
    [{ farmId: 'farm-1', farmName: 'My Farm', amount: sleeperLot.openingBid, atMs: sleeperLot.startMs + 60000 }],
    sleeperLot.endMs
  );
  assert.equal(sleeperEnd.highBidder.isUser, true);
  assert.equal(sleeperEnd.currentBid, sleeperLot.openingBid);
  assert.equal(sleeperEnd.bidCount, 1);

  // Outbid & re-bid timeline check
  assert.ok(activeLot, 'expected an active lot across 20 slots');
  const topAi = activeLot.aiBidders.reduce((best, cur) => (cur.maxBid > best.maxBid ? cur : best));
  const firstCheckIn = Math.min(...topAi.checkIns);
  const t1 = activeLot.startMs + 1000;
  assert.ok(firstCheckIn > t1);

  const userBid1 = [{ farmId: 'farm-1', farmName: 'My Farm', amount: activeLot.openingBid, atMs: t1 }];
  const atT1 = resolveAuctionLotState(activeLot, userBid1, t1);
  assert.equal(atT1.highBidder.isUser, true);

  // After AI checks in, AI outbids user if openingBid + inc <= topAi.maxBid
  const afterAi = resolveAuctionLotState(activeLot, userBid1, firstCheckIn + 1000);
  assert.equal(afterAi.highBidder.isUser, false);

  // User re-bids above ALL AIs' secret maxBid -> holds the win through endMs
  const topMax = Math.max(...activeLot.aiBidders.map((a) => a.maxBid));
  const userBids2 = [
    ...userBid1,
    { farmId: 'farm-1', farmName: 'My Farm', amount: topMax + activeLot.bidIncrement, atMs: firstCheckIn + 2000 },
  ];
  const atClose = resolveAuctionLotState(activeLot, userBids2, activeLot.endMs);
  assert.equal(atClose.highBidder.isUser, true);
  assert.equal(atClose.currentBid, topMax + activeLot.bidIncrement);
});

test('placeAuctionBid, settleExpiredAuctions (win + loss), and Undo work cleanly', () => {
  const pastLots = getAuctionLotsForSlot(100);
  const winLot = pastLots[0];
  const loseLot = pastLots[1];
  const winBidAmt = Math.max(
    winLot.openingBid,
    (winLot.aiBidders.length > 0 ? Math.max(...winLot.aiBidders.map((a) => a.maxBid)) : winLot.openingBid) + winLot.bidIncrement
  );

  let state = createDefaultState();
  state = setCashBalance(state, 'farm-1', 1000000, 'Start').state;

  // Bid to win lot 0
  let res = placeAuctionBid(state, 'farm-1', winLot, winBidAmt, winLot.startMs + 5000);
  assert.equal(res.ok, true);
  state = res.state;
  // Active bid does NOT deduct cash yet
  assert.equal(state.farms[0].cash, 1000000);
  // Cannot outbid self
  const selfRes = placeAuctionBid(state, 'farm-1', winLot, winBidAmt + winLot.bidIncrement, winLot.startMs + 6000);
  assert.equal(selfRes.ok, false);

  // Bid low on lot 1 (if it has an AI above openingBid, it loses; otherwise skip lose assertion)
  const hasStrongAi = loseLot.aiBidders.some((a) => a.maxBid >= loseLot.openingBid + loseLot.bidIncrement);
  if (hasStrongAi) {
    res = placeAuctionBid(state, 'farm-1', loseLot, loseLot.openingBid, loseLot.startMs + 5000);
    assert.equal(res.ok, true);
    state = res.state;
  }

  // Simulate closing tab and reopening after auction window ends
  const reloaded = normalizeState(JSON.parse(JSON.stringify(state)));
  const settled = settleExpiredAuctions(reloaded, winLot.endMs + 10000);
  state = settled.state;

  const winRec = state.auctions.settled[winLot.lotId];
  assert.equal(winRec.outcome, 'won');
  assert.equal(winRec.finalBid, winBidAmt);
  assert.equal(state.farms[0].cash, 1000000 - winBidAmt);
  assert.equal(state.farms[0].equipment.length, 1);
  assert.ok(state.farms[0].equipment[0].resalePrice < winBidAmt);
  assert.equal(state.farms[0].ledger[0].type, 'equip_spend');
  assert.equal(state.farms[0].ledger[0].category, 'Won Auction');
  assert.equal(state.farms[0].ledger[0].amount, -winBidAmt);

  if (hasStrongAi) {
    const loseRec = state.auctions.settled[loseLot.lotId];
    assert.equal(loseRec.outcome, 'lost');
    assert.equal(loseRec.entryId, null);
  }

  // Undo won auction restores cash and removes machine from shed
  const undo = deleteLedgerEntry(state, 'farm-1', winRec.entryId);
  assert.equal(undo.ok, true);
  assert.equal(undo.state.farms[0].cash, 1000000);
  assert.equal(undo.state.farms[0].equipment.length, 0);

  // If the winning farmId no longer exists, settleExpiredAuctions falls back to the active farm and still deducts cash
  let orphanState = createDefaultState();
  orphanState = setCashBalance(orphanState, 'farm-1', 800000, 'Start').state;
  orphanState.auctions.bids[winLot.lotId] = [
    {
      clientId: 'pc-orphan-test',
      farmId: 'deleted-farm-99',
      farmName: 'Old Deleted Farm',
      amount: winBidAmt,
      atMs: winLot.startMs + 5000,
    },
  ];
  const orphanSettled = settleExpiredAuctions(orphanState, winLot.endMs + 10000, 'pc-orphan-test');
  assert.equal(orphanSettled.settledNow.length, 1);
  assert.equal(orphanSettled.settledNow[0].outcome, 'won');
  assert.equal(orphanSettled.settledNow[0].farmId, 'farm-1');
  assert.equal(orphanSettled.state.farms[0].cash, 800000 - winBidAmt);
  assert.equal(orphanSettled.state.farms[0].equipment.length, 1);
  assert.equal(orphanSettled.state.farms[0].ledger[0].type, 'equip_spend');
  assert.equal(orphanSettled.state.farms[0].ledger[0].category, 'Won Auction');
  assert.equal(orphanSettled.state.farms[0].ledger[0].amount, -winBidAmt);
});

test('multi-computer auctions allow two PCs (even same farmId) to outbid each other and charge only the winner', () => {
  const lot = getAuctionLotsForSlot(120)[0];
  const maxAi = lot.aiBidders.length > 0 ? Math.max(...lot.aiBidders.map((a) => a.maxBid)) : lot.openingBid;
  const bidA = Math.max(lot.openingBid, maxAi + lot.bidIncrement);
  const bidB = bidA + lot.bidIncrement;

  let stateA = setCashBalance(createDefaultState(), 'farm-1', 1000000, 'Start A').state;
  let stateB = setCashBalance(createDefaultState(), 'farm-1', 1000000, 'Start B').state;

  // Save custom room code
  stateA = setAuctionRoomCode(stateA, 'Knutson Brothers').state;
  assert.equal(stateA.auctions.roomCode, 'knutson-brothers');

  // Computer A places winning bid at t1
  const resA = placeAuctionBid(stateA, 'farm-1', lot, bidA, lot.startMs + 5000, 'pc-rhys');
  assert.equal(resA.ok, true);
  stateA = resA.state;

  // Computer B syncs Computer A's bid (same farmId 'farm-1', different clientId!)
  const remoteRowA = {
    lot_id: lot.lotId,
    bidder_client_id: 'pc-rhys',
    farm_id: 'farm-1',
    farm_name: 'My Farm',
    amount: bidA,
    at_ms: lot.startMs + 5000,
  };
  let mergeB = mergeRemoteAuctionBids(stateB, [remoteRowA], 'pc-brother');
  assert.equal(mergeB.changed, true);
  stateB = mergeB.state;

  // Computer B outbids Computer A even though both use 'farm-1'
  const resB = placeAuctionBid(stateB, 'farm-1', lot, bidB, lot.startMs + 10000, 'pc-brother');
  assert.equal(resB.ok, true);
  stateB = resB.state;

  // Computer A syncs Computer B's bid (twice to verify deduplication)
  const remoteRowB = {
    lot_id: lot.lotId,
    bidder_client_id: 'pc-brother',
    farm_id: 'farm-1',
    farm_name: "Brother's Farm",
    amount: bidB,
    at_ms: lot.startMs + 10000,
  };
  const mergeA1 = mergeRemoteAuctionBids(stateA, [remoteRowA, remoteRowB], 'pc-rhys');
  assert.equal(mergeA1.changed, true);
  const mergeA2 = mergeRemoteAuctionBids(mergeA1.state, [remoteRowA, remoteRowB], 'pc-rhys');
  assert.equal(mergeA2.changed, false);
  stateA = mergeA2.state;

  // Clock-skew tolerance: even if another PC's clock is 2 minutes ahead of Computer A's nowMs,
  // Computer A must still immediately show that competing bid!
  const skewedFutureBid = {
    clientId: 'pc-cousin',
    farmId: 'farm-1',
    farmName: "Cousin's Farm",
    amount: bidB + lot.bidIncrement,
    atMs: lot.startMs + 130000,
  };
  const skewedResolved = resolveAuctionLotState(
    lot,
    [...(stateA.auctions.bids[lot.lotId] || []), skewedFutureBid],
    lot.startMs + 10000,
    'pc-rhys'
  );
  assert.equal(skewedResolved.highBidder.name, "Cousin's Farm");
  assert.equal(skewedResolved.currentBid, bidB + lot.bidIncrement);

  // After window closes: ONLY Computer B wins & pays; Computer A loses with $0 charged
  const settledA = settleExpiredAuctions(stateA, lot.endMs + 5000, 'pc-rhys');
  const settledB = settleExpiredAuctions(stateB, lot.endMs + 5000, 'pc-brother');

  assert.equal(settledA.state.auctions.settled[lot.lotId].outcome, 'lost');
  assert.equal(settledA.state.auctions.settled[lot.lotId].winnerName, "Brother's Farm");
  assert.equal(settledA.state.farms[0].cash, 1000000);
  assert.equal(settledA.state.farms[0].equipment.length, 0);

  assert.equal(settledB.state.auctions.settled[lot.lotId].outcome, 'won');
  assert.equal(settledB.state.auctions.settled[lot.lotId].finalBid, bidB);
  assert.equal(settledB.state.farms[0].cash, 1000000 - bidB);
  assert.equal(settledB.state.farms[0].equipment.length, 1);
});

test('buyLand deducts $24,000 per acre, tracks owned acres, preserves legacy saves, and supports Undo', () => {
  assert.equal(LAND_PRICE_PER_ACRE, 24000);

  // Legacy farm without acres normalizes safely to 0
  const legacyRaw = {
    version: 1,
    activeFarmId: 'farm-1',
    farms: [{ id: 'farm-1', name: 'Old Farm', cash: 5000000, bins: [], equipment: [], ledger: [] }],
  };
  let state = normalizeState(legacyRaw);
  assert.equal(state.farms[0].acres, 0);

  // Invalid acre amounts rejected cleanly
  assert.equal(buyLand(state, 'farm-1', { acres: 0 }).ok, false);
  assert.equal(buyLand(state, 'farm-1', { acres: -10 }).ok, false);

  // Buy 160 acres -> -$3,840,000
  let res = buyLand(state, 'farm-1', { acres: 160, dateStr: '2026-12-27', note: 'North quarter' });
  assert.equal(res.ok, true);
  state = res.state;
  assert.equal(state.farms[0].cash, 5000000 - 3840000);
  assert.equal(state.farms[0].acres, 160);
  assert.equal(res.entry.type, 'land_buy');
  assert.equal(res.entry.amount, -3840000);
  assert.equal(res.entry.pricePerAcre, 24000);

  // Buy 12.5 acres -> -$300,000
  res = buyLand(state, 'farm-1', { acres: 12.5, dateStr: '2026-12-27', note: 'Corner strip' });
  assert.equal(res.ok, true);
  state = res.state;
  const secondEntryId = res.entry.id;
  assert.equal(state.farms[0].cash, 5000000 - 3840000 - 300000);
  assert.equal(state.farms[0].acres, 172.5);

  // Undo restores cash and owned acres
  const undo = deleteLedgerEntry(state, 'farm-1', secondEntryId);
  assert.equal(undo.ok, true);
  assert.equal(undo.state.farms[0].cash, 5000000 - 3840000);
  assert.equal(undo.state.farms[0].acres, 160);
});

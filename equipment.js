import { dayIndexFromDateStr, getLocalDateStr, getMarketSlotInfo, resolveMarketSlotIdx, mulberry32 } from './market.js';

export const EQUIPMENT_CATEGORIES = [
  'Tractors',
  'Combines & Harvesters',
  'Headers & Attachments',
  'Seeders & Tillage',
  'Sprayers & Applicators',
  'Mowers & Hay',
  'Grain Carts & Handling',
  'Trucks & Semis',
  'Yard, Scrapers & Other',
];

export const BRAND_COLORS = {
  'John Deere': '#367c2b',
  'Case IH': '#dc2626',
  Versatile: '#b91c1c',
  Caterpillar: '#eab308',
  Fendt: '#65a30d',
  Challenger: '#f59e0b',
  Gleaner: '#94a3b8',
  'New Holland': '#2563eb',
  Chevrolet: '#d97706',
  MacDon: '#ea580c',
  "Elmer's": '#dc2626',
  'J&M': '#0284c7',
  Brent: '#15803d',
  Ashland: '#ca8a04',
  Ford: '#2563eb',
  Ram: '#b91c1c',
  'Western Star': '#475569',
  Peterbilt: '#b91c1c',
  'Farm Utility': '#64748b',
  Steiger: '#84cc16',
  International: '#dc2626',
};

const DEALER_LOCATIONS = [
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

const SALE_DISCOUNTS = [15, 20, 25, 30, 35];
export const DAILY_SALE_COUNT = 10;
export const RESALE_RATE_NEW = 0.75;
export const RESALE_RATE_USED = 0.80;

export const EQUIPMENT_MODELS = [
  // ===================== CASE IH (20) =====================
  {
    modelId: 'case-super-m',
    name: 'Case Super M',
    aliases: 'case ih farmall super m vintage classic tractor',
    brand: 'Case IH',
    category: 'Tractors',
    yearRange: [1952, 1954],
    basePrice: 8500,
    specs: '47 HP • Row Crop • Gas • Vintage Classic',
    usageUnit: 'hrs',
    isClassic: true,
  },
  {
    modelId: 'case-9380',
    name: 'Case 9380',
    aliases: 'case ih 9380 4wd steiger tractor',
    brand: 'Case IH',
    category: 'Tractors',
    yearRange: [1996, 2000],
    basePrice: 92000,
    specs: '400 HP • 4WD • Cummins N14 • Duals',
    usageUnit: 'hrs',
    isClassic: true,
  },
  {
    modelId: 'case-9380-qt',
    name: 'Case 9380 Quadtrac',
    aliases: 'case ih 9380 quadtrac qt 4-track tractor',
    brand: 'Case IH',
    category: 'Tractors',
    yearRange: [1997, 2000],
    basePrice: 138000,
    specs: '400 HP • Quadtrac • 30" Tracks • Dual Hyd',
    usageUnit: 'hrs',
    isClassic: true,
  },
  {
    modelId: 'case-595-quadtrac',
    name: 'Case IH 595 Quadtrac',
    aliases: 'case ih steiger 595 quadtrac qt 4-track 2016 tractor',
    brand: 'Case IH',
    category: 'Tractors',
    yearRange: [2015, 2018],
    basePrice: 435000,
    specs: '595 HP • Steiger Quadtrac • 30" Tracks • PowerDrive 16-Spd',
    usageUnit: 'hrs',
  },
  {
    modelId: 'case-340-cvt',
    name: 'Case 340 CVT',
    aliases: 'case ih magnum 340 cvt row crop tractor',
    brand: 'Case IH',
    category: 'Tractors',
    yearRange: [2017, 2024],
    basePrice: 315000,
    specs: '340 HP • CVT • Suspended Front • Duals',
    usageUnit: 'hrs',
  },
  {
    modelId: 'case-145-maxxum',
    name: 'Case 145 Maxxum',
    aliases: 'case ih maxxum 145 mfwd tractor',
    brand: 'Case IH',
    category: 'Tractors',
    yearRange: [2016, 2023],
    basePrice: 128000,
    specs: '145 HP • MFWD • ActiveDrive • Cab',
    usageUnit: 'hrs',
  },
  {
    modelId: 'case-7150-magnum',
    name: 'Case 7150 Magnum',
    aliases: 'case ih 7150 magnum classic tractor',
    brand: 'Case IH',
    category: 'Tractors',
    yearRange: [1988, 1994],
    basePrice: 48000,
    specs: '215 HP • 18-Spd PowerShift • MFWD/2WD',
    usageUnit: 'hrs',
    isClassic: true,
  },
  {
    modelId: 'case-8250-combine',
    name: 'Case 8250 Combine',
    aliases: 'case ih axial flow 8250 combine harvester',
    brand: 'Case IH',
    category: 'Combines & Harvesters',
    yearRange: [2019, 2024],
    basePrice: 545000,
    specs: 'Class 8 • Axial-Flow • 410 bu Tank • Harvest Command',
    usageUnit: 'sep hrs',
  },
  {
    modelId: 'case-9250-combine',
    name: 'Case 9250 Combine',
    aliases: 'case ih axial flow 9250 combine harvester',
    brand: 'Case IH',
    category: 'Combines & Harvesters',
    yearRange: [2019, 2025],
    basePrice: 665000,
    specs: 'Class 9 • Axial-Flow • 410 bu Tank • AFS Harvest',
    usageUnit: 'sep hrs',
  },
  {
    modelId: 'case-af11-combine',
    name: 'Case AF11 Combine',
    aliases: 'case ih af11 dual rotor combine harvester',
    brand: 'Case IH',
    category: 'Combines & Harvesters',
    yearRange: [2024, 2025],
    basePrice: 1050000,
    specs: 'Class 11 • Dual Rotor • 775 HP • 567 bu Tank',
    usageUnit: 'sep hrs',
  },
  {
    modelId: 'case-ih-8230-combine',
    name: 'Case IH 8230 Combine',
    aliases: 'case 8230 axial flow combine harvester',
    brand: 'Case IH',
    category: 'Combines & Harvesters',
    yearRange: [2012, 2014],
    basePrice: 205000,
    specs: 'Class 8 • Axial-Flow • 350 bu Tank • Luxury Cab',
    usageUnit: 'sep hrs',
  },
  {
    modelId: 'case-wd2505-windrower',
    name: 'Case WD2505 Windrower',
    aliases: 'case ih wd2505 swather windrower',
    brand: 'Case IH',
    category: 'Mowers & Hay',
    yearRange: [2019, 2024],
    basePrice: 245000,
    specs: '250 HP • Self-Propelled • AFS Guidance',
    usageUnit: 'hrs',
  },
  {
    modelId: 'case-580-4wd',
    name: 'Case IH 580 4WD',
    aliases: 'case ih steiger 580 4wd articulated 2016 tractor',
    brand: 'Case IH',
    category: 'Tractors',
    yearRange: [2015, 2018],
    basePrice: 385000,
    specs: '580 HP • Steiger 4WD • 800/70R38 Duals • PowerDrive 16-Spd',
    usageUnit: 'hrs',
  },
  {
    modelId: 'case-30ft-header',
    name: 'Case 30 ft Header',
    aliases: 'case ih 30ft flex grain header',
    brand: 'Case IH',
    category: 'Headers & Attachments',
    yearRange: [2008, 2018],
    basePrice: 36000,
    specs: '30 ft • Flex Auger / Draper • Reel Fore/Aft',
    usageUnit: 'acres',
  },
  {
    modelId: 'case-40ft-header',
    name: 'Case 40 ft Header',
    aliases: 'case ih 40ft draper grain header',
    brand: 'Case IH',
    category: 'Headers & Attachments',
    yearRange: [2014, 2023],
    basePrice: 78000,
    specs: '40 ft • Draper • Single Point Hookup',
    usageUnit: 'acres',
  },
  {
    modelId: 'case-macdon-fd250',
    name: 'Case MacDon FD250 Draper',
    aliases: 'case macdon fd250 50ft flexdraper header',
    brand: 'MacDon',
    category: 'Headers & Attachments',
    yearRange: [2022, 2025],
    basePrice: 172000,
    specs: '50 ft • FlexDraper • Active Float • Case Adapter',
    usageUnit: 'acres',
  },
  {
    modelId: 'case-hdx-windrow-header',
    name: 'Case HDX Windrow Header',
    aliases: 'case ih hdx hay disc windrow header',
    brand: 'Case IH',
    category: 'Headers & Attachments',
    yearRange: [2015, 2023],
    basePrice: 44000,
    specs: '16–18 ft • Disc Windrower Header • Rubber Rolls',
    usageUnit: 'acres',
  },
  {
    modelId: 'case-rd165-header',
    name: 'Case RD165 Header',
    aliases: 'case ih rd165 disc mower conditioner header',
    brand: 'Case IH',
    category: 'Headers & Attachments',
    yearRange: [2014, 2022],
    basePrice: 34000,
    specs: '16 ft • Rotary Disc • Windrower Mount',
    usageUnit: 'acres',
  },
  {
    modelId: 'case-12-row-corn',
    name: 'Case 12 Row Corn Header',
    aliases: 'case ih 12r 12 row 30in corn head header',
    brand: 'Case IH',
    category: 'Headers & Attachments',
    yearRange: [2012, 2022],
    basePrice: 68000,
    specs: '12-Row 30" • Knife Rolls • Auto Header Height',
    usageUnit: 'acres',
  },
  {
    modelId: 'case-16-row-corn',
    name: 'Case 16 Row Corn Header',
    aliases: 'case ih 16r 16 row 30in folding corn head header',
    brand: 'Case IH',
    category: 'Headers & Attachments',
    yearRange: [2015, 2024],
    basePrice: 118000,
    specs: '16-Row 30" • Folding • Stalk Chopping',
    usageUnit: 'acres',
  },

  // ===================== JOHN DEERE TRACTORS (19) =====================
  {
    modelId: 'jd-4555',
    name: 'John Deere 4555',
    aliases: 'jd 4555 classic tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [1989, 1992],
    basePrice: 54000,
    specs: '155 HP • PowerShift • Sound-Gard Cab • MFWD',
    usageUnit: 'hrs',
    isClassic: true,
  },
  {
    modelId: 'jd-8430',
    name: 'John Deere 8430',
    aliases: 'jd 8430 mfwd row crop tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2006, 2009],
    basePrice: 142000,
    specs: '275 HP • ILS Front • IVT / PowerShift • Duals',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-8450',
    name: 'John Deere 8450',
    aliases: 'jd 8450 4wd articulated tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [1982, 1988],
    basePrice: 44000,
    specs: '225 HP • 4WD Articulated • Quad-Range • Duals',
    usageUnit: 'hrs',
    isClassic: true,
  },
  {
    modelId: 'jd-8760',
    name: 'John Deere 8760',
    aliases: 'jd 8760 4wd articulated tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [1989, 1993],
    basePrice: 68000,
    specs: '300 HP • 4WD • 12-Spd Syncro / PowerShift',
    usageUnit: 'hrs',
    isClassic: true,
  },
  {
    modelId: 'jd-8320r-old',
    name: 'Old John Deere 8320R',
    aliases: 'jd 8320r older gen tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2009, 2013],
    basePrice: 165000,
    specs: '320 HP • ILS • PowerShift • AutoTrac Ready',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-8220',
    name: 'John Deere 8220',
    aliases: 'jd 8220 mfwd row crop tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2002, 2005],
    basePrice: 108000,
    specs: '225 HP • 16-Spd PowerShift • MFWD • Duals',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-9470rx',
    name: 'John Deere 9470RX',
    aliases: 'jd 9470rx 4-track tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2016, 2020],
    basePrice: 445000,
    specs: '470 HP • e18 PowerShift • 30" Tracks • 5 Remotes',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-7230r-loader',
    name: 'John Deere 7230R w/ Loader',
    aliases: 'jd 7230r loader tractor h480',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2013, 2019],
    basePrice: 178000,
    specs: '230 HP • H480/700M Loader • TLS Front • IVT',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-8320r-newer',
    name: 'John Deere 8320R (newer)',
    aliases: 'jd 8320r newer gen tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2016, 2019],
    basePrice: 278000,
    specs: '320 HP • e23 / IVT • ILS Front • CommandView III',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-9510rt',
    name: 'John Deere 9510RT',
    aliases: 'jd 9510rt 2-track tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2012, 2014],
    basePrice: 198000,
    specs: '510 HP • 2-Track • 36" Belts • 18-Spd PowerShift',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-7215r',
    name: 'John Deere 7215R',
    aliases: 'jd 7215r mfwd tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2012, 2016],
    basePrice: 148000,
    specs: '215 HP • CommandQuad / IVT • 3-Pt & PTO',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-7r-250',
    name: 'John Deere 7R 250',
    aliases: 'jd 7r250 7r 250 mfwd tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2020, 2024],
    basePrice: 318000,
    specs: '250 HP • IVT • CommandPRO • TLS Front',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-9r-540',
    name: 'John Deere 9R 540',
    aliases: 'jd 9r540 9r 540 4wd tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2021, 2025],
    basePrice: 595000,
    specs: '540 HP • e18 • 800/70R38 Duals • HydraCushion',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-9rx-640',
    name: 'John Deere 9RX 640',
    aliases: 'jd 9rx640 9rx 640 4-track tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2021, 2025],
    basePrice: 820000,
    specs: '640 HP • 4-Track • 36" Belts • Signature Edition',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-8rt-370',
    name: 'John Deere 8RT 370',
    aliases: 'jd 8rt370 8rt 370 2-track tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2020, 2024],
    basePrice: 415000,
    specs: '370 HP • 2-Track • e23 / IVT • AirCushion',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-8rx-410',
    name: 'John Deere 8RX 410',
    aliases: 'jd 8rx410 8rx 410 4-track tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2020, 2025],
    basePrice: 565000,
    specs: '410 HP • 4-Track • e23 PowerShift • AutoTrac',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-9rx-710',
    name: 'John Deere 9RX 710',
    aliases: 'jd 9rx710 9rx 710 4-track tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2024, 2025],
    basePrice: 1125000,
    specs: '710 HP • JD18X Engine • 4-Track • High-Flow Hyd',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-8520t',
    name: 'John Deere 8520T',
    aliases: 'jd 8520t track 2-track tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [2002, 2005],
    basePrice: 118000,
    specs: '295 HP • 2-Track • 16-Spd PowerShift • PTO',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-8200',
    name: 'John Deere 8200',
    aliases: 'jd 8200 mfwd row crop classic tractor',
    brand: 'John Deere',
    category: 'Tractors',
    yearRange: [1995, 1999],
    basePrice: 82000,
    specs: '180 HP • 16-Spd PowerShift • MFWD • Duals',
    usageUnit: 'hrs',
    isClassic: true,
  },

  // ===================== JOHN DEERE COMBINES & HARVESTERS (8) =====================
  {
    modelId: 'jd-turbo-7720',
    name: 'John Deere Turbo 7720',
    aliases: 'jd 7720 turbo titan combine harvester',
    brand: 'John Deere',
    category: 'Combines & Harvesters',
    yearRange: [1979, 1984],
    basePrice: 24000,
    specs: 'Classic Walker Combine • 190 bu Tank • Straw Chopper',
    usageUnit: 'sep hrs',
    isClassic: true,
  },
  {
    modelId: 'jd-9610',
    name: 'John Deere 9610',
    aliases: 'jd 9610 maximizer combine harvester',
    brand: 'John Deere',
    category: 'Combines & Harvesters',
    yearRange: [1998, 2000],
    basePrice: 48000,
    specs: 'Maximizer • 240 bu Tank • Straw Spreader',
    usageUnit: 'sep hrs',
    isClassic: true,
  },
  {
    modelId: 'jd-s680',
    name: 'John Deere S680',
    aliases: 'jd s680 combine harvester',
    brand: 'John Deere',
    category: 'Combines & Harvesters',
    yearRange: [2012, 2017],
    basePrice: 265000,
    specs: 'Class 8 • 400 bu Tank • Duals • Fine Cut Chopper',
    usageUnit: 'sep hrs',
  },
  {
    modelId: 'jd-s690-tracks',
    name: 'John Deere S690 w/ Tracks',
    aliases: 'jd s690 tracks tracked combine harvester',
    brand: 'John Deere',
    category: 'Combines & Harvesters',
    yearRange: [2013, 2017],
    basePrice: 345000,
    specs: 'Class 9 • 36" Front Tracks • 400 bu • Contour-Master',
    usageUnit: 'sep hrs',
  },
  {
    modelId: 'jd-s790',
    name: 'John Deere S790',
    aliases: 'jd s790 combine harvester',
    brand: 'John Deere',
    category: 'Combines & Harvesters',
    yearRange: [2018, 2024],
    basePrice: 545000,
    specs: 'Class 9 • Combine Advisor • 400 bu • PowerFold',
    usageUnit: 'sep hrs',
  },
  {
    modelId: 'jd-x9-1100-tires',
    name: 'John Deere X9 1100 w/ Tires',
    aliases: 'jd x9 1100 x91100 tires duals combine harvester',
    brand: 'John Deere',
    category: 'Combines & Harvesters',
    yearRange: [2021, 2025],
    basePrice: 945000,
    specs: 'Class 11 • Dual Separator • Front Duals • 460 bu',
    usageUnit: 'sep hrs',
  },
  {
    modelId: 'jd-x9-1100-tracks',
    name: 'John Deere X9 1100 w/ Tracks',
    aliases: 'jd x9 1100 x91100 tracks tracked combine harvester',
    brand: 'John Deere',
    category: 'Combines & Harvesters',
    yearRange: [2021, 2025],
    basePrice: 1085000,
    specs: 'Class 11 • 36" Front Tracks • Dual Separator • 460 bu',
    usageUnit: 'sep hrs',
  },
  {
    modelId: 'jd-8600-forage',
    name: 'John Deere 8600 Forage Harvester',
    aliases: 'jd 8600 self propelled forage silage chopper harvester',
    brand: 'John Deere',
    category: 'Combines & Harvesters',
    yearRange: [2016, 2023],
    basePrice: 425000,
    specs: '616 HP • ProDrive • Kernel Processor • HarvestLab',
    usageUnit: 'sep hrs',
  },

  // ===================== JOHN DEERE HEADERS (10) =====================
  {
    modelId: 'jd-50ft-header',
    name: 'John Deere 50 ft Header',
    aliases: 'jd 50ft rdf50 hd50f draper header',
    brand: 'John Deere',
    category: 'Headers & Attachments',
    yearRange: [2020, 2025],
    basePrice: 158000,
    specs: '50 ft • Hinged Frame Draper • HydraFlex',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-40ft-header',
    name: 'John Deere 40 ft Header',
    aliases: 'jd 40ft 640fd 740fd draper header',
    brand: 'John Deere',
    category: 'Headers & Attachments',
    yearRange: [2014, 2023],
    basePrice: 82000,
    specs: '40 ft • HydraFlex Draper • Flip-Over Reel',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-30ft-header',
    name: 'John Deere 30 ft Header',
    aliases: 'jd 30ft 630f 630fd flex grain header',
    brand: 'John Deere',
    category: 'Headers & Attachments',
    yearRange: [2005, 2018],
    basePrice: 36000,
    specs: '30 ft • HydraFlex • Full Finger Auger',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-25ft-header',
    name: 'John Deere 25 ft Header',
    aliases: 'jd 25ft 625f 925f flex grain header',
    brand: 'John Deere',
    category: 'Headers & Attachments',
    yearRange: [1998, 2014],
    basePrice: 22000,
    specs: '25 ft • Flex Platform • Single Point Hookup',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-15ft-header',
    name: 'John Deere 15 ft Header',
    aliases: 'jd 15ft small pickup rigid grain header',
    brand: 'John Deere',
    category: 'Headers & Attachments',
    yearRange: [1985, 2005],
    basePrice: 9500,
    specs: '15 ft • Compact Header / Pickup • Classic Fit',
    usageUnit: 'acres',
    isClassic: true,
  },
  {
    modelId: 'jd-12-row-corn',
    name: 'John Deere 12 Row Corn Header',
    aliases: 'jd 12r 12 row 612c c12f corn head header',
    brand: 'John Deere',
    category: 'Headers & Attachments',
    yearRange: [2010, 2023],
    basePrice: 72000,
    specs: '12-Row 30" • Knife Rolls • RowSense',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-6-row-corn',
    name: 'John Deere 6 Row Corn Header',
    aliases: 'jd 6r 6 row 606c 643 corn head header',
    brand: 'John Deere',
    category: 'Headers & Attachments',
    yearRange: [1992, 2012],
    basePrice: 18500,
    specs: '6-Row 30" • Non-Chopping • Poly Snouts',
    usageUnit: 'acres',
    isClassic: true,
  },
  {
    modelId: 'jd-16-row-corn',
    name: 'John Deere 16 Row Corn Header',
    aliases: 'jd 16r 16 row c16f 616c corn head header',
    brand: 'John Deere',
    category: 'Headers & Attachments',
    yearRange: [2015, 2025],
    basePrice: 138000,
    specs: '16-Row 30" • Folding • StalkMaster Chopping',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-8-row-corn',
    name: 'John Deere 8 Row Corn Header',
    aliases: 'jd 8r 8 row 608c 843 corn head header',
    brand: 'John Deere',
    category: 'Headers & Attachments',
    yearRange: [2000, 2016],
    basePrice: 36000,
    specs: '8-Row 30" • Hydraulic Deck Plates • Poly',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-forage-header',
    name: 'John Deere Forage Header',
    aliases: 'jd kemper 770 460 silage corn forage header',
    brand: 'John Deere',
    category: 'Headers & Attachments',
    yearRange: [2012, 2023],
    basePrice: 78000,
    specs: 'Rotary Silage Head • 10–12 Row • Fits 8000/9000 SPFH',
    usageUnit: 'acres',
  },

  // ===================== SPRAYERS & APPLICATORS (4) =====================
  {
    modelId: 'jd-r4038-sprayer',
    name: 'John Deere R4038 Sprayer',
    aliases: 'jd r4038 high clearance self propelled sprayer',
    brand: 'John Deere',
    category: 'Sprayers & Applicators',
    yearRange: [2015, 2020],
    basePrice: 335000,
    specs: '1,000 gal SS Tank • 120 ft Boom • BoomTrac',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-r4036-spreader',
    name: 'John Deere R4036 Fertilizer Spreader',
    aliases: 'jd r4036 dry spinner box fertilizer applicator spreader',
    brand: 'John Deere',
    category: 'Sprayers & Applicators',
    yearRange: [2017, 2022],
    basePrice: 365000,
    specs: 'DN485 Dry Box • Twin Spinner • Variable Rate',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-612r-sprayer',
    name: 'John Deere 612R Sprayer',
    aliases: 'jd 612r high clearance sprayer',
    brand: 'John Deere',
    category: 'Sprayers & Applicators',
    yearRange: [2022, 2025],
    basePrice: 600000,
    specs: '1,200 gal • 120 ft Carbon Boom • ExactApply',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-anhydrous-tanks',
    name: 'John Deere Anhydrous Tanks',
    aliases: 'jd nh3 anhydrous ammonia nurse tanks wagon',
    brand: 'John Deere',
    category: 'Sprayers & Applicators',
    yearRange: [2005, 2020],
    basePrice: 28000,
    specs: 'Twin 1,450 gal NH3 Nurse Tanks • Running Gear',
    usageUnit: 'units',
  },

  // ===================== MOWERS & HAY (7) =====================
  {
    modelId: 'jd-w235r-windrower',
    name: 'John Deere W235R Windrower',
    aliases: 'jd w235r rotary swather windrower',
    brand: 'John Deere',
    category: 'Mowers & Hay',
    yearRange: [2017, 2024],
    basePrice: 185000,
    specs: '235 HP • Self-Propelled • AutoTrac Ready',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-r500-mower-header',
    name: 'John Deere R500 Mower Header',
    aliases: 'jd r500 rotary disc hay mower header',
    brand: 'John Deere',
    category: 'Mowers & Hay',
    yearRange: [2017, 2024],
    basePrice: 44000,
    specs: '16 ft • Rotary Disc • Impeller Conditioner',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-561r-baler',
    name: 'John Deere 561R Baler',
    aliases: 'jd 561r round baler hay',
    brand: 'John Deere',
    category: 'Mowers & Hay',
    yearRange: [2023, 2025],
    basePrice: 78000,
    specs: '5×6 Bales • MegaWide • Net Wrap • Silage Ready',
    usageUnit: 'units',
  },
  {
    modelId: 'jd-old-round-baler',
    name: 'John Deere Old Round Baler',
    aliases: 'jd 535 567 classic old round baler hay',
    brand: 'John Deere',
    category: 'Mowers & Hay',
    yearRange: [1988, 2002],
    basePrice: 11500,
    specs: '5×6 Bales • Twine Tie • 540 PTO',
    usageUnit: 'units',
    isClassic: true,
  },
  {
    modelId: 'jd-338-square-baler',
    name: 'John Deere 338 Square Baler',
    aliases: 'jd 338 small square baler hay',
    brand: 'John Deere',
    category: 'Mowers & Hay',
    yearRange: [1995, 2014],
    basePrice: 28000,
    specs: 'Small Square • Twine Knotters • 540 PTO',
    usageUnit: 'units',
  },
  {
    modelId: 'jd-big-rake',
    name: 'Big John Deere Rake',
    aliases: 'jd wheel hay rake big v-rake',
    brand: 'John Deere',
    category: 'Mowers & Hay',
    yearRange: [2010, 2022],
    basePrice: 24500,
    specs: '14–16 Wheel High-Capacity V-Rake • Hydraulic Fold',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-batwing-mower',
    name: 'John Deere Batwing Mower',
    aliases: 'jd fc15e hx15 batwing rotary cutter mower',
    brand: 'John Deere',
    category: 'Mowers & Hay',
    yearRange: [2012, 2023],
    basePrice: 26500,
    specs: '15 ft Flex-Wing • 1000 PTO • Safety Chains',
    usageUnit: 'acres',
  },

  // ===================== SEEDERS & TILLAGE (8) =====================
  {
    modelId: 'jd-45ft-air-drill-1910',
    name: 'JD 45 ft Air Drill + 1910 Cart',
    aliases: 'john deere 1890 1830 45ft air drill 1910 air cart seeder',
    brand: 'John Deere',
    category: 'Seeders & Tillage',
    yearRange: [2010, 2018],
    basePrice: 185000,
    specs: '45 ft • 10" Spacing • 350–430 bu Tow-Behind Cart',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-24r-1775nt',
    name: 'JD 24 Row 1775NT ExactEmerge',
    aliases: 'john deere 1775nt 24r 24 row exactemerge planter',
    brand: 'John Deere',
    category: 'Seeders & Tillage',
    yearRange: [2017, 2024],
    basePrice: 315000,
    specs: '24-Row 30" • High-Speed ExactEmerge • CCS Bulk Fill',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-16r-1775',
    name: 'JD 16 Row 1775 ExactEmerge',
    aliases: 'john deere 1775 16r 16 row exactemerge planter',
    brand: 'John Deere',
    category: 'Seeders & Tillage',
    yearRange: [2016, 2023],
    basePrice: 215000,
    specs: '16-Row 30" • High-Speed ExactEmerge • Liquid Fert',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-1590-drill',
    name: 'JD 1590 Drill',
    aliases: 'john deere 1590 no-till grain drill seeder',
    brand: 'John Deere',
    category: 'Seeders & Tillage',
    yearRange: [2005, 2021],
    basePrice: 54000,
    specs: '15–20 ft • No-Till Single Disc • Grass Seed Box',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-small-ripper',
    name: 'Small JD Ripper',
    aliases: 'john deere 512 915 small disc ripper subsoiler tillage',
    brand: 'John Deere',
    category: 'Seeders & Tillage',
    yearRange: [1998, 2012],
    basePrice: 16500,
    specs: '5–7 Shank • Deep Tillage Ripper • Pull Type',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-550-mulch-master',
    name: 'JD 550 Mulch Master',
    aliases: 'john deere 550 mulch master field finisher tillage',
    brand: 'John Deere',
    category: 'Seeders & Tillage',
    yearRange: [1995, 2008],
    basePrice: 24500,
    specs: '25–30 ft • Sweeps & Spike Harrow • Pull Type',
    usageUnit: 'acres',
    isClassic: true,
  },
  {
    modelId: 'jd-637-disc',
    name: 'JD 637 Disc',
    aliases: 'john deere 637 tandem disk disc tillage',
    brand: 'John Deere',
    category: 'Seeders & Tillage',
    yearRange: [2002, 2014],
    basePrice: 32000,
    specs: '28–32 ft • Tandem Cushion Gang • Rear Hitch',
    usageUnit: 'acres',
  },
  {
    modelId: 'speed-disc-25ft',
    name: '25 ft Speed Disc',
    aliases: '25ft high speed disc tillage compact',
    brand: 'Farm Utility',
    category: 'Seeders & Tillage',
    yearRange: [2016, 2024],
    basePrice: 78000,
    specs: '25 ft • Notched Blades • Rubber Cage Roller',
    usageUnit: 'acres',
  },

  // ===================== VERSATILE (4) =====================
  {
    modelId: 'versatile-145',
    name: 'Versatile 145',
    aliases: 'versatile 145 classic 4wd tractor',
    brand: 'Versatile',
    category: 'Tractors',
    yearRange: [1966, 1971],
    basePrice: 15500,
    specs: '185 HP • Cummins V8 • Vintage 4WD Articulated',
    usageUnit: 'hrs',
    isClassic: true,
  },
  {
    modelId: 'versatile-620-lsw',
    name: 'Versatile 620 (LSW Tires)',
    aliases: 'versatile 620 lsw tires 4wd tractor',
    brand: 'Versatile',
    category: 'Tractors',
    yearRange: [2020, 2025],
    basePrice: 545000,
    specs: '620 HP • Cummins X15 • Super Single LSW Tires',
    usageUnit: 'hrs',
  },
  {
    modelId: 'versatile-620-duals',
    name: 'Versatile 620 Duals',
    aliases: 'versatile 620 duals triples 4wd tractor',
    brand: 'Versatile',
    category: 'Tractors',
    yearRange: [2019, 2024],
    basePrice: 515000,
    specs: '620 HP • Cummins X15 • 800/70R38 Duals',
    usageUnit: 'hrs',
  },
  {
    modelId: 'versatile-620dt',
    name: 'Versatile 620DT',
    aliases: 'versatile 620dt deltatrack 4-track tractor',
    brand: 'Versatile',
    category: 'Tractors',
    yearRange: [2020, 2025],
    basePrice: 645000,
    specs: '620 HP • DeltaTrack 36" Belts • CAT TA22 Trans',
    usageUnit: 'hrs',
  },

  // ===================== CATERPILLAR (3) =====================
  {
    modelId: 'cat-65',
    name: 'Cat 65',
    aliases: 'caterpillar cat challenger 65 2-track tractor',
    brand: 'Caterpillar',
    category: 'Tractors',
    yearRange: [1988, 1995],
    basePrice: 46000,
    specs: '270 HP • Rubber Track • 10-Spd PowerShift',
    usageUnit: 'hrs',
    isClassic: true,
  },
  {
    modelId: 'cat-485',
    name: 'Cat 485',
    aliases: 'caterpillar cat lexion 485 combine harvester',
    brand: 'Caterpillar',
    category: 'Combines & Harvesters',
    yearRange: [1998, 2003],
    basePrice: 92000,
    specs: 'Class 8 • Lexion 485 • 310 bu Tank • Tracked',
    usageUnit: 'sep hrs',
    isClassic: true,
  },
  {
    modelId: 'cat-g630-header',
    name: 'Cat G630 Header',
    aliases: 'caterpillar cat g630 flex grain header',
    brand: 'Caterpillar',
    category: 'Headers & Attachments',
    yearRange: [2000, 2008],
    basePrice: 28000,
    specs: '30 ft • Flex Grain Head • Lexion Mount',
    usageUnit: 'acres',
    isClassic: true,
  },

  // ===================== FENDT & CHALLENGER (3) =====================
  {
    modelId: 'fendt-8t',
    name: 'Fendt 8T',
    aliases: 'fendt 8t challenger track tractor',
    brand: 'Fendt',
    category: 'Tractors',
    yearRange: [2020, 2024],
    basePrice: 435000,
    specs: '400+ HP • 2-Track • Vario CVT • AccuTurn',
    usageUnit: 'hrs',
  },
  {
    modelId: 'fendt-1042',
    name: 'Fendt 1042',
    aliases: 'fendt 1042 vario wheeled tractor',
    brand: 'Fendt',
    category: 'Tractors',
    yearRange: [2019, 2025],
    basePrice: 495000,
    specs: '435 HP • VarioDrive CVT • Independent Front Susp',
    usageUnit: 'hrs',
  },
  {
    modelId: 'challenger-1042',
    name: 'Challenger 1042',
    aliases: 'challenger 1042 agco wheeled tractor',
    brand: 'Challenger',
    category: 'Tractors',
    yearRange: [2018, 2023],
    basePrice: 465000,
    specs: '435 HP • MAN 12.4L • VarioDrive CVT • Duals',
    usageUnit: 'hrs',
  },

  // ===================== GLEANER (3) =====================
  {
    modelId: 'gleaner-s96',
    name: 'Gleaner S96 Combine',
    aliases: 'gleaner s96 silver combine harvester',
    brand: 'Gleaner',
    category: 'Combines & Harvesters',
    yearRange: [2017, 2023],
    basePrice: 365000,
    specs: 'Class 6 • Transverse Rotor • 390 bu • Light Footprint',
    usageUnit: 'sep hrs',
  },
  {
    modelId: 'gleaner-35ft-header',
    name: 'Gleaner 35 ft Header',
    aliases: 'gleaner 35ft 35 ft flex draper grain header',
    brand: 'Gleaner',
    category: 'Headers & Attachments',
    yearRange: [2012, 2022],
    basePrice: 58000,
    specs: '35 ft • Flex Draper • Reel Speed Control',
    usageUnit: 'acres',
  },
  {
    modelId: 'gleaner-12-row-corn',
    name: 'Gleaner 12 Row Corn Head',
    aliases: 'gleaner 12r 12 row 30in corn head header',
    brand: 'Gleaner',
    category: 'Headers & Attachments',
    yearRange: [2012, 2022],
    basePrice: 56000,
    specs: '12-Row 30" • Hydraulic Deck Plates • Knife Rolls',
    usageUnit: 'acres',
  },

  // ===================== NEW HOLLAND (4) =====================
  {
    modelId: 'nh-cr-890',
    name: 'New Holland CR 8.90',
    aliases: 'nh cr 8.90 cr8.90 cr890 twin rotor combine harvester',
    brand: 'New Holland',
    category: 'Combines & Harvesters',
    yearRange: [2015, 2024],
    basePrice: 465000,
    specs: 'Class 8 • Twin Rotor • 410 bu Tank • IntelliSense',
    usageUnit: 'sep hrs',
  },
  {
    modelId: 'nh-40ft-draper',
    name: 'NH 40 ft Draper',
    aliases: 'new holland nh 40ft 40 ft 840cd 880cf draper grain header',
    brand: 'New Holland',
    category: 'Headers & Attachments',
    yearRange: [2014, 2024],
    basePrice: 78000,
    specs: '40 ft • Flex Draper • Dual Knife Drive • Split Reel',
    usageUnit: 'acres',
  },
  {
    modelId: 'nh-12-row-corn',
    name: 'NH 12 Row Corn Head',
    aliases: 'new holland nh 12r 12 row 980cr corn head header',
    brand: 'New Holland',
    category: 'Headers & Attachments',
    yearRange: [2012, 2024],
    basePrice: 68000,
    specs: '12-Row 30" • Knife Rolls • Auto Header Height',
    usageUnit: 'acres',
  },
  {
    modelId: 'nh-tj530',
    name: 'New Holland TJ530',
    aliases: 'nh tj530 tj 530 4wd articulated tractor',
    brand: 'New Holland',
    category: 'Tractors',
    yearRange: [2006, 2008],
    basePrice: 165000,
    specs: '530 HP • 4WD Articulated • 16-Spd PowerShift • Duals',
    usageUnit: 'hrs',
  },

  // ===================== GRAIN CARTS & HANDLING (7) =====================
  {
    modelId: 'haul-master-2000',
    name: 'Haul Master 2000 Grain Cart',
    aliases: 'elmers haulmaster haul master 2000 bushel grain cart',
    brand: "Elmer's",
    category: 'Grain Carts & Handling',
    yearRange: [2018, 2025],
    basePrice: 185000,
    specs: '2,000 bu • Transfer Tracks • 22" Auger • Scale',
    usageUnit: 'acres',
  },
  {
    modelId: 'jm-1000-cart',
    name: 'J&M 1000 Bushel Grain Cart',
    aliases: 'j&m jm 1000 bu grain cart auger wagon',
    brand: 'J&M',
    category: 'Grain Carts & Handling',
    yearRange: [2008, 2020],
    basePrice: 54000,
    specs: '1,000 bu • Corner Auger • Roll Tarp • Scale',
    usageUnit: 'acres',
  },
  {
    modelId: 'brent-avalanche-1100',
    name: 'Brent Avalanche 1100 Bushel Grain Cart',
    aliases: 'brent avalanche 1100 1194 1196 bu grain cart',
    brand: 'Brent',
    category: 'Grain Carts & Handling',
    yearRange: [2014, 2023],
    basePrice: 92000,
    specs: '1,100 bu • Dual Auger Avalanche • Tracks / Big Tires',
    usageUnit: 'acres',
  },
  {
    modelId: 'jd-500-grain-cart',
    name: 'John Deere 500 Grain Cart',
    aliases: 'jd 500 small grain cart wagon',
    brand: 'John Deere',
    category: 'Grain Carts & Handling',
    yearRange: [1992, 2005],
    basePrice: 18500,
    specs: '500 bu • Single Tires • 1000 PTO Auger',
    usageUnit: 'acres',
    isClassic: true,
  },
  {
    modelId: 'small-liquid-tank',
    name: 'Small Liquid Tank',
    aliases: 'water nurse liquid fertilizer trailer tank',
    brand: 'Farm Utility',
    category: 'Grain Carts & Handling',
    yearRange: [2008, 2022],
    basePrice: 8500,
    specs: '1,000–1,600 gal Poly Tank • Transfer Pump',
    usageUnit: 'units',
  },
  {
    modelId: 'small-forage-trailer',
    name: 'Small Forage Trailer',
    aliases: 'silage forage dump wagon trailer',
    brand: 'Farm Utility',
    category: 'Grain Carts & Handling',
    yearRange: [2002, 2018],
    basePrice: 16500,
    specs: '16–18 ft Forage Box • Tandem Gear • Rear Unload',
    usageUnit: 'units',
  },
  {
    modelId: 'small-bale-trailer',
    name: 'Small Bale Trailer',
    aliases: 'hay bale flatbed gooseneck trailer',
    brand: 'Farm Utility',
    category: 'Grain Carts & Handling',
    yearRange: [2005, 2022],
    basePrice: 9500,
    specs: '20–24 ft Flat Deck • Holds 8–10 Round Bales',
    usageUnit: 'units',
  },

  // ===================== TRUCKS & SEMIS (7) =====================
  {
    modelId: 'ford-f450-grain',
    name: 'Ford F-450 Grain Truck',
    aliases: 'ford f450 f-450 grain dump flatbed pickup truck',
    brand: 'Ford',
    category: 'Trucks & Semis',
    yearRange: [2012, 2023],
    basePrice: 68000,
    specs: '6.7L Power Stroke • Dump Box • Dually 4×4',
    usageUnit: 'km',
  },
  {
    modelId: 'ram-2500-hd',
    name: 'Ram 2500 Heavy Duty',
    aliases: 'dodge ram 2500 cummins hd pickup truck',
    brand: 'Ram',
    category: 'Trucks & Semis',
    yearRange: [2015, 2024],
    basePrice: 62000,
    specs: '6.7L Cummins • Crew Cab • 4×4 • Gooseneck Prep',
    usageUnit: 'km',
  },
  {
    modelId: 'ford-f350',
    name: 'Ford F-350',
    aliases: 'ford f350 f-350 super duty pickup truck',
    brand: 'Ford',
    category: 'Trucks & Semis',
    yearRange: [2014, 2024],
    basePrice: 59000,
    specs: '6.7L Power Stroke • Crew Cab • 4×4 • Tow Package',
    usageUnit: 'km',
  },
  {
    modelId: 'western-star-tandem',
    name: 'Western Star Tandem Grain Truck',
    aliases: 'western star 4900 tandem grain truck box hoist',
    brand: 'Western Star',
    category: 'Trucks & Semis',
    yearRange: [2004, 2018],
    basePrice: 92000,
    specs: 'Detroit / Cummins • 20ft Grain Box • Twin Screw • Tarp',
    usageUnit: 'km',
  },
  {
    modelId: 'old-peterbilt-389',
    name: 'Old Peterbilt 389',
    aliases: 'pete peterbilt 389 379 sleeper semi grain truck',
    brand: 'Peterbilt',
    category: 'Trucks & Semis',
    yearRange: [2007, 2015],
    basePrice: 112000,
    specs: '500+ HP • 18-Spd Eaton • Wet Kit • Aluminum Wheels',
    usageUnit: 'km',
  },
  {
    modelId: 'old-peterbilt-cabover',
    name: 'Old Flat Face Peterbilt Cabover',
    aliases: 'pete peterbilt 362 flat face cabover vintage semi truck',
    brand: 'Peterbilt',
    category: 'Trucks & Semis',
    yearRange: [1981, 1995],
    basePrice: 56000,
    specs: 'Classic Cabover • Cat / Cummins • 13/18-Spd',
    usageUnit: 'km',
    isClassic: true,
  },
  {
    modelId: 'average-grain-trailer',
    name: 'Average Grain Trailer',
    aliases: 'hopper bottom 42ft grain trailer timpte wilson',
    brand: 'Farm Utility',
    category: 'Trucks & Semis',
    yearRange: [2010, 2021],
    basePrice: 52000,
    specs: '42 ft Aluminum Hopper • 1,100 bu Cap • Roll Tarp',
    usageUnit: 'units',
  },
  {
    modelId: 'chevy-c70-grain',
    name: 'Chevy C70 Grain Truck',
    aliases: 'chevrolet chevy c70 c-70 grain truck box hoist classic',
    brand: 'Chevrolet',
    category: 'Trucks & Semis',
    yearRange: [1979, 1990],
    basePrice: 28000,
    specs: '366/427 Gas or Diesel • 16–18ft Grain Box • Hydraulic Hoist',
    usageUnit: 'km',
    isClassic: true,
  },

  // ===================== CLASSIC 4WD TRACTORS (3) =====================
  {
    modelId: 'steiger-bearcat-km225',
    name: 'Steiger Bearcat KM225',
    aliases: 'steiger bearcat iv km225 km-225 225 4wd articulated classic green tractor',
    brand: 'Steiger',
    category: 'Tractors',
    yearRange: [1983, 1985],
    basePrice: 32000,
    specs: '225 HP • 4WD Articulated • Cat 3306 • 20-Spd • Duals',
    usageUnit: 'hrs',
    isClassic: true,
  },
  {
    modelId: 'case-2670',
    name: 'Case 2670',
    aliases: 'case ih 2670 traction king crab steer 4wd classic tractor',
    brand: 'Case IH',
    category: 'Tractors',
    yearRange: [1974, 1979],
    basePrice: 22000,
    specs: '256 HP • 4WD Crab Steer • Traction King • 12-Spd PowerShift',
    usageUnit: 'hrs',
    isClassic: true,
  },
  {
    modelId: 'international-4156',
    name: 'International 4156',
    aliases: 'international harvester ih 4156 4wd crab steer classic tractor',
    brand: 'International',
    category: 'Tractors',
    yearRange: [1969, 1970],
    basePrice: 24000,
    specs: '140 PTO HP • 4WD Crab Steer • IH DT429 • 8-Spd • Vintage Classic',
    usageUnit: 'hrs',
    isClassic: true,
  },

  // ===================== YARD, SCRAPERS & OTHER (3) =====================
  {
    modelId: 'ashland-2811e-scraper',
    name: 'Ashland 2811E Scraper',
    aliases: 'ashland 2811e dirt scraper ejector land leveling',
    brand: 'Ashland',
    category: 'Yard, Scrapers & Other',
    yearRange: [2010, 2022],
    basePrice: 78000,
    specs: '11 yd³ Ejector • Laser / GPS Ready • Big Tires',
    usageUnit: 'units',
  },
  {
    modelId: 'jd-garden-tractor',
    name: 'John Deere Garden Tractor',
    aliases: 'jd x500 x700 lawn yard garden tractor mower',
    brand: 'John Deere',
    category: 'Yard, Scrapers & Other',
    yearRange: [2010, 2024],
    basePrice: 6800,
    specs: '24–27 HP • 54–60" Mower Deck • Hydrostatic',
    usageUnit: 'hrs',
  },
  {
    modelId: 'jd-quad',
    name: 'John Deere Quad',
    aliases: 'jd gator atv quad utility side by side',
    brand: 'John Deere',
    category: 'Yard, Scrapers & Other',
    yearRange: [2012, 2024],
    basePrice: 12500,
    specs: '4×4 • Dumping Cargo Bed • Tow Hitch',
    usageUnit: 'hrs',
  },
];

export const EQUIPMENT_BRANDS = Array.from(
  new Set(EQUIPMENT_MODELS.map((m) => m.brand))
).sort((a, b) => a.localeCompare(b));

function roundMarketPrice(price) {
  if (price < 15000) return Math.max(500, Math.round(price / 100) * 100);
  if (price < 100000) return Math.round(price / 500) * 500;
  return Math.round(price / 1000) * 1000;
}

export function getResaleRate(condition = 'Used') {
  return condition === 'New' ? RESALE_RATE_NEW : RESALE_RATE_USED;
}

export function calculateResalePrice(buyPrice, condition = 'Used') {
  const p = Math.abs(Number(buyPrice) || 0);
  if (p <= 0) return 0;
  const rate = getResaleRate(condition);
  let resale = roundMarketPrice(p * rate);
  if (resale >= p) {
    resale = p > 100 ? Math.max(100, Math.floor(p * rate)) : Math.max(1, Math.floor(p * rate));
  }
  return resale;
}

function hashPair(a, b) {
  let h = (Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function formatUsage(model, tier, rng) {
  const unit = model.usageUnit;
  if (tier === 'high') {
    if (unit === 'hrs') {
      const n = model.isClassic
        ? Math.round((3800 + rng() * 2400) / 50) * 50
        : Math.round((150 + rng() * 950) / 10) * 10;
      return `${n.toLocaleString()} hrs`;
    }
    if (unit === 'sep hrs') {
      const n = model.isClassic
        ? Math.round((2100 + rng() * 1400) / 50) * 50
        : Math.round((120 + rng() * 680) / 10) * 10;
      return `${n.toLocaleString()} sep hrs`;
    }
    if (unit === 'km') {
      const n = Math.round((45000 + rng() * 140000) / 1000) * 1000;
      return `${n.toLocaleString()} km`;
    }
    if (unit === 'acres') {
      return `${Math.round((1200 + rng() * 3500) / 100) * 100} acres`;
    }
    return 'Low Use';
  }

  // value / higher-hour tier
  if (unit === 'hrs') {
    const n = model.isClassic
      ? Math.round((6500 + rng() * 3800) / 50) * 50
      : Math.round((2200 + rng() * 2600) / 50) * 50;
    return `${n.toLocaleString()} hrs`;
  }
  if (unit === 'sep hrs') {
    const n = model.isClassic
      ? Math.round((3400 + rng() * 2100) / 50) * 50
      : Math.round((1400 + rng() * 1700) / 50) * 50;
    return `${n.toLocaleString()} sep hrs`;
  }
  if (unit === 'km') {
    const n = Math.round((240000 + rng() * 310000) / 5000) * 5000;
    return `${n.toLocaleString()} km`;
  }
  if (unit === 'acres') {
    return `${Math.round((6000 + rng() * 9500) / 100) * 100} acres`;
  }
  return 'Farm Used';
}

function pickSaleModelIndices(dayIdx, totalModels, count, excludeSet = new Set()) {
  const rng = mulberry32(hashPair(dayIdx, 0x5a1e77));
  const pool = [];
  for (let i = 0; i < totalModels; i++) {
    if (!excludeSet.has(i)) pool.push(i);
  }
  // Fisher-Yates shuffle
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return new Set(pool.slice(0, Math.min(count, pool.length)));
}

const _saleSetCache = new Map();

function getDailySaleModelSet(dayIdx) {
  const target = Math.max(0, dayIdx);
  if (_saleSetCache.has(target)) return _saleSetCache.get(target);

  const count = EQUIPMENT_MODELS.length;
  let startDay = 0;
  let prev = new Set();

  // Reuse nearest cached earlier day for instant O(1) incremental lookup
  for (let d = target - 1; d >= 0; d--) {
    if (_saleSetCache.has(d)) {
      startDay = d + 1;
      prev = _saleSetCache.get(d);
      break;
    }
  }

  for (let d = startDay; d <= target; d++) {
    const current = pickSaleModelIndices(d, count, DAILY_SALE_COUNT, prev);
    _saleSetCache.set(d, current);
    prev = current;
  }

  return _saleSetCache.get(target);
}

export function getDailyEquipmentListings(slotOrDate = getMarketSlotInfo().slotIdx) {
  const dayIdx = resolveMarketSlotIdx(slotOrDate);
  const saleModelIndices = getDailySaleModelSet(dayIdx);
  const listings = [];

  for (let mIdx = 0; mIdx < EQUIPMENT_MODELS.length; mIdx++) {
    const model = EQUIPMENT_MODELS[mIdx];
    const [minYr, maxYr] = model.yearRange;
    const span = Math.max(0, maxYr - minYr);
    const isSaleModel = saleModelIndices.has(mIdx);

    const saleRng = mulberry32(hashPair(dayIdx, mIdx + 7001));
    const saleVariantIdx = isSaleModel ? (saleRng() < 0.55 ? 0 : 1) : -1;
    const discountPct = isSaleModel
      ? SALE_DISCOUNTS[Math.floor(saleRng() * SALE_DISCOUNTS.length)]
      : 0;

    for (let vIdx = 0; vIdx < 2; vIdx++) {
      const tier = vIdx === 0 ? 'high' : 'value';
      const rng = mulberry32(hashPair(dayIdx, mIdx * 10 + vIdx + 1001));

      let year;
      let condition;
      let regularMult;

      if (tier === 'high') {
        year = maxYr - (span >= 2 ? Math.floor(rng() * Math.min(2, span + 1)) : 0);
        condition = !model.isClassic && maxYr >= 2023 && rng() < 0.45
          ? 'New'
          : 'Used - Excellent';
        regularMult = (1.05 + rng() * 0.1) * (0.95 + rng() * 0.1);
      } else {
        year = minYr + (span >= 2 ? Math.floor(rng() * Math.min(2, span + 1)) : 0);
        condition = rng() < 0.72 ? 'Used - Good' : 'Used - Fair';
        regularMult = (0.7 + rng() * 0.15) * (0.95 + rng() * 0.1);
      }

      const regularPrice = roundMarketPrice(model.basePrice * regularMult);
      const onSale = isSaleModel && vIdx === saleVariantIdx;
      const price = onSale
        ? roundMarketPrice(regularPrice * (1 - discountPct / 100))
        : regularPrice;
      const sellPrice = calculateResalePrice(price, condition);
      const depreciationPct = Math.round((1 - getResaleRate(condition)) * 100);

      const loc = DEALER_LOCATIONS[Math.floor(rng() * DEALER_LOCATIONS.length)];
      const usage = condition === 'New' && model.usageUnit === 'hrs'
        ? '0 hrs (New)'
        : condition === 'New' && model.usageUnit === 'sep hrs'
          ? '0 sep hrs (New)'
          : formatUsage(model, tier, rng);

      listings.push({
        id: `${model.modelId}-${tier}`,
        modelId: model.modelId,
        title: `${year} ${model.name}`,
        modelName: model.name,
        aliases: model.aliases || '',
        brand: model.brand,
        category: model.category,
        year,
        condition,
        usage,
        specs: model.specs,
        location: loc,
        regularPrice,
        price,
        sellPrice,
        depreciationPct,
        onSale,
        discountPct: onSale ? discountPct : 0,
      });
    }
  }

  return listings;
}

export function searchEquipmentListings(
  listingsOrFilters = undefined,
  maybeFilters = undefined
) {
  let listings;
  let filters;
  if (Array.isArray(listingsOrFilters)) {
    listings = listingsOrFilters;
    filters = maybeFilters || {};
  } else {
    listings = getDailyEquipmentListings();
    filters = listingsOrFilters || {};
  }

  const {
    query = '',
    category = 'all',
    brand = 'all',
    condition = 'all',
    onSaleOnly = false,
    sort = 'sale-first',
  } = filters;

  const tokens = String(query || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  const filtered = listings.filter((item) => {
    if (onSaleOnly && !item.onSale) return false;
    if (category && category !== 'all' && item.category !== category) return false;
    if (brand && brand !== 'all' && item.brand !== brand) return false;
    if (condition && condition !== 'all' && item.condition !== condition) return false;
    if (tokens.length === 0) return true;

    const haystack = [
      item.title,
      item.modelName,
      item.aliases,
      item.brand,
      item.category,
      item.year,
      item.condition,
      item.usage,
      item.specs,
      item.location,
    ]
      .join(' ')
      .toLowerCase();

    return tokens.every((tok) => haystack.includes(tok));
  });

  const sorted = [...filtered];
  switch (sort) {
    case 'sale-first':
      sorted.sort((a, b) => {
        if (a.onSale !== b.onSale) return a.onSale ? -1 : 1;
        if (a.onSale && b.onSale && a.discountPct !== b.discountPct) {
          return b.discountPct - a.discountPct;
        }
        return 0;
      });
      break;
    case 'price-asc':
      sorted.sort((a, b) => a.price - b.price || a.title.localeCompare(b.title));
      break;
    case 'price-desc':
      sorted.sort((a, b) => b.price - a.price || a.title.localeCompare(b.title));
      break;
    case 'year-desc':
      sorted.sort((a, b) => b.year - a.year || b.price - a.price);
      break;
    case 'year-asc':
      sorted.sort((a, b) => a.year - b.year || a.price - b.price);
      break;
    case 'featured':
    default:
      break;
  }
  return sorted;
}

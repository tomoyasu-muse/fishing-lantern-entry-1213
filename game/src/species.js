// Lanternwater species table and the pure catch / shop / day-end math.
// No DOM here: the logic simulation imports this file directly in Node.

// zone: 0 = near shallows, 1 = mid lake, 2 = far deep water.
// weightKg / lengthCm are [min, max]; coinsPerKg is the market price.
export const SPECIES = [
  { id: 'minnow',  name: 'Ember Minnow',     rarity: 'Common',   zone: 0, weight: [0.08, 0.35], length: [9, 16],   coinsPerKg: 26,  strength: 0.25, color: '#f2a65a', belly: '#ffe3b3', pattern: 'stripe' },
  { id: 'perch',   name: 'Mossback Perch',   rarity: 'Common',   zone: 0, weight: [0.3, 1.1],   length: [18, 32],  coinsPerKg: 34,  strength: 0.4,  color: '#7fae5a', belly: '#e8f0c8', pattern: 'bars' },
  { id: 'dace',    name: 'Silver Dace',      rarity: 'Common',   zone: 1, weight: [0.25, 0.9],  length: [17, 30],  coinsPerKg: 38,  strength: 0.38, color: '#b9c9d6', belly: '#f4f8fa', pattern: 'stripe' },
  { id: 'trout',   name: 'Dusk Trout',       rarity: 'Uncommon', zone: 1, weight: [0.7, 2.6],   length: [30, 52],  coinsPerKg: 58,  strength: 0.62, color: '#c97b8a', belly: '#f6d9c9', pattern: 'spots' },
  { id: 'bass',    name: 'Lantern Bass',     rarity: 'Uncommon', zone: 1, weight: [0.9, 3.4],   length: [32, 58],  coinsPerKg: 66,  strength: 0.72, color: '#4e8d7c', belly: '#d9ecd2', pattern: 'bars' },
  { id: 'pike',    name: 'Reed Pike',        rarity: 'Rare',     zone: 2, weight: [1.8, 5.5],   length: [55, 92],  coinsPerKg: 84,  strength: 0.9,  color: '#5d7a4a', belly: '#e6e3b8', pattern: 'spots' },
  { id: 'koi',     name: 'Moonveil Koi',     rarity: 'Rare',     zone: 2, weight: [1.2, 4.2],   length: [40, 74],  coinsPerKg: 150, strength: 0.8,  color: '#f3ede0', belly: '#ffffff', pattern: 'patches' },
  { id: 'sturgeon',name: 'Old Bell Sturgeon',rarity: 'Epic',     zone: 2, weight: [4.5, 11],    length: [85, 140], coinsPerKg: 120, strength: 1.15, color: '#6b7f96', belly: '#cfd8de', pattern: 'plates' },
  { id: 'eelfish', name: 'Starfall Eel',     rarity: 'Epic',     zone: 2, weight: [1.5, 4.8],   length: [70, 125], coinsPerKg: 190, strength: 1.0,  color: '#4a4e8f', belly: '#aab4e8', pattern: 'stars', eel: true },
  { id: 'king',    name: 'King of Lanternwater', rarity: 'Legendary', zone: 2, weight: [8, 16], length: [110, 165], coinsPerKg: 320, strength: 1.35, color: '#d9a441', belly: '#ffe9b0', pattern: 'crown' },
];

export const RARITY_COLORS = {
  Common: '#cfe3d8', Uncommon: '#8fd6a4', Rare: '#7fc4e8', Epic: '#c39bf0', Legendary: '#ffd166',
};

// Base spawn weights by rarity before zone/lure adjustments.
const RARITY_WEIGHT = { Common: 100, Uncommon: 40, Rare: 6, Epic: 1.6, Legendary: 0.35 };

/** Weighted species roll. zone 0..2, lureTier 0..3, rand() in [0,1). */
export function rollSpecies(zone, lureTier, rand) {
  let total = 0;
  const weights = SPECIES.map((s) => {
    let w = RARITY_WEIGHT[s.rarity];
    const dz = Math.abs(s.zone - zone);
    if (dz === 1) w *= 0.35;
    if (dz >= 2) w *= 0.03;
    // Better lures tilt the table toward the rare end of the lake.
    if (s.rarity === 'Rare') w *= 1 + lureTier * 0.45;
    if (s.rarity === 'Epic') w *= 1 + lureTier * 0.7;
    if (s.rarity === 'Legendary') w *= 1 + lureTier * 0.9;
    total += w;
    return w;
  });
  let r = rand() * total;
  for (let i = 0; i < SPECIES.length; i++) {
    r -= weights[i];
    if (r <= 0) return SPECIES[i];
  }
  return SPECIES[0];
}

/** Roll one landed fish: size skews small, value follows weight and rarity. */
export function rollCatch(species, rand) {
  const t = Math.pow(rand(), 1.35); // most fish mid-sized, trophies rare
  const weightKg = +(species.weight[0] + (species.weight[1] - species.weight[0]) * t).toFixed(2);
  const lengthCm = Math.round(species.length[0] + (species.length[1] - species.length[0]) * Math.min(1, t * (0.92 + rand() * 0.16)));
  const trophy = t > 0.86;
  const value = Math.max(2, Math.round(weightKg * species.coinsPerKg * (trophy ? 1.5 : 1)));
  return { speciesId: species.id, name: species.name, rarity: species.rarity, weightKg, lengthCm, value, trophy };
}

export const UPGRADES = [
  { id: 'rod',  name: 'Rod',  tiers: ['Bamboo Rod', 'Cedar Rod', 'Carbon Rod', 'Moonwood Rod'], prices: [0, 90, 240, 520],
    blurb: 'Wider hook window, faster reel' },
  { id: 'lure', name: 'Lure', tiers: ['Bread Crumb', 'Glow Worm', 'Firefly Lure', 'Starlight Lure'], prices: [0, 70, 200, 460],
    blurb: 'Quicker bites, rarer fish' },
  { id: 'line', name: 'Line', tiers: ['Twine Line', 'Braided Line', 'Silksteel Line', 'Dragonthread'], prices: [0, 80, 220, 500],
    blurb: 'Higher tension limit' },
];

/** Derived stats from gear tiers {rod, lure, line} each 0..3. */
export function gearStats(gear) {
  return {
    hookWindow: 0.85 + gear.rod * 0.22,        // seconds to strike on the bite
    reelSpeed: 0.16 + gear.rod * 0.035,        // progress per second while holding
    biteDelay: [2.6, 5.2].map((v) => v * (1 - gear.lure * 0.16)), // [min,max] seconds
    tensionCap: 100 + gear.line * 28,
    tensionRate: 34 - gear.line * 3,            // tension gained per second reeling vs a surge
  };
}

/** Price of the next tier, or null when maxed. */
export function nextPrice(gear, id) {
  const up = UPGRADES.find((u) => u.id === id);
  const tier = gear[id];
  return tier >= 3 ? null : up.prices[tier + 1];
}

/** Try to buy the next tier; returns {ok, gear, coins, spent} without mutating inputs. */
export function buyUpgrade(gear, coins, id) {
  const price = nextPrice(gear, id);
  if (price === null || coins < price) return { ok: false, gear, coins, spent: 0 };
  return { ok: true, gear: { ...gear, [id]: gear[id] + 1 }, coins: coins - price, spent: price };
}

/** Sell every unsold catch; returns {coins, soldValue, soldCount}. */
export function sellAll(log, coins) {
  let soldValue = 0, soldCount = 0;
  for (const c of log) if (!c.sold) { c.sold = true; soldValue += c.value; soldCount++; }
  return { coins: coins + soldValue, soldValue, soldCount };
}

export function logTotals(log) {
  return {
    count: log.length,
    weightKg: +log.reduce((a, c) => a + c.weightKg, 0).toFixed(2),
    value: log.reduce((a, c) => a + c.value, 0),
    unsoldValue: log.filter((c) => !c.sold).reduce((a, c) => a + c.value, 0),
    best: log.reduce((a, c) => (!a || c.value > a.value ? c : a), null),
  };
}

/** End-of-day grade from total value banked + unsold, and catch count. */
export function dayGrade(totalValue, count) {
  if (totalValue >= 2200) return { grade: 'S', title: 'Legend of the Lake' };
  if (totalValue >= 1500) return { grade: 'A', title: 'Master Angler' };
  if (totalValue >= 950) return { grade: 'B', title: 'Seasoned Fisher' };
  if (totalValue >= 550) return { grade: 'C', title: 'Steady Hand' };
  if (count > 0) return { grade: 'D', title: 'Quiet Evening' };
  return { grade: '—', title: 'The fish kept their secrets' };
}

export const CASTS_PER_DAY = 14;

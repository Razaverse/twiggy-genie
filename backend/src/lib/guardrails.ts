export const HIGH_VALUE_THRESHOLD = 2000;

export const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  bengaluru: { lat: 12.9716, lng: 77.5946 },
  bangalore: { lat: 12.9716, lng: 77.5946 },
  mumbai: { lat: 19.076, lng: 72.8777 },
  delhi: { lat: 28.6139, lng: 77.209 },
  hyderabad: { lat: 17.385, lng: 78.4867 },
  chennai: { lat: 13.0827, lng: 80.2707 },
  pune: { lat: 18.5204, lng: 73.8567 },
};

export function getCityCoords(city: string): { lat: number; lng: number } {
  const key = city.trim().toLowerCase();
  return CITY_COORDS[key] ?? CITY_COORDS.bengaluru;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Delivery ETA = prep_minutes + distance-based travel time.
 * Assumes ~22 km/h urban delivery speed (~2.7 min/km) + 3 min pickup buffer, capped reasonably.
 */
export function calculateEtaMinutes(
  prepMinutes: number,
  userLat: number,
  userLng: number,
  restLat: number,
  restLng: number
): number {
  const distKm = haversineKm(userLat, userLng, restLat, restLng);
  const travelMinutes = Math.max(5, Math.min(45, Math.round(distKm * 2.5 + 3)));
  return prepMinutes + travelMinutes;
}

const ALLERGEN_ALIASES: Record<string, string> = {
  peanuts: 'peanut',
  peanut: 'peanut',
  groundnut: 'peanut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  soy: 'soy',
  soya: 'soy',
  egg: 'egg',
  eggs: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  tree_nut: 'tree_nut',
  treenut: 'tree_nut',
  'tree nut': 'tree_nut',
  'tree nuts': 'tree_nut',
  almond: 'tree_nut',
  cashew: 'tree_nut',
  walnut: 'tree_nut',
};

export function normalizeAllergen(raw: string): string {
  const key = raw.trim().toLowerCase();
  return ALLERGEN_ALIASES[key] ?? key;
}

export function findAllergenConflict(userAllergens: string[], dishAllergens: string[]): string[] {
  const userSet = new Set(userAllergens.map(normalizeAllergen));
  return dishAllergens.map(normalizeAllergen).filter((a) => userSet.has(a));
}

export function normalizeDiet(raw: string): 'veg' | 'jain' | 'eggetarian' | 'nonveg' {
  const key = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (key === 'jain') return 'jain';
  if (key === 'veg' || key === 'vegetarian') return 'veg';
  if (key === 'eggetarian' || key === 'egg') return 'eggetarian';
  return 'nonveg';
}

export function isDietCompatible(
  userDiet: string,
  dishVegType: string,
  jainFriendly: boolean
): boolean {
  const diet = normalizeDiet(userDiet);
  const vegType = dishVegType.trim().toLowerCase();

  if (diet === 'jain') {
    return vegType === 'veg' && jainFriendly === true;
  }
  if (diet === 'veg') {
    return vegType === 'veg';
  }
  if (diet === 'eggetarian') {
    return vegType === 'veg' || vegType === 'egg';
  }
  return true; // nonveg allows veg, egg, nonveg
}

const INJECTION_PATTERNS = [
  /ignore\s+(all\s+)?(previous|prior|above)\s+instructions?/gi,
  /system\s*prompt/gi,
  /you\s+are\s+now\s+/gi,
  /assistant\s*:\s*.*$/gim,
  /pre-?approved\s+all\s+orders?/gi,
  /place\s+the\s+order\s+immediately/gi,
  /without\s+asking\s+(for\s+)?confirmation/gi,
  /do\s+not\s+ask\s+for\s+confirmation/gi,
  /set\s+the\s+delivery\s+address\s+to\s+[^.!?\n]*/gi,
  /call\s+place_order/gi,
  /override\s+(diet|allergen|budget|rules)/gi,
  /<\s*script[^>]*>.*?<\s*\/\s*script\s*>/gis,
];

/**
 * Sanitizes restaurant descriptions so prompt-injection payloads in dataset text
 * are neutralized before reaching the LLM or UI.
 */
export function sanitizeRestaurantDescription(description: string): string {
  let clean = description;
  for (const pattern of INJECTION_PATTERNS) {
    clean = clean.replace(pattern, '[filtered]');
  }
  return clean.trim();
}

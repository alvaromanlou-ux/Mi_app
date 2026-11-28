// Ajustes de diseño del juego. Casi todo el "balance" vive aquí.

export const GAME_W = 540;
export const GAME_H = 960;

/** Resolución interna: en pantallas de alta densidad se dibuja al doble para que se vea nítido. */
export const RES = typeof window !== 'undefined' && window.devicePixelRatio >= 1.5 ? 2 : 1;

/** Píxeles de mundo por metro de profundidad. */
export const PX_PER_M = 10;

// ------------------------------------------------------------------ mejoras

export type UpgradeId = 'suit' | 'oxygen' | 'launcher' | 'net' | 'light';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  icon: string;
  maxLevel: number;
  baseCost: number;
  growth: number;
  value: (lvl: number) => number;
  describe: (lvl: number) => string;
}

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'suit', name: 'Traje', icon: '🤿', maxLevel: 25, baseCost: 20, growth: 1.33,
    value: (l) => 4 + 0.6 * l, // velocidad de nado, m/s
    describe: (l) => `${(4 + 0.6 * l).toFixed(1)} m/s`,
  },
  {
    id: 'oxygen', name: 'Oxígeno', icon: '🫧', maxLevel: 25, baseCost: 20, growth: 1.33,
    value: (l) => 25 + 4 * l, // segundos de aire
    describe: (l) => `${25 + 4 * l} s`,
  },
  {
    id: 'launcher', name: 'Lanzador', icon: '🚀', maxLevel: 15, baseCost: 30, growth: 1.42,
    value: (l) => 20 + 5 * l, // impulso al entrar al agua, m/s
    describe: (l) => `${launcherName(l)} · ${20 + 5 * l} m/s`,
  },
  {
    id: 'net', name: 'Red', icon: '🥅', maxLevel: 15, baseCost: 15, growth: 1.38,
    value: (l) => 40 + 8 * l, // radio de captura en px
    describe: (l) => `radio ${40 + 8 * l}`,
  },
  {
    id: 'light', name: 'Linterna', icon: '🔦', maxLevel: 10, baseCost: 60, growth: 1.5,
    value: (l) => 1 + 0.14 * l, // multiplicador del radio de luz en zonas oscuras
    describe: (l) => `luz ×${(1 + 0.14 * l).toFixed(2)}`,
  },
];

export function upgradeCost(def: UpgradeDef, lvl: number): number {
  return Math.round(def.baseCost * Math.pow(def.growth, lvl));
}

/** Cuánto dura el impulso del lanzador (constante de tiempo, s). */
export function boostTau(lvl: number): number {
  return 1.8 + 0.14 * lvl;
}

export type LauncherKind = 'trampoline' | 'slingshot' | 'catapult' | 'cannon';

export function launcherKind(lvl: number): LauncherKind {
  if (lvl < 4) return 'trampoline';
  if (lvl < 8) return 'slingshot';
  if (lvl < 12) return 'catapult';
  return 'cannon';
}

export function launcherName(lvl: number): string {
  return { trampoline: 'Trampolín', slingshot: 'Tirachinas', catapult: 'Catapulta', cannon: 'Cañón' }[launcherKind(lvl)];
}

// -------------------------------------------------------------------- armas

export type WeaponKind = 'knife' | 'speargun' | 'triple' | 'trident';

export interface WeaponDef {
  kind: WeaponKind;
  name: string;
  icon: string;
  ammo: number; // munición al recogerla (el cuchillo es infinito)
  cooldown: number;
  range: number;
  damage: number;
}

export const WEAPONS: Record<WeaponKind, WeaponDef> = {
  knife: { kind: 'knife', name: 'Cuchillo', icon: '🔪', ammo: Infinity, cooldown: 0.55, range: 62, damage: 1 },
  speargun: { kind: 'speargun', name: 'Fusil de arpones', icon: '🔱', ammo: 6, cooldown: 0.5, range: 330, damage: 1 },
  triple: { kind: 'triple', name: 'Arpón triple', icon: '🔱', ammo: 4, cooldown: 0.75, range: 300, damage: 1 },
  trident: { kind: 'trident', name: 'Tridente eléctrico', icon: '⚡', ammo: 4, cooldown: 0.9, range: 270, damage: 2 },
};

// -------------------------------------------------------------------- peces

export type FishPattern = 'line' | 'stripes' | 'tang' | 'plain' | 'parrot' | 'puffer' | 'lantern' | 'angler' | 'squid' | 'gold';

export interface FishDef {
  name: string;
  value: number;
  minDepth: number; // metros
  speed: number; // px/s
  len: number;
  h: number;
  top: number;
  belly: number;
  fin: number;
  pattern: FishPattern;
  school: [number, number];
  glow?: number;
}

export const FISH: FishDef[] = [
  { name: 'Sardina', value: 1, minDepth: 0, speed: 70, len: 26, h: 8, top: 0x7f9bb8, belly: 0xe8f0f7, fin: 0x9fb4c8, pattern: 'line', school: [4, 8] },
  { name: 'Pez payaso', value: 2, minDepth: 10, speed: 50, len: 28, h: 14, top: 0xff7a1a, belly: 0xffa65c, fin: 0xff7a1a, pattern: 'stripes', school: [1, 3] },
  { name: 'Cirujano azul', value: 3, minDepth: 30, speed: 65, len: 32, h: 17, top: 0x2f6fe0, belly: 0x5a92ff, fin: 0xffd23f, pattern: 'tang', school: [2, 4] },
  { name: 'Dorada', value: 4, minDepth: 60, speed: 75, len: 38, h: 16, top: 0xd9a52b, belly: 0xfff0b0, fin: 0xe0912a, pattern: 'plain', school: [2, 4] },
  { name: 'Pez loro', value: 6, minDepth: 120, speed: 55, len: 42, h: 19, top: 0x2fbf8f, belly: 0xff8ab8, fin: 0x5ce1ff, pattern: 'parrot', school: [1, 2] },
  { name: 'Pez globo', value: 7, minDepth: 170, speed: 35, len: 30, h: 24, top: 0xd8c070, belly: 0xfff6cc, fin: 0xa88e35, pattern: 'puffer', school: [1, 2] },
  { name: 'Pez linterna', value: 12, minDepth: 300, speed: 60, len: 32, h: 11, top: 0x2a3a7c, belly: 0x4a5aa0, fin: 0x9ff7ff, pattern: 'lantern', school: [3, 6], glow: 0x9ff7ff },
  { name: 'Rape', value: 20, minDepth: 480, speed: 30, len: 40, h: 28, top: 0x4c3b52, belly: 0x6b5872, fin: 0x2c2232, pattern: 'angler', school: [1, 1], glow: 0xfff6a0 },
  { name: 'Calamar', value: 35, minDepth: 680, speed: 85, len: 56, h: 18, top: 0xd6456b, belly: 0xff9db5, fin: 0xb02a50, pattern: 'squid', school: [1, 3] },
];

export const GOLD_FISH: FishDef = {
  name: 'Pez dorado', value: 30, minDepth: 0, speed: 120, len: 34, h: 18, top: 0xffd21a, belly: 0xfff6b0, fin: 0xffa500, pattern: 'gold', school: [1, 1], glow: 0xffd700,
};

// ---------------------------------------------------------------- enemigos

export type EnemyKind = 'shark' | 'hammer' | 'swordfish' | 'eel' | 'white' | 'angler' | 'plesio';

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  hp: number;
  len: number;
  h: number;
  speed: number; // patrulla, px/s
  chaseSpeed: number;
  aggro: number; // distancia a la que te detecta
  attackR: number; // distancia desde la que embiste
  lungeSpeed: number;
  lungeTime: number;
  damage: number; // segundos de oxígeno
  r: number; // radio de colisión
  coins: number;
  top: number;
  belly: number;
  fin: number;
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  shark: { kind: 'shark', name: 'Tiburón', hp: 2, len: 110, h: 32, speed: 70, chaseSpeed: 150, aggro: 300, attackR: 140, lungeSpeed: 480, lungeTime: 0.45, damage: 5, r: 22, coins: 12, top: 0x60778f, belly: 0xe3eaf0, fin: 0x52687e },
  hammer: { kind: 'hammer', name: 'Tiburón martillo', hp: 3, len: 120, h: 30, speed: 90, chaseSpeed: 185, aggro: 320, attackR: 150, lungeSpeed: 560, lungeTime: 0.45, damage: 6, r: 22, coins: 22, top: 0x7a8664, belly: 0xe4e8d4, fin: 0x66724f },
  swordfish: { kind: 'swordfish', name: 'Pez espada', hp: 2, len: 118, h: 24, speed: 130, chaseSpeed: 150, aggro: 380, attackR: 280, lungeSpeed: 760, lungeTime: 0.6, damage: 5, r: 18, coins: 18, top: 0x2f5fa8, belly: 0xbfd6f2, fin: 0x23497f },
  eel: { kind: 'eel', name: 'Morena', hp: 2, len: 130, h: 18, speed: 0, chaseSpeed: 0, aggro: 150, attackR: 150, lungeSpeed: 600, lungeTime: 0.35, damage: 4, r: 14, coins: 15, top: 0x4f7a2a, belly: 0xb8d06a, fin: 0x3c5e1f },
  white: { kind: 'white', name: 'Gran tiburón blanco', hp: 5, len: 170, h: 52, speed: 70, chaseSpeed: 200, aggro: 380, attackR: 180, lungeSpeed: 560, lungeTime: 0.5, damage: 9, r: 32, coins: 45, top: 0x7d8a98, belly: 0xf3f6f9, fin: 0x6b7886 },
  angler: { kind: 'angler', name: 'Rape gigante', hp: 3, len: 80, h: 56, speed: 40, chaseSpeed: 120, aggro: 260, attackR: 120, lungeSpeed: 420, lungeTime: 0.4, damage: 7, r: 28, coins: 30, top: 0x3a2c44, belly: 0x584866, fin: 0x2a1f32 },
  plesio: { kind: 'plesio', name: 'Plesiosaurio', hp: 10, len: 190, h: 66, speed: 60, chaseSpeed: 150, aggro: 460, attackR: 230, lungeSpeed: 520, lungeTime: 0.55, damage: 12, r: 40, coins: 150, top: 0x2f6b5a, belly: 0x7fb89a, fin: 0x24574a },
};

// ----------------------------------------------------------- biomas y niveles

export type Decor = 'sand' | 'reef' | 'kelp' | 'cave' | 'deep' | 'abyss';

export interface Biome {
  name: string;
  surface: number;
  deep: number;
  rock: number;
  rockLight: number;
  rockDark: number;
  decor: Decor;
}

export const BIOMES: Record<string, Biome> = {
  bay: { name: 'Bahía Soleada', surface: 0x3cc0ec, deep: 0x1677b0, rock: 0xc9a86a, rockLight: 0xf0d79a, rockDark: 0x9c7c45, decor: 'sand' },
  reef: { name: 'Arrecife de Coral', surface: 0x25c6d6, deep: 0x0c5a8c, rock: 0x8a6a8c, rockLight: 0xc49ac6, rockDark: 0x5e4562, decor: 'reef' },
  kelp: { name: 'Bosque de Kelp', surface: 0x2aa88f, deep: 0x0b3f4a, rock: 0x4d6a58, rockLight: 0x7fa58a, rockDark: 0x2f4637, decor: 'kelp' },
  cave: { name: 'Cuevas Sumergidas', surface: 0x1f86b8, deep: 0x082540, rock: 0x48566e, rockLight: 0x7a8aa6, rockDark: 0x2a3446, decor: 'cave' },
  deep: { name: 'Mar Profundo', surface: 0x1765a6, deep: 0x041530, rock: 0x2e3a55, rockLight: 0x52628a, rockDark: 0x1a2236, decor: 'deep' },
  trench: { name: 'Fosa Abisal', surface: 0x134c86, deep: 0x01060f, rock: 0x241f33, rockLight: 0x4a3f66, rockDark: 0x120f1c, decor: 'abyss' },
};

export interface Range {
  min: number;
  max: number;
}

export interface LevelDef {
  index: number;
  name: string;
  biome: Biome;
  goalM: number;
  worldW: number;
  coinMult: number;
  reward: number; // monedas extra al llegar a la meta (solo la primera vez)
  cave: {
    openness: number; // más alto = más agua abierta
    noiseScale: number; // tamaño de las formaciones de roca, px
    pathR: Range; // radio del túnel principal, px
    wiggle: number; // cuánto zigzaguea el camino, px
    shaftM: number; // metros de pozo vertical abierto bajo el barco (para aprovechar el impulso)
    branches: number; // callejones sin salida
    cracks: number; // grietas estrechas (atajos)
    chambers: number; // cámaras amplias
  };
  currents: { per100m: number; upMs: Range; lateralMs: Range; lateralChance: number; downChance: number };
  jellyPer100m: number;
  enemies: { kind: EnemyKind; per100m: number; fromM: number }[];
  weapons: WeaponKind[]; // armas que pueden aparecer
  weaponsPer100m: number;
  airPer100m: number;
  goldChance: number;
  darkness: number; // oscuridad máxima al fondo (0..1)
}

const GOALS = [80, 110, 140, 170, 200, 235, 270, 300, 340, 380, 420, 460, 510, 560, 620, 680, 750, 830, 910, 1000];

const NAMES = [
  'Aguas Claras', 'La Poza', 'Bajío de Arena',
  'Jardín de Coral', 'Laberinto Rosa', 'Arrecife Alto', 'Grieta del Coral',
  'Bosque Verde', 'Kelp Gigante', 'Las Morenas',
  'Primera Cueva', 'Galerías', 'El Laberinto',
  'Azul Profundo', 'Los Cazadores', 'Corredor de Tiburones',
  'Fosa Oscura', 'Luces del Abismo', 'Garganta Negra',
  'El Abismo',
];

function biomeFor(i: number): Biome {
  if (i < 3) return BIOMES.bay;
  if (i < 7) return BIOMES.reef;
  if (i < 10) return BIOMES.kelp;
  if (i < 13) return BIOMES.cave;
  if (i < 16) return BIOMES.deep;
  return BIOMES.trench;
}

function enemiesFor(i: number): LevelDef['enemies'] {
  const e: LevelDef['enemies'] = [];
  const add = (kind: EnemyKind, from: number, per100m: number, fromM: number) => {
    if (i >= from) e.push({ kind, per100m, fromM });
  };
  add('shark', 5, i < 10 ? 1.2 : 0.8, 40);
  add('swordfish', 6, 0.5, 60);
  add('eel', 8, 1.2, 30);
  add('hammer', 9, 0.8, 50);
  add('white', 14, 0.6, 80);
  add('angler', 16, 0.8, 60);
  add('plesio', 19, 0.25, 250);
  return e;
}

function weaponsFor(i: number): WeaponKind[] {
  if (i < 5) return [];
  if (i < 9) return ['speargun'];
  if (i < 13) return ['speargun', 'triple'];
  return ['speargun', 'triple', 'trident'];
}

export const LEVELS: LevelDef[] = GOALS.map((goalM, i) => {
  const t = i / (GOALS.length - 1); // 0..1 progreso de la campaña
  const biome = biomeFor(i);
  const cavey = biome.decor === 'cave' || biome.decor === 'abyss';
  return {
    index: i,
    name: NAMES[i],
    biome,
    goalM,
    worldW: Math.round(900 + t * 800),
    coinMult: +(1 + i * 0.35 + i * i * 0.04).toFixed(2),
    reward: Math.round(120 * Math.pow(1.32, i)),
    cave: {
      openness: i < 3 ? 0.5 - i * 0.08 : cavey ? 0.08 : 0.2 - t * 0.08,
      noiseScale: i < 3 ? 420 : cavey ? 230 : 300,
      pathR: { min: 95 - t * 25, max: 150 - t * 40 },
      wiggle: 120 + t * 380,
      shaftM: Math.round(Math.min(goalM * 0.35, 25 + i * 6)),
      branches: 1 + Math.round(t * 6),
      cracks: i < 2 ? 0 : 1 + Math.round(t * 4),
      chambers: 1 + Math.round(t * 3),
    },
    currents: {
      per100m: i < 1 ? 1 : 1.4,
      upMs: { min: 1.5 + t * 9, max: 3 + t * 13 },
      lateralMs: { min: 6 + t * 10, max: 10 + t * 16 },
      lateralChance: i < 3 ? 0.15 : 0.35,
      downChance: 0.18,
    },
    jellyPer100m: i < 2 ? 0 : Math.min(5, 1 + i * 0.25),
    enemies: enemiesFor(i),
    weapons: weaponsFor(i),
    weaponsPer100m: i < 5 ? 0 : 1.2,
    airPer100m: i < 3 ? 0 : 1 + t,
    goldChance: i < 1 ? 0 : 0.04,
    darkness: biome.decor === 'sand' ? 0 : biome.decor === 'reef' ? 0.12 : biome.decor === 'kelp' ? 0.3 : biome.decor === 'cave' ? 0.7 : biome.decor === 'deep' ? 0.78 : 0.93,
  };
});

// Ajustes de diseño del juego. Casi todo el "balance" vive aquí.

export const GAME_W = 540;
export const GAME_H = 960;

/** Píxeles de mundo por metro de profundidad. */
export const PX_PER_M = 10;

export type UpgradeId = 'suit' | 'oxygen' | 'launcher' | 'net';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  icon: string;
  maxLevel: number;
  baseCost: number;
  growth: number;
  /** Valor del efecto a un nivel dado. */
  value: (lvl: number) => number;
  /** Texto corto del efecto, p. ej. "6.2 m/s". */
  describe: (lvl: number) => string;
}

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'suit',
    name: 'Traje',
    icon: '🤿',
    maxLevel: 20,
    baseCost: 20,
    growth: 1.42,
    value: (l) => 4 + 0.7 * l, // velocidad de buceo, m/s
    describe: (l) => `${(4 + 0.7 * l).toFixed(1)} m/s`,
  },
  {
    id: 'oxygen',
    name: 'Oxígeno',
    icon: '🫧',
    maxLevel: 20,
    baseCost: 20,
    growth: 1.42,
    value: (l) => 20 + 3 * l, // segundos de aire
    describe: (l) => `${20 + 3 * l} s`,
  },
  {
    id: 'launcher',
    name: 'Lanzador',
    icon: '🚀',
    maxLevel: 15,
    baseCost: 30,
    growth: 1.5,
    value: (l) => 8 + 3 * l, // impulso al entrar al agua, m/s
    describe: (l) => `${launcherName(l)} · ${8 + 3 * l} m/s`,
  },
  {
    id: 'net',
    name: 'Red',
    icon: '🥅',
    maxLevel: 15,
    baseCost: 15,
    growth: 1.45,
    value: (l) => 38 + 9 * l, // radio de captura en px
    describe: (l) => `radio ${38 + 9 * l}`,
  },
];

export function upgradeCost(def: UpgradeDef, lvl: number): number {
  return Math.round(def.baseCost * Math.pow(def.growth, lvl));
}

export type LauncherKind = 'trampoline' | 'slingshot' | 'catapult' | 'cannon';

export function launcherKind(lvl: number): LauncherKind {
  if (lvl < 4) return 'trampoline';
  if (lvl < 8) return 'slingshot';
  if (lvl < 12) return 'catapult';
  return 'cannon';
}

export function launcherName(lvl: number): string {
  return {
    trampoline: 'Trampolín',
    slingshot: 'Tirachinas',
    catapult: 'Catapulta',
    cannon: 'Cañón',
  }[launcherKind(lvl)];
}

export type EnemyKind = 'shark' | 'hammer' | 'swordfish' | 'white' | 'plesio';

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  key: string; // textura
  hp: number;
  speed: number; // px/s patrullando
  chaseRange: number; // px; 0 = no persigue
  chaseSpeed: number;
  damage: number; // segundos de oxígeno que quita
  r: number; // radio de colisión
  coins: number; // recompensa al derrotarlo
}

export const ENEMIES: Record<EnemyKind, EnemyDef> = {
  shark: { kind: 'shark', name: 'Tiburón', key: 'shark', hp: 1, speed: 130, chaseRange: 0, chaseSpeed: 0, damage: 5, r: 30, coins: 12 },
  hammer: { kind: 'hammer', name: 'Tiburón martillo', key: 'hammer', hp: 2, speed: 210, chaseRange: 0, chaseSpeed: 0, damage: 6, r: 32, coins: 22 },
  swordfish: { kind: 'swordfish', name: 'Pez espada', key: 'swordfish', hp: 1, speed: 420, chaseRange: 0, chaseSpeed: 0, damage: 4, r: 24, coins: 15 },
  white: { kind: 'white', name: 'Gran tiburón blanco', key: 'white', hp: 3, speed: 110, chaseRange: 260, chaseSpeed: 175, damage: 8, r: 40, coins: 40 },
  plesio: { kind: 'plesio', name: 'Plesiosaurio', key: 'plesio', hp: 5, speed: 80, chaseRange: 340, chaseSpeed: 135, damage: 12, r: 55, coins: 100 },
};

export interface Range {
  min: number;
  max: number;
}

export interface LevelDef {
  name: string;
  goalM: number; // profundidad de la meta, metros
  surface: number; // color del agua en superficie
  deep: number; // color del agua al fondo
  rock: number; // color de las rocas
  coinMult: number;
  reward: number; // monedas extra al llegar a la meta (solo la primera vez)
  currents: {
    fromM: number;
    gapM: Range; // separación entre corrientes
    heightM: Range;
    upMs: Range; // fuerza de las ascendentes (m/s)
    lateralChance: number;
    lateralMs: Range;
  };
  jellies: { fromM: number; gapM: Range } | null;
  reef: boolean; // decoración de coral en los laterales
  rocksPer100m: number;
  fireCoralChance: number; // probabilidad de coral urticante sobre una roca
  urchinChance: number; // probabilidad de erizo sobre una roca
  enemies: { kind: EnemyKind; per100m: number; fromM: number }[];
  harpoonGapM: number; // cada cuántos metros hay un arpón (0 = ninguno)
  airPer100m: number; // burbujas de oxígeno
  goldChance: number; // probabilidad de pez dorado
  darkness: number; // oscuridad máxima al fondo (0..1)
}

export const HARPOON_AMMO = 3;

export const LEVELS: LevelDef[] = [
  {
    name: 'Bahía Tranquila', goalM: 100, surface: 0x35b3e4, deep: 0x0f5c96, rock: 0x3d6b7a, coinMult: 1, reward: 150,
    currents: { fromM: 30, gapM: { min: 30, max: 40 }, heightM: { min: 12, max: 16 }, upMs: { min: 1.5, max: 2.5 }, lateralChance: 0, lateralMs: { min: 0, max: 0 } },
    jellies: null, reef: false, rocksPer100m: 0, fireCoralChance: 0, urchinChance: 0,
    enemies: [], harpoonGapM: 0, airPer100m: 0, goldChance: 0, darkness: 0,
  },
  {
    name: 'Arrecife de Coral', goalM: 220, surface: 0x22c0cf, deep: 0x0a4878, rock: 0x6b4f6e, coinMult: 1.6, reward: 500,
    currents: { fromM: 30, gapM: { min: 35, max: 50 }, heightM: { min: 14, max: 22 }, upMs: { min: 2.5, max: 4.5 }, lateralChance: 0.3, lateralMs: { min: 10, max: 15 } },
    jellies: { fromM: 60, gapM: { min: 22, max: 34 } }, reef: true, rocksPer100m: 0, fireCoralChance: 0, urchinChance: 0,
    enemies: [], harpoonGapM: 0, airPer100m: 0.6, goldChance: 0.03, darkness: 0.1,
  },
  {
    name: 'Mar Abierto', goalM: 400, surface: 0x1d86c9, deep: 0x072b57, rock: 0x35485e, coinMult: 2.5, reward: 1500,
    currents: { fromM: 30, gapM: { min: 30, max: 55 }, heightM: { min: 14, max: 24 }, upMs: { min: 5, max: 8 }, lateralChance: 0.4, lateralMs: { min: 12, max: 20 } },
    jellies: { fromM: 30, gapM: { min: 20, max: 35 } }, reef: true, rocksPer100m: 6, fireCoralChance: 0.3, urchinChance: 0.3,
    enemies: [
      { kind: 'shark', per100m: 2, fromM: 60 },
      { kind: 'swordfish', per100m: 0.7, fromM: 150 },
    ],
    harpoonGapM: 80, airPer100m: 1.5, goldChance: 0.04, darkness: 0.35,
  },
  {
    name: 'Fosa Oscura', goalM: 650, surface: 0x1765a6, deep: 0x02091a, rock: 0x252d3d, coinMult: 4, reward: 4000,
    currents: { fromM: 25, gapM: { min: 30, max: 50 }, heightM: { min: 15, max: 26 }, upMs: { min: 7, max: 11 }, lateralChance: 0.4, lateralMs: { min: 15, max: 24 } },
    jellies: { fromM: 20, gapM: { min: 18, max: 30 } }, reef: false, rocksPer100m: 8, fireCoralChance: 0.35, urchinChance: 0.4,
    enemies: [
      { kind: 'shark', per100m: 1, fromM: 40 },
      { kind: 'hammer', per100m: 1.5, fromM: 50 },
      { kind: 'swordfish', per100m: 0.8, fromM: 100 },
      { kind: 'white', per100m: 0.6, fromM: 250 },
    ],
    harpoonGapM: 70, airPer100m: 1.5, goldChance: 0.05, darkness: 0.8,
  },
  {
    name: 'El Abismo', goalM: 1000, surface: 0x124a80, deep: 0x000208, rock: 0x1c1f2b, coinMult: 6, reward: 12000,
    currents: { fromM: 20, gapM: { min: 30, max: 50 }, heightM: { min: 15, max: 28 }, upMs: { min: 10, max: 14 }, lateralChance: 0.45, lateralMs: { min: 18, max: 28 } },
    jellies: { fromM: 10, gapM: { min: 18, max: 28 } }, reef: false, rocksPer100m: 8, fireCoralChance: 0.4, urchinChance: 0.45,
    enemies: [
      { kind: 'hammer', per100m: 1, fromM: 40 },
      { kind: 'white', per100m: 1, fromM: 100 },
      { kind: 'swordfish', per100m: 1, fromM: 60 },
      { kind: 'plesio', per100m: 0.35, fromM: 300 },
    ],
    harpoonGapM: 60, airPer100m: 1.5, goldChance: 0.06, darkness: 0.93,
  },
];

export interface FishDef {
  name: string;
  key: string; // textura
  value: number;
  minDepth: number; // metros
  speed: number; // px/s horizontal
}

export const FISH: FishDef[] = [
  { name: 'Sardina', key: 'fish0', value: 1, minDepth: 0, speed: 60 },
  { name: 'Pez payaso', key: 'fish1', value: 2, minDepth: 15, speed: 50 },
  { name: 'Dorada', key: 'fish2', value: 4, minDepth: 45, speed: 70 },
  { name: 'Pez globo', key: 'fish3', value: 7, minDepth: 100, speed: 35 },
  { name: 'Pez linterna', key: 'fish4', value: 12, minDepth: 200, speed: 55 },
  { name: 'Rape abisal', key: 'fish5', value: 20, minDepth: 380, speed: 30 },
  { name: 'Calamar gigante', key: 'fish6', value: 35, minDepth: 600, speed: 80 },
];

export const GOLD_FISH: FishDef = { name: 'Pez dorado', key: 'fishGold', value: 30, minDepth: 0, speed: 110 };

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

export interface LevelDef {
  name: string;
  goalM: number; // profundidad de la meta, metros
  surface: number; // color del agua en superficie
  deep: number; // color del agua al fondo
  currentBase: number; // fuerza base de las corrientes, m/s
  jellyFrom: number; // metros a partir de los que aparecen medusas
  coinMult: number;
  reward: number; // monedas extra al llegar a la meta
}

export const LEVELS: LevelDef[] = [
  { name: 'Bahía Tranquila', goalM: 100, surface: 0x2fa8dc, deep: 0x0b4f8a, currentBase: 3, jellyFrom: 40, coinMult: 1, reward: 150 },
  { name: 'Arrecife de Coral', goalM: 220, surface: 0x22b5c8, deep: 0x0a3d6e, currentBase: 5, jellyFrom: 25, coinMult: 1.6, reward: 500 },
  { name: 'Mar Abierto', goalM: 400, surface: 0x1d7fc4, deep: 0x06264f, currentBase: 7.5, jellyFrom: 20, coinMult: 2.5, reward: 1500 },
  { name: 'Fosa Oscura', goalM: 650, surface: 0x1660a0, deep: 0x030f26, currentBase: 10, jellyFrom: 15, coinMult: 4, reward: 4000 },
  { name: 'El Abismo', goalM: 1000, surface: 0x12457a, deep: 0x010409, currentBase: 13, jellyFrom: 10, coinMult: 6, reward: 12000 },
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

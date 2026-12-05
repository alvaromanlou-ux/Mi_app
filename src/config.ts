// Ajustes de diseño del juego. Casi todo el "balance" vive aquí.

export const GAME_W = 540;
export const GAME_H = 960;

export type Quality = 'alta' | 'media' | 'baja';

/** Calidad gráfica elegida en el menú (se lee directamente del guardado para aplicarla al arrancar). */
export const QUALITY: Quality = (() => {
  try {
    const q = JSON.parse(localStorage.getItem('hasta-el-fondo-save-v4') || '{}').quality;
    return q === 'alta' || q === 'baja' ? q : 'media';
  } catch {
    return 'media';
  }
})();

/** Resolución interna según la calidad: alta = doble, media = 1,5, baja = normal. */
export const RES = (() => {
  const dpr = typeof window !== 'undefined' ? window.devicePixelRatio : 1;
  if (dpr < 1.5 || QUALITY === 'baja') return 1;
  return QUALITY === 'alta' ? 2 : 1.5;
})();

/** Píxeles de mundo por metro de profundidad. */
export const PX_PER_M = 10;

export const LEVELS_PER_OCEAN = 12;

export interface Hazards {
  vents: number;
  icicles: number;
  whirlpools: number;
  mines: number;
  boulders: number;
}
const OCEANS_COUNT = 4;

// ------------------------------------------------------------------ mejoras

export type UpgradeId = 'suit' | 'oxygen' | 'launcher' | 'net' | 'light' | 'armor' | 'skills' | 'drone' | 'ammo';

export interface UpgradeDef {
  id: UpgradeId;
  name: string;
  icon: string;
  desc: string;
  maxLevel: number;
  baseCost: number;
  growth: number;
  value: (lvl: number) => number;
  describe: (lvl: number) => string;
}

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'suit', name: 'Traje', icon: '🤿', desc: 'Velocidad de nado', maxLevel: 60, baseCost: 100, growth: 1.14,
    value: (l) => 4 + 0.2 * l,
    describe: (l) => `${(4 + 0.2 * l).toFixed(1)} m/s`,
  },
  {
    id: 'oxygen', name: 'Oxígeno', icon: '🫧', desc: 'Tiempo bajo el agua', maxLevel: 60, baseCost: 90, growth: 1.14,
    value: (l) => 25 + 2.5 * l,
    describe: (l) => `${(25 + 2.5 * l).toFixed(1)} s`,
  },
  {
    id: 'launcher', name: 'Lanzador', icon: '🚀', desc: 'Impulso', maxLevel: 40, baseCost: 130, growth: 1.16,
    value: (l) => 20 + 2.2 * l,
    describe: (l) => `${launcherName(l)} · ${Math.round(20 + 2.2 * l)} m/s`,
  },
  {
    id: 'net', name: 'Red', icon: '🥅', desc: 'Radio de pesca', maxLevel: 40, baseCost: 60, growth: 1.15,
    value: (l) => 40 + 3 * l,
    describe: (l) => `radio ${40 + 3 * l}`,
  },
  {
    id: 'light', name: 'Linterna', icon: '🔦', desc: 'Luz en las zonas oscuras', maxLevel: 30, baseCost: 600, growth: 1.16,
    value: (l) => 1 + 0.05 * l,
    describe: (l) => `luz ×${(1 + 0.05 * l).toFixed(2)}`,
  },
  {
    id: 'armor', name: 'Armadura', icon: '🛡️', desc: 'Reduce el daño recibido', maxLevel: 30, baseCost: 220, growth: 1.16,
    value: (l) => 1 - 0.015 * l,
    describe: (l) => `−${Math.round(1.5 * l)}% daño`,
  },
  {
    id: 'skills', name: 'Habilidades', icon: '⚡', desc: 'Recarga', maxLevel: 15, baseCost: 400, growth: 1.22,
    value: (l) => 1 - 0.03 * l,
    describe: (l) => `−${3 * l}% (duran +${4 * l}%)`,
  },
  {
    id: 'drone', name: 'Dron compañero', icon: '🛸', desc: 'Ayudante', maxLevel: 20, baseCost: 800, growth: 1.18,
    value: (l) => l,
    describe: (l) => droneDesc(l),
  },
];

export function droneDesc(l: number): string {
  if (l <= 0) return 'sin dron';
  const parts = [`red ${droneNet(l)}`];
  if (l >= 3) parts.push(`rayo ${droneZapCd(l).toFixed(1)} s`);
  else parts.push('rayo en Nv 3');
  return parts.join(' · ');
}
export const droneNet = (l: number) => 34 + 4 * l;
export const droneZapCd = (l: number) => Math.max(1.2, 4.6 - 0.17 * l);
export const droneZapDmg = (l: number) => Math.round((0.3 + 0.06 * l) * 10) / 10;

// ---------------------------------------------------------------- habilidades

export type AbilityId = 'dash' | 'sonar' | 'shield';

export interface AbilityDef {
  id: AbilityId;
  name: string;
  icon: string;
  cd: number; // recarga (s)
  dur: number; // duración del efecto (s)
  unlockLevel: number; // índice de nivel (modo niveles)
  unlockDepth: number; // récord necesario (modo infinito)
  key: string;
}

export const ABILITIES: AbilityDef[] = [
  { id: 'dash', name: 'Acelerón', icon: '💨', cd: 5, dur: 0.35, unlockLevel: 0, unlockDepth: 0, key: 'Z' },
  { id: 'sonar', name: 'Sonar', icon: '📡', cd: 14, dur: 6, unlockLevel: 4, unlockDepth: 200, key: 'X' },
  { id: 'shield', name: 'Escudo de burbujas', icon: '🫧', cd: 18, dur: 5, unlockLevel: 9, unlockDepth: 500, key: 'C' },
];

const TIERS: Partial<Record<UpgradeId, string[]>> = {
  suit: ['Neopreno básico', 'Traje de competición', 'Traje hidrodinámico', 'Traje de fibra', 'Traje de titanio', 'Traje propulsado', 'Traje legendario'],
  oxygen: ['Botella pequeña', 'Botella grande', 'Doble botella', 'Rebreather', 'Botellas de carbono', 'Branquias artificiales', 'Pulmones de ballena'],
  net: ['Red de mano', 'Red de cerco', 'Red de arrastre', 'Red magnética', 'Red gigante'],
  light: ['Linterna de bolsillo', 'Foco de casco', 'Foco doble', 'Foco abisal'],
  armor: ['Sin protección', 'Peto de cuero', 'Placas de coral', 'Coraza de titanio'],
  skills: ['Aprendiz', 'Experto'],
  drone: ['Dron básico', 'Dron explorador', 'Dron guardián'],
};

/** Nombre de la etapa de una mejora: cambia cada 10 niveles. */
export function upgradeTier(id: UpgradeId, lvl: number): string {
  if (id === 'launcher') return launcherName(lvl);
  if (id === 'drone' && lvl === 0) return 'Sin dron';
  const t = TIERS[id] ?? [''];
  return t[Math.min(t.length - 1, Math.floor(lvl / 10))];
}

export function upgradeCost(def: UpgradeDef, lvl: number): number {
  return Math.round(def.baseCost * Math.pow(def.growth, lvl));
}

/** Cuánto dura el impulso del lanzador (constante de tiempo, s). */
export function boostTau(lvl: number): number {
  return 1.8 + 0.06 * lvl;
}

export type LauncherKind = 'trampoline' | 'slingshot' | 'catapult' | 'cannon';

export function launcherKind(lvl: number): LauncherKind {
  if (lvl < 10) return 'trampoline';
  if (lvl < 20) return 'slingshot';
  if (lvl < 30) return 'catapult';
  return 'cannon';
}

export function launcherName(lvl: number): string {
  return { trampoline: 'Trampolín', slingshot: 'Tirachinas', catapult: 'Catapulta', cannon: 'Cañón' }[launcherKind(lvl)];
}

// -------------------------------------------------------------------- armas

export type WeaponKind = 'knife' | 'speargun' | 'triple' | 'crossbow' | 'bubble' | 'ice' | 'trident' | 'torpedo';

export interface WeaponDef {
  kind: WeaponKind;
  name: string;
  icon: string;
  ammo: number; // munición al recogerla (el cuchillo es infinito)
  cooldown: number;
  range: number;
  damage: number;
  speed: number; // velocidad del proyectil
  color: number;
}

export const WEAPONS: Record<WeaponKind, WeaponDef> = {
  knife: { kind: 'knife', name: 'Cuchillo', icon: '🔪', ammo: Infinity, cooldown: 0.5, range: 62, damage: 1, speed: 0, color: 0xdfe7ee },
  speargun: { kind: 'speargun', name: 'Fusil de arpones', icon: '🔱', ammo: 6, cooldown: 0.5, range: 330, damage: 1, speed: 950, color: 0xe8eef4 },
  triple: { kind: 'triple', name: 'Arpón triple', icon: '🔱', ammo: 4, cooldown: 0.75, range: 300, damage: 1, speed: 900, color: 0xe8eef4 },
  crossbow: { kind: 'crossbow', name: 'Ballesta perforante', icon: '🏹', ammo: 5, cooldown: 0.8, range: 430, damage: 2, speed: 1200, color: 0xffd27a },
  bubble: { kind: 'bubble', name: 'Pistola de burbujas', icon: '🫧', ammo: 14, cooldown: 0.22, range: 250, damage: 0.5, speed: 520, color: 0x9ff0ff },
  ice: { kind: 'ice', name: 'Cañón de hielo', icon: '❄️', ammo: 6, cooldown: 0.7, range: 320, damage: 1, speed: 700, color: 0xbff4ff },
  trident: { kind: 'trident', name: 'Tridente eléctrico', icon: '⚡', ammo: 4, cooldown: 0.9, range: 270, damage: 2, speed: 0, color: 0x9ff7ff },
  torpedo: { kind: 'torpedo', name: 'Torpedo', icon: '🚀', ammo: 3, cooldown: 1.2, range: 520, damage: 4, speed: 420, color: 0xff7a2f },
};

// -------------------------------------------------------------------- peces

export type FishPattern = 'line' | 'stripes' | 'tang' | 'plain' | 'parrot' | 'puffer' | 'lantern' | 'angler' | 'squid' | 'gold' | 'butterfly' | 'spots' | 'hatchet';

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

const F = (name: string, value: number, minDepth: number, speed: number, len: number, h: number, top: number, belly: number, fin: number, pattern: FishPattern, school: [number, number], glow?: number): FishDef =>
  ({ name, value, minDepth, speed, len, h, top, belly, fin, pattern, school, glow });

export const FISH_POOLS: FishDef[][] = [
  // Mar Turquesa
  [
    F('Sardina', 1, 0, 70, 26, 8, 0x7f9bb8, 0xe8f0f7, 0x9fb4c8, 'line', [4, 8]),
    F('Pez payaso', 2, 10, 50, 28, 14, 0xff7a1a, 0xffa65c, 0xff7a1a, 'stripes', [1, 3]),
    F('Pez mariposa', 3, 25, 55, 26, 20, 0xffe14d, 0xfff4b0, 0x222222, 'butterfly', [2, 3]),
    F('Cirujano azul', 4, 50, 65, 32, 17, 0x2f6fe0, 0x5a92ff, 0xffd23f, 'tang', [2, 4]),
    F('Pez loro', 6, 120, 55, 42, 19, 0x2fbf8f, 0xff8ab8, 0x5ce1ff, 'parrot', [1, 2]),
    F('Pez globo', 8, 220, 35, 30, 24, 0xd8c070, 0xfff6cc, 0xa88e35, 'puffer', [1, 2]),
  ],
  // Océano Esmeralda
  [
    F('Anchoa', 1, 0, 75, 24, 7, 0x6f9a8a, 0xe0f0ea, 0x8fb4a8, 'line', [5, 9]),
    F('Garibaldi', 3, 15, 50, 30, 16, 0xff6a1a, 0xff9a4a, 0xff6a1a, 'plain', [1, 2]),
    F('Dorada', 4, 40, 75, 38, 16, 0xd9a52b, 0xfff0b0, 0xe0912a, 'plain', [2, 4]),
    F('Pez roca', 6, 100, 40, 36, 18, 0xa0503a, 0xe8b090, 0x803a2a, 'spots', [1, 2]),
    F('Lubina', 8, 200, 70, 46, 16, 0x6a7a8a, 0xdfe6ec, 0x56667a, 'line', [2, 3]),
    F('Pez luna', 14, 320, 25, 50, 46, 0x9aa8b8, 0xe0e6ee, 0x7a8898, 'plain', [1, 1]),
  ],
  // Mar de Cristal (peces reales del Pacífico norte)
  [
    F('Arenque', 2, 0, 80, 26, 8, 0x5a7a9a, 0xe8f2fa, 0x7a9aba, 'line', [5, 9]),
    F('Rocote amarillo', 4, 20, 50, 34, 15, 0xe0a030, 0xffe08a, 0xc07a20, 'spots', [2, 3]),
    F('Bacalao', 6, 60, 55, 44, 16, 0x8a7a5a, 0xe8e0c8, 0x6a5a40, 'spots', [2, 3]),
    F('Rocote tigre', 9, 140, 40, 40, 18, 0xd04a3a, 0xf8c0a8, 0x5a1a14, 'stripes', [1, 2]),
    F('Pez linterna', 13, 260, 60, 32, 11, 0x2a3a7c, 0x4a5aa0, 0x9ff7ff, 'lantern', [3, 6], 0x9ff7ff),
  ],
  // Mar de Hielo (peces árticos)
  [
    F('Capelán', 2, 0, 85, 24, 7, 0x6a8a9a, 0xeef6fa, 0x8aa8b8, 'line', [6, 10]),
    F('Bacalao polar', 4, 20, 70, 30, 10, 0x9a9070, 0xf0ecd8, 0x7a7050, 'spots', [3, 6]),
    F('Lumpo', 7, 80, 30, 32, 24, 0x5a8a4a, 0xc8e0a0, 0x3a6a2a, 'spots', [1, 2]),
    F('Fletán', 11, 180, 35, 54, 22, 0x6a5a4a, 0xf0ece4, 0x4a3a2a, 'plain', [1, 1]),
    F('Pez de hielo', 15, 280, 45, 40, 11, 0xd8eef8, 0xffffff, 0xa8d0e8, 'line', [2, 4], 0xcff4ff),
  ],
];

/** Lista plana (para la tienda). */
export const FISH: FishDef[] = FISH_POOLS[0];

export const GOLD_FISH: FishDef = F('Pez dorado', 30, 0, 120, 34, 18, 0xffd21a, 0xfff6b0, 0xffa500, 'gold', [1, 1], 0xffd700);

// ---------------------------------------------------------------- enemigos

export type EnemyKind =
  | 'barracuda' | 'lionfish' | 'shark' | 'eel' | 'hammer' | 'swordfish' | 'ray' | 'crab' | 'octopus'
  | 'seal' | 'orca' | 'narwhal' | 'isopod' | 'goblin' | 'serpent' | 'angler' | 'squid' | 'plesio' | 'white'
  | 'tiger' | 'octoBoss' | 'orcaBoss' | 'serpentBoss' | 'kraken'
  | 'piranha' | 'stonefish' | 'camoOcto'
  | 'blueRing' | 'mantis' | 'otter' | 'inkOcto'
  | 'kingCrab' | 'chimera' | 'wolfEel' | 'sixgill' | 'rockfish' | 'spotPrawn' | 'boxCrab'
  | 'beardedSeal' | 'greenland' | 'narwhalBoss' | 'lionsMane' | 'polarBear';

export type EnemyStyle = 'shark' | 'fish' | 'lionfish' | 'eel' | 'ray' | 'crab' | 'octopus' | 'seal' | 'orca' | 'narwhal' | 'isopod' | 'serpent' | 'angler' | 'squid' | 'plesio' | 'stonefish' | 'mantis' | 'otter' | 'jelly' | 'bear';
export type EnemyAttack = 'lunge' | 'charge' | 'zap' | 'spikes' | 'grab' | 'strike';
export type EnemyMove = 'swim' | 'anchored' | 'crawl';

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  style: EnemyStyle;
  attack: EnemyAttack;
  move: EnemyMove;
  hp: number;
  len: number;
  h: number;
  speed: number;
  chaseSpeed: number;
  aggro: number;
  attackR: number;
  lungeSpeed: number;
  lungeTime: number;
  damage: number;
  r: number;
  coins: number;
  top: number;
  belly: number;
  fin: number;
  accent?: number;
  boss?: boolean;
  hammer?: boolean;
  sword?: boolean;
  goblin?: boolean;
  ambush?: boolean; // camuflado: quieto y casi invisible hasta que te acercas
  group?: [number, number]; // caza en grupo (tamaño del banco)
}

type ED = Omit<EnemyDef, 'kind'>;
const E = (o: ED) => o;

export const ENEMIES: Record<EnemyKind, EnemyDef> = Object.fromEntries(
  Object.entries({
    barracuda: E({ name: 'Barracuda', style: 'fish', attack: 'lunge', move: 'swim', hp: 1, len: 92, h: 17, speed: 90, chaseSpeed: 200, aggro: 300, attackR: 170, lungeSpeed: 700, lungeTime: 0.35, damage: 3, r: 14, coins: 8, top: 0x7f93a3, belly: 0xe8eef2, fin: 0x5c6f7c, accent: 0x3a4a56 }),
    lionfish: E({ name: 'Pez león', style: 'lionfish', attack: 'spikes', move: 'swim', hp: 1, len: 42, h: 24, speed: 25, chaseSpeed: 45, aggro: 160, attackR: 0, lungeSpeed: 0, lungeTime: 0, damage: 3, r: 24, coins: 6, top: 0xc0392b, belly: 0xffe0d0, fin: 0xf5e6d8, accent: 0x8a1a10 }),
    shark: E({ name: 'Tiburón de arrecife', style: 'shark', attack: 'lunge', move: 'swim', hp: 2, len: 110, h: 32, speed: 70, chaseSpeed: 150, aggro: 300, attackR: 140, lungeSpeed: 480, lungeTime: 0.45, damage: 5, r: 22, coins: 12, top: 0x60778f, belly: 0xe3eaf0, fin: 0x52687e }),
    eel: E({ name: 'Morena', style: 'eel', attack: 'strike', move: 'anchored', hp: 2, len: 130, h: 18, speed: 0, chaseSpeed: 0, aggro: 150, attackR: 150, lungeSpeed: 600, lungeTime: 0.35, damage: 4, r: 14, coins: 15, top: 0x4f7a2a, belly: 0xb8d06a, fin: 0x3c5e1f }),
    hammer: E({ name: 'Tiburón martillo', style: 'shark', attack: 'lunge', move: 'swim', hp: 3, len: 120, h: 30, speed: 90, chaseSpeed: 140, aggro: 320, attackR: 150, lungeSpeed: 560, lungeTime: 0.45, damage: 5, r: 22, coins: 22, top: 0x7a8664, belly: 0xe4e8d4, fin: 0x66724f, hammer: true }),
    swordfish: E({ name: 'Pez espada', style: 'shark', attack: 'charge', move: 'swim', hp: 2, len: 118, h: 24, speed: 130, chaseSpeed: 150, aggro: 380, attackR: 280, lungeSpeed: 760, lungeTime: 0.6, damage: 5, r: 18, coins: 18, top: 0x2f5fa8, belly: 0xbfd6f2, fin: 0x23497f, sword: true }),
    ray: E({ name: 'Raya eléctrica', style: 'ray', attack: 'zap', move: 'swim', hp: 3, len: 70, h: 80, speed: 50, chaseSpeed: 95, aggro: 230, attackR: 120, lungeSpeed: 0, lungeTime: 0.6, damage: 4, r: 30, coins: 20, top: 0x6a5a8a, belly: 0xd8d0e8, fin: 0x4a3a6a, accent: 0x9ff7ff }),
    crab: E({ name: 'Cangrejo gigante', style: 'crab', attack: 'lunge', move: 'crawl', hp: 4, len: 54, h: 34, speed: 30, chaseSpeed: 75, aggro: 210, attackR: 70, lungeSpeed: 260, lungeTime: 0.35, damage: 4, r: 24, coins: 18, top: 0xd0402a, belly: 0xf08a5a, fin: 0xa02a1a }),
    octopus: E({ name: 'Pulpo', style: 'octopus', attack: 'grab', move: 'swim', hp: 3, len: 56, h: 46, speed: 60, chaseSpeed: 130, aggro: 260, attackR: 140, lungeSpeed: 420, lungeTime: 0.45, damage: 5, r: 24, coins: 22, top: 0xc0503a, belly: 0xf0a080, fin: 0x903020 }),
    seal: E({ name: 'Foca leopardo', style: 'seal', attack: 'lunge', move: 'swim', hp: 3, len: 120, h: 38, speed: 100, chaseSpeed: 210, aggro: 320, attackR: 170, lungeSpeed: 600, lungeTime: 0.4, damage: 6, r: 24, coins: 25, top: 0x858b93, belly: 0xd8dbe0, fin: 0x6a7078, accent: 0x40444a }),
    orca: E({ name: 'Orca', style: 'orca', attack: 'lunge', move: 'swim', hp: 6, len: 180, h: 56, speed: 90, chaseSpeed: 220, aggro: 400, attackR: 200, lungeSpeed: 650, lungeTime: 0.45, damage: 9, r: 34, coins: 50, top: 0x15181d, belly: 0xf5f7fa, fin: 0x0d0f12 }),
    narwhal: E({ name: 'Narval', style: 'narwhal', attack: 'charge', move: 'swim', hp: 5, len: 150, h: 44, speed: 70, chaseSpeed: 150, aggro: 400, attackR: 300, lungeSpeed: 800, lungeTime: 0.7, damage: 8, r: 28, coins: 45, top: 0x8c96a0, belly: 0xdfe5ea, fin: 0x6c7680, accent: 0x50585f }),
    isopod: E({ name: 'Isópodo gigante', style: 'isopod', attack: 'lunge', move: 'crawl', hp: 6, len: 64, h: 32, speed: 25, chaseSpeed: 60, aggro: 190, attackR: 75, lungeSpeed: 260, lungeTime: 0.4, damage: 5, r: 26, coins: 30, top: 0xb5a58f, belly: 0xd8cbb5, fin: 0x8a7a64 }),
    goblin: E({ name: 'Tiburón duende', style: 'shark', attack: 'lunge', move: 'swim', hp: 4, len: 140, h: 34, speed: 60, chaseSpeed: 170, aggro: 300, attackR: 160, lungeSpeed: 600, lungeTime: 0.45, damage: 8, r: 24, coins: 40, top: 0xd49a9a, belly: 0xf0c8c8, fin: 0xb87a7a, goblin: true }),
    serpent: E({ name: 'Serpiente marina', style: 'serpent', attack: 'lunge', move: 'swim', hp: 6, len: 230, h: 26, speed: 90, chaseSpeed: 190, aggro: 380, attackR: 180, lungeSpeed: 650, lungeTime: 0.45, damage: 9, r: 20, coins: 60, top: 0x2a6a5a, belly: 0xc8e070, fin: 0xff6a3a }),
    angler: E({ name: 'Rape gigante', style: 'angler', attack: 'lunge', move: 'swim', hp: 3, len: 80, h: 56, speed: 40, chaseSpeed: 120, aggro: 260, attackR: 120, lungeSpeed: 420, lungeTime: 0.4, damage: 7, r: 28, coins: 30, top: 0x3a2c44, belly: 0x584866, fin: 0x2a1f32 }),
    squid: E({ name: 'Calamar gigante', style: 'squid', attack: 'grab', move: 'swim', hp: 6, len: 160, h: 44, speed: 80, chaseSpeed: 180, aggro: 360, attackR: 170, lungeSpeed: 550, lungeTime: 0.45, damage: 9, r: 28, coins: 60, top: 0xb03040, belly: 0xff8aa0, fin: 0x801a2a }),
    plesio: E({ name: 'Plesiosaurio', style: 'plesio', attack: 'lunge', move: 'swim', hp: 10, len: 190, h: 66, speed: 60, chaseSpeed: 150, aggro: 460, attackR: 230, lungeSpeed: 520, lungeTime: 0.55, damage: 12, r: 40, coins: 150, top: 0x2f6b5a, belly: 0x7fb89a, fin: 0x24574a }),
    white: E({ name: 'Gran tiburón blanco', style: 'shark', attack: 'lunge', move: 'swim', hp: 5, len: 170, h: 52, speed: 70, chaseSpeed: 200, aggro: 380, attackR: 180, lungeSpeed: 560, lungeTime: 0.5, damage: 9, r: 32, coins: 45, top: 0x7d8a98, belly: 0xf3f6f9, fin: 0x6b7886 }),
    // Jefes: guardan el cofre del último nivel de cada océano
    tiger: E({ name: 'Tiburón tigre colosal', style: 'shark', attack: 'lunge', move: 'swim', hp: 22, len: 270, h: 78, speed: 80, chaseSpeed: 190, aggro: 700, attackR: 260, lungeSpeed: 600, lungeTime: 0.55, damage: 10, r: 50, coins: 600, top: 0x6d7a6a, belly: 0xe6e8dc, fin: 0x5a6656, accent: 0x2e352c, boss: true }),
    octoBoss: E({ name: 'Pulpo gigante', style: 'octopus', attack: 'grab', move: 'swim', hp: 32, len: 150, h: 120, speed: 50, chaseSpeed: 120, aggro: 700, attackR: 280, lungeSpeed: 420, lungeTime: 0.6, damage: 11, r: 60, coins: 1400, top: 0x8a3aa0, belly: 0xd8a0e8, fin: 0x5a1a70, boss: true }),
    orcaBoss: E({ name: 'Orca alfa', style: 'orca', attack: 'lunge', move: 'swim', hp: 45, len: 310, h: 92, speed: 90, chaseSpeed: 220, aggro: 800, attackR: 300, lungeSpeed: 700, lungeTime: 0.5, damage: 14, r: 56, coins: 3000, top: 0x10131a, belly: 0xeef2f8, fin: 0x0a0c10, boss: true }),
    serpentBoss: E({ name: 'Serpiente de magma', style: 'serpent', attack: 'lunge', move: 'swim', hp: 55, len: 440, h: 48, speed: 90, chaseSpeed: 200, aggro: 800, attackR: 280, lungeSpeed: 680, lungeTime: 0.55, damage: 15, r: 36, coins: 6000, top: 0x3a1a14, belly: 0xff8a2a, fin: 0xffd23f, boss: true }),
    piranha: E({ name: 'Piraña de arrecife', style: 'fish', attack: 'lunge', move: 'swim', hp: 0.6, len: 34, h: 15, speed: 85, chaseSpeed: 210, aggro: 260, attackR: 90, lungeSpeed: 520, lungeTime: 0.25, damage: 1.5, r: 9, coins: 4, top: 0x7a5a6a, belly: 0xff5a4a, fin: 0x5a3a4a, accent: 0x3a2a34, group: [6, 9] }),
    stonefish: E({ name: 'Pez piedra', style: 'stonefish', attack: 'lunge', move: 'swim', hp: 2, len: 46, h: 26, speed: 0, chaseSpeed: 40, aggro: 105, attackR: 105, lungeSpeed: 420, lungeTime: 0.25, damage: 5, r: 18, coins: 14, top: 0x6a5e50, belly: 0x9a8a70, fin: 0x5a4e40, ambush: true }),
    camoOcto: E({ name: 'Pulpo camuflado', style: 'octopus', attack: 'grab', move: 'swim', hp: 3, len: 56, h: 46, speed: 0, chaseSpeed: 130, aggro: 120, attackR: 130, lungeSpeed: 420, lungeTime: 0.45, damage: 6, r: 24, coins: 26, top: 0x7a6a5a, belly: 0xb0a080, fin: 0x5a4a3a, ambush: true }),
    // Guardianes del Mar Turquesa (minijefes de los niveles 4 y 8): del tamaño del buceador, más o menos
    blueRing: E({ name: 'Pulpo de anillos azules', style: 'octopus', attack: 'grab', move: 'swim', hp: 9, len: 40, h: 31, speed: 70, chaseSpeed: 135, aggro: 520, attackR: 120, lungeSpeed: 420, lungeTime: 0.45, damage: 4, r: 19, coins: 220, top: 0xd9a93a, belly: 0xf4dc90, fin: 0x8a6a20, boss: true }),
    mantis: E({ name: 'Camarón mantis', style: 'mantis', attack: 'lunge', move: 'swim', hp: 12, len: 66, h: 24, speed: 80, chaseSpeed: 170, aggro: 520, attackR: 92, lungeSpeed: 0, lungeTime: 0, damage: 3, r: 22, coins: 380, top: 0x2fa866, belly: 0xff8a3a, fin: 0x2a8aff, boss: true }),
    // Guardianes del Océano Esmeralda
    otter: E({ name: 'Nutria marina', style: 'otter', attack: 'lunge', move: 'swim', hp: 9, len: 70, h: 26, speed: 90, chaseSpeed: 170, aggro: 560, attackR: 0, lungeSpeed: 0, lungeTime: 0, damage: 4, r: 22, coins: 700, top: 0x6b4428, belly: 0xd9c3a0, fin: 0x3e2614, boss: true }),
    inkOcto: E({ name: 'Pulpo del kelp', style: 'octopus', attack: 'grab', move: 'swim', hp: 16, len: 102, h: 78, speed: 50, chaseSpeed: 105, aggro: 560, attackR: 300, lungeSpeed: 160, lungeTime: 0.75, damage: 5, r: 38, coins: 1000, top: 0xb5532a, belly: 0xf0b090, fin: 0x7a2a10, boss: true }),
    // Mar de Cristal
    kingCrab: E({ name: 'Cangrejo real', style: 'crab', attack: 'lunge', move: 'crawl', hp: 3, len: 64, h: 30, speed: 45, chaseSpeed: 80, aggro: 260, attackR: 90, lungeSpeed: 300, lungeTime: 0.3, damage: 5, r: 28, coins: 26, top: 0xb8402a, belly: 0xf0b090, fin: 0x7a2010 }),
    chimera: E({ name: 'Quimera', style: 'fish', attack: 'lunge', move: 'swim', hp: 3, len: 84, h: 22, speed: 70, chaseSpeed: 120, aggro: 300, attackR: 140, lungeSpeed: 460, lungeTime: 0.4, damage: 4, r: 18, coins: 24, top: 0x9aa4b4, belly: 0xe8eef6, fin: 0x6a7484, accent: 0x3a4454 }),
    wolfEel: E({ name: 'Pez lobo', style: 'eel', attack: 'strike', move: 'anchored', hp: 4, len: 150, h: 22, speed: 0, chaseSpeed: 0, aggro: 170, attackR: 170, lungeSpeed: 640, lungeTime: 0.35, damage: 6, r: 16, coins: 30, top: 0x7a8494, belly: 0xc8ccd4, fin: 0x4a5464 }),
    sixgill: E({ name: 'Tiburón de seis branquias', style: 'shark', attack: 'lunge', move: 'swim', hp: 6, len: 170, h: 40, speed: 55, chaseSpeed: 110, aggro: 340, attackR: 170, lungeSpeed: 460, lungeTime: 0.55, damage: 5, r: 30, coins: 60, top: 0x5a5a62, belly: 0x9a9aa2, fin: 0x44444c }),
    // Guardianes del Mar de Cristal
    rockfish: E({ name: 'Pez roca', style: 'stonefish', attack: 'lunge', move: 'swim', hp: 26, len: 130, h: 64, speed: 30, chaseSpeed: 60, aggro: 90, attackR: 120, lungeSpeed: 300, lungeTime: 0.45, damage: 3, r: 44, coins: 1100, top: 0x7a6a5a, belly: 0xb8a890, fin: 0x5a4e40, boss: true, ambush: true }),
    spotPrawn: E({ name: 'Camarón moteado', style: 'mantis', attack: 'lunge', move: 'swim', hp: 13, len: 76, h: 24, speed: 120, chaseSpeed: 230, aggro: 560, attackR: 0, lungeSpeed: 0, lungeTime: 0, damage: 4, r: 22, coins: 1300, top: 0xc0503a, belly: 0xf4e0d0, fin: 0xff8a6a, boss: true }),
    boxCrab: E({ name: 'Cangrejo de caja', style: 'crab', attack: 'grab', move: 'crawl', hp: 30, len: 240, h: 110, speed: 30, chaseSpeed: 50, aggro: 600, attackR: 220, lungeSpeed: 200, lungeTime: 0.8, damage: 6, r: 90, coins: 2400, top: 0xd9893a, belly: 0xf4d8a8, fin: 0x8a4a1a, boss: true }),
    // Mar de Hielo
    beardedSeal: E({ name: 'Foca barbuda', style: 'seal', attack: 'lunge', move: 'swim', hp: 3, len: 124, h: 40, speed: 90, chaseSpeed: 160, aggro: 300, attackR: 160, lungeSpeed: 560, lungeTime: 0.4, damage: 5, r: 24, coins: 30, top: 0x7a6a5a, belly: 0xc0b0a0, fin: 0x5a4a3a, accent: 0x3a3028 }),
    greenland: E({ name: 'Tiburón de Groenlandia', style: 'shark', attack: 'lunge', move: 'swim', hp: 7, len: 200, h: 48, speed: 35, chaseSpeed: 80, aggro: 300, attackR: 150, lungeSpeed: 380, lungeTime: 0.5, damage: 6, r: 30, coins: 60, top: 0x5a6068, belly: 0x8a9098, fin: 0x444a50 }),
    narwhalBoss: E({ name: 'Narval', style: 'narwhal', attack: 'charge', move: 'swim', hp: 22, len: 180, h: 52, speed: 70, chaseSpeed: 110, aggro: 620, attackR: 560, lungeSpeed: 700, lungeTime: 1.4, damage: 5, r: 32, coins: 1500, top: 0x7c8690, belly: 0xe2e8ec, fin: 0x5c6670, accent: 0x40484f, boss: true }),
    lionsMane: E({ name: 'Medusa melena de león', style: 'jelly', attack: 'zap', move: 'swim', hp: 30, len: 130, h: 100, speed: 22, chaseSpeed: 38, aggro: 700, attackR: 0, lungeSpeed: 0, lungeTime: 0, damage: 3, r: 54, coins: 1600, top: 0xd8722a, belly: 0xffc27a, fin: 0xa04a1a, boss: true }),
    polarBear: E({ name: 'Oso polar', style: 'bear', attack: 'lunge', move: 'swim', hp: 12, len: 220, h: 110, speed: 90, chaseSpeed: 130, aggro: 900, attackR: 160, lungeSpeed: 460, lungeTime: 0.35, damage: 6, r: 60, coins: 2600, top: 0xf2f0e6, belly: 0xe6e0cc, fin: 0x2a2a2a, boss: true }),
    kraken: E({ name: 'Kraken', style: 'squid', attack: 'grab', move: 'swim', hp: 70, len: 330, h: 96, speed: 70, chaseSpeed: 170, aggro: 900, attackR: 320, lungeSpeed: 560, lungeTime: 0.6, damage: 18, r: 64, coins: 12000, top: 0x5a1a3a, belly: 0xc0507a, fin: 0x3a0a22, boss: true }),
  }).map(([kind, d]) => [kind, { kind, ...d }]),
) as Record<EnemyKind, EnemyDef>;

// ------------------------------------------------------------------ océanos

export type Decor = 'sand' | 'reef' | 'kelp' | 'ice' | 'volcano' | 'abyss' | 'sponge';

export interface Biome {
  name: string;
  surface: number;
  deep: number;
  rock: number;
  rockLight: number;
  rockDark: number;
  top: number; // capa en las superficies que miran arriba (arena, musgo, nieve, ceniza...)
  topAmount: number; // 0..1
  glowCracks: number; // vetas brillantes en la roca (lava, cristales); 0 = no
  decor: Decor;
}

export interface Ocean {
  name: string;
  desc: string;
  icon: string;
  biomes: Biome[]; // los niveles van pasando por estos biomas
  enemies: { kind: EnemyKind; from: number; per100m: number }[];
  weapons: { kind: WeaponKind; from: number }[];
  boss: EnemyKind;
  jellyColors: number[];
  hazards: { vents?: boolean; icicles?: boolean };
  dark: [number, number];
  depthMult: number;
}

const B = (o: Biome) => o;

/**
 * Océanos retirados mientras rehacemos la progresión de verdad, océano a océano.
 * Se guarda solo el título y quién era su jefe, por si se recuperan más adelante.
 */
export const RETIRED_OCEANS: { name: string; icon: string; boss: string }[] = [
  { name: 'Océano Volcánico', icon: '🌋', boss: 'Serpiente de magma («Magmora, la serpiente de fuego»)' },
  { name: 'Abismo Eterno', icon: '🦑', boss: 'Kraken («Abisario, el kraken de las profundidades»)' },
];

export const OCEANS: Ocean[] = [
  {
    name: 'Mar Turquesa', desc: 'Arrecifes tropicales y aguas cristalinas', icon: '🐠',
    biomes: [
      B({ name: 'Bahía Soleada', surface: 0x3fd0f0, deep: 0x1683bf, rock: 0xd8b878, rockLight: 0xfff0c0, rockDark: 0xa0804a, top: 0xf4e2a8, topAmount: 0.8, glowCracks: 0, decor: 'sand' }),
      B({ name: 'Arrecife de Coral', surface: 0x28d0dc, deep: 0x0b5f94, rock: 0x9a6f96, rockLight: 0xe0aedc, rockDark: 0x5e3f62, top: 0xff8ab8, topAmount: 0.45, glowCracks: 0, decor: 'reef' }),
    ],
    enemies: [
      { kind: 'barracuda', from: 3, per100m: 1.2 },
      { kind: 'lionfish', from: 4, per100m: 1 },
      { kind: 'shark', from: 6, per100m: 0.8 },
      { kind: 'eel', from: 8, per100m: 1 },
      { kind: 'stonefish', from: 5, per100m: 0.8 },
      { kind: 'piranha', from: 7, per100m: 0.35 },
    ],
    weapons: [{ kind: 'speargun', from: 4 }, { kind: 'bubble', from: 7 }],
    boss: 'tiger', jellyColors: [0xe27bff, 0xff9ad5, 0x9ad0ff], hazards: {}, dark: [0, 0], depthMult: 1,
  },
  {
    name: 'Océano Esmeralda', desc: 'Bosques de kelp gigante y rocas templadas', icon: '🌿',
    biomes: [
      B({ name: 'Bosque de Kelp', surface: 0x2ab89a, deep: 0x0b4048, rock: 0x5a7a62, rockLight: 0x9ac4a0, rockDark: 0x2f4637, top: 0x6abf4a, topAmount: 0.6, glowCracks: 0, decor: 'kelp' }),
      B({ name: 'Rocas Templadas', surface: 0x2898a8, deep: 0x082e3e, rock: 0x5c6670, rockLight: 0x9aa8b6, rockDark: 0x343c44, top: 0x5aa860, topAmount: 0.4, glowCracks: 0, decor: 'kelp' }),
    ],
    enemies: [
      { kind: 'eel', from: 0, per100m: 1 },
      { kind: 'crab', from: 0, per100m: 1 },
      { kind: 'ray', from: 2, per100m: 0.7 },
      { kind: 'hammer', from: 4, per100m: 0.7 },
      { kind: 'swordfish', from: 7, per100m: 0.5 },
      { kind: 'camoOcto', from: 3, per100m: 0.5 },
      { kind: 'stonefish', from: 1, per100m: 0.6 },
    ],
    weapons: [{ kind: 'speargun', from: 0 }, { kind: 'triple', from: 3 }, { kind: 'crossbow', from: 7 }],
    boss: 'octoBoss', jellyColors: [0xffc27a, 0xff9ad5, 0x9affd0], hazards: {}, dark: [0, 0.25], depthMult: 1.3,
  },
  {
    name: 'Mar de Cristal', desc: 'Arrecifes de esponjas de cristal del Pacífico frío', icon: '💠',
    biomes: [
      B({ name: 'Jardín de Esponjas', surface: 0x3a8fb0, deep: 0x0a2a44, rock: 0x6a7a8a, rockLight: 0xb8c8d8, rockDark: 0x2f3a48, top: 0xd8e8f0, topAmount: 0.4, glowCracks: 0, decor: 'sponge' }),
      B({ name: 'Arrecife Profundo', surface: 0x2a6f98, deep: 0x061a30, rock: 0x55606e, rockLight: 0x9aa8b8, rockDark: 0x262e3a, top: 0xc8dcea, topAmount: 0.3, glowCracks: 0, decor: 'sponge' }),
    ],
    enemies: [
      { kind: 'kingCrab', from: 0, per100m: 0.9 },
      { kind: 'chimera', from: 0, per100m: 1 },
      { kind: 'wolfEel', from: 2, per100m: 0.8 },
      { kind: 'camoOcto', from: 4, per100m: 0.4 },
      { kind: 'sixgill', from: 5, per100m: 0.45 },
    ],
    weapons: [{ kind: 'speargun', from: 0 }, { kind: 'ice', from: 3 }, { kind: 'crossbow', from: 6 }, { kind: 'triple', from: 8 }],
    boss: 'boxCrab', jellyColors: [0xe8f4ff, 0xbfe8ff, 0xd8c8ff], hazards: {}, dark: [0.25, 0.55], depthMult: 1.6,
  },
  {
    name: 'Mar de Hielo', desc: 'Aguas árticas bajo la banquisa', icon: '🧊',
    biomes: [
      B({ name: 'Bajo la Banquisa', surface: 0x8fd0ea, deep: 0x0c3a5a, rock: 0x8ab4cc, rockLight: 0xeaf8ff, rockDark: 0x40627c, top: 0xffffff, topAmount: 0.85, glowCracks: 0, decor: 'ice' }),
      B({ name: 'Grietas de Hielo', surface: 0x5aa8cc, deep: 0x06223a, rock: 0x6c96b2, rockLight: 0xcfeeff, rockDark: 0x2e4a62, top: 0xf0faff, topAmount: 0.6, glowCracks: 0, decor: 'ice' }),
    ],
    enemies: [
      { kind: 'beardedSeal', from: 0, per100m: 0.9 },
      { kind: 'greenland', from: 0, per100m: 0.5 },
      { kind: 'wolfEel', from: 2, per100m: 0.7 },
      { kind: 'orca', from: 5, per100m: 0.3 },
    ],
    weapons: [{ kind: 'speargun', from: 0 }, { kind: 'ice', from: 0 }, { kind: 'crossbow', from: 4 }, { kind: 'triple', from: 7 }],
    boss: 'polarBear', jellyColors: [0xf0a050, 0xffd0a0, 0xe8f4ff], hazards: { icicles: true }, dark: [0.35, 0.65], depthMult: 1.9,
  },
];

// ------------------------------------------------------------------- niveles

export interface Range {
  min: number;
  max: number;
}

export type Twist = 'wall' | 'whirl' | 'elite' | 'maze';

/** Retos de cada nivel del océano (los de guardián y jefe no llevan: ahí el reto es el jefe). */
function twistsFor(local: number, ocean: number): Twist[] {
  const table: Twist[][] = [
    ocean > 0 ? ['elite'] : [], ocean > 0 ? ['whirl'] : [], ['whirl'], [],
    ['wall'], ['elite'], ['maze', 'wall'], [],
    ['wall', 'whirl'], ['elite', 'wall'], ['maze', 'elite', 'whirl'], [],
  ];
  return table[local] ?? [];
}

export interface LevelDef {
  index: number; // índice global 0..N-1
  ocean: number;
  local: number; // 0..11 dentro del océano
  name: string;
  biome: Biome;
  goalM: number;
  worldW: number;
  coinMult: number;
  reward: number;
  boss: EnemyKind | null;
  enemyHp: number; // multiplicador de vida de los enemigos
  enemyDmg: number; // multiplicador del daño que hacen
  cave: {
    openness: number;
    noiseScale: number;
    pathR: Range;
    wiggle: number;
    shaftM: number;
    branches: number;
    cracks: number;
    chambers: number;
  };
  currents: { per100m: number; upMs: Range; lateralMs: Range; lateralChance: number; downChance: number };
  jellyPer100m: number;
  jellyColors: number[];
  enemies: { kind: EnemyKind; per100m: number; fromM: number }[];
  weapons: WeaponKind[];
  weaponsPer100m: number;
  airPer100m: number;
  goldChance: number;
  darkness: number;
  fish: FishDef[];
  hazards: Hazards; // por cada 100 m
  /** Retos del nivel: muralla de corriente, remolinos, guardia de élite, laberinto. */
  twists: Twist[];
  /** Velocidad de traje (m/s) que se espera en este nivel: la muralla de corriente la pone a prueba. */
  expectSpeed: number;
  bands?: Band[]; // solo en el modo infinito
}

/** Niveles "virtuales" que avanza cada océano: 9,5 → el nivel 1 equivale al ~10 del anterior. */
export const OCEAN_STEP = 9.5;
const V_MAX = (OCEANS_COUNT - 1) * OCEAN_STEP + LEVELS_PER_OCEAN - 1;

/** La linterna se desbloquea al llegar al primer océano oscuro (Mar de Cristal). */
export const LIGHT_UNLOCK_LEVEL = 2 * LEVELS_PER_OCEAN;

const SUFFIX = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

function buildLevels(): LevelDef[] {
  const out: LevelDef[] = [];
  OCEANS.forEach((oc, o) => {
    for (let i = 0; i < LEVELS_PER_OCEAN; i++) {
      const g = o * LEVELS_PER_OCEAN + i;
      const t = i / (LEVELS_PER_OCEAN - 1);
      // Dificultad continua: cada océano empieza a la altura del nivel ~10 del anterior,
      // con un pequeño respiro tras el jefe, nunca volviendo al principio.
      const v = o * OCEAN_STEP + i;
      const d = v / V_MAX; // 0..1
      const biome = oc.biomes[Math.min(oc.biomes.length - 1, Math.floor(t * oc.biomes.length))];
      const goalM = Math.round((70 + v * 22) / 10) * 10;
      const boss = i === LEVELS_PER_OCEAN - 1 ? oc.boss : null;
      const twists = twistsFor(i, o);
      const maze = twists.includes('maze');
      const icy = biome.decor === 'ice';
      out.push({
        index: g,
        ocean: o,
        local: i,
        name: g === 11 ? `${biome.name}: Colmillo` : g === 23 ? `${biome.name}: Fronda` : g === 35 ? `${biome.name}: Acorazado` : g === 47 ? `${biome.name}: Nanuk` : boss ? `${biome.name}: ${ENEMIES[boss].name}` : `${biome.name} ${SUFFIX[i]}`,
        biome,
        goalM,
        worldW: Math.round(900 + d * 800),
        // Multiplicador de monedas por dificultad (punto medio entre las dos versiones anteriores): ~×6 al final
        coinMult: +(1 + v * 0.11 + v * v * 0.00185).toFixed(2),
        reward: Math.round(100 * Math.pow(1.13, v)),
        enemyHp: +(1 + o * 0.3).toFixed(2),
        enemyDmg: +(1 + o * 0.1).toFixed(2),
        boss,
        cave: {
          openness: (o === 0 && i < 3 ? 0.5 - i * 0.08 : 0.24 - d * 0.2) - (maze ? 0.05 : 0),
          noiseScale: icy ? 260 : biome.decor === 'abyss' ? 230 : 300,
          pathR: { min: 95 - d * 25, max: 150 - d * 40 },
          wiggle: 140 + d * 420,
          shaftM: Math.round(Math.min(goalM * 0.35, 25 + v * 2.5)),
          branches: 1 + Math.round(d * 7) + (maze ? 3 : 0),
          cracks: v < 2 ? 0 : 1 + Math.round(d * 5) + (maze ? 3 : 0),
          chambers: 1 + Math.round(t * 2) + (boss ? 1 : 0),
        },
        currents: {
          per100m: o === 0 && i < 1 ? 1 : 1.3,
          upMs: { min: 1.5 + d * 10, max: 3 + d * 13 },
          lateralMs: { min: 6 + d * 10, max: 10 + d * 16 },
          lateralChance: v < 3 ? 0.15 : 0.35,
          downChance: 0.18,
        },
        jellyPer100m: v < 2 ? 0 : Math.min(4, 0.8 + d * 3),
        jellyColors: oc.jellyColors,
        enemies: oc.enemies.filter((e) => i >= e.from).map((e) => ({ kind: e.kind, per100m: e.per100m * (0.75 + d * 0.9), fromM: 35 })),
        weapons: oc.weapons.filter((w) => i >= w.from).map((w) => w.kind),
        weaponsPer100m: boss ? 2.5 : 1.1,
        airPer100m: v < 3 ? 0 : 0.8 + d * 1.8,
        goldChance: g === 0 ? 0 : 0.04,
        darkness: oc.dark[0] + (oc.dark[1] - oc.dark[0]) * t,
        fish: FISH_POOLS[o],
        twists,
        // Traje esperado: unos 1,1 niveles de traje por cada paso de dificultad
        expectSpeed: +(4 + 0.22 * v).toFixed(1),
        hazards: {
          vents: oc.hazards.vents ? 1 + t * 2 : 0,
          icicles: oc.hazards.icicles ? 2 + t * 3 : 0,
          whirlpools: v >= 7 ? 0.25 + d * 0.5 : 0,
          mines: v >= 12 ? 0.4 + d * 0.8 : 0,
          boulders: v >= 9 ? 0.8 + d * 1.2 : 0,
        },
      });
    }
  });
  return out;
}

export const LEVELS: LevelDef[] = buildLevels();

// -------------------------------------------------------------- modo infinito

/** Franja de profundidad del modo infinito: cada una toma el bioma, peces y enemigos de un océano. */
export interface Band {
  fromM: number;
  toM: number;
  ocean: number;
  biome: Biome;
  darkness: number;
  coinMult: number;
  enemyHp: number;
  enemyDmg: number;
  upMs: Range;
  enemies: { kind: EnemyKind; per100m: number }[];
  weapons: WeaponKind[];
  fish: FishDef[];
  jellyColors: number[];
  hazards: Hazards;
}

export const ENDLESS_BAND_M = 300;
export const ENDLESS_DEPTH_M = 4000;
/** En el modo infinito la linterna se desbloquea al llegar a la primera franja oscura. */
export const ENDLESS_DARK_M = 1200;

/** Franja k del modo infinito. Tras dos franjas por océano, el ciclo se repite, más difícil. */
export function makeEndlessBand(k: number): Band {
  const stage = k % (OCEANS.length * 2);
  const cycle = Math.floor(k / (OCEANS.length * 2));
  const o = Math.floor(stage / 2);
  const oc = OCEANS[o];
  const v = k * 4.9;
  const d = Math.min(1, v / 49);
  const baseDark = stage % 2 === 0 ? oc.dark[0] : oc.dark[1];
  return {
    fromM: k * ENDLESS_BAND_M,
    toM: (k + 1) * ENDLESS_BAND_M,
    ocean: o,
    biome: oc.biomes[stage % 2],
    // En cada vuelta todo es más oscuro (versión abisal del océano)
    darkness: Math.min(0.94, Math.max(baseDark, cycle * 0.45)),
    coinMult: +(1 + v * 0.25 + v * v * 0.008).toFixed(2),
    enemyHp: +((1 + o * 0.3) * (1 + cycle * 0.8)).toFixed(2),
    enemyDmg: +((1 + o * 0.18) * (1 + cycle * 0.35)).toFixed(2),
    upMs: { min: 1.5 + d * 10, max: 3 + d * 13 },
    enemies: k === 0 ? [] : oc.enemies.map((e) => ({ kind: e.kind, per100m: e.per100m * (0.7 + d * 0.9) * (1 + cycle * 0.25) })),
    weapons: oc.weapons.map((w) => w.kind),
    fish: FISH_POOLS[o],
    jellyColors: oc.jellyColors,
    hazards: { vents: oc.hazards.vents ? 2 : 0, icicles: oc.hazards.icicles ? 3 : 0, whirlpools: k >= 3 ? 0.5 + cycle * 0.2 : 0, mines: k >= 4 ? 0.8 + cycle * 0.3 : 0, boulders: k >= 2 ? 1.2 : 0 },
  };
}

function buildEndless(): LevelDef {
  const bands: Band[] = [];
  for (let k = 0; k < 10; k++) bands.push(makeEndlessBand(k));
  const first = bands[0];
  return {
    index: 900, // semilla propia
    ocean: 0,
    local: 0,
    name: 'Modo infinito',
    biome: first.biome,
    goalM: ENDLESS_DEPTH_M,
    worldW: 1300,
    coinMult: 1,
    reward: 0,
    boss: null,
    enemyHp: 1,
    enemyDmg: 1,
    cave: { openness: 0.16, noiseScale: 280, pathR: { min: 80, max: 135 }, wiggle: 380, shaftM: 40, branches: 30, cracks: 18, chambers: 14 },
    currents: { per100m: 1.3, upMs: first.upMs, lateralMs: { min: 8, max: 20 }, lateralChance: 0.3, downChance: 0.2 },
    jellyPer100m: 2,
    jellyColors: first.jellyColors,
    enemies: [],
    weapons: [],
    weaponsPer100m: 1.3,
    airPer100m: 1.6,
    goldChance: 0.04,
    darkness: 0,
    fish: first.fish,
    hazards: { vents: 0, icicles: 0, whirlpools: 0, mines: 0, boulders: 0 },
    twists: [],
    expectSpeed: 4,
    bands,
  };
}

export const ENDLESS_LEVEL: LevelDef = buildEndless();

export function bandAt(level: LevelDef, y: number): Band | null {
  if (!level.bands) return null;
  const k = Math.max(0, Math.floor(y / (ENDLESS_BAND_M * PX_PER_M)));
  // Las franjas se crean según se necesitan: el modo infinito no tiene final
  while (level.bands.length <= k) level.bands.push(makeEndlessBand(level.bands.length));
  return level.bands[k];
}

/** Jefes que aparecen como minijefes cada 1000 m del modo infinito. */
/** Guardianes de mitad de océano: cierran la meta de ese nivel hasta que los derrotas (índice global → enemigo). */
/** Alcance del brazo de Tintaoscura al golpear: len · (0.45 + INK_REACH · extend). Lo usan el juego y el modelo. */
export const INK_REACH = 2.55;

export const GUARDIANS: Record<number, EnemyKind> = { 3: 'blueRing', 7: 'mantis', 15: 'otter', 19: 'inkOcto', 27: 'rockfish', 31: 'spotPrawn', 39: 'narwhalBoss', 43: 'lionsMane' };

/** Niveles cuyo jefe final se pelea en una arena propia tras una puerta (índice global → jefe). */
export const ARENA_BOSS: Record<number, 'colmillo' | 'dragon' | 'boxcrab' | 'polarbear'> = { 11: 'colmillo', 23: 'dragon', 35: 'boxcrab', 47: 'polarbear' };

/** Nombre épico de cada jefe para su presentación. */
export const BOSS_TITLES: Partial<Record<EnemyKind, [string, string]>> = {
  tiger: ['COLMILLO', 'el tigre de los arrecifes'],
  octoBoss: ['OCHOBRAZOS', 'el señor del bosque de kelp'],
  orcaBoss: ['TÉMPANO', 'la reina de los hielos'],
  serpentBoss: ['MAGMORA', 'la serpiente de fuego'],
  kraken: ['ABISARIO', 'el kraken de las profundidades'],
  blueRing: ['AZULETE', 'el pulpo de los anillos'],
  mantis: ['PUÑOTRUENO', 'el camarón mantis'],
  otter: ['GUIJARRO', 'la nutria lanzapiedras'],
  inkOcto: ['TINTAOSCURA', 'el pulpo del kelp'],
  rockfish: ['PEDRUSCO', 'el pez roca'],
  spotPrawn: ['CENTELLA', 'el camarón moteado'],
  boxCrab: ['ACORAZADO', 'el cangrejo de caja'],
  narwhalBoss: ['TALADRO', 'el narval'],
  lionsMane: ['MELENA', 'la medusa melena de león'],
  polarBear: ['NANUK', 'el oso polar'],
};

export const ENDLESS_BOSSES: EnemyKind[] = ['tiger', 'octoBoss', 'sixgill'];

// ---------------------------------------------------------------- armería

export interface ShopWeapon {
  kind: WeaponKind;
  price: number;
  unlockLevel: number; // modo niveles: índice de nivel desbloqueado necesario
  unlockDepth: number; // modo infinito: récord de profundidad necesario
  desc: string;
}

export const WEAPON_SHOP: ShopWeapon[] = [
  { kind: 'speargun', price: 300, unlockLevel: 0, unlockDepth: 0, desc: 'Fiable y precisa. Un arpón por disparo.' },
  { kind: 'bubble', price: 900, unlockLevel: 4, unlockDepth: 150, desc: 'Ráfagas rápidas que aturden y empujan.' },
  { kind: 'triple', price: 1800, unlockLevel: 8, unlockDepth: 300, desc: 'Tres arpones en abanico.' },
  { kind: 'crossbow', price: 4000, unlockLevel: 12, unlockDepth: 600, desc: 'Virotes que atraviesan a varios enemigos.' },
  { kind: 'ice', price: 8000, unlockLevel: 24, unlockDepth: 1200, desc: 'Congela a los enemigos un rato.' },
  { kind: 'trident', price: 16000, unlockLevel: 36, unlockDepth: 1800, desc: 'Rayo que salta de un enemigo a otro.' },
  { kind: 'torpedo', price: 30000, unlockLevel: 48, unlockDepth: 2400, desc: 'Teledirigido. Explota en área.' },
];

export type WeaponStat = 'dmg' | 'rate' | 'mag';

export const WEAPON_UPGRADES: { id: WeaponStat; name: string; icon: string; max: number }[] = [
  { id: 'dmg', name: 'Daño', icon: '💥', max: 10 },
  { id: 'rate', name: 'Cadencia', icon: '⚡', max: 10 },
  { id: 'mag', name: 'Cargador', icon: '📦', max: 10 },
];

export function weaponUpgradeCost(kind: WeaponKind, stat: WeaponStat, lvl: number): number {
  const base = WEAPON_SHOP.find((w) => w.kind === kind)?.price ?? 100;
  return Math.round(base * (stat === 'mag' ? 0.3 : 0.4) * Math.pow(1.35, lvl));
}

/** Estadísticas efectivas de un arma con sus mejoras. */
export function weaponStats(kind: WeaponKind, upg?: Partial<Record<WeaponStat, number>>): { damage: number; cooldown: number; mag: number } {
  const d = WEAPONS[kind];
  const u = { dmg: 0, rate: 0, mag: 0, ...(upg ?? {}) };
  return {
    damage: +(d.damage * (1 + 0.15 * u.dmg)).toFixed(2),
    cooldown: +(d.cooldown * Math.pow(0.94, u.rate)).toFixed(3),
    mag: kind === 'knife' ? Infinity : Math.round(d.ammo * 1.5 * (1 + 0.2 * u.mag)),
  };
}

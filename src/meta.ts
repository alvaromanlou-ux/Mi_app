import { ENEMIES, EnemyKind, FISH_POOLS, GOLD_FISH, GUARDIANS, LEVELS, LEVELS_PER_OCEAN, LevelDef, OCEANS } from './config';

/**
 * Progreso compartido entre modos: estrellas, colecciones, bestiario, aspectos y logros.
 * Las piezas de colección NO son moneda: solo completan colecciones y desbloquean aspectos.
 */
export interface Meta {
  stars: number[]; // por nivel, máscara: 1 meta, 2 peces, 4 pieza escondida
  items: string[]; // piezas de colección conseguidas ('pearl-3')
  seen: string[]; // criaturas descubiertas ('e:shark', 'f:Sardina')
  kills: Record<string, number>;
  bosses: string[]; // jefes derrotados (tipo)
  fishTotal: number;
  killTotal: number;
  minesShot: number;
  noHit: boolean;
  bestEndless: number;
  achDone: string[]; // logros conseguidos
  achClaimed: string[]; // recompensas cobradas
  cosmetics: { suit: string; helmet: string; fins: string };
}

export function freshMeta(): Meta {
  return {
    stars: [], items: [], seen: [], kills: {}, bosses: [], fishTotal: 0, killTotal: 0, minesShot: 0, noHit: false, bestEndless: 0,
    achDone: [], achClaimed: [], cosmetics: { suit: 'suit-auto', helmet: 'helm-yellow', fins: 'fin-yellow' },
  };
}

// ---------------------------------------------------------------- estrellas

/** Peces necesarios para la segunda estrella. */
export function fishGoal(lv: LevelDef): number {
  return Math.round(6 + lv.goalM / 18);
}

export function starCount(mask: number | undefined): number {
  const m = mask ?? 0;
  return (m & 1 ? 1 : 0) + (m & 2 ? 1 : 0) + (m & 4 ? 1 : 0);
}

export function starText(mask: number | undefined): string {
  const n = starCount(mask);
  return '★'.repeat(n) + '☆'.repeat(3 - n);
}

// -------------------------------------------------------------- colecciones

export type CollectionId = 'pearl' | 'fossil' | 'wreck';

export interface CollectionDef {
  id: CollectionId;
  name: string;
  icon: string;
  items: string[];
  color: number;
}

const FULL_COLLECTIONS: CollectionDef[] = [
  {
    id: 'pearl', name: 'Perlas del océano', icon: '🦪', color: 0xf4eefa,
    items: ['Perla blanca', 'Perla rosada', 'Perla dorada', 'Perla azul', 'Perla negra', 'Perla lavanda', 'Perla verde mar', 'Perla de nácar', 'Perla gemela', 'Perla barroca',
      'Perla de coral', 'Perla de hielo', 'Perla de lava', 'Perla lunar', 'Perla solar', 'Perla abisal', 'Perla de tormenta', 'Perla arcoíris', 'Perla gigante', 'Perla eterna'],
  },
  {
    id: 'fossil', name: 'Fósiles marinos', icon: '🐚', color: 0xd8b878,
    items: ['Amonites', 'Trilobites', 'Diente de megalodón', 'Erizo fósil', 'Belemnites', 'Coral petrificado', 'Concha espiral', 'Estrella de mar fósil', 'Lirio de mar', 'Vértebra de ictiosaurio',
      'Cráneo de pez acorazado', 'Huella de cangrejo', 'Escama de celacanto', 'Aleta de plesiosaurio', 'Nautilus antiguo', 'Esponja fósil', 'Pinza de euriptérido', 'Diente de mosasaurio', 'Huevo de tiburón', 'Ámbar marino'],
  },
  {
    id: 'wreck', name: 'Restos del naufragio', icon: '⚓', color: 0xc08a50,
    items: ['Ancla oxidada', 'Brújula de latón', 'Catalejo', 'Campana del barco', 'Timón roto', 'Farol de cubierta', 'Moneda antigua', 'Mapa en botella', 'Sextante', 'Llave del camarote',
      'Mascarón de proa', 'Reloj de bolsillo', 'Cañón en miniatura', 'Cofre pequeño', 'Diario del capitán', 'Bandera desgarrada', 'Casco de buzo antiguo', 'Hélice de bronce', 'Escudo del barco', 'Corona perdida'],
  },
];

/** Una pieza por cada nivel: con 3 océanos, 12 de cada colección. */
const ITEMS_PER_COLLECTION = Math.ceil(LEVELS.length / 3);
export const COLLECTIONS: CollectionDef[] = FULL_COLLECTIONS.map((c) => ({ ...c, items: c.items.slice(0, ITEMS_PER_COLLECTION) }));

/** Pieza escondida de un nivel (la tercera estrella). */
export function levelRelic(levelIdx: number): string {
  const c = COLLECTIONS[levelIdx % 3];
  return `${c.id}-${Math.floor(levelIdx / 3) % c.items.length}`;
}

/** Pieza que aparece cada 400 m en el modo infinito. */
export function endlessRelic(k: number): string {
  const c = COLLECTIONS[k % 3];
  return `${c.id}-${(c.items.length - 1 - Math.floor(k / 3)) % c.items.length}`;
}

export function relicInfo(id: string): { col: CollectionDef; name: string; idx: number } {
  const [cid, n] = id.split('-');
  const col = COLLECTIONS.find((c) => c.id === cid)!;
  const idx = Number(n);
  return { col, name: col.items[idx], idx };
}

export function collectionCount(m: Meta, id: CollectionId): number {
  return m.items.filter((x) => x.startsWith(id + '-')).length;
}

// ---------------------------------------------------------------- bestiario

export interface BeastEntry {
  key: string;
  name: string;
  kind: 'enemy' | 'fish';
  ocean: number;
  boss: boolean;
}

function buildBestiary(): BeastEntry[] {
  const out: BeastEntry[] = [];
  const seenFish = new Set<string>();
  FISH_POOLS.forEach((pool, o) => {
    for (const f of [...pool, ...(o === 0 ? [GOLD_FISH] : [])]) {
      if (seenFish.has(f.name)) continue;
      seenFish.add(f.name);
      out.push({ key: `f:${f.name}`, name: f.name, kind: 'fish', ocean: o, boss: false });
    }
  });
  const seenE = new Set<string>();
  OCEANS.forEach((oc, o) => {
    const kinds: EnemyKind[] = [...oc.enemies.map((e) => e.kind), ...(oc.boss ? [oc.boss] : [])];
    for (const k of kinds) {
      if (seenE.has(k)) continue;
      seenE.add(k);
      out.push({ key: `e:${k}`, name: ENEMIES[k].name, kind: 'enemy', ocean: o, boss: !!ENEMIES[k].boss });
    }
  });
  // Guardianes de cada océano
  for (const [idx, k] of Object.entries(GUARDIANS)) {
    const o = Math.floor(Number(idx) / LEVELS_PER_OCEAN);
    if (o < OCEANS.length && !seenE.has(k)) {
      seenE.add(k);
      out.push({ key: `e:${k}`, name: ENEMIES[k].name, kind: 'enemy', ocean: o, boss: true });
    }
  }
  return out;
}

export const BESTIARY: BeastEntry[] = buildBestiary();

// ----------------------------------------------------------------- aspectos

export type CosmeticSlot = 'suit' | 'helmet' | 'fins';

export interface CosmeticDef {
  id: string;
  slot: CosmeticSlot;
  name: string;
  color: number; // -1 = automático (color del nivel del traje)
  how: string; // cómo se consigue
  unlocked: (m: Meta) => boolean;
}

const always = () => true;
const col = (id: CollectionId, n: number) => (m: Meta) => collectionCount(m, id) >= Math.min(n, ITEMS_PER_COLLECTION);
const ach = (id: string) => (m: Meta) => m.achDone.includes(id);

export const COSMETICS: CosmeticDef[] = [
  { id: 'suit-auto', slot: 'suit', name: 'Traje de serie', color: -1, how: 'Cambia de color al mejorar el traje', unlocked: always },
  { id: 'suit-pearl', slot: 'suit', name: 'Traje nacarado', color: 0xe8e0f0, how: 'Completa las Perlas del océano', unlocked: col('pearl', 99) },
  { id: 'suit-coral', slot: 'suit', name: 'Traje coral', color: 0xff7a8a, how: 'Consigue 6 perlas', unlocked: col('pearl', 6) },
  { id: 'suit-legend', slot: 'suit', name: 'Traje de leyenda', color: 0x6a2a9a, how: 'Logro: Leyenda del océano', unlocked: ach('boss5') },
  { id: 'suit-gold', slot: 'suit', name: 'Traje dorado', color: 0xe0b030, how: 'Logro: Todas las estrellas', unlocked: ach('allstars') },
  { id: 'suit-abyss', slot: 'suit', name: 'Traje abisal', color: 0x1a2a4a, how: 'Logro: Abismal', unlocked: ach('deep1000') },
  { id: 'helm-yellow', slot: 'helmet', name: 'Casco clásico', color: 0xffd23f, how: 'De serie', unlocked: always },
  { id: 'helm-fossil', slot: 'helmet', name: 'Casco de ámbar', color: 0xd08a2a, how: 'Completa los Fósiles marinos', unlocked: col('fossil', 99) },
  { id: 'helm-stone', slot: 'helmet', name: 'Casco de piedra', color: 0x9a8a70, how: 'Consigue 6 fósiles', unlocked: col('fossil', 6) },
  { id: 'helm-shark', slot: 'helmet', name: 'Casco de cazador', color: 0x5a6a7a, how: 'Logro: Terror de los mares', unlocked: ach('kill500') },
  { id: 'helm-star', slot: 'helmet', name: 'Casco estrellado', color: 0x3a5ad0, how: 'Logro: Perfeccionista', unlocked: ach('stars12') },
  { id: 'helm-explorer', slot: 'helmet', name: 'Casco de naturalista', color: 0x3aa860, how: 'Logro: Naturalista', unlocked: ach('beasts20') },
  { id: 'fin-yellow', slot: 'fins', name: 'Aletas clásicas', color: 0xffc531, how: 'De serie', unlocked: always },
  { id: 'fin-pirate', slot: 'fins', name: 'Aletas pirata', color: 0x2a2a2a, how: 'Completa los Restos del naufragio', unlocked: col('wreck', 99) },
  { id: 'fin-bronze', slot: 'fins', name: 'Aletas de bronce', color: 0xb07a3a, how: 'Consigue 6 restos del naufragio', unlocked: col('wreck', 6) },
  { id: 'fin-gold', slot: 'fins', name: 'Aletas doradas', color: 0xffd700, how: 'Logro: Lonja propia', unlocked: ach('fish1000') },
  { id: 'fin-abyss', slot: 'fins', name: 'Aletas luminosas', color: 0x40f0ff, how: 'Logro: Más allá del ciclo', unlocked: ach('deep3000') },
  { id: 'fin-red', slot: 'fins', name: 'Aletas de artificiero', color: 0xd03030, how: 'Logro: Artificiero', unlocked: ach('mines10') },
];

export function cosmeticColor(m: Meta, slot: CosmeticSlot): number {
  const c = COSMETICS.find((x) => x.id === m.cosmetics[slot]);
  return c && c.unlocked(m) ? c.color : (COSMETICS.find((x) => x.slot === slot)!.color);
}

// ------------------------------------------------------------------- logros

export interface AchievementDef {
  id: string;
  name: string;
  desc: string;
  icon: string;
  coins: number;
  reward?: string; // aspecto que desbloquea
  progress: (m: Meta, ctx: AchCtx) => [number, number];
}

export interface AchCtx {
  levelsUnlocked: number;
  hasDrone: boolean;
}

const oceanStars = (m: Meta) => {
  let best = 0;
  for (let o = 0; o < OCEANS.length; o++) {
    let n = 0;
    for (let i = 0; i < LEVELS_PER_OCEAN; i++) if (starCount(m.stars[o * LEVELS_PER_OCEAN + i]) === 3) n++;
    best = Math.max(best, n);
  }
  return best;
};
const totalStars = (m: Meta) => LEVELS.reduce((a, l) => a + starCount(m.stars[l.index]), 0);

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first', name: 'Primer chapuzón', desc: 'Completa el nivel 1', icon: '🌊', coins: 50, progress: (m) => [m.stars[0] ? 1 : 0, 1] },
  { id: 'fish100', name: 'Buen pescador', desc: 'Pesca 100 peces', icon: '🐟', coins: 150, progress: (m) => [m.fishTotal, 100] },
  { id: 'fish1000', name: 'Lonja propia', desc: 'Pesca 1000 peces', icon: '🎣', coins: 800, reward: 'fin-gold', progress: (m) => [m.fishTotal, 1000] },
  { id: 'kill50', name: 'Cazador', desc: 'Derrota a 50 enemigos', icon: '🔱', coins: 300, progress: (m) => [m.killTotal, 50] },
  { id: 'kill500', name: 'Terror de los mares', desc: 'Derrota a 500 enemigos', icon: '💀', coins: 1500, reward: 'helm-shark', progress: (m) => [m.killTotal, 500] },
  { id: 'boss1', name: 'Matagigantes', desc: 'Derrota a un jefe', icon: '👑', coins: 500, progress: (m) => [Math.min(1, m.bosses.length), 1] },
  { id: 'boss5', name: 'Leyenda del océano', desc: 'Derrota a 5 jefes distintos', icon: '🏆', coins: 2000, reward: 'suit-legend', progress: (m) => [m.bosses.length, 5] },
  { id: 'stars12', name: 'Perfeccionista', desc: '3 estrellas en los 12 niveles de un océano', icon: '⭐', coins: 1000, reward: 'helm-star', progress: (m) => [oceanStars(m), 12] },
  { id: 'allstars', name: 'Todas las estrellas', desc: `Consigue las ${LEVELS.length * 3} estrellas`, icon: '🌟', coins: 5000, reward: 'suit-gold', progress: (m) => [totalStars(m), LEVELS.length * 3] },
  { id: 'deep1000', name: 'Abismal', desc: 'Llega a 1000 m en el modo infinito', icon: '🕳️', coins: 1000, reward: 'suit-abyss', progress: (m) => [Math.min(m.bestEndless, 1000), 1000] },
  { id: 'deep3000', name: 'Más allá del ciclo', desc: 'Llega a 3000 m en el modo infinito', icon: '♾️', coins: 3000, reward: 'fin-abyss', progress: (m) => [Math.min(m.bestEndless, 3000), 3000] },
  { id: 'relic10', name: 'Coleccionista', desc: 'Consigue 10 piezas de colección', icon: '🧭', coins: 400, progress: (m) => [m.items.length, 10] },
  { id: 'relic60', name: 'Museo submarino', desc: 'Completa las tres colecciones', icon: '🏛️', coins: 4000, progress: (m) => [m.items.length, ITEMS_PER_COLLECTION * 3] },
  { id: 'beasts20', name: 'Naturalista', desc: 'Descubre 20 criaturas del bestiario', icon: '📖', coins: 600, reward: 'helm-explorer', progress: (m) => [m.seen.length, 20] },
  { id: 'nohit', name: 'Sin un rasguño', desc: 'Completa un nivel (del 3 en adelante) sin recibir daño', icon: '🛡️', coins: 400, progress: (m) => [m.noHit ? 1 : 0, 1] },
  { id: 'mines10', name: 'Artificiero', desc: 'Detona 10 minas a distancia', icon: '💣', coins: 500, reward: 'fin-red', progress: (m) => [m.minesShot, 10] },
  { id: 'drone', name: 'Buena compañía', desc: 'Consigue el dron compañero', icon: '🛸', coins: 200, progress: (_m, c) => [c.hasDrone ? 1 : 0, 1] },
];

/** Marca los logros recién conseguidos y devuelve cuáles son. */
export function checkAchievements(m: Meta, ctx: AchCtx): AchievementDef[] {
  const fresh: AchievementDef[] = [];
  for (const a of ACHIEVEMENTS) {
    if (m.achDone.includes(a.id)) continue;
    const [v, max] = a.progress(m, ctx);
    if (v >= max) {
      m.achDone.push(a.id);
      fresh.push(a);
    }
  }
  return fresh;
}

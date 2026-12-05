import { AbilityDef, ENDLESS_DARK_M, LEVELS, LIGHT_UNLOCK_LEVEL, Quality, UpgradeId, WeaponKind, WeaponStat } from './config';

import { AchCtx, Meta, freshMeta } from './meta';
import type { Equip } from './models3d';

export interface Settings {
  music: number; // 0..1
  sfx: number; // 0..1
  vibration: boolean;
  sensitivity: number; // 0.6..1.6
  joystick: 'floating' | 'fixed';
  tutorialDone: boolean;
  aimTip?: boolean;
  controls?: Partial<import('./controls').Controls>;
  creatorTp?: boolean; // creador: botón de teletransporte al fondo en la pausa
}

const DEFAULT_SETTINGS: Settings = { music: 0.8, sfx: 0.9, vibration: true, sensitivity: 1, joystick: 'floating', tutorialDone: false };

export type GameMode = 'levels' | 'endless';

/** Progreso de un modo de juego. Cada modo tiene sus propias monedas y mejoras. */
export interface SaveData {
  coins: number;
  upgrades: Record<UpgradeId, number>;
  unlocked: number; // índice del último nivel desbloqueado (modo niveles)
  level: number; // nivel seleccionado (modo niveles)
  best: number[]; // récord de profundidad por nivel; en el modo infinito, best[0]
  weapons: { owned: WeaponKind[]; equipped: WeaponKind; upg: Partial<Record<WeaponKind, Partial<Record<WeaponStat, number>>>> };
  muted: boolean; // compartido entre modos
}

interface Root {
  mode: GameMode;
  muted: boolean;
  quality?: Quality;
  meta?: Meta;
  settings?: Settings;
  levels: Omit<SaveData, 'muted'>;
  endless: Omit<SaveData, 'muted'>;
}

const KEY = 'hasta-el-fondo-save-v4';
const OLD_KEY = 'hasta-el-fondo-save-v3';

function freshProfile(): Omit<SaveData, 'muted'> {
  return {
    coins: 0,
    upgrades: { suit: 0, oxygen: 0, launcher: 0, net: 0, light: 0, armor: 0, skills: 0, drone: 0, ammo: 0 },
    unlocked: 0,
    level: 0,
    best: [],
    weapons: { owned: ['knife'], equipped: 'knife', upg: {} },
  };
}

function normalize(p: Partial<Omit<SaveData, 'muted'>> | undefined): Omit<SaveData, 'muted'> {
  const f = freshProfile();
  if (!p) return f;
  const n = { ...f, ...p, upgrades: { ...f.upgrades, ...(p.upgrades ?? {}) }, best: p.best ?? [], weapons: { ...f.weapons, ...(p.weapons ?? {}) } };
  // Si se retiraron océanos, no apuntar a niveles que ya no existen
  n.unlocked = Math.min(n.unlocked, LEVELS.length - 1);
  n.level = Math.min(n.level, n.unlocked);
  return n;
}

let root: Root | null = null;
const views = new Map<GameMode, SaveData>();

function getRoot(): Root {
  if (root) return root;
  root = { mode: 'levels', muted: false, levels: freshProfile(), endless: freshProfile() };
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Root>;
      root = { mode: p.mode ?? 'levels', muted: !!p.muted, quality: p.quality, meta: { ...freshMeta(), ...(p.meta ?? {}) }, settings: { ...DEFAULT_SETTINGS, ...(p.settings ?? {}) }, levels: normalize(p.levels), endless: normalize(p.endless) };
    } else {
      // Conserva el progreso de la versión anterior en el modo niveles
      const old = localStorage.getItem(OLD_KEY);
      if (old) {
        const p = JSON.parse(old) as Partial<SaveData>;
        root.levels = normalize(p);
        root.muted = !!p.muted;
      }
    }
  } catch {
    // Sin almacenamiento disponible: se juega sin guardar.
  }
  return root;
}

/** Vista del modo indicado (por defecto, el activo). `muted` se comparte entre modos. */
export function getSave(mode?: GameMode): SaveData {
  const r = getRoot();
  const m = mode ?? r.mode;
  let v = views.get(m);
  if (!v) {
    v = r[m] as SaveData;
    Object.defineProperty(v, 'muted', {
      get: () => getRoot().muted,
      set: (x: boolean) => {
        getRoot().muted = x;
      },
      enumerable: false,
      configurable: true,
    });
    views.set(m, v);
  }
  return v;
}

export function getQuality(): Quality {
  return getRoot().quality ?? 'media';
}

/** Cambia la calidad y recarga (la resolución solo se puede fijar al arrancar). */
export function setQuality(q: Quality): void {
  getRoot().quality = q;
  persist();
  location.reload();
}

export function getMode(): GameMode {
  return getRoot().mode;
}

export function setMode(m: GameMode): void {
  getRoot().mode = m;
  persist();
}

/** Borra el progreso del modo activo. */
export function resetSave(): void {
  const r = getRoot();
  r[r.mode] = freshProfile();
  views.delete(r.mode);
  persist();
}

export function lightUnlocked(): boolean {
  const s = getSave();
  return getMode() === 'endless' ? (s.best[0] ?? 0) >= ENDLESS_DARK_M : s.unlocked >= LIGHT_UNLOCK_LEVEL;
}

export function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(getRoot()));
  } catch {
    // ignorar
  }
}

export function abilityUnlocked(a: AbilityDef): boolean {
  const s = getSave();
  return getMode() === 'endless' ? (s.best[0] ?? 0) >= a.unlockDepth : s.unlocked >= a.unlockLevel;
}

/** Progreso compartido: estrellas, colecciones, bestiario, aspectos y logros. */
export function getMeta(): Meta {
  const r = getRoot();
  if (!r.meta) r.meta = freshMeta();
  r.meta.cosmetics = { ...freshMeta().cosmetics, ...r.meta.cosmetics };
  return r.meta;
}

export function achCtx(): AchCtx {
  const r = getRoot();
  return { levelsUnlocked: r.levels.unlocked, hasDrone: (r.levels.upgrades.drone ?? 0) > 0 || (r.endless.upgrades.drone ?? 0) > 0 };
}

export function getSettings(): Settings {
  const r = getRoot();
  if (!r.settings) r.settings = { ...DEFAULT_SETTINGS };
  return r.settings;
}

/** Vibración del móvil (si el dispositivo la admite y está activada). */
export function vibrate(pattern: number | number[]): void {
  if (!getSettings().vibration) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // sin vibración
  }
}

/** Equipo visible según la etapa (cada 10 niveles) de cada mejora del modo activo. */
export function currentEquip(): Equip {
  const u = getSave().upgrades;
  const t = (l: number | undefined) => Math.floor((l ?? 0) / 10);
  return { suit: t(u.suit), oxygen: t(u.oxygen), light: lightUnlocked() && (u.light ?? 0) > 0 ? t(u.light) : -1, armor: t(u.armor), skills: t(u.skills) };
}

import { UpgradeId } from './config';

export interface SaveData {
  coins: number;
  upgrades: Record<UpgradeId, number>;
  unlocked: number; // índice del último nivel desbloqueado
  level: number; // nivel seleccionado
  best: number[]; // récord de profundidad (m) por nivel
  muted: boolean;
}

const KEY = 'hasta-el-fondo-save-v3';

function fresh(): SaveData {
  return {
    coins: 0,
    upgrades: { suit: 0, oxygen: 0, launcher: 0, net: 0, light: 0, armor: 0, ammo: 0 },
    unlocked: 0,
    level: 0,
    best: [],
    muted: false,
  };
}

let cache: SaveData | null = null;

export function getSave(): SaveData {
  if (cache) return cache;
  cache = fresh();
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SaveData>;
      cache = { ...cache, ...parsed, upgrades: { ...cache.upgrades, ...(parsed.upgrades ?? {}) } };
    }
  } catch {
    // Sin almacenamiento disponible: se juega sin guardar.
  }
  return cache;
}

export function resetSave(): void {
  cache = fresh();
  persist();
}

export function persist(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(getSave()));
  } catch {
    // ignorar
  }
}

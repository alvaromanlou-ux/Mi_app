// Campaña simulada: el bot juega los niveles en orden y solo compra mejoras cuando falla,
// según por qué ha fallado. Se activa con ?bot en la URL y se lanza desde la consola o Playwright.
/* eslint-disable @typescript-eslint/no-explicit-any */
import type Phaser from 'phaser';
import { LEVELS, UPGRADES, UpgradeId, WEAPON_SHOP, WeaponKind, upgradeCost, weaponUpgradeCost } from '../config';
import { getSave, getSettings, persist } from '../save';
import { BOT } from './bot';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Juega muchos pasos de lógica por fotograma y no pinta nada: la simulación va decenas de veces más rápida. */
export function turbo(game: Phaser.Game, k = 24): void {
  let T = 0;
  const g = game as any;
  const st = { steps: 0, ms: 0, frames: 0 };
  (window as any).__turboStats = st;
  const fn = function (this: any, _time: number) {
    const t0 = performance.now();
    for (let i = 0; i < k; i++) {
      T += 33.3;
      this.scene.update(T, 33.3);
    }
    st.steps += k;
    st.frames++;
    st.ms += performance.now() - t0;
  };
  // El bucle de Phaser guarda su propia referencia a step: se sustituye ahí
  g.loop.callback = fn.bind(g);
}

export interface Attempt {
  lv: number;
  att: number;
  ok: boolean;
  kind: string;
  earned: number;
  coins: number;
  ups: Record<string, number>;
  weapon: string;
  bought: string[];
  t: number;
  stuck: number;
  wall: number;
  upCur: number;
  whirl: number;
  hitLoss: number;
  dashes: number;
  progress: number;
  bossT: number;
  o2Left: number;
  arena: { win: boolean; hpFrac: number }[];
  skip?: boolean;
  hurtBy?: Record<string, number>;
}

function costOf(id: UpgradeId): number {
  const s = getSave();
  const def = UPGRADES.find((u) => u.id === id)!;
  const l = s.upgrades[id] ?? 0;
  return l >= def.maxLevel ? Infinity : upgradeCost(def, l);
}

function buyUp(id: UpgradeId, bought: string[]): boolean {
  const s = getSave();
  let n = 0;
  // Como una persona: si le sobra dinero, compra varios niveles de golpe (hasta 3)
  while (n < 3) {
    const c = costOf(id);
    if (s.coins < c || (n > 0 && s.coins < c * 2.5)) break;
    s.coins -= c;
    s.upgrades[id] = (s.upgrades[id] ?? 0) + 1;
    n++;
  }
  if (n) bought.push(`${id}→${s.upgrades[id]}`);
  return n > 0;
}

function suitSpeed(): number {
  return UPGRADES.find((u) => u.id === 'suit')!.value(getSave().upgrades.suit ?? 0);
}

/** Compra el mejor arma desbloqueada que se pueda pagar. */
function buyWeapon(bought: string[]): boolean {
  const s = getSave();
  const ws = s.weapons;
  const avail = WEAPON_SHOP.filter((w) => s.unlocked >= w.unlockLevel && !ws.owned.includes(w.kind) && s.coins >= w.price);
  const next = avail[avail.length - 1];
  if (!next) return false;
  s.coins -= next.price;
  ws.owned.push(next.kind);
  ws.equipped = next.kind;
  bought.push(`arma:${next.kind}`);
  return true;
}

/** Compra lo que haría falta según el motivo del fallo (una cosa por fallo, si llega el dinero). */
function purchase(kind: string, lv: number, bought: string[]): void {
  const s = getSave();
  const L = LEVELS[lv];
  const cheaper = (a: UpgradeId, b: UpgradeId) => (costOf(a) <= costOf(b) ? a : b);
  switch (kind) {
    case 'current':
      // Si el traje ya llega a lo que pide el nivel, lo que falta es aire para cruzar
      buyUp(suitSpeed() < L.expectSpeed + 0.4 ? 'suit' : 'oxygen', bought);
      break;
    case 'oxygen':
      buyUp(suitSpeed() < L.expectSpeed ? 'suit' : 'oxygen', bought);
      break;
    case 'damage': {
      // Sin arma a distancia, lo primero que haría cualquiera es comprar una
      if (s.weapons.equipped === 'knife' && buyWeapon(bought)) break;
      buyUp(cheaper('armor', 'oxygen'), bought);
      break;
    }
    case 'arena':
      buyUp(cheaper('oxygen', 'suit'), bought);
      break;
    case 'boss': {
      const ws = s.weapons;
      if (buyWeapon(bought)) break;
      if (ws.equipped !== 'knife') {
        const k = ws.equipped as WeaponKind;
        const lvl = ws.upg[k]?.dmg ?? 0;
        const c = weaponUpgradeCost(k, 'dmg', lvl);
        if (lvl < 10 && s.coins >= c) {
          s.coins -= c;
          ws.upg[k] = { ...(ws.upg[k] ?? {}), dmg: lvl + 1 };
          bought.push(`${k}.daño→${lvl + 1}`);
          break;
        }
      }
      buyUp(cheaper('armor', 'oxygen'), bought);
      break;
    }
  }
  persist();
}

function classify(r: any, last: any): string {
  if (r.reachedGoal) return 'ok';
  if (!last) return 'unknown';
  if (last.arena || r.bossInfo?.name && /Colmillo|Fronda|Acorazado/.test(r.bossInfo.name)) return 'arena';
  if (last.bossT > 6 && last.progress > 0.8) return 'boss';
  if (last.hitLoss > 0.35 * last.maxO2) return 'damage';
  if (last.wall > 8 || last.upCur + last.whirl > 0.3 * last.t || last.stuck > 0.3 * last.t) return 'current';
  return 'oxygen';
}

export async function runCampaign(game: Phaser.Game, opts: { from?: number; to?: number; maxAttempts?: number; onAttempt?: (a: Attempt) => void } = {}): Promise<Attempt[]> {
  BOT.on = true;
  getSettings().tutorialDone = true;
  getSettings().aimTip = true;
  const log: Attempt[] = [];
  (window as any).__campaignLog = log;
  const to = Math.min(LEVELS.length - 1, opts.to ?? LEVELS.length - 1);
  for (let lv = opts.from ?? 0; lv <= to; lv++) {
    let pendingKind = '';
    for (let att = 1; ; att++) {
      const bought: string[] = [];
      if (pendingKind) purchase(pendingKind, lv, bought);
      // El arpón es lo primero que compra cualquiera en cuanto puede
      if (getSave().weapons.equipped === 'knife' && getSave().coins >= (WEAPON_SHOP[0].price)) buyWeapon(bought);
      const s = getSave();
      s.level = lv;
      persist();
      const before = s.coins;
      BOT.last = null;
      BOT.arenaLog = [];
      BOT.arenaTries = 0;
      for (const sc of game.scene.getScenes(true)) game.scene.stop(sc.scene.key);
      game.scene.start('Dive', { level: lv });
      // Espera al resultado (con límite por si algo se queda colgado)
      let r: any = null;
      const t0 = performance.now();
      while (!r && performance.now() - t0 < 240000) {
        await sleep(40);
        if (game.scene.isActive('Result')) r = (game.scene.getScene('Result') as any).sys.settings.data;
      }
      const last = BOT.last;
      const kind = r ? classify(r, last) : 'timeout';
      const a: Attempt = {
        lv, att, ok: !!r?.reachedGoal, kind, earned: getSave().coins - before, coins: getSave().coins,
        ups: { ...getSave().upgrades }, weapon: getSave().weapons.equipped, bought,
        t: last?.t ?? 0, stuck: last?.stuck ?? 0, wall: last?.wall ?? 0, upCur: last?.upCur ?? 0, whirl: last?.whirl ?? 0,
        hitLoss: last?.hitLoss ?? 0, dashes: last?.dashes ?? 0, progress: last?.progress ?? 0, bossT: last?.bossT ?? 0, o2Left: last?.o2Left ?? 0,
        arena: BOT.arenaLog.map((x) => ({ win: x.win, hpFrac: +x.hpFrac.toFixed(2) })),
        skip: !!last?.skip,
        hurtBy: last?.hurtBy ?? {},
      };
      log.push(a);
      opts.onAttempt?.(a);
      if (a.ok) break;
      pendingKind = kind === 'timeout' || kind === 'unknown' ? 'oxygen' : kind;
      if (att >= (opts.maxAttempts ?? 30)) {
        // Bloqueado: se anota y se desbloquea el siguiente para seguir midiendo
        const sv = getSave();
        if (sv.unlocked === lv) sv.unlocked = Math.min(LEVELS.length - 1, lv + 1);
        persist();
        break;
      }
    }
  }
  for (const sc of game.scene.getScenes(true)) game.scene.stop(sc.scene.key);
  return log;
}

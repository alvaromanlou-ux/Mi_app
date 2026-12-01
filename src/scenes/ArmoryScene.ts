import Phaser from 'phaser';
import { audio } from '../audio';
import { GAME_W, LEVELS, OCEANS, WEAPONS, WEAPON_SHOP, WEAPON_UPGRADES, WeaponKind, weaponStats, weaponUpgradeCost } from '../config';
import { drawWeapon } from '../draw';
import { C, GRAD, L, glass, header, label, panel, pill, segmented, tappable } from '../kit';
import { menuOcean } from '../menuBg';
import { getMode, getSave, persist } from '../save';
import { setupCamera } from '../ui';

const CARD_GRADS = [GRAD.grey, GRAD.blue, GRAD.teal, GRAD.orange, GRAD.purple, [0x60a5fa, 0x1e40af], GRAD.gold, GRAD.sunset] as const;

/** Armería: comprar armas, elegir cuál llevar y mejorarlas. */
export class ArmoryScene extends Phaser.Scene {
  private idx = 0;
  private animFish: (dt: number) => void = () => undefined;

  update(_t: number, dms: number): void {
    this.animFish(dms / 1000);
  }

  constructor() {
    super('Armory');
  }

  create(data: { idx?: number }): void {
    setupCamera(this);
    this.animFish = menuOcean(this, Math.floor(getSave().level / 12), false);
    audio.setMusic('menu');
    const save = getSave();
    const ws = save.weapons;
    this.idx = data?.idx ?? Math.max(0, WEAPON_SHOP.findIndex((w) => w.kind === ws.equipped));
    const item = WEAPON_SHOP[this.idx];
    const def = WEAPONS[item.kind];
    const owned = ws.owned.includes(item.kind);
    const unlocked = getMode() === 'endless' ? (save.best[0] ?? 0) >= item.unlockDepth : save.unlocked >= item.unlockLevel;

    header(this, 'Armería', { back: () => this.scene.start('Shop'), coins: save.coins });
    segmented(this, GAME_W / 2, 100, GAME_W - 40, ['🔧  Equipo', '🔱  Armería'], 1, () => this.scene.start('Upgrades'), 40);

    // Tarjeta del arma
    const grad = unlocked ? CARD_GRADS[this.idx % CARD_GRADS.length] : GRAD.night;
    panel(this, 20, 134, GAME_W - 40, 300, grad, { radius: 30, circles: true, shadow: true });
    label(this, GAME_W / 2, 168, `${this.idx + 1} / ${WEAPON_SHOP.length}`, 13, 'rgba(255,255,255,0.8)', 900).setLetterSpacing(2);
    const prev = this.add.graphics();
    drawWeapon(prev, { x: 0, y: 0 }, 0, item.kind, 1, 0, 1);
    prev.setPosition(GAME_W / 2 - 64, 238).setScale(3.4);
    if (!unlocked) prev.setAlpha(0.25);
    label(this, GAME_W / 2, 312, `${def.icon} ${def.name}`, 28, '#ffffff', 900);
    label(this, GAME_W / 2, 346, item.desc, 15, 'rgba(255,255,255,0.9)', 700).setWordWrapWidth(GAME_W - 120);
    const st = weaponStats(item.kind, ws.upg[item.kind]);
    const chips = [`💥 ${st.damage}`, `⚡ ${(1 / st.cooldown).toFixed(1)}/s`, item.kind === 'knife' ? '∞' : `🎯 ×${st.mag}`];
    chips.forEach((c, i) => {
      const x = GAME_W / 2 + (i - 1) * 118;
      const g = this.add.graphics();
      g.fillStyle(0xffffff, 0.2);
      g.fillRoundedRect(x - 52, 380, 104, 34, 17);
      label(this, x, 397, c, 15, '#ffffff', 900);
    });
    const arrow = (x: number, d: number) => {
      const c = this.add.container(x, 238);
      const g = this.add.graphics();
      g.fillStyle(0xffffff);
      g.fillCircle(0, 0, 22);
      g.lineStyle(3.5, C.inkN);
      g.beginPath();
      g.moveTo(-d * 4, -8);
      g.lineTo(d * 5, 0);
      g.lineTo(-d * 4, 8);
      g.strokePath();
      c.add(g);
      tappable(this, c, 50, 50, () => this.scene.restart({ idx: (this.idx + d + WEAPON_SHOP.length) % WEAPON_SHOP.length }));
    };
    arrow(52, -1);
    arrow(GAME_W - 52, 1);

    // Comprar / equipar
    const y0 = 472;
    if (!unlocked) {
      const req = getMode() === 'endless' ? `Llega a ${item.unlockDepth} m en el modo infinito` : (item.unlockLevel >= LEVELS.length ? 'Próximamente, en otros océanos' : `Se desbloquea en el nivel ${item.unlockLevel + 1} (${OCEANS[LEVELS[item.unlockLevel].ocean].name})`);
      label(this, GAME_W / 2, y0, `🔒 ${req}`, 16, L.gold, 900).setShadow(0, 2, 'rgba(0,0,0,0.4)', 4);
    } else if (!owned) {
      pill(this, GAME_W / 2, y0, 300, 56, `Comprar  ·  🪙 ${item.price}`, () => {
        if (save.coins < item.price) {
          audio.denied();
          this.cameras.main.shake(120, 0.004);
          return;
        }
        save.coins -= item.price;
        ws.owned.push(item.kind);
        ws.equipped = item.kind;
        persist();
        audio.buy();
        this.scene.restart({ idx: this.idx });
      }, { fill: 0x22c55e, disabled: save.coins < item.price, size: 19 });
    } else if (ws.equipped === item.kind) {
      const g = this.add.graphics();
      g.fillStyle(0x16a34a, 0.85);
      g.fillRoundedRect(GAME_W / 2 - 110, y0 - 24, 220, 48, 24);
      label(this, GAME_W / 2, y0, '✔ Equipada', 19, '#ffffff', 900);
    } else {
      pill(this, GAME_W / 2, y0, 240, 56, 'Equipar', () => {
        ws.equipped = item.kind;
        persist();
        audio.buy();
        this.scene.restart({ idx: this.idx });
      }, { size: 19 });
    }

    // Mejoras del arma
    label(this, 26, 530, owned ? 'Mejoras de esta arma' : 'Compra el arma para mejorarla', 19, owned ? '#ffffff' : L.soft, 900).setOrigin(0, 0.5).setShadow(0, 2, 'rgba(0,0,0,0.4)', 4);
    WEAPON_UPGRADES.forEach((u, i) => {
      const y = 556 + i * 98;
      const lvl = ws.upg[item.kind]?.[u.id] ?? 0;
      glass(this, 20, y, GAME_W - 40, 86, 22, 0.5).setAlpha(owned ? 1 : 0.6);
      const g = this.add.graphics();
      g.fillStyle(0x6366f1, 0.4);
      g.fillCircle(56, y + 43, 24);
      label(this, 56, y + 44, u.icon, 24, '#ffffff', 800);
      label(this, 94, y + 28, u.name, 17, '#ffffff', 900).setOrigin(0, 0.5);
      label(this, 94, y + 50, `Nv ${lvl}/${u.max}`, 13, L.soft, 800).setOrigin(0, 0.5);
      const sw = (GAME_W - 280) / u.max;
      for (let k = 0; k < u.max; k++) {
        g.fillStyle(k < lvl ? 0x818cf8 : 0xffffff, k < lvl ? 1 : 0.18);
        g.fillRoundedRect(94 + k * sw, y + 64, sw - 3, 6, 3);
      }
      if (!owned) return;
      const cost = weaponUpgradeCost(item.kind, u.id, lvl);
      const maxed = lvl >= u.max;
      pill(this, GAME_W - 92, y + 43, 116, 44, maxed ? 'MAX' : `🪙 ${cost}`, () => {
        if (maxed || save.coins < cost) {
          audio.denied();
          return;
        }
        save.coins -= cost;
        ws.upg[item.kind] = { ...(ws.upg[item.kind] ?? {}), [u.id]: lvl + 1 };
        persist();
        audio.buy();
        this.scene.restart({ idx: this.idx });
      }, { fill: 0x22c55e, disabled: maxed || save.coins < cost, size: 16 });
    });

    pill(this, GAME_W / 2, 904, GAME_W - 40, 62, '¡A BUCEAR!  →', () => this.scene.start('Dive', { level: getMode() === 'endless' ? 0 : save.level }), { size: 21 });
  }
}

export type { WeaponKind };

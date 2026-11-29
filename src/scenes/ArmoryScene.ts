import Phaser from 'phaser';
import { audio } from '../audio';
import { GAME_H, GAME_W, LEVELS, OCEANS, WEAPONS, WEAPON_SHOP, WEAPON_UPGRADES, WeaponKind, weaponStats, weaponUpgradeCost } from '../config';
import { drawWeapon } from '../draw';
import { getMode, getSave, persist } from '../save';
import { Button, button, setupCamera, text } from '../ui';

/** Armería: comprar armas, elegir cuál llevar y mejorarlas. */
export class ArmoryScene extends Phaser.Scene {
  private idx = 0;

  constructor() {
    super('Armory');
  }

  create(data: { idx?: number }): void {
    setupCamera(this);
    audio.setMusic('menu');
    const save = getSave();
    const ws = save.weapons;
    this.idx = data?.idx ?? Math.max(0, WEAPON_SHOP.findIndex((w) => w.kind === ws.equipped));
    const item = WEAPON_SHOP[this.idx];
    const def = WEAPONS[item.kind];
    const owned = ws.owned.includes(item.kind);
    const unlocked = getMode() === 'endless' ? (save.best[0] ?? 0) >= item.unlockDepth : save.unlocked >= item.unlockLevel;
    const biome = OCEANS[LEVELS[save.level].ocean].biomes[0];

    const bg = this.add.graphics();
    bg.fillGradientStyle(biome.surface, biome.surface, 0x020814, 0x020814, 1);
    bg.fillRect(0, 0, GAME_W, GAME_H);
    this.add.tileSprite(0, 0, GAME_W, GAME_H, `bg-mid-${biome.decor}`).setOrigin(0).setTint(biome.rockDark).setAlpha(0.6);

    this.tabs('armory');
    this.add.image(GAME_W / 2 - 52, 138, 'coin').setScale(1.3);
    const coinT = text(this, GAME_W / 2 - 30, 138, `${save.coins}`, 26, '#ffe066').setOrigin(0, 0.5);

    // Tarjeta del arma
    const card = this.add.graphics();
    card.fillStyle(0x000000, 0.4);
    card.fillRoundedRect(24, 170, GAME_W - 48, 380, 24);
    text(this, GAME_W / 2, 204, `${def.icon} ${def.name}`, 28);
    text(this, GAME_W / 2, 236, `${this.idx + 1} / ${WEAPON_SHOP.length}`, 14, '#9fc8e0', false);
    // Vista previa grande del arma
    const prev = this.add.graphics();
    drawWeapon(prev, { x: 0, y: 0 }, 0, item.kind, 1, 0, 1);
    prev.setPosition(GAME_W / 2 - 60, 306).setScale(3.2);
    if (!unlocked) prev.setAlpha(0.25);
    text(this, GAME_W / 2, 372, item.desc, 16, '#cfefff', false);
    const st = weaponStats(item.kind, ws.upg[item.kind]);
    text(this, GAME_W / 2, 404, `Daño ${st.damage} · ${(1 / st.cooldown).toFixed(1)} disparos/s · cargador ${st.mag}`, 15, '#ffe066', false);

    const arrow = (x: number, d: number) => {
      const a = text(this, x, 300, d < 0 ? '◀' : '▶', 40).setInteractive({ useHandCursor: true });
      a.on('pointerdown', () => {
        audio.unlock();
        audio.click();
        this.scene.restart({ idx: (this.idx + d + WEAPON_SHOP.length) % WEAPON_SHOP.length });
      });
    };
    arrow(56, -1);
    arrow(GAME_W - 56, 1);

    // Comprar / equipar
    if (!unlocked) {
      const req = getMode() === 'endless' ? `Llega a ${item.unlockDepth} m en el modo infinito` : `Se desbloquea en el nivel ${item.unlockLevel + 1} (${OCEANS[LEVELS[item.unlockLevel].ocean].name})`;
      text(this, GAME_W / 2, 490, `🔒 ${req}`, 17, '#ffd27a');
    } else if (!owned) {
      button(this, GAME_W / 2, 490, 280, 66, `Comprar · 🪙 ${item.price}`, 0xff7a2f, () => {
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
      }, 22).setEnabled(save.coins >= item.price);
    } else if (ws.equipped === item.kind) {
      text(this, GAME_W / 2, 490, '✔ Equipada', 24, '#7dffb0');
    } else {
      button(this, GAME_W / 2, 490, 240, 62, 'Equipar', 0x2e9e5e, () => {
        ws.equipped = item.kind;
        persist();
        audio.buy();
        this.scene.restart({ idx: this.idx });
      }, 24);
    }

    // Mejoras del arma
    text(this, GAME_W / 2, 586, owned ? 'Mejoras de esta arma' : 'Compra el arma para mejorarla', 18, owned ? '#ffffff' : '#8aa0b0');
    WEAPON_UPGRADES.forEach((u, i) => {
      const y = 642 + i * 78;
      const lvl = ws.upg[item.kind]?.[u.id] ?? 0;
      const g = this.add.graphics();
      g.fillStyle(0x0c2c52, owned ? 0.92 : 0.5);
      g.fillRoundedRect(24, y - 33, GAME_W - 48, 66, 16);
      text(this, 58, y, u.icon, 26, '#ffffff', false);
      text(this, 92, y - 12, `${u.name}  Nv ${lvl}/${u.max}`, 18).setOrigin(0, 0.5);
      g.fillStyle(0x000000, 0.4);
      g.fillRoundedRect(92, y + 10, 230, 6, 3);
      if (lvl > 0) {
        g.fillStyle(0x7dffb0);
        g.fillRoundedRect(92, y + 10, (230 * lvl) / u.max, 6, 3);
      }
      if (!owned) return;
      const cost = weaponUpgradeCost(item.kind, u.id, lvl);
      const maxed = lvl >= u.max;
      const b: Button = button(this, GAME_W - 98, y, 128, 50, maxed ? 'MAX' : `🪙 ${cost}`, 0x2ecc71, () => {
        if (maxed || save.coins < cost) {
          audio.denied();
          return;
        }
        save.coins -= cost;
        ws.upg[item.kind] = { ...(ws.upg[item.kind] ?? {}), [u.id]: lvl + 1 };
        persist();
        audio.buy();
        this.scene.restart({ idx: this.idx });
      }, 18);
      b.setEnabled(!maxed && save.coins >= cost);
    });
    void coinT;

    button(this, GAME_W / 2 - 128, 905, 220, 68, '◀ Menú', 0x3a6a9a, () => this.scene.start('Shop'), 22);
    button(this, GAME_W / 2 + 118, 905, 240, 68, '¡A BUCEAR!', 0xff7a2f, () => this.scene.start('Dive', { level: save.level }), 24);
  }

  /** Pestañas Equipo / Armería (compartidas con el taller). */
  tabs(active: 'workshop' | 'armory'): void {
    tabsBar(this, active);
  }
}

export function tabsBar(scene: Phaser.Scene, active: 'workshop' | 'armory'): void {
  const mk = (x: number, id: 'workshop' | 'armory', label: string) => {
    const on = id === active;
    const g = scene.add.graphics();
    g.fillStyle(on ? 0xff7a2f : 0x000000, on ? 1 : 0.4);
    g.fillRoundedRect(x - 118, 40, 236, 50, 25);
    text(scene, x, 65, label, 21, on ? '#ffffff' : '#cfefff');
    const z = scene.add.zone(x, 65, 236, 50).setInteractive({ useHandCursor: true });
    z.on('pointerdown', () => {
      if (on) return;
      audio.unlock();
      audio.click();
      scene.scene.start(id === 'workshop' ? 'Upgrades' : 'Armory');
    });
  };
  mk(GAME_W / 2 - 122, 'workshop', '🔧 Equipo');
  mk(GAME_W / 2 + 122, 'armory', '🔱 Armería');
}

export type { WeaponKind };

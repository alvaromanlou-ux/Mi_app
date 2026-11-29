import Phaser from 'phaser';
import { audio } from '../audio';
import { ENDLESS_DARK_M, GAME_H, GAME_W, LEVELS, OCEANS, UPGRADES, upgradeCost } from '../config';
import { getMode, getSave, lightUnlocked, persist } from '../save';
import { button, Button, setupCamera, text } from '../ui';

/** Taller de mejoras del equipo. */
export class UpgradeScene extends Phaser.Scene {
  private coinsText!: Phaser.GameObjects.Text;
  private refreshers: (() => void)[] = [];

  constructor() {
    super('Upgrades');
  }

  create(): void {
    this.refreshers = [];
    setupCamera(this);
    audio.setMusic('menu');
    const save = getSave();
    const biome = OCEANS[LEVELS[save.level].ocean].biomes[0];

    const bg = this.add.graphics();
    bg.fillGradientStyle(biome.surface, biome.surface, 0x020814, 0x020814, 1);
    bg.fillRect(0, 0, GAME_W, GAME_H);
    this.add.tileSprite(0, 0, GAME_W, GAME_H, `bg-mid-${biome.decor}`).setOrigin(0).setTint(biome.rockDark).setAlpha(0.6);
    this.add.tileSprite(0, 0, GAME_W, GAME_H, 'caustics').setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.08).setTileScale(1.8);

    text(this, GAME_W / 2, 56, getMode() === 'endless' ? '🔧 TALLER · ♾️' : '🔧 TALLER', 40, '#ffe066');
    this.add.image(GAME_W / 2 - 60, 108, 'coin').setScale(1.4);
    this.coinsText = text(this, GAME_W / 2 - 36, 108, '', 30, '#ffe066').setOrigin(0, 0.5);

    UPGRADES.forEach((def, i) => {
      const y = 190 + i * 100;
      const card = this.add.graphics();
      card.fillStyle(0x0c2c52, 0.92);
      card.fillRoundedRect(24, y - 45, GAME_W - 48, 90, 18);
      card.fillStyle(0xffffff, 0.05);
      card.fillRoundedRect(30, y - 40, GAME_W - 60, 34, 14);
      card.lineStyle(2, 0x5cc8ff, 0.35);
      card.strokeRoundedRect(24, y - 45, GAME_W - 48, 90, 18);

      text(this, 64, y - 4, def.icon, 34, '#ffffff', false);
      const name = text(this, 102, y - 26, '', 21).setOrigin(0, 0.5);
      const effect = text(this, 102, y - 3, '', 15, '#bfe9ff', false).setOrigin(0, 0.5);
      const next = text(this, 102, y + 17, '', 14, '#7dffb0', false).setOrigin(0, 0.5);
      const pips = this.add.graphics();

      const btn: Button = button(this, GAME_W - 98, y - 4, 124, 54, '', 0x2ecc71, () => {
        const lvl = save.upgrades[def.id];
        const cost = upgradeCost(def, lvl);
        if (def.id === 'light' && !lightUnlocked()) {
          audio.denied();
          return;
        }
        if (lvl >= def.maxLevel || save.coins < cost) {
          audio.denied();
          this.cameras.main.shake(120, 0.004);
          return;
        }
        save.coins -= cost;
        save.upgrades[def.id] = lvl + 1;
        persist();
        audio.buy();
        this.burst(GAME_W - 98, y);
        this.refresh();
      }, 20);

      this.refreshers.push(() => {
        const lvl = save.upgrades[def.id];
        const maxed = lvl >= def.maxLevel;
        if (def.id === 'light' && !lightUnlocked()) {
          name.setText(`${def.name}  🔒`);
          effect.setText(getMode() === 'endless' ? `Se desbloquea al llegar a ${ENDLESS_DARK_M} m,` : 'Se desbloquea en el Mar de Hielo,');
          next.setText('donde empieza la oscuridad');
          pips.clear();
          btn.label.setText('🔒');
          btn.setEnabled(false);
          return;
        }
        name.setText(`${def.name}  Nv ${lvl}/${def.maxLevel}`);
        effect.setText(`${def.desc}: ${def.describe(lvl)}`);
        next.setText(maxed ? '¡Al máximo!' : `→ ${def.describe(lvl + 1)}`);
        pips.clear();
        pips.fillStyle(0x000000, 0.35);
        pips.fillRoundedRect(40, y + 33, GAME_W - 80, 4, 2);
        if (lvl > 0) {
          pips.fillStyle(0x7dffb0);
          pips.fillRoundedRect(40, y + 33, Math.max(4, ((GAME_W - 80) * lvl) / def.maxLevel), 4, 2);
        }
        if (maxed) {
          btn.label.setText('MAX');
          btn.setEnabled(false);
        } else {
          const cost = upgradeCost(def, lvl);
          btn.label.setText(`🪙 ${cost}`);
          btn.setEnabled(save.coins >= cost);
        }
      });
    });

    button(this, GAME_W / 2 - 128, 905, 220, 72, '◀ Volver', 0x3a6a9a, () => this.scene.start('Shop'), 24);
    button(this, GAME_W / 2 + 118, 905, 240, 72, '¡A BUCEAR!', 0xff7a2f, () => this.scene.start('Dive', { level: save.level }), 26);
    this.refresh();
  }

  private refresh(): void {
    this.coinsText.setText(`${getSave().coins}`);
    this.refreshers.forEach((r) => r());
  }

  private burst(x: number, y: number): void {
    const p = this.add.particles(x, y, 'coin', { speed: { min: 80, max: 220 }, scale: { start: 0.8, end: 0 }, lifespan: 600, emitting: false });
    p.explode(12);
    this.time.delayedCall(700, () => p.destroy());
  }
}

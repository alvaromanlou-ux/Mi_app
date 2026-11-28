import Phaser from 'phaser';
import { GAME_H, GAME_W, LEVELS, UPGRADES, upgradeCost } from '../config';
import { getSave, persist } from '../save';
import { button, Button, text } from '../ui';

/** Pantalla principal: mejoras entre partidas y elección de nivel. */
export class ShopScene extends Phaser.Scene {
  private coinsText!: Phaser.GameObjects.Text;
  private levelName!: Phaser.GameObjects.Text;
  private levelInfo!: Phaser.GameObjects.Text;
  private refreshers: (() => void)[] = [];

  constructor() {
    super('Shop');
  }

  create(): void {
    this.refreshers = [];
    const save = getSave();

    const bg = this.add.graphics();
    bg.fillGradientStyle(0x2fa8dc, 0x2fa8dc, 0x04122b, 0x04122b, 1);
    bg.fillRect(0, 0, GAME_W, GAME_H);
    this.ambientBubbles();

    text(this, GAME_W / 2, 64, 'HASTA EL FONDO', 46, '#ffe066');
    text(this, GAME_W / 2, 108, '¿hasta dónde llegarás?', 20, '#cfefff', false);

    // Monedas
    this.add.image(GAME_W / 2 - 70, 156, 'coin').setScale(1.4);
    this.coinsText = text(this, GAME_W / 2 - 46, 156, '', 30, '#ffe066').setOrigin(0, 0.5);

    // Selector de nivel
    const panel = this.add.graphics();
    panel.fillStyle(0x000000, 0.28);
    panel.fillRoundedRect(30, 196, GAME_W - 60, 92, 20);
    this.levelName = text(this, GAME_W / 2, 226, '', 26);
    this.levelInfo = text(this, GAME_W / 2, 260, '', 18, '#bfe9ff', false);
    const left = text(this, 62, 242, '◀', 34).setInteractive({ useHandCursor: true });
    const right = text(this, GAME_W - 62, 242, '▶', 34).setInteractive({ useHandCursor: true });
    left.on('pointerdown', () => this.changeLevel(-1));
    right.on('pointerdown', () => this.changeLevel(1));
    this.refreshers.push(() => {
      left.setAlpha(save.level > 0 ? 1 : 0.25);
      right.setAlpha(save.level < save.unlocked ? 1 : 0.25);
    });

    // Tarjetas de mejora
    UPGRADES.forEach((def, i) => {
      const y = 360 + i * 128;
      const card = this.add.graphics();
      card.fillStyle(0x0a2a4f, 0.85);
      card.fillRoundedRect(30, y - 54, GAME_W - 60, 108, 20);
      card.lineStyle(2, 0x5cc8ff, 0.4);
      card.strokeRoundedRect(30, y - 54, GAME_W - 60, 108, 20);

      text(this, 74, y, def.icon, 40, '#ffffff', false);
      const name = text(this, 112, y - 24, '', 24).setOrigin(0, 0.5);
      const effect = text(this, 112, y + 6, '', 17, '#bfe9ff', false).setOrigin(0, 0.5);
      const next = text(this, 112, y + 30, '', 16, '#7dffb0', false).setOrigin(0, 0.5);

      let btn: Button;
      btn = button(this, GAME_W - 110, y, 130, 64, '', 0x2ecc71, () => {
        const lvl = save.upgrades[def.id];
        const cost = upgradeCost(def, lvl);
        if (lvl >= def.maxLevel || save.coins < cost) {
          this.cameras.main.shake(120, 0.004);
          return;
        }
        save.coins -= cost;
        save.upgrades[def.id] = lvl + 1;
        persist();
        this.refresh();
      }, 22);

      this.refreshers.push(() => {
        const lvl = save.upgrades[def.id];
        const maxed = lvl >= def.maxLevel;
        name.setText(`${def.name}  Nv ${lvl}`);
        effect.setText(def.describe(lvl));
        next.setText(maxed ? '¡Al máximo!' : `→ ${def.describe(lvl + 1)}`);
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

    button(this, GAME_W / 2, 880, 360, 92, '¡A BUCEAR!', 0xff7a2f, () => {
      this.scene.start('Dive', { level: save.level });
    }, 36);

    this.refresh();
  }

  private changeLevel(d: number): void {
    const save = getSave();
    const n = Phaser.Math.Clamp(save.level + d, 0, save.unlocked);
    if (n === save.level) return;
    save.level = n;
    persist();
    this.refresh();
  }

  private refresh(): void {
    const save = getSave();
    const lv = LEVELS[save.level];
    this.coinsText.setText(`${save.coins}`);
    this.levelName.setText(`${save.level + 1}. ${lv.name}`);
    const best = save.best[save.level] ?? 0;
    const done = best >= lv.goalM;
    this.levelInfo.setText(`Meta ${lv.goalM} m · Récord ${best} m${done ? ' ✔' : ''}`);
    this.refreshers.forEach((r) => r());
  }

  private ambientBubbles(): void {
    this.add.particles(0, 0, 'bubble', {
      x: { min: 0, max: GAME_W },
      y: GAME_H + 10,
      speedY: { min: -40, max: -90 },
      speedX: { min: -8, max: 8 },
      scale: { min: 0.4, max: 1.1 },
      alpha: { start: 0.6, end: 0 },
      lifespan: 9000,
      frequency: 350,
    });
  }
}

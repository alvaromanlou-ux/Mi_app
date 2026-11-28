import Phaser from 'phaser';
import { audio } from '../audio';
import { FISH, FishDef, GAME_H, GAME_W, LEVELS, UPGRADES, upgradeCost } from '../config';
import { drawFish } from '../draw';
import { getSave, persist, resetSave } from '../save';
import { button, Button, setupCamera, text } from '../ui';

/** Pantalla principal: mejoras entre partidas y elección de nivel. */
export class ShopScene extends Phaser.Scene {
  private coinsText!: Phaser.GameObjects.Text;
  private levelName!: Phaser.GameObjects.Text;
  private levelInfo!: Phaser.GameObjects.Text;
  private refreshers: (() => void)[] = [];
  private swimmers: { def: FishDef; x: number; y: number; vx: number; ph: number }[] = [];
  private fishG!: Phaser.GameObjects.Graphics;
  private kelp!: Phaser.GameObjects.Graphics;
  private t = 0;

  constructor() {
    super('Shop');
  }

  create(): void {
    this.refreshers = [];
    this.swimmers = [];
    const save = getSave();
    setupCamera(this);
    audio.setMusic('menu');

    const bg = this.add.graphics();
    bg.fillGradientStyle(0x35b3e4, 0x35b3e4, 0x04122b, 0x04122b, 1);
    bg.fillRect(0, 0, GAME_W, GAME_H);
    bg.fillStyle(0xffffff, 0.05);
    for (let i = 0; i < 6; i++) bg.fillTriangle(20 + i * 95, 0, 66 + i * 95, 0, -60 + i * 117, GAME_H);
    this.add.tileSprite(0, 0, GAME_W, GAME_H, 'cliffs').setOrigin(0).setTint(0x0b3a66).setAlpha(0.5);
    this.fishG = this.add.graphics();
    this.kelp = this.add.graphics();
    this.ambientLife();

    text(this, GAME_W / 2, 70, 'HASTA EL FONDO', 46, '#ffe066');
    text(this, GAME_W / 2, 112, '¿hasta dónde llegarás?', 20, '#cfefff', false);

    // Botón del creador y silencio
    const creator = text(this, 76, 24, '🛠 Creador', 17, '#ffffff').setInteractive({ useHandCursor: true });
    creator.on('pointerdown', () => {
      audio.unlock();
      audio.click();
      this.openCreatorPanel();
    });
    const mute = text(this, GAME_W - 34, 24, save.muted ? '🔇' : '🔊', 24).setInteractive({ useHandCursor: true });
    mute.on('pointerdown', () => {
      save.muted = !save.muted;
      audio.setMuted(save.muted);
      audio.unlock();
      persist();
      mute.setText(save.muted ? '🔇' : '🔊');
    });

    // Monedas
    this.add.image(GAME_W / 2 - 70, 158, 'coin').setScale(1.4);
    this.coinsText = text(this, GAME_W / 2 - 46, 158, '', 30, '#ffe066').setOrigin(0, 0.5);

    // Selector de nivel
    const panel = this.add.graphics();
    panel.fillStyle(0x000000, 0.3);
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
      const y = 340 + i * 104;
      const card = this.add.graphics();
      card.fillStyle(0x0a2a4f, 0.88);
      card.fillRoundedRect(30, y - 47, GAME_W - 60, 94, 18);
      card.lineStyle(2, 0x5cc8ff, 0.4);
      card.strokeRoundedRect(30, y - 47, GAME_W - 60, 94, 18);

      text(this, 72, y - 4, def.icon, 36, '#ffffff', false);
      const name = text(this, 112, y - 24, '', 22).setOrigin(0, 0.5);
      const effect = text(this, 112, y + 2, '', 16, '#bfe9ff', false).setOrigin(0, 0.5);
      const next = text(this, 112, y + 24, '', 15, '#7dffb0', false).setOrigin(0, 0.5);
      const pips = this.add.graphics();

      const btn: Button = button(
        this,
        GAME_W - 104,
        y,
        124,
        58,
        '',
        0x2ecc71,
        () => {
          const lvl = save.upgrades[def.id];
          const cost = upgradeCost(def, lvl);
          if (lvl >= def.maxLevel || save.coins < cost) {
            audio.denied();
            this.cameras.main.shake(120, 0.004);
            return;
          }
          save.coins -= cost;
          save.upgrades[def.id] = lvl + 1;
          persist();
          audio.buy();
          this.burst(GAME_W - 104, y);
          this.refresh();
        },
        22,
      );

      this.refreshers.push(() => {
        const lvl = save.upgrades[def.id];
        const maxed = lvl >= def.maxLevel;
        name.setText(`${def.name}  Nv ${lvl}`);
        effect.setText(def.describe(lvl));
        next.setText(maxed ? '¡Al máximo!' : `→ ${def.describe(lvl + 1)}`);
        // Barra de progreso de la mejora
        pips.clear();
        pips.fillStyle(0x000000, 0.35);
        pips.fillRoundedRect(44, y + 37, GAME_W - 210, 4, 2);
        pips.fillStyle(0x7dffb0);
        if (lvl > 0) pips.fillRoundedRect(44, y + 37, Math.max(4, ((GAME_W - 210) * lvl) / def.maxLevel), 4, 2);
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

    const dive = button(this, GAME_W / 2, 893, 360, 84, '¡A BUCEAR!', 0xff7a2f, () => {
      this.scene.start('Dive', { level: save.level });
    }, 36);
    this.tweens.add({ targets: dive.container, scale: 1.04, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.InOut' });

    this.refresh();
  }

  update(_t: number, dms: number): void {
    const dt = dms / 1000;
    this.t += dt;
    this.fishG.clear();
    for (const f of this.swimmers) {
      f.x += f.vx * dt;
      f.ph += dt * 7;
      if (f.x > GAME_W + 60) f.x = -60;
      if (f.x < -60) f.x = GAME_W + 60;
      drawFish(this.fishG, f.def, f.x, f.y + Math.sin(f.ph * 0.2) * 6, f.vx > 0 ? 0 : Math.PI, f.ph, 1.3);
    }
    const g = this.kelp;
    g.clear();
    for (let i = 0; i < 8; i++) {
      const bx = i < 4 ? 8 + i * 14 : GAME_W - 8 - (i - 4) * 14;
      const h = 120 + ((i * 41) % 90);
      g.lineStyle(6, i % 2 ? 0x2f9e5a : 0x3fbf6e, 0.8);
      g.beginPath();
      g.moveTo(bx, GAME_H);
      for (let k = 1; k <= 8; k++) g.lineTo(bx + Math.sin(this.t * 1.5 + i + k * 0.5) * k * 1.5, GAME_H - (h * k) / 8);
      g.strokePath();
    }
  }

  private changeLevel(d: number): void {
    const save = getSave();
    const n = Phaser.Math.Clamp(save.level + d, 0, save.unlocked);
    audio.unlock();
    if (n === save.level) {
      audio.denied();
      return;
    }
    audio.click();
    save.level = n;
    persist();
    this.refresh();
  }

  private refresh(): void {
    const save = getSave();
    const lv = LEVELS[save.level];
    this.coinsText.setText(`${save.coins}`);
    this.levelName.setText(`${save.level + 1}/${LEVELS.length} · ${lv.name}`);
    const best = save.best[save.level] ?? 0;
    const done = best >= lv.goalM;
    this.levelInfo.setText(`${lv.biome.name} · Meta ${lv.goalM} m · Récord ${best} m${done ? ' ✔' : ''}`);
    this.refreshers.forEach((r) => r());
  }

  private burst(x: number, y: number): void {
    const p = this.add.particles(x, y, 'coin', {
      speed: { min: 80, max: 220 },
      scale: { start: 0.8, end: 0 },
      lifespan: 600,
      emitting: false,
    });
    p.explode(12);
    this.time.delayedCall(700, () => p.destroy());
  }

  private ambientLife(): void {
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
    [0, 1, 2, 0, 4, 1].forEach((k, i) => {
      const dir = i % 2 ? -1 : 1;
      this.swimmers.push({ def: FISH[k], x: Phaser.Math.Between(0, GAME_W), y: 330 + i * 100, vx: dir * Phaser.Math.Between(25, 55), ph: i });
    });
    this.fishG.setAlpha(0.5);
  }

  // ------------------------------------------------------------ modo creador

  private openCreatorPanel(): void {
    const save = getSave();
    const layer = this.add.container(0, 0).setDepth(200);
    const shade = this.add.rectangle(0, 0, GAME_W, GAME_H, 0x000000, 0.7).setOrigin(0).setInteractive();
    const panel = this.add.graphics();
    panel.fillStyle(0x0a2a4f);
    panel.fillRoundedRect(40, 190, GAME_W - 80, 600, 24);
    panel.lineStyle(3, 0xffe066, 0.8);
    panel.strokeRoundedRect(40, 190, GAME_W - 80, 600, 24);
    const title = text(this, GAME_W / 2, 236, '🛠 PARA EL CREADOR', 28, '#ffe066');
    const sub = text(this, GAME_W / 2, 272, 'Herramientas de prueba', 17, '#bfe9ff', false);
    layer.add([shade, panel, title, sub]);

    const done = (msg: string) => {
      persist();
      audio.buy();
      this.scene.restart();
      this.time.delayedCall(50, () => {
        const t = text(this, GAME_W / 2, GAME_H / 2, msg, 26, '#7dffb0').setDepth(300);
        this.tweens.add({ targets: t, alpha: 0, delay: 900, duration: 500, onComplete: () => t.destroy() });
      });
    };

    const items: [string, number, () => void][] = [
      ['Todo desbloqueado y al máximo', 0x2ecc71, () => {
        save.unlocked = LEVELS.length - 1;
        for (const u of UPGRADES) save.upgrades[u.id] = u.maxLevel;
        done('Todo desbloqueado');
      }],
      ['Desbloquear todos los niveles', 0x3498db, () => {
        save.unlocked = LEVELS.length - 1;
        done('Niveles desbloqueados');
      }],
      ['+10.000 monedas', 0xf1c40f, () => {
        save.coins += 10000;
        done('+10.000 monedas');
      }],
      ['Mejoras a cero', 0x9b59b6, () => {
        for (const u of UPGRADES) save.upgrades[u.id] = 0;
        done('Mejoras a cero');
      }],
      ['Borrar todo el progreso', 0xe74c3c, () => {
        resetSave();
        audio.setMuted(false);
        done('Progreso borrado');
      }],
    ];
    items.forEach(([label, color, fn], i) => {
      const b = button(this, GAME_W / 2, 330 + i * 78, GAME_W - 140, 62, label, color, fn, 21);
      layer.add(b.container);
    });
    const close = button(this, GAME_W / 2, 735, 200, 54, 'Cerrar', 0x55606e, () => layer.destroy(), 22);
    layer.add(close.container);
  }
}

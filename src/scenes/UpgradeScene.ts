import Phaser from 'phaser';
import { audio } from '../audio';
import { ENDLESS_DARK_M, GAME_H, GAME_W, LEVELS, OCEANS, UPGRADES, UpgradeDef, UpgradeId, upgradeCost, upgradeTier } from '../config';
import { drawBoat } from '../draw';
import { cosmeticColor } from '../meta';
import { getMeta, getMode, getSave, lightUnlocked, persist } from '../save';
import { button, setupCamera, text } from '../ui';
import { tabsBar } from './ArmoryScene';

const VIEW_TOP = 352;
const VIEW_BOT = 862;
const CARD_H = 84;
const CARD_STEP = 92;
const SURFACE = 300;
const BOAT_X = 300;

/** Taller: el barco y el buceador cambian con las mejoras; cada 10 niveles hay una nueva etapa. */
export class UpgradeScene extends Phaser.Scene {
  private coinsText!: Phaser.GameObjects.Text;
  private refreshers: (() => void)[] = [];
  private content!: Phaser.GameObjects.Container;
  private scrollY = 0;
  private maxScroll = 0;
  private taps: { y0: number; y1: number; x0: number; fn: () => void }[] = [];
  private stage!: Phaser.GameObjects.Container;
  private boatG!: Phaser.GameObjects.Graphics;
  private diverG!: Phaser.GameObjects.Graphics;
  private droneG!: Phaser.GameObjects.Graphics;
  private t = 0;
  private busy = false;

  constructor() {
    super('Upgrades');
  }

  create(): void {
    this.refreshers = [];
    this.taps = [];
    this.busy = false;
    this.scrollY = 0;
    setupCamera(this);
    audio.setMusic('menu');
    const save = getSave();
    const biome = OCEANS[LEVELS[save.level].ocean].biomes[0];

    // Fondo: cielo, mar y escena del barco
    const bg = this.add.graphics();
    bg.fillGradientStyle(0x8fd8ff, 0x8fd8ff, 0xd8f4ff, 0xd8f4ff, 1);
    bg.fillRect(0, 0, GAME_W, SURFACE);
    bg.fillGradientStyle(biome.surface, biome.surface, 0x020814, 0x020814, 1);
    bg.fillRect(0, SURFACE, GAME_W, GAME_H - SURFACE);
    bg.fillStyle(0xffffff, 0.9);
    for (const [x, y, r] of [[60, 200, 20], [86, 192, 26], [116, 202, 18], [440, 176, 16], [464, 168, 22], [490, 178, 15]]) bg.fillCircle(x, y, r);
    this.add.tileSprite(0, SURFACE, GAME_W, GAME_H - SURFACE, 'caustics').setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.07).setTileScale(1.8);

    this.stage = this.add.container(0, 0);
    this.boatG = this.add.graphics();
    this.diverG = this.add.graphics();
    this.droneG = this.add.graphics();
    this.stage.add([this.boatG, this.diverG, this.droneG]);
    const waves = this.add.graphics();
    waves.fillStyle(biome.surface, 0.85);
    waves.fillRect(0, SURFACE + 2, GAME_W, 30);
    waves.fillStyle(0xffffff, 0.5);
    for (let x = 0; x < GAME_W; x += 36) waves.fillEllipse(x + 18, SURFACE + 2, 30, 6);
    this.drawStage();

    tabsBar(this, 'workshop');
    const coinBg = this.add.graphics();
    coinBg.fillStyle(0x04122b, 0.55);
    coinBg.fillRoundedRect(20, 108, 150, 40, 20);
    this.add.image(46, 128, 'coin').setScale(1.2);
    this.coinsText = text(this, 68, 128, '', 23, '#ffe066').setOrigin(0, 0.5);

    // Tarjetas desplazables
    this.content = this.add.container(0, VIEW_TOP);
    const maskG = this.make.graphics({}, false);
    maskG.fillStyle(0xffffff);
    maskG.fillRect(0, VIEW_TOP - 6, GAME_W, VIEW_BOT - VIEW_TOP + 6);
    this.content.setMask(maskG.createGeometryMask());
    UPGRADES.forEach((def, i) => this.buildCard(def, i));
    this.maxScroll = Math.max(0, UPGRADES.length * CARD_STEP - (VIEW_BOT - VIEW_TOP));
    this.setupScroll();

    button(this, GAME_W / 2 - 128, 905, 220, 72, '◀ Menú', 0x3a6a9a, () => this.scene.start('Shop'), 24);
    button(this, GAME_W / 2 + 118, 905, 240, 72, '¡A BUCEAR!', 0xff7a2f, () => this.scene.start('Dive', { level: save.level }), 26);
    this.refresh();
  }

  update(_t: number, dms: number): void {
    this.t += dms / 1000;
    this.stage.y = Math.sin(this.t * 1.6) * 3;
    this.drawDrone();
  }

  // ---------------------------------------------------------------- escena

  private drawStage(): void {
    const up = getSave().upgrades;
    this.boatG.clear();
    // En el taller el trampolín crece con moderación para que quepa
    drawBoat(this.boatG, BOAT_X, up.launcher, 70 + Math.min(9, up.launcher) * 9, SURFACE + 12);
    this.drawDiver();
  }

  private drawDiver(): void {
    const up = getSave().upgrades;
    const meta = getMeta();
    const g = this.diverG;
    g.clear();
    const x = BOAT_X - 60;
    const y = SURFACE + 12 - 52; // cubierta
    const tier = (id: UpgradeId) => Math.floor((up[id] ?? 0) / 10);
    const sc = cosmeticColor(meta, 'suit');
    const suit = sc >= 0 ? sc : [0xd9573e, 0xd97a2e, 0x2fa866, 0x2f7fbf, 0x8455a8, 0x30353d][Math.min(5, Math.floor(up.suit / 5))];
    const helm = cosmeticColor(meta, 'helmet');
    const fins = cosmeticColor(meta, 'fins');
    // Botellas (más con el oxígeno)
    const tanks = Math.min(3, 1 + Math.floor(tier('oxygen') / 2));
    for (let k = 0; k < tanks; k++) {
      g.fillStyle(tier('oxygen') >= 4 ? 0x3a3a44 : 0xc8d2dc);
      g.fillRoundedRect(x - 26 - k * 9, y - 70, 12, 38, 6);
      g.fillStyle(0x24282e);
      g.fillRect(x - 23 - k * 9, y - 76, 6, 7);
    }
    // Piernas y aletas
    g.fillStyle(suit);
    g.fillRoundedRect(x - 12, y - 30, 10, 26, 5);
    g.fillRoundedRect(x + 2, y - 30, 10, 26, 5);
    g.fillStyle(fins);
    g.fillEllipse(x - 10, y - 2, 24, 8);
    g.fillEllipse(x + 10, y - 2, 24, 8);
    // Cuerpo, con una raya más brillante en etapas altas
    g.fillStyle(suit);
    g.fillRoundedRect(x - 15, y - 72, 30, 46, 12);
    g.fillStyle(0xffffff, 0.25 + tier('suit') * 0.1);
    g.fillRect(x - 15, y - 54, 30, 4);
    // Armadura
    if (tier('armor') >= 1) {
      g.fillStyle([0x8a6a40, 0xff8a7a, 0xa8b8c8][Math.min(2, tier('armor') - 1)]);
      g.fillRoundedRect(x - 13, y - 68, 26, 22, 6);
      g.lineStyle(2, 0x000000, 0.25);
      g.strokeRoundedRect(x - 13, y - 68, 26, 22, 6);
    }
    // Brazos
    g.fillStyle(suit);
    g.fillRoundedRect(x - 22, y - 68, 8, 30, 4);
    g.fillRoundedRect(x + 14, y - 68, 8, 30, 4);
    // Casco y visor
    g.fillStyle(helm);
    g.fillCircle(x, y - 86, 15);
    g.fillStyle(0x7fe3ff);
    g.fillEllipse(x + 5, y - 87, 14, 18);
    g.fillStyle(0xffffff, 0.6);
    g.fillEllipse(x + 2, y - 92, 4, 6);
    // Linterna del casco
    if (lightUnlocked() && (up.light ?? 0) > 0) {
      g.fillStyle(0x24282e);
      g.fillRect(x - 5, y - 105, 10, 6);
      const L = 60 + tier('light') * 15;
      g.fillStyle(0xfff0a0, 0.25 + tier('light') * 0.1);
      g.fillTriangle(x + 4, y - 102, x + L, y - 120, x + L, y - 84);
    }
    // Red en la mano
    g.lineStyle(2, 0x6d4c2a);
    g.lineBetween(x + 20, y - 40, x + 34, y - 90);
    g.lineStyle(1.5, 0xffffff, 0.8);
    g.strokeCircle(x + 36, y - 98, 8 + tier('net') * 2.5);
  }

  private drawDrone(): void {
    const lvl = getSave().upgrades.drone ?? 0;
    const g = this.droneG;
    g.clear();
    if (lvl <= 0) return;
    const x = BOAT_X - 120 + Math.sin(this.t * 1.3) * 14;
    const y = SURFACE - 120 + Math.sin(this.t * 2.1) * 6;
    const big = 1 + Math.floor(lvl / 10) * 0.15;
    g.fillStyle(0xffb03a);
    g.fillCircle(x, y, 10 * big);
    g.fillStyle(0x9fe8ff);
    g.fillCircle(x, y - 6 * big, 6 * big);
    g.fillStyle(0xfff0a0);
    g.fillCircle(x + 10 * big, y, 3);
    g.lineStyle(2, 0x2a2e34);
    const pw = Math.abs(Math.sin(this.t * 30)) * 10 * big;
    g.lineBetween(x - 14 * big, y - pw, x - 14 * big, y + pw);
  }

  // ---------------------------------------------------------------- tarjetas

  private buildCard(def: UpgradeDef, i: number): void {
    const save = getSave();
    const y = i * CARD_STEP;
    const card = this.add.graphics();
    card.fillStyle(0x0c2c52, 0.94);
    card.fillRoundedRect(20, y, GAME_W - 40, CARD_H, 16);
    card.fillStyle(0xffffff, 0.05);
    card.fillRoundedRect(26, y + 4, GAME_W - 52, 28, 12);
    card.lineStyle(2, 0x5cc8ff, 0.35);
    card.strokeRoundedRect(20, y, GAME_W - 40, CARD_H, 16);
    const icon = text(this, 54, y + 36, def.icon, 30, '#ffffff', false);
    const name = text(this, 90, y + 16, '', 17).setOrigin(0, 0.5);
    const effect = text(this, 90, y + 37, '', 13, '#bfe9ff', false).setOrigin(0, 0.5);
    const next = text(this, 90, y + 55, '', 12, '#7dffb0', false).setOrigin(0, 0.5);
    const bar = this.add.graphics();
    const btn = this.add.graphics();
    const btnT = text(this, GAME_W - 92, y + 34, '', 18);
    this.content.add([card, icon, name, effect, next, bar, btn, btnT]);

    this.taps.push({ y0: y, y1: y + CARD_H, x0: GAME_W - 170, fn: () => this.buy(def, i) });

    this.refreshers.push(() => {
      const lvl = save.upgrades[def.id] ?? 0;
      const maxed = lvl >= def.maxLevel;
      const locked = def.id === 'light' && !lightUnlocked();
      bar.clear();
      btn.clear();
      if (locked) {
        name.setText(`${def.name}  🔒`);
        effect.setText(getMode() === 'endless' ? `Se desbloquea al llegar a ${ENDLESS_DARK_M} m,` : 'Se desbloquea en el Mar de Hielo,');
        next.setText('donde empieza la oscuridad');
        btn.fillStyle(0x3a4450);
        btn.fillRoundedRect(GAME_W - 152, y + 12, 120, 44, 14);
        btnT.setText('🔒');
        return;
      }
      name.setText(`${def.name} · ${upgradeTier(def.id, lvl)}`);
      effect.setText(`Nv ${lvl}/${def.maxLevel} · ${def.describe(lvl)}`);
      const nextTier = Math.min(def.maxLevel, (Math.floor(lvl / 10) + 1) * 10);
      const tierChange = nextTier > lvl && upgradeTier(def.id, nextTier) !== upgradeTier(def.id, lvl);
      next.setText(maxed ? '¡Al máximo!' : tierChange ? `Nv ${nextTier}: ${upgradeTier(def.id, nextTier)}` : `→ ${def.describe(lvl + 1)}`);
      // Barra de progreso hasta la siguiente etapa (10 casillas)
      const segs = 10;
      const filled = maxed ? segs : lvl % 10;
      const sw = (GAME_W - 210) / segs;
      for (let k = 0; k < segs; k++) {
        bar.fillStyle(k < filled ? (maxed ? 0xffd23f : 0x7dffb0) : 0x000000, k < filled ? 1 : 0.4);
        bar.fillRoundedRect(90 + k * sw, y + CARD_H - 13, sw - 3, 6, 3);
      }
      const cost = upgradeCost(def, lvl);
      const can = !maxed && save.coins >= cost;
      btn.fillStyle(0x000000, 0.35);
      btn.fillRoundedRect(GAME_W - 152, y + 16, 120, 44, 14);
      btn.fillStyle(maxed ? 0x55606e : can ? 0x2ecc71 : 0x2a5a3a);
      btn.fillRoundedRect(GAME_W - 152, y + 12, 120, 44, 14);
      btn.fillStyle(0xffffff, 0.18);
      btn.fillRoundedRect(GAME_W - 146, y + 15, 108, 16, 8);
      btnT.setText(maxed ? 'MAX' : `🪙 ${cost}`).setAlpha(can || maxed ? 1 : 0.6);
    });
  }

  private buy(def: UpgradeDef, i: number): void {
    const save = getSave();
    const lvl = save.upgrades[def.id] ?? 0;
    const cost = upgradeCost(def, lvl);
    if ((def.id === 'light' && !lightUnlocked()) || lvl >= def.maxLevel || save.coins < cost || this.busy) {
      audio.denied();
      this.cameras.main.shake(120, 0.004);
      return;
    }
    const before = upgradeTier(def.id, lvl);
    save.coins -= cost;
    save.upgrades[def.id] = lvl + 1;
    persist();
    audio.buy();
    this.burst(GAME_W - 92, VIEW_TOP + i * CARD_STEP + 34 - this.scrollY);
    const after = upgradeTier(def.id, lvl + 1);
    if (after !== before) this.transform(def, before, after);
    else this.drawStage();
    this.refresh();
  }

  /** Cambio de etapa: el objeto crece, gira, destella y se convierte en el nuevo. */
  private transform(def: UpgradeDef, before: string, after: string): void {
    this.busy = true;
    const isLauncher = def.id === 'launcher';
    const target = isLauncher ? this.boatG : this.diverG;
    const px = isLauncher ? BOAT_X + 50 : BOAT_X - 60;
    const py = isLauncher ? SURFACE - 70 : SURFACE - 100;
    // Se gira alrededor del objeto: lo metemos en un contenedor con el pivote en su centro
    const holder = this.add.container(px, py);
    const idx = this.stage.getIndex(target);
    this.stage.remove(target);
    holder.add(target);
    target.setPosition(-px, -py);
    this.stage.addAt(holder, idx);
    audio.perfect();
    this.tweens.add({
      targets: holder,
      scale: 1.35,
      angle: 360,
      duration: 700,
      ease: 'Cubic.In',
      onComplete: () => {
        this.cameras.main.flash(260, 255, 255, 255);
        audio.gold();
        holder.remove(target);
        target.setPosition(0, 0);
        this.stage.addAt(target, idx);
        holder.destroy();
        this.drawStage();
        // El nuevo aparece con un rebote
        const pop = this.add.container(px, py);
        this.stage.remove(target);
        pop.add(target);
        target.setPosition(-px, -py);
        this.stage.addAt(pop, idx);
        pop.setScale(1.3);
        this.tweens.add({
          targets: pop, scale: 1, duration: 450, ease: 'Back.Out', onComplete: () => {
            pop.remove(target);
            target.setPosition(0, 0);
            this.stage.addAt(target, idx);
            pop.destroy();
            this.busy = false;
          },
        });
        const p = this.add.particles(px, py, 'coin', { speed: { min: 120, max: 300 }, scale: { start: 0.9, end: 0 }, lifespan: 800, emitting: false });
        p.explode(26);
        this.time.delayedCall(900, () => p.destroy());
        this.banner(`${def.icon} ${before} → ${after}`);
      },
    });
  }

  private banner(msg: string): void {
    const c = this.add.container(GAME_W / 2, 236).setDepth(40).setScale(0.3).setAlpha(0);
    const g = this.add.graphics();
    g.fillStyle(0x1a1030, 0.95);
    g.fillRoundedRect(-240, -38, 480, 76, 20);
    g.lineStyle(3, 0xffd23f);
    g.strokeRoundedRect(-240, -38, 480, 76, 20);
    c.add([g, text(this, 0, -14, '¡NUEVA ETAPA!', 18, '#ffd23f'), text(this, 0, 14, msg, 19, '#ffffff')]);
    this.tweens.add({ targets: c, scale: 1, alpha: 1, duration: 350, ease: 'Back.Out', hold: 1800, yoyo: true, onComplete: () => c.destroy() });
  }

  private setupScroll(): void {
    let downY = 0;
    let downScroll = 0;
    let moved = 0;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      downY = p.y;
      downScroll = this.scrollY;
      moved = 0;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.isDown) return;
      const dy = (p.y - downY) / this.cameras.main.zoom;
      moved = Math.max(moved, Math.abs(dy));
      if (downY / this.cameras.main.zoom < VIEW_TOP) return;
      this.scrollY = Phaser.Math.Clamp(downScroll - dy, 0, this.maxScroll);
      this.content.y = VIEW_TOP - this.scrollY;
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (moved > 10) return;
      const x = p.x / this.cameras.main.zoom;
      const y = p.y / this.cameras.main.zoom;
      if (y < VIEW_TOP || y > VIEW_BOT) return;
      const cy = y - VIEW_TOP + this.scrollY;
      const hit = this.taps.find((t) => cy >= t.y0 && cy <= t.y1 && x >= t.x0);
      if (hit) {
        audio.unlock();
        hit.fn();
      }
    });
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.scrollY = Phaser.Math.Clamp(this.scrollY + dy * 0.5, 0, this.maxScroll);
      this.content.y = VIEW_TOP - this.scrollY;
    });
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

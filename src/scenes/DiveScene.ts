import Phaser from 'phaser';
import {
  FISH,
  FishDef,
  GAME_H,
  GAME_W,
  LEVELS,
  LevelDef,
  PX_PER_M,
  UPGRADES,
  UpgradeId,
  launcherKind,
  launcherName,
} from '../config';
import { getSave } from '../save';
import { text } from '../ui';

type Phase = 'aim' | 'air' | 'water' | 'over';

interface Fish {
  sprite: Phaser.GameObjects.Image;
  def: FishDef;
  vx: number;
  caught: boolean;
}

interface Jelly {
  sprite: Phaser.GameObjects.Image;
  baseY: number;
  t: number;
}

interface Current {
  rect: Phaser.Geom.Rectangle;
  vx: number; // px/s lateral
  up: number; // px/s hacia arriba (frena el descenso)
  streaks: Phaser.GameObjects.Rectangle[];
}

export interface DiveResult {
  level: number;
  depth: number;
  fish: number;
  fishCoins: number;
  depthCoins: number;
  goalCoins: number;
  reachedGoal: boolean;
  reason: 'oxygen' | 'goal';
}

const BOAT_X = 150;
const GRAVITY = 900; // px/s² en el aire
const STEER_SPEED = 320; // px/s lateral máximo
const DRAG = 0.9; // cuán rápido el impulso inicial se convierte en velocidad de buceo

export class DiveScene extends Phaser.Scene {
  private levelIdx = 0;
  private level!: LevelDef;
  private stats!: Record<UpgradeId, number>;
  private launcherLvl = 0;

  private phase: Phase = 'aim';
  private diver!: Phaser.GameObjects.Image;
  private netRing!: Phaser.GameObjects.Arc;
  private vx = 0;
  private vy = 0;
  private oxygen = 0;
  private maxDepthPx = 0;
  private goalPx = 0;
  private hurtTimer = 0;
  private fishCount = 0;
  private fishCoins = 0;

  private fishes: Fish[] = [];
  private jellies: Jelly[] = [];
  private currents: Current[] = [];
  private bubbles!: Phaser.GameObjects.Particles.ParticleEmitter;

  // HUD
  private depthText!: Phaser.GameObjects.Text;
  private coinText!: Phaser.GameObjects.Text;
  private o2Bar!: Phaser.GameObjects.Graphics;
  private progress!: Phaser.GameObjects.Graphics;
  private hint!: Phaser.GameObjects.Text;

  // Medidor de potencia del salto
  private meter!: Phaser.GameObjects.Graphics;
  private meterT = 0;
  private launchMult = 1;

  private keys!: Phaser.Types.Input.Keyboard.CursorKeys;

  constructor() {
    super('Dive');
  }

  init(data: { level: number }): void {
    this.levelIdx = data.level ?? 0;
    this.level = LEVELS[this.levelIdx];
    const save = getSave();
    this.stats = {} as Record<UpgradeId, number>;
    for (const u of UPGRADES) this.stats[u.id] = u.value(save.upgrades[u.id]);
    this.launcherLvl = save.upgrades.launcher;
    this.phase = 'aim';
    this.vx = 0;
    this.vy = 0;
    this.oxygen = this.stats.oxygen;
    this.maxDepthPx = 0;
    this.goalPx = this.level.goalM * PX_PER_M;
    this.hurtTimer = 0;
    this.fishCount = 0;
    this.fishCoins = 0;
    this.fishes = [];
    this.jellies = [];
    this.currents = [];
    this.meterT = 0;
  }

  create(): void {
    const cam = this.cameras.main;
    cam.setBounds(0, -1400, GAME_W, this.goalPx + 1400 + GAME_H * 0.5);
    cam.setBackgroundColor(this.level.surface);

    this.drawSkyAndSea();
    this.buildLevel();
    this.drawBoatAndLauncher();

    const start = this.launchStart();
    this.diver = this.add.image(start.x, start.y, 'diver').setDepth(20);
    this.netRing = this.add
      .circle(0, 0, this.stats.net)
      .setStrokeStyle(2, 0xffffff, 0.35)
      .setDepth(19)
      .setVisible(false);

    this.bubbles = this.add.particles(0, 0, 'bubble', {
      speedY: { min: -60, max: -120 },
      speedX: { min: -20, max: 20 },
      scale: { min: 0.3, max: 0.8 },
      alpha: { start: 0.8, end: 0 },
      lifespan: 1400,
      frequency: 120,
      emitting: false,
    });
    this.bubbles.setDepth(18);

    cam.scrollY = -GAME_H * 0.62;

    this.buildHud();
    this.keys = this.input.keyboard!.createCursorKeys();
    this.input.on('pointerdown', () => {
      if (this.phase === 'aim') this.launch();
    });
    this.input.keyboard!.on('keydown-SPACE', () => {
      if (this.phase === 'aim') this.launch();
    });
  }

  // ---------------------------------------------------------------- escenario

  private drawSkyAndSea(): void {
    const g = this.add.graphics().setDepth(-10);
    g.fillGradientStyle(0x8fd9ff, 0x8fd9ff, 0xdff5ff, 0xdff5ff, 1);
    g.fillRect(0, -1400, GAME_W, 1400);
    // Sol
    g.fillStyle(0xfff3a0);
    g.fillCircle(300, -470, 46);
    // Nubes
    g.fillStyle(0xffffff, 0.9);
    for (const [x, y] of [[90, -760], [330, -900], [470, -520]]) {
      g.fillEllipse(x, y, 110, 34);
      g.fillEllipse(x + 30, y - 14, 70, 34);
    }
    // Rayos de luz bajo el agua
    g.fillStyle(0xffffff, 0.06);
    for (let i = 0; i < 5; i++) {
      const x = 40 + i * 110;
      g.fillTriangle(x, 0, x + 50, 0, x - 60 + i * 20, 700);
    }
    // Línea de superficie
    g.fillStyle(0xffffff, 0.5);
    g.fillRect(0, -3, GAME_W, 4);

    // Fondo con la meta
    const goal = this.goalPx;
    const sand = this.add.graphics().setDepth(-5);
    sand.fillStyle(0xd8b86a);
    sand.fillRect(0, goal + 30, GAME_W, GAME_H);
    sand.fillStyle(0xc9a453);
    for (let x = 0; x < GAME_W; x += 60) sand.fillEllipse(x + 30, goal + 34, 80, 18);
    // Cofre del tesoro como meta
    sand.fillStyle(0x7a4a1e);
    sand.fillRoundedRect(GAME_W / 2 - 40, goal - 20, 80, 52, 8);
    sand.fillStyle(0xffd23f);
    sand.fillRect(GAME_W / 2 - 40, goal - 2, 80, 6);
    sand.fillRect(GAME_W / 2 - 6, goal - 6, 12, 16);
    const flag = text(this, GAME_W / 2, goal - 60, `META ${this.level.goalM} m`, 26, '#ffe066');
    flag.setDepth(-4);

    // Marcas de profundidad cada 25 m
    for (let m = 25; m < this.level.goalM; m += 25) {
      const y = m * PX_PER_M;
      const mark = this.add.graphics().setDepth(-8);
      mark.fillStyle(0xffffff, 0.15);
      mark.fillRect(0, y, 26, 2);
      text(this, 40, y, `${m}m`, 14, '#ffffff', false).setAlpha(0.35).setDepth(-8);
    }
    // Récord anterior
    const best = getSave().best[this.levelIdx] ?? 0;
    if (best > 0 && best < this.level.goalM) {
      const y = best * PX_PER_M;
      const line = this.add.graphics().setDepth(-7);
      line.lineStyle(2, 0xffe066, 0.6);
      for (let x = 0; x < GAME_W; x += 24) line.lineBetween(x, y, x + 12, y);
      text(this, GAME_W - 70, y - 14, `récord ${best}m`, 15, '#ffe066', false).setDepth(-7);
    }
  }

  private buildLevel(): void {
    const rnd = new Phaser.Math.RandomDataGenerator([`${Date.now()}`]);
    const goal = this.goalPx;

    // Peces
    for (let y = 120; y < goal - 40; y += rnd.between(45, 85)) {
      const depthM = y / PX_PER_M;
      const pool = FISH.filter((f) => f.minDepth <= depthM);
      // los peces más valiosos disponibles salen con más frecuencia
      const idx = Math.min(pool.length - 1, Math.floor(Math.pow(rnd.frac(), 0.6) * pool.length));
      const def = pool[idx];
      const dir = rnd.pick([-1, 1]);
      const s = this.add.image(rnd.between(30, GAME_W - 30), y, def.key).setDepth(10);
      s.setFlipX(dir < 0);
      this.fishes.push({ sprite: s, def, vx: dir * def.speed * rnd.realInRange(0.7, 1.3), caught: false });
    }

    // Medusas: tocar una te quita oxígeno
    const jellyFrom = this.level.jellyFrom * PX_PER_M;
    for (let y = jellyFrom; y < goal - 80; y += rnd.between(140, 260)) {
      const s = this.add.image(rnd.between(40, GAME_W - 40), y, 'jelly').setDepth(11);
      this.jellies.push({ sprite: s, baseY: y, t: rnd.frac() * 6 });
    }

    // Corrientes
    let y = 25 * PX_PER_M + rnd.between(0, 150);
    while (y < goal - 200) {
      const h = rnd.between(140, 260);
      const depthFactor = y / goal;
      const kind = rnd.frac();
      let vx = 0;
      let up = 0;
      if (kind < 0.55) {
        // corriente ascendente: si no vas lo bastante rápido, no pasas
        up = (this.level.currentBase + depthFactor * 4 + rnd.realInRange(-1, 1.5)) * PX_PER_M;
      } else {
        vx = rnd.pick([-1, 1]) * rnd.between(120, 220);
        up = rnd.between(0, 2) * PX_PER_M * 0.5;
      }
      this.addCurrent(new Phaser.Geom.Rectangle(0, y, GAME_W, h), vx, up);
      y += h + rnd.between(250, 520);
    }
  }

  private addCurrent(rect: Phaser.Geom.Rectangle, vx: number, up: number): void {
    const bg = this.add.graphics().setDepth(-6);
    const isUp = Math.abs(vx) < 1;
    bg.fillStyle(isUp ? 0x8ff0ff : 0xb4ffcf, 0.1);
    bg.fillRect(rect.x, rect.y, rect.width, rect.height);
    bg.lineStyle(2, isUp ? 0x8ff0ff : 0xb4ffcf, 0.25);
    bg.lineBetween(0, rect.y, GAME_W, rect.y);
    bg.lineBetween(0, rect.bottom, GAME_W, rect.bottom);
    const label = isUp ? `⬆ corriente ${Math.round(up / PX_PER_M)} m/s` : vx > 0 ? 'corriente ➡' : '⬅ corriente';
    text(this, GAME_W / 2, rect.y + 16, label, 15, '#dffcff', false).setAlpha(0.6).setDepth(-6);

    const streaks: Phaser.GameObjects.Rectangle[] = [];
    for (let i = 0; i < 14; i++) {
      const sx = Phaser.Math.Between(0, GAME_W);
      const sy = Phaser.Math.Between(rect.y + 30, rect.bottom - 10);
      const r = isUp
        ? this.add.rectangle(sx, sy, 2, 22, 0xffffff, 0.25)
        : this.add.rectangle(sx, sy, 26, 2, 0xffffff, 0.25);
      r.setDepth(-6);
      streaks.push(r);
    }
    this.currents.push({ rect, vx, up, streaks });
  }

  private launcherHeight(): number {
    // El trampolín crece con cada nivel; el resto de lanzadores sale desde cubierta.
    const kind = launcherKind(this.launcherLvl);
    return kind === 'trampoline' ? 70 + this.launcherLvl * 45 : 70;
  }

  private launchStart(): { x: number; y: number } {
    const kind = launcherKind(this.launcherLvl);
    const h = this.launcherHeight();
    if (kind === 'trampoline') return { x: BOAT_X + 110, y: -h - 36 };
    if (kind === 'slingshot') return { x: BOAT_X + 40, y: -120 };
    if (kind === 'catapult') return { x: BOAT_X - 30, y: -110 };
    return { x: BOAT_X + 60, y: -100 };
  }

  private drawBoatAndLauncher(): void {
    const g = this.add.graphics().setDepth(5);
    // Casco del barco
    g.fillStyle(0xc0392b);
    g.fillPoints(
      [
        new Phaser.Geom.Point(BOAT_X - 110, -50),
        new Phaser.Geom.Point(BOAT_X + 110, -50),
        new Phaser.Geom.Point(BOAT_X + 80, 10),
        new Phaser.Geom.Point(BOAT_X - 80, 10),
      ],
      true,
    );
    g.fillStyle(0xffffff);
    g.fillRect(BOAT_X - 104, -50, 208, 8);
    // Cabina
    g.fillStyle(0xf4f1e8);
    g.fillRoundedRect(BOAT_X - 80, -96, 70, 46, 6);
    g.fillStyle(0x7fd3ff);
    g.fillRect(BOAT_X - 70, -86, 22, 16);
    g.fillRect(BOAT_X - 42, -86, 22, 16);

    const kind = launcherKind(this.launcherLvl);
    const h = this.launcherHeight();
    if (kind === 'trampoline') {
      g.fillStyle(0x8e6b3e);
      g.fillRect(BOAT_X + 20, -50 - h + 14, 10, h - 14 + 4);
      g.fillRect(BOAT_X + 60, -50 - h + 14, 10, h - 14 + 4);
      for (let y = -50; y > -50 - h + 20; y -= 30) g.fillRect(BOAT_X + 20, y - 4, 50, 4);
      g.fillStyle(0x3fa7ff);
      g.fillRect(BOAT_X + 20, -h, 120, 10);
    } else if (kind === 'slingshot') {
      g.lineStyle(10, 0x6d4c2a);
      g.lineBetween(BOAT_X + 40, -50, BOAT_X + 40, -90);
      g.lineBetween(BOAT_X + 40, -90, BOAT_X + 10, -140);
      g.lineBetween(BOAT_X + 40, -90, BOAT_X + 70, -140);
      g.lineStyle(4, 0xff4d6d);
      g.lineBetween(BOAT_X + 10, -140, BOAT_X + 40, -115);
      g.lineBetween(BOAT_X + 70, -140, BOAT_X + 40, -115);
    } else if (kind === 'catapult') {
      g.fillStyle(0x6d4c2a);
      g.fillTriangle(BOAT_X - 10, -50, BOAT_X + 30, -50, BOAT_X + 10, -90);
      g.lineStyle(10, 0x8e6b3e);
      g.lineBetween(BOAT_X + 10, -88, BOAT_X - 40, -110);
      g.fillStyle(0x8e6b3e);
      g.fillCircle(BOAT_X - 40, -110, 14);
    } else {
      g.fillStyle(0x2c3e50);
      g.fillCircle(BOAT_X + 30, -60, 22);
      g.save();
      g.fillStyle(0x34495e);
      g.fillPoints(
        [
          new Phaser.Geom.Point(BOAT_X + 20, -70),
          new Phaser.Geom.Point(BOAT_X + 90, -130),
          new Phaser.Geom.Point(BOAT_X + 106, -112),
          new Phaser.Geom.Point(BOAT_X + 40, -52),
        ],
        true,
      );
      g.restore();
    }
  }

  // --------------------------------------------------------------------- HUD

  private buildHud(): void {
    const hud = this.add.container(0, 0).setScrollFactor(0).setDepth(100);
    const top = this.add.graphics();
    top.fillStyle(0x000000, 0.3);
    top.fillRoundedRect(12, 12, GAME_W - 24, 76, 18);
    hud.add(top);

    this.depthText = text(this, 28, 36, '0 m', 30).setOrigin(0, 0.5);
    this.coinText = text(this, GAME_W - 28, 36, '🪙 0', 26, '#ffe066').setOrigin(1, 0.5);
    const o2Label = text(this, 28, 68, 'O₂', 18, '#bff6ff').setOrigin(0, 0.5);
    this.o2Bar = this.add.graphics();
    this.progress = this.add.graphics();
    hud.add([this.depthText, this.coinText, o2Label, this.o2Bar, this.progress]);

    this.hint = text(
      this,
      GAME_W / 2,
      GAME_H - 220,
      `${launcherName(this.launcherLvl)} listo\nToca en el momento justo para saltar`,
      24,
    ).setScrollFactor(0).setDepth(100);

    this.meter = this.add.graphics().setScrollFactor(0).setDepth(100);
    this.drawHud();
  }

  private drawHud(): void {
    const depthM = Math.max(0, Math.floor(this.diver.y / PX_PER_M));
    this.depthText.setText(`${depthM} m`);
    this.coinText.setText(`🪙 ${this.fishCoins}`);

    const frac = Phaser.Math.Clamp(this.oxygen / this.stats.oxygen, 0, 1);
    const w = GAME_W - 110;
    this.o2Bar.clear();
    this.o2Bar.fillStyle(0x0b2540, 0.9);
    this.o2Bar.fillRoundedRect(64, 60, w, 16, 8);
    const color = frac > 0.5 ? 0x5ce1ff : frac > 0.25 ? 0xffc531 : 0xff4d4d;
    this.o2Bar.fillStyle(color);
    if (frac > 0) this.o2Bar.fillRoundedRect(64, 60, Math.max(16, w * frac), 16, 8);

    // Barra lateral de progreso hacia la meta
    const x = GAME_W - 20;
    const y0 = 120;
    const h = 420;
    this.progress.clear();
    this.progress.fillStyle(0x000000, 0.3);
    this.progress.fillRoundedRect(x - 6, y0, 12, h, 6);
    const best = getSave().best[this.levelIdx] ?? 0;
    const bestFrac = Phaser.Math.Clamp(best / this.level.goalM, 0, 1);
    this.progress.fillStyle(0xffe066);
    this.progress.fillRect(x - 10, y0 + h * bestFrac - 1, 20, 3);
    const p = Phaser.Math.Clamp(this.diver.y / this.goalPx, 0, 1);
    this.progress.fillStyle(0xff7a2f);
    this.progress.fillCircle(x, y0 + h * p, 9);
  }

  // ------------------------------------------------------------------- salto

  private launch(): void {
    // Potencia según dónde estaba el medidor: el centro es el punto perfecto.
    const m = (Math.sin(this.meterT * 3.2) + 1) / 2;
    const accuracy = 1 - Math.abs(m - 0.5) * 2;
    this.launchMult = 0.6 + 0.6 * accuracy;
    this.meter.clear();
    const msg = accuracy > 0.85 ? '¡PERFECTO!' : accuracy > 0.55 ? '¡Bien!' : 'Meh...';
    const t = text(this, GAME_W / 2, GAME_H * 0.4, msg, 44, accuracy > 0.85 ? '#ffe066' : '#ffffff')
      .setScrollFactor(0)
      .setDepth(101);
    this.tweens.add({ targets: t, y: t.y - 60, alpha: 0, duration: 1100, onComplete: () => t.destroy() });
    this.hint.setVisible(false);

    const kind = launcherKind(this.launcherLvl);
    // Velocidad de salida visual en el aire (hacia arriba y a la derecha)
    const power = { trampoline: 420, slingshot: 650, catapult: 780, cannon: 950 }[kind];
    this.vy = -power * (0.75 + 0.25 * this.launchMult);
    this.vx = { trampoline: 120, slingshot: 160, catapult: 220, cannon: 200 }[kind];
    this.phase = 'air';
    this.cameras.main.startFollow(this.diver, false, 0.12, 0.12, 0, 0);
    if (kind === 'cannon') {
      this.cameras.main.shake(200, 0.01);
      this.splash(this.diver.x, this.diver.y, 0x888888);
    }
  }

  private enterWater(): void {
    this.phase = 'water';
    // El impulso del lanzador se convierte en velocidad de entrada en el agua
    this.vy = this.stats.launcher * PX_PER_M * this.launchMult;
    this.vx *= 0.3;
    this.splash(this.diver.x, 0, 0xffffff);
    this.cameras.main.startFollow(this.diver, false, 0.1, 0.1, 0, -GAME_H * 0.17);
    this.netRing.setVisible(true);
    this.bubbles.startFollow(this.diver, 0, -20);
    this.bubbles.start();
  }

  private splash(x: number, y: number, color: number): void {
    const p = this.add.particles(x, y, 'dot', {
      speed: { min: 120, max: 320 },
      angle: { min: 200, max: 340 },
      gravityY: 600,
      scale: { start: 1.2, end: 0 },
      tint: color,
      lifespan: 700,
      emitting: false,
    });
    p.setDepth(21);
    p.explode(30);
    this.time.delayedCall(800, () => p.destroy());
  }

  // ------------------------------------------------------------------ bucle

  update(_t: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.05);

    if (this.phase === 'aim') {
      this.meterT += dt;
      this.drawMeter();
    } else if (this.phase === 'air') {
      this.vy += GRAVITY * dt;
      this.diver.x += this.vx * dt;
      this.diver.y += this.vy * dt;
      this.diver.rotation = Math.atan2(this.vy, this.vx) + Math.PI / 2;
      if (this.diver.y >= 0) this.enterWater();
    } else if (this.phase === 'water') {
      this.updateWater(dt);
    }

    this.animateWorld(dt);
    if (this.phase !== 'aim') this.drawHud();
  }

  private drawMeter(): void {
    const m = (Math.sin(this.meterT * 3.2) + 1) / 2;
    const x = 70;
    const y = GAME_H - 140;
    const w = GAME_W - 140;
    this.meter.clear();
    this.meter.fillStyle(0x000000, 0.4);
    this.meter.fillRoundedRect(x - 6, y - 6, w + 12, 40, 14);
    this.meter.fillGradientStyle(0xff4d4d, 0x2ecc71, 0xff4d4d, 0x2ecc71, 1);
    this.meter.fillRect(x, y, w / 2, 28);
    this.meter.fillGradientStyle(0x2ecc71, 0xff4d4d, 0x2ecc71, 0xff4d4d, 1);
    this.meter.fillRect(x + w / 2, y, w / 2, 28);
    this.meter.fillStyle(0xffe066);
    this.meter.fillRect(x + w / 2 - 14, y, 28, 28);
    this.meter.fillStyle(0xffffff);
    this.meter.fillRoundedRect(x + m * w - 5, y - 10, 10, 48, 4);
  }

  private updateWater(dt: number): void {
    // Control lateral: dedo / ratón / flechas
    let targetVx = 0;
    const p = this.input.activePointer;
    if (p.isDown) {
      const dx = p.x - this.diver.x;
      targetVx = Phaser.Math.Clamp(dx * 5, -STEER_SPEED, STEER_SPEED);
    }
    if (this.keys.left.isDown) targetVx = -STEER_SPEED;
    if (this.keys.right.isDown) targetVx = STEER_SPEED;
    this.vx += (targetVx - this.vx) * Math.min(1, dt * 8);

    // El impulso inicial decae hasta la velocidad que da el traje
    const swim = this.stats.suit * PX_PER_M;
    this.vy += (swim - this.vy) * Math.min(1, dt * DRAG);

    // Corrientes
    let cx = 0;
    let cup = 0;
    for (const c of this.currents) {
      if (c.rect.contains(this.diver.x, this.diver.y)) {
        cx += c.vx;
        cup += c.up;
      }
    }

    this.diver.x = Phaser.Math.Clamp(this.diver.x + (this.vx + cx) * dt, 20, GAME_W - 20);
    this.diver.y = Math.max(10, this.diver.y + (this.vy - cup) * dt);
    this.diver.rotation = Math.PI + Phaser.Math.Clamp(-(this.vx + cx) / 900, -0.5, 0.5);

    // Bloqueado por una corriente: lo mostramos
    if (cup > 0 && this.vy - cup < 0 && this.hint.visible === false) {
      this.flashHint('¡La corriente te frena!\nMejora el traje o el lanzador');
    }

    this.netRing.setPosition(this.diver.x, this.diver.y);
    this.maxDepthPx = Math.max(this.maxDepthPx, this.diver.y);

    // Oxígeno
    this.oxygen -= dt;
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);

    // Pesca con la red (capacidad infinita)
    const r = this.stats.net;
    for (const f of this.fishes) {
      if (f.caught) continue;
      if (Phaser.Math.Distance.Between(f.sprite.x, f.sprite.y, this.diver.x, this.diver.y) < r) {
        this.catchFish(f);
      }
    }

    // Medusas
    if (this.hurtTimer <= 0) {
      for (const j of this.jellies) {
        if (Phaser.Math.Distance.Between(j.sprite.x, j.sprite.y, this.diver.x, this.diver.y) < 30) {
          this.oxygen -= 3;
          this.hurtTimer = 1;
          this.cameras.main.shake(160, 0.008);
          this.cameras.main.flash(120, 255, 80, 200);
          this.tweens.add({ targets: this.diver, alpha: 0.3, yoyo: true, repeat: 4, duration: 90 });
          const t = text(this, this.diver.x, this.diver.y - 40, '-3 s O₂', 22, '#ff8ad8').setDepth(30);
          this.tweens.add({ targets: t, y: t.y - 50, alpha: 0, duration: 900, onComplete: () => t.destroy() });
          break;
        }
      }
    }

    if (this.diver.y >= this.goalPx) {
      this.diver.y = this.goalPx;
      this.finish('goal');
    } else if (this.oxygen <= 0) {
      this.oxygen = 0;
      this.finish('oxygen');
    }
  }

  private catchFish(f: Fish): void {
    f.caught = true;
    const value = Math.round(f.def.value * this.level.coinMult);
    this.fishCount++;
    this.fishCoins += value;
    this.tweens.add({
      targets: f.sprite,
      x: this.diver.x,
      y: this.diver.y,
      scale: 0.2,
      alpha: 0,
      duration: 220,
      onComplete: () => f.sprite.destroy(),
    });
    const t = text(this, f.sprite.x, f.sprite.y - 10, `+${value}`, 20, '#ffe066').setDepth(30);
    this.tweens.add({ targets: t, y: t.y - 40, alpha: 0, duration: 700, onComplete: () => t.destroy() });
  }

  private flashHint(msg: string): void {
    this.hint.setText(msg).setY(GAME_H - 160).setVisible(true).setAlpha(1);
    this.tweens.add({
      targets: this.hint,
      alpha: 0,
      delay: 1400,
      duration: 400,
      onComplete: () => this.hint.setVisible(false),
    });
  }

  private animateWorld(dt: number): void {
    const camTop = this.cameras.main.scrollY - 200;
    const camBottom = camTop + GAME_H + 400;
    for (const f of this.fishes) {
      if (f.caught) continue;
      const s = f.sprite;
      if (s.y < camTop || s.y > camBottom) continue;
      s.x += f.vx * dt;
      if (s.x < -30) s.x = GAME_W + 30;
      if (s.x > GAME_W + 30) s.x = -30;
    }
    for (const j of this.jellies) {
      j.t += dt;
      j.sprite.y = j.baseY + Math.sin(j.t * 1.5) * 30;
      j.sprite.scaleY = 1 + Math.sin(j.t * 3) * 0.08;
    }
    for (const c of this.currents) {
      if (c.rect.bottom < camTop || c.rect.y > camBottom) continue;
      for (const s of c.streaks) {
        if (Math.abs(c.vx) > 0) {
          s.x += c.vx * dt * 1.5;
          if (s.x > GAME_W + 20) s.x = -20;
          if (s.x < -20) s.x = GAME_W + 20;
        } else {
          s.y -= c.up * dt * 1.2;
          if (s.y < c.rect.y + 10) s.y = c.rect.bottom - 10;
        }
      }
    }

    // El color del agua se oscurece con la profundidad
    if (this.diver.y > 0) {
      const t = Phaser.Math.Clamp(this.diver.y / this.goalPx, 0, 1);
      const a = Phaser.Display.Color.IntegerToColor(this.level.surface);
      const b = Phaser.Display.Color.IntegerToColor(this.level.deep);
      const c = Phaser.Display.Color.Interpolate.ColorWithColor(a, b, 100, Math.round(t * 100));
      this.cameras.main.setBackgroundColor(Phaser.Display.Color.GetColor(c.r, c.g, c.b));
    }
  }

  // ----------------------------------------------------------------- final

  private finish(reason: 'oxygen' | 'goal'): void {
    if (this.phase === 'over') return;
    this.phase = 'over';
    this.bubbles.stop();
    this.netRing.setVisible(false);

    const depth = Math.floor(this.maxDepthPx / PX_PER_M);
    const reachedGoal = reason === 'goal';
    const result: DiveResult = {
      level: this.levelIdx,
      depth,
      fish: this.fishCount,
      fishCoins: this.fishCoins,
      depthCoins: Math.round((depth / 2) * this.level.coinMult),
      goalCoins: reachedGoal ? this.level.reward : 0,
      reachedGoal,
      reason,
    };

    const msg = reachedGoal ? '¡META ALCANZADA!' : '¡Sin oxígeno!';
    const t = text(this, GAME_W / 2, GAME_H * 0.42, msg, 44, reachedGoal ? '#ffe066' : '#ff8a8a')
      .setScrollFactor(0)
      .setDepth(101);
    t.setScale(0.3);
    this.tweens.add({ targets: t, scale: 1, duration: 400, ease: 'Back.Out' });

    if (!reachedGoal) {
      // El buceador sube flotando
      this.tweens.add({ targets: this.diver, y: this.diver.y - 120, rotation: 0, duration: 1400 });
    } else {
      this.cameras.main.flash(300, 255, 230, 120);
    }
    this.time.delayedCall(1600, () => this.scene.start('Result', result));
  }
}

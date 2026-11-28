import Phaser from 'phaser';
import { audio } from '../audio';
import {
  ENEMIES,
  EnemyDef,
  FISH,
  FishDef,
  GAME_H,
  GAME_W,
  GOLD_FISH,
  HARPOON_AMMO,
  LEVELS,
  LevelDef,
  PX_PER_M,
  Range,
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
  phase: number;
  glow?: Phaser.GameObjects.Image;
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

interface Rock {
  x: number;
  y: number;
  r: number;
}

interface Hazard {
  x: number;
  y: number;
  r: number;
  damage: number;
  label: string;
}

interface Enemy {
  sprite: Phaser.GameObjects.Image;
  def: EnemyDef;
  hp: number;
  vx: number;
  baseY: number;
  t: number;
  retreat: number;
  dead: boolean;
}

interface Pickup {
  sprite: Phaser.GameObjects.Image;
  glow: Phaser.GameObjects.Image;
  kind: 'harpoon' | 'air';
  baseY: number;
  t: number;
  taken: boolean;
}

interface Shot {
  sprite: Phaser.GameObjects.Image;
  vx: number;
  vy: number;
  life: number;
}

export interface DiveResult {
  level: number;
  depth: number;
  fish: number;
  fishCoins: number;
  enemies: number;
  enemyCoins: number;
  depthCoins: number;
  goalCoins: number;
  reachedGoal: boolean;
  reason: 'oxygen' | 'goal';
}

const BOAT_X = 150;
const GRAVITY = 900; // px/s² en el aire
const STEER_SPEED = 320; // px/s lateral máximo
const DRAG = 0.9; // cuán rápido el impulso inicial se convierte en velocidad de buceo
const DIVER_R = 14;
const HARPOON_RANGE = 280;

export class DiveScene extends Phaser.Scene {
  private levelIdx = 0;
  private level!: LevelDef;
  private stats!: Record<UpgradeId, number>;
  private launcherLvl = 0;
  private rnd!: Phaser.Math.RandomDataGenerator;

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
  private enemyCount = 0;
  private enemyCoins = 0;
  private ammo = 0;
  private shootCd = 0;
  private lowO2Beep = 0;
  private inCurrent = false;
  private time0 = 0;

  private fishes: Fish[] = [];
  private jellies: Jelly[] = [];
  private currents: Current[] = [];
  private rocks: Rock[] = [];
  private hazards: Hazard[] = [];
  private enemies: Enemy[] = [];
  private pickups: Pickup[] = [];
  private shots: Shot[] = [];

  private bubbles!: Phaser.GameObjects.Particles.ParticleEmitter;
  private snow!: Phaser.GameObjects.Particles.ParticleEmitter;
  private boat!: Phaser.GameObjects.Container;
  private cliffs!: Phaser.GameObjects.TileSprite;
  private waves!: Phaser.GameObjects.Graphics;
  private kelp!: Phaser.GameObjects.Graphics;
  private dark!: Phaser.GameObjects.Image;
  private startPos = { x: 0, y: 0 };

  // HUD
  private depthText!: Phaser.GameObjects.Text;
  private coinText!: Phaser.GameObjects.Text;
  private ammoText!: Phaser.GameObjects.Text;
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
    // Semilla fija por nivel: el nivel 2 es siempre el mismo nivel 2.
    this.rnd = new Phaser.Math.RandomDataGenerator([`hasta-el-fondo-nivel-${this.levelIdx}`]);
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
    this.enemyCount = 0;
    this.enemyCoins = 0;
    this.ammo = 0;
    this.shootCd = 0;
    this.lowO2Beep = 0;
    this.inCurrent = false;
    this.time0 = 0;
    this.fishes = [];
    this.jellies = [];
    this.currents = [];
    this.rocks = [];
    this.hazards = [];
    this.enemies = [];
    this.pickups = [];
    this.shots = [];
    this.meterT = 0;
  }

  create(): void {
    const cam = this.cameras.main;
    cam.setBounds(0, -1400, GAME_W, this.goalPx + 1400 + GAME_H * 0.5);
    cam.setBackgroundColor(this.level.surface);
    audio.setMusic('dive');
    audio.setDepth(0);

    this.cliffs = this.add
      .tileSprite(0, 0, GAME_W, GAME_H, 'cliffs')
      .setOrigin(0)
      .setScrollFactor(0)
      .setDepth(-9)
      .setTint(this.level.rock)
      .setAlpha(0.45);

    this.drawSkyAndSea();
    this.buildLevel();
    this.drawBoatAndLauncher();

    this.startPos = this.launchStart();
    this.diver = this.add.image(this.startPos.x, this.startPos.y, 'diver').setDepth(20);
    this.netRing = this.add
      .circle(0, 0, this.stats.net)
      .setStrokeStyle(2, 0xffffff, 0.3)
      .setFillStyle(0xffffff, 0.04)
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

    // "Nieve marina": partículas que dan sensación de velocidad al bajar
    this.snow = this.add.particles(0, 0, 'dot', {
      x: { min: 0, max: GAME_W },
      speedY: { min: -12, max: -28 },
      speedX: { min: -6, max: 6 },
      scale: { min: 0.15, max: 0.45 },
      alpha: { start: 0.45, end: 0 },
      lifespan: 9000,
      frequency: 45,
      emitting: false,
    });
    this.snow.setDepth(15);

    this.dark = this.add.image(0, 0, 'vignette').setScale(1.7).setDepth(90).setAlpha(0);

    cam.scrollY = -GAME_H * 0.62;

    this.buildHud();
    this.keys = this.input.keyboard!.createCursorKeys();
    this.input.on('pointerdown', () => {
      if (this.phase === 'aim') this.launch();
    });
    this.input.keyboard!.on('keydown-SPACE', () => {
      if (this.phase === 'aim') this.launch();
    });

    // Nombre del nivel al empezar
    const title = text(this, GAME_W / 2, GAME_H * 0.24, `Nivel ${this.levelIdx + 1}\n${this.level.name}`, 38, '#ffe066')
      .setScrollFactor(0)
      .setDepth(101)
      .setAlpha(0);
    this.tweens.add({ targets: title, alpha: 1, duration: 300, hold: 1300, yoyo: true, onComplete: () => title.destroy() });
  }

  // ------------------------------------------------------------- utilidades

  private rr(r: Range): number {
    return this.rnd.realInRange(r.min, r.max);
  }

  private insideRock(x: number, y: number, pad: number): boolean {
    return this.rocks.some((r) => Phaser.Math.Distance.Between(x, y, r.x, r.y) < r.r + pad);
  }

  /** Busca una x libre de rocas a esa altura. */
  private freeX(y: number, pad: number, margin = 50): number {
    for (let i = 0; i < 12; i++) {
      const x = this.rnd.between(margin, GAME_W - margin);
      if (!this.insideRock(x, y, pad)) return x;
    }
    return GAME_W / 2;
  }

  // ---------------------------------------------------------------- escenario

  private drawSkyAndSea(): void {
    const g = this.add.graphics().setDepth(-10);
    g.fillGradientStyle(0x8fd9ff, 0x8fd9ff, 0xdff5ff, 0xdff5ff, 1);
    g.fillRect(0, -1400, GAME_W, 1408);
    // Sol
    g.fillStyle(0xfff7c0, 0.4);
    g.fillCircle(300, -470, 70);
    g.fillStyle(0xfff3a0);
    g.fillCircle(300, -470, 46);
    // Nubes
    g.fillStyle(0xffffff, 0.9);
    for (const [x, y] of [[90, -760], [330, -900], [470, -560], [140, -380]]) {
      g.fillEllipse(x, y, 110, 34);
      g.fillEllipse(x + 30, y - 14, 70, 34);
      g.fillEllipse(x - 28, y - 6, 60, 26);
    }
    // Rayos de luz bajo el agua
    g.fillStyle(0xffffff, 0.07);
    for (let i = 0; i < 6; i++) {
      const x = 20 + i * 95;
      g.fillTriangle(x, 0, x + 46, 0, x - 80 + i * 22, 900);
    }

    this.waves = this.add.graphics().setDepth(4);

    // Fondo con la meta
    const goal = this.goalPx;
    const sand = this.add.graphics().setDepth(-5);
    sand.fillStyle(0xc9a453);
    sand.fillRect(0, goal + 30, GAME_W, GAME_H);
    sand.fillStyle(0xd8b86a);
    for (let x = 0; x < GAME_W; x += 60) sand.fillEllipse(x + 30, goal + 34, 80, 22);
    sand.fillStyle(0xb08c40);
    for (let i = 0; i < 18; i++) sand.fillCircle(this.rnd.between(0, GAME_W), goal + this.rnd.between(46, 120), this.rnd.between(2, 5));
    // Cofre del tesoro como meta
    const glow = this.add.image(GAME_W / 2, goal, 'glow').setScale(2.4).setTint(0xffe066).setBlendMode(Phaser.BlendModes.ADD).setDepth(91);
    this.tweens.add({ targets: glow, alpha: 0.4, yoyo: true, repeat: -1, duration: 900 });
    sand.fillStyle(0x5e3713);
    sand.fillRoundedRect(GAME_W / 2 - 44, goal - 24, 88, 58, 8);
    sand.fillStyle(0x7a4a1e);
    sand.fillRoundedRect(GAME_W / 2 - 40, goal - 20, 80, 52, 8);
    sand.fillStyle(0xffd23f);
    sand.fillRect(GAME_W / 2 - 40, goal - 2, 80, 6);
    sand.fillRect(GAME_W / 2 - 6, goal - 6, 12, 16);
    sand.fillStyle(0xffe066);
    for (let i = 0; i < 5; i++) sand.fillCircle(GAME_W / 2 - 30 + i * 15, goal - 22, 5);
    text(this, GAME_W / 2, goal - 70, `META ${this.level.goalM} m`, 26, '#ffe066').setDepth(91);

    this.kelp = this.add.graphics().setDepth(-4);

    // Marcas de profundidad cada 25 m
    const mark = this.add.graphics().setDepth(-8);
    for (let m = 25; m < this.level.goalM; m += 25) {
      const y = m * PX_PER_M;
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
    // El orden de generación importa: con la misma semilla sale siempre el mismo nivel.
    this.buildCurrents();
    this.buildRocks();
    this.buildSideDecor();
    this.buildJellies();
    this.buildFish();
    this.buildEnemies();
    this.buildPickups();
  }

  private buildCurrents(): void {
    const c = this.level.currents;
    let y = c.fromM * PX_PER_M;
    while (y < this.goalPx - 200) {
      const h = this.rr(c.heightM) * PX_PER_M;
      let vx = 0;
      let up = 0;
      if (this.rnd.frac() < c.lateralChance) {
        vx = this.rnd.pick([-1, 1]) * this.rr(c.lateralMs) * PX_PER_M;
        up = 0.5 * PX_PER_M;
      } else {
        // Corriente ascendente: si no vas lo bastante rápido, no pasas.
        // Se endurece un poco cuanto más hondo.
        const depthFactor = y / this.goalPx;
        up = (c.upMs.min + (c.upMs.max - c.upMs.min) * (0.5 * depthFactor + 0.5 * this.rnd.frac())) * PX_PER_M;
      }
      this.addCurrent(new Phaser.Geom.Rectangle(0, y, GAME_W, h), vx, up);
      y += h + this.rr(c.gapM) * PX_PER_M;
    }
  }

  private addCurrent(rect: Phaser.Geom.Rectangle, vx: number, up: number): void {
    const bg = this.add.graphics().setDepth(-6);
    const isUp = Math.abs(vx) < 1;
    const col = isUp ? 0x8ff0ff : 0xb4ffcf;
    bg.fillStyle(col, 0.08);
    bg.fillRect(rect.x, rect.y, rect.width, rect.height);
    bg.fillStyle(col, 0.06);
    bg.fillRect(rect.x, rect.y + 6, rect.width, rect.height - 12);
    bg.lineStyle(2, col, 0.22);
    bg.lineBetween(0, rect.y, GAME_W, rect.y);
    bg.lineBetween(0, rect.bottom, GAME_W, rect.bottom);
    const label = isUp ? `⬆ corriente ${Math.round(up / PX_PER_M)} m/s` : vx > 0 ? 'corriente ➡' : '⬅ corriente';
    text(this, GAME_W / 2, rect.y + 16, label, 15, '#dffcff', false).setAlpha(0.6).setDepth(-6);

    const streaks: Phaser.GameObjects.Rectangle[] = [];
    for (let i = 0; i < 16; i++) {
      const sx = this.rnd.between(0, GAME_W);
      const sy = this.rnd.between(rect.y + 30, rect.bottom - 10);
      const len = this.rnd.between(14, 30);
      const r = isUp ? this.add.rectangle(sx, sy, 2, len, 0xffffff, 0.25) : this.add.rectangle(sx, sy, len, 2, 0xffffff, 0.25);
      r.setDepth(-6);
      streaks.push(r);
    }
    this.currents.push({ rect, vx, up, streaks });
  }

  private buildRocks(): void {
    const lv = this.level;
    if (lv.rocksPer100m <= 0) return;
    const count = Math.round((lv.rocksPer100m * lv.goalM) / 100);
    let tries = 0;
    while (this.rocks.length < count && tries < count * 20) {
      tries++;
      const y = this.rnd.between(35 * PX_PER_M, this.goalPx - 40 * PX_PER_M);
      let rock: Rock;
      if (this.rnd.frac() < 0.5) {
        // Saliente pegado a una pared
        const r = this.rnd.between(80, 140);
        rock = { x: this.rnd.pick([-15, GAME_W + 15]), y, r };
      } else {
        const r = this.rnd.between(32, 70);
        rock = { x: this.rnd.between(90, GAME_W - 90), y, r };
      }
      // Siempre debe quedar hueco de sobra para pasar entre rocas
      const blocked = this.rocks.some((o) => Phaser.Math.Distance.Between(o.x, o.y, rock.x, rock.y) < o.r + rock.r + 120);
      if (!blocked) this.rocks.push(rock);
    }

    const g = this.add.graphics().setDepth(12);
    const base = Phaser.Display.Color.IntegerToColor(lv.rock);
    const light = base.clone().lighten(18).color;
    const darker = base.clone().darken(12).color;
    for (const rock of this.rocks) {
      const pts: Phaser.Geom.Point[] = [];
      const n = 14;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const rad = rock.r * this.rnd.realInRange(0.84, 1.08);
        pts.push(new Phaser.Geom.Point(rock.x + Math.cos(a) * rad, rock.y + Math.sin(a) * rad));
      }
      g.fillStyle(darker);
      g.fillPoints(pts.map((p) => new Phaser.Geom.Point(p.x + 3, p.y + 5)), true);
      g.fillStyle(lv.rock);
      g.fillPoints(pts, true);
      g.fillStyle(light, 0.7);
      g.fillEllipse(rock.x - rock.r * 0.2, rock.y - rock.r * 0.45, rock.r * 1.1, rock.r * 0.45);
      g.fillStyle(darker, 0.8);
      for (let i = 0; i < 3; i++) {
        g.fillCircle(
          rock.x + this.rnd.realInRange(-0.5, 0.5) * rock.r,
          rock.y + this.rnd.realInRange(-0.1, 0.6) * rock.r,
          this.rnd.between(3, Math.max(4, rock.r * 0.15)),
        );
      }

      // Coral urticante sobre la roca
      if (this.rnd.frac() < lv.fireCoralChance) {
        const a = -Math.PI / 2 + this.rnd.realInRange(-0.7, 0.7);
        const hx = rock.x + Math.cos(a) * rock.r * 0.92;
        const hy = rock.y + Math.sin(a) * rock.r * 0.92;
        if (hx > 20 && hx < GAME_W - 20) {
          this.drawFireCoral(g, hx, hy);
          this.hazards.push({ x: hx, y: hy - 14, r: 20, damage: 2, label: '¡Coral de fuego!' });
        }
      }
      // Erizo de mar
      if (this.rnd.frac() < lv.urchinChance) {
        const a = this.rnd.realInRange(0, Math.PI * 2);
        const hx = rock.x + Math.cos(a) * rock.r;
        const hy = rock.y + Math.sin(a) * rock.r;
        if (hx > 20 && hx < GAME_W - 20) {
          this.add.image(hx, hy, 'urchin').setDepth(13).setRotation(this.rnd.frac() * 6);
          this.hazards.push({ x: hx, y: hy, r: 16, damage: 2, label: '¡Erizo!' });
        }
      }
    }
  }

  private drawFireCoral(g: Phaser.GameObjects.Graphics, x: number, y: number): void {
    const branch = (bx: number, by: number, ang: number, len: number, w: number, depth: number) => {
      const ex = bx + Math.cos(ang) * len;
      const ey = by + Math.sin(ang) * len;
      g.lineStyle(w, depth % 2 ? 0xff7a2f : 0xff4d3a);
      g.lineBetween(bx, by, ex, ey);
      if (depth > 0) {
        branch(ex, ey, ang - 0.5, len * 0.7, w * 0.7, depth - 1);
        branch(ex, ey, ang + 0.45, len * 0.7, w * 0.7, depth - 1);
      } else {
        g.fillStyle(0xffd23f);
        g.fillCircle(ex, ey, 2.5);
      }
    };
    branch(x, y, -Math.PI / 2, 14, 6, 2);
  }

  private buildSideDecor(): void {
    // Algas en los laterales en todos los niveles; corales de colores en los de arrecife.
    const g = this.add.graphics().setDepth(-3);
    const colors = [0xff6fa8, 0xb57bff, 0xffc94d, 0x5ce1c4, 0xff8a5c];
    for (let y = 300; y < this.goalPx; y += this.rnd.between(90, 170)) {
      const left = this.rnd.frac() < 0.5;
      const x = left ? this.rnd.between(0, 30) : GAME_W - this.rnd.between(0, 30);
      if (this.insideRock(x, y, 10)) continue;
      if (this.level.reef && this.rnd.frac() < 0.6) {
        const col = this.rnd.pick(colors);
        const dir = left ? 1 : -1;
        if (this.rnd.frac() < 0.5) {
          // Coral abanico
          g.fillStyle(col, 0.85);
          g.slice(x, y, this.rnd.between(22, 36), left ? -Math.PI / 2 : Math.PI / 2, left ? Math.PI / 2 : (3 * Math.PI) / 2, false);
          g.fillPath();
        } else {
          // Coral de ramas
          g.lineStyle(5, col, 0.9);
          for (let i = 0; i < 4; i++) {
            const a = (dir > 0 ? 0 : Math.PI) + this.rnd.realInRange(-0.8, 0.8);
            const l = this.rnd.between(14, 30);
            g.lineBetween(x, y, x + Math.cos(a) * l, y + Math.sin(a) * l);
            g.fillStyle(col);
            g.fillCircle(x + Math.cos(a) * l, y + Math.sin(a) * l, 3.5);
          }
        }
      } else {
        // Alga
        const h = this.rnd.between(40, 90);
        g.lineStyle(4, 0x2f9e5a, 0.6);
        g.beginPath();
        g.moveTo(x, y);
        for (let i = 1; i <= 6; i++) g.lineTo(x + Math.sin(i * 1.3) * 6, y - (h * i) / 6);
        g.strokePath();
      }
    }
  }

  private buildJellies(): void {
    const j = this.level.jellies;
    if (!j) return;
    for (let y = j.fromM * PX_PER_M; y < this.goalPx - 80; y += this.rr(j.gapM) * PX_PER_M) {
      const x = this.freeX(y, 40, 40);
      const s = this.add.image(x, y, 'jelly').setDepth(11);
      this.jellies.push({ sprite: s, baseY: y, t: this.rnd.frac() * 6 });
    }
  }

  private buildFish(): void {
    for (let y = 120; y < this.goalPx - 40; y += this.rnd.between(45, 85)) {
      const depthM = y / PX_PER_M;
      const pool = FISH.filter((f) => f.minDepth <= depthM);
      // los peces más valiosos disponibles salen con más frecuencia
      const idx = Math.min(pool.length - 1, Math.floor(Math.pow(this.rnd.frac(), 0.6) * pool.length));
      const def = this.rnd.frac() < this.level.goldChance ? GOLD_FISH : pool[idx];
      const dir = this.rnd.pick([-1, 1]);
      const s = this.add.image(this.rnd.between(30, GAME_W - 30), y, def.key).setDepth(10);
      s.setFlipX(dir < 0);
      const fish: Fish = { sprite: s, def, vx: dir * def.speed * this.rnd.realInRange(0.7, 1.3), caught: false, phase: this.rnd.frac() * 6 };
      // Los peces con luz propia brillan en la oscuridad
      if (def.key === 'fish4' || def.key === 'fish5' || def === GOLD_FISH) {
        fish.glow = this.add
          .image(s.x, s.y, 'glow')
          .setTint(def === GOLD_FISH ? 0xffd700 : 0x9ff7ff)
          .setBlendMode(Phaser.BlendModes.ADD)
          .setAlpha(def === GOLD_FISH ? 0.6 : 0.45)
          .setScale(def === GOLD_FISH ? 0.7 : 0.5)
          .setDepth(91);
      }
      this.fishes.push(fish);
    }
  }

  private buildEnemies(): void {
    for (const spec of this.level.enemies) {
      const def = ENEMIES[spec.kind];
      const span = this.level.goalM - 40 - spec.fromM;
      const count = Math.max(1, Math.round((spec.per100m * span) / 100));
      for (let i = 0; i < count; i++) {
        const y = this.rnd.between(spec.fromM * PX_PER_M, this.goalPx - 40 * PX_PER_M);
        const dir = this.rnd.pick([-1, 1]);
        const x = this.rnd.between(0, GAME_W);
        const s = this.add.image(x, y, def.key).setDepth(14).setFlipX(dir < 0);
        this.enemies.push({ sprite: s, def, hp: def.hp, vx: dir * def.speed * this.rnd.realInRange(0.85, 1.15), baseY: y, t: this.rnd.frac() * 6, retreat: 0, dead: false });
      }
    }
  }

  private buildPickups(): void {
    const lv = this.level;
    if (lv.harpoonGapM > 0 && lv.enemies.length > 0) {
      const first = Math.min(...lv.enemies.map((e) => e.fromM));
      for (let m = Math.max(20, first - 25); m < lv.goalM - 30; m += lv.harpoonGapM) {
        const y = (m + this.rnd.between(-8, 8)) * PX_PER_M;
        this.addPickup('harpoon', this.freeX(y, 40, 70), y);
      }
    }
    const airCount = Math.round((lv.airPer100m * lv.goalM) / 100);
    for (let i = 0; i < airCount; i++) {
      const y = this.rnd.between(40 * PX_PER_M, this.goalPx - 20 * PX_PER_M);
      this.addPickup('air', this.freeX(y, 30, 50), y);
    }
  }

  private addPickup(kind: 'harpoon' | 'air', x: number, y: number): void {
    const glow = this.add
      .image(x, y, 'glow')
      .setTint(kind === 'harpoon' ? 0xffe066 : 0x9ff0ff)
      .setBlendMode(Phaser.BlendModes.ADD)
      .setAlpha(0.5)
      .setDepth(91);
    const sprite = this.add.image(x, y, kind === 'harpoon' ? 'harpoonItem' : 'airBubble').setDepth(16);
    this.pickups.push({ sprite, glow, kind, baseY: y, t: this.rnd.frac() * 6, taken: false });
  }

  private launcherHeight(): number {
    // El trampolín crece con cada nivel; el resto de lanzadores sale desde cubierta.
    const kind = launcherKind(this.launcherLvl);
    return kind === 'trampoline' ? 70 + this.launcherLvl * 45 : 70;
  }

  private launchStart(): { x: number; y: number } {
    const kind = launcherKind(this.launcherLvl);
    const h = this.launcherHeight();
    if (kind === 'trampoline') return { x: BOAT_X + 110, y: -h - 38 };
    if (kind === 'slingshot') return { x: BOAT_X + 40, y: -120 };
    if (kind === 'catapult') return { x: BOAT_X - 40, y: -132 };
    return { x: BOAT_X + 60, y: -100 };
  }

  private drawBoatAndLauncher(): void {
    const g = this.add.graphics();
    // Casco del barco
    g.fillStyle(0x9e2b20);
    g.fillPoints(
      [
        new Phaser.Geom.Point(BOAT_X - 112, -52),
        new Phaser.Geom.Point(BOAT_X + 112, -52),
        new Phaser.Geom.Point(BOAT_X + 82, 12),
        new Phaser.Geom.Point(BOAT_X - 82, 12),
      ],
      true,
    );
    g.fillStyle(0xc0392b);
    g.fillPoints(
      [
        new Phaser.Geom.Point(BOAT_X - 108, -50),
        new Phaser.Geom.Point(BOAT_X + 108, -50),
        new Phaser.Geom.Point(BOAT_X + 86, -6),
        new Phaser.Geom.Point(BOAT_X - 86, -6),
      ],
      true,
    );
    g.fillStyle(0xffffff);
    g.fillRect(BOAT_X - 104, -50, 208, 8);
    g.fillStyle(0xffffff, 0.9);
    for (let i = 0; i < 3; i++) g.fillCircle(BOAT_X - 50 + i * 40, -26, 5);
    // Cabina
    g.fillStyle(0xf4f1e8);
    g.fillRoundedRect(BOAT_X - 80, -98, 72, 48, 6);
    g.fillStyle(0x2f6fa8);
    g.fillRect(BOAT_X - 84, -104, 80, 8);
    g.fillStyle(0x7fd3ff);
    g.fillRect(BOAT_X - 70, -88, 22, 16);
    g.fillRect(BOAT_X - 42, -88, 22, 16);
    // Bandera
    g.lineStyle(3, 0x555555);
    g.lineBetween(BOAT_X - 44, -104, BOAT_X - 44, -150);
    g.fillStyle(0xffd23f);
    g.fillTriangle(BOAT_X - 44, -150, BOAT_X - 44, -132, BOAT_X - 18, -141);

    const kind = launcherKind(this.launcherLvl);
    const h = this.launcherHeight();
    if (kind === 'trampoline') {
      g.fillStyle(0x8e6b3e);
      g.fillRect(BOAT_X + 20, -50 - h + 14, 10, h - 14 + 4);
      g.fillRect(BOAT_X + 60, -50 - h + 14, 10, h - 14 + 4);
      for (let y = -50; y > -50 - h + 20; y -= 30) g.fillRect(BOAT_X + 20, y - 4, 50, 4);
      g.fillStyle(0x3fa7ff);
      g.fillRect(BOAT_X + 20, -h, 120, 10);
      g.fillStyle(0xffffff, 0.4);
      g.fillRect(BOAT_X + 20, -h, 120, 3);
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
      g.fillStyle(0xffd23f);
      g.fillCircle(BOAT_X + 30, -60, 6);
    }
    this.boat = this.add.container(0, 0, [g]).setDepth(5);
    this.tweens.add({ targets: this.boat, y: 5, duration: 1300, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
  }

  // --------------------------------------------------------------------- HUD

  private buildHud(): void {
    const hud = this.add.container(0, 0).setScrollFactor(0).setDepth(100);
    const top = this.add.graphics();
    top.fillStyle(0x000000, 0.35);
    top.fillRoundedRect(12, 12, GAME_W - 24, 76, 18);
    hud.add(top);

    this.depthText = text(this, 28, 36, '0 m', 30).setOrigin(0, 0.5);
    this.coinText = text(this, GAME_W - 28, 36, '🪙 0', 26, '#ffe066').setOrigin(1, 0.5);
    this.ammoText = text(this, GAME_W / 2 + 20, 36, '', 22, '#ffe066').setOrigin(0.5);
    const o2Label = text(this, 28, 68, 'O₂', 18, '#bff6ff').setOrigin(0, 0.5);
    this.o2Bar = this.add.graphics();
    this.progress = this.add.graphics();
    hud.add([this.depthText, this.coinText, this.ammoText, o2Label, this.o2Bar, this.progress]);

    this.hint = text(this, GAME_W / 2, GAME_H - 220, `${launcherName(this.launcherLvl)} listo\nToca en el momento justo para saltar`, 24)
      .setScrollFactor(0)
      .setDepth(100);

    this.meter = this.add.graphics().setScrollFactor(0).setDepth(100);
    this.drawHud();
  }

  private drawHud(): void {
    const depthM = Math.max(0, Math.floor(this.diver.y / PX_PER_M));
    this.depthText.setText(`${depthM} m`);
    this.coinText.setText(`🪙 ${this.fishCoins + this.enemyCoins}`);
    this.ammoText.setText(this.ammo > 0 ? `🔱 ×${this.ammo}` : '');

    const frac = Phaser.Math.Clamp(this.oxygen / this.stats.oxygen, 0, 1);
    const w = GAME_W - 110;
    this.o2Bar.clear();
    this.o2Bar.fillStyle(0x0b2540, 0.9);
    this.o2Bar.fillRoundedRect(64, 60, w, 16, 8);
    const low = frac <= 0.25;
    const color = frac > 0.5 ? 0x5ce1ff : !low ? 0xffc531 : 0xff4d4d;
    this.o2Bar.fillStyle(color, low ? 0.6 + 0.4 * Math.sin(this.time0 * 12) : 1);
    if (frac > 0) this.o2Bar.fillRoundedRect(64, 60, Math.max(16, w * frac), 16, 8);
    this.o2Bar.fillStyle(0xffffff, 0.25);
    if (frac > 0) this.o2Bar.fillRoundedRect(68, 62, Math.max(8, w * frac - 8), 5, 3);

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
    this.progress.fillStyle(0xffd23f);
    this.progress.fillRect(x - 8, y0 + h - 4, 16, 8);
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
    audio.launch(kind);
    if (accuracy > 0.85) audio.perfect();
    // Velocidad de salida visual en el aire (hacia arriba y a la derecha)
    const power = { trampoline: 420, slingshot: 650, catapult: 780, cannon: 950 }[kind];
    this.vy = -power * (0.75 + 0.25 * this.launchMult);
    this.vx = { trampoline: 120, slingshot: 160, catapult: 220, cannon: 200 }[kind];
    this.phase = 'air';
    this.cameras.main.startFollow(this.diver, false, 0.12, 0.12, 0, 0);
    if (kind === 'cannon') {
      this.cameras.main.shake(200, 0.01);
      this.splash(this.diver.x, this.diver.y, 0x888888, 25);
    }
  }

  private enterWater(): void {
    this.phase = 'water';
    // El impulso del lanzador se convierte en velocidad de entrada en el agua
    this.vy = this.stats.launcher * PX_PER_M * this.launchMult;
    this.vx *= 0.3;
    this.splash(this.diver.x, 0, 0xffffff, 40);
    audio.splash();
    this.cameras.main.startFollow(this.diver, false, 0.1, 0.1, 0, -GAME_H * 0.17);
    this.netRing.setVisible(true);
    this.bubbles.startFollow(this.diver, 0, -20);
    this.bubbles.start();
    this.snow.start();
    // Burbujas de la zambullida
    this.bubbles.explode(16, this.diver.x, 10);
  }

  private splash(x: number, y: number, color: number, n: number): void {
    const p = this.add.particles(x, y, 'dot', {
      speed: { min: 120, max: 340 },
      angle: { min: 200, max: 340 },
      gravityY: 700,
      scale: { start: 1.3, end: 0 },
      tint: color,
      lifespan: 800,
      emitting: false,
    });
    p.setDepth(21);
    p.explode(n);
    this.time.delayedCall(900, () => p.destroy());
  }

  // ------------------------------------------------------------------ bucle

  update(_t: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.05);
    this.time0 += dt;

    if (this.phase === 'aim') {
      this.meterT += dt;
      this.drawMeter();
      this.diver.y = this.startPos.y + this.boat.y;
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
    const nowInCurrent = cx !== 0 || cup > PX_PER_M;
    if (nowInCurrent && !this.inCurrent) audio.current();
    this.inCurrent = nowInCurrent;

    this.diver.x = Phaser.Math.Clamp(this.diver.x + (this.vx + cx) * dt, 20, GAME_W - 20);
    this.diver.y = Math.max(10, this.diver.y + (this.vy - cup) * dt);

    // Rocas: no se atraviesan, hay que rodearlas
    for (const r of this.rocks) {
      const dx = this.diver.x - r.x;
      const dy = this.diver.y - r.y;
      const d = Math.hypot(dx, dy);
      const min = r.r + DIVER_R;
      if (d < min && d > 0.01) {
        this.diver.x = r.x + (dx / d) * min;
        this.diver.y = r.y + (dy / d) * min;
        // Resbala por la roca en vez de quedarse clavado encima
        if (dy < 0) this.diver.x += (dx >= 0 ? 1 : -1) * Math.max(260, this.vy) * dt;
      }
    }
    this.diver.x = Phaser.Math.Clamp(this.diver.x, 20, GAME_W - 20);

    const kick = Math.sin(this.time0 * 10) * 0.06;
    this.diver.rotation = Math.PI + Phaser.Math.Clamp(-(this.vx + cx) / 900, -0.5, 0.5) + kick;

    // Bloqueado por una corriente: lo mostramos
    if (cup > 0 && this.vy - cup < 0 && this.hint.visible === false) {
      this.flashHint('¡La corriente te frena!\nMejora el traje o el lanzador');
    }

    this.netRing.setPosition(this.diver.x, this.diver.y);
    this.maxDepthPx = Math.max(this.maxDepthPx, this.diver.y);

    // Oxígeno
    this.oxygen -= dt;
    this.hurtTimer = Math.max(0, this.hurtTimer - dt);
    if (this.oxygen / this.stats.oxygen < 0.25) {
      this.lowO2Beep -= dt;
      if (this.lowO2Beep <= 0) {
        audio.lowO2();
        this.lowO2Beep = 0.8;
      }
    }

    // Pesca con la red (capacidad infinita)
    const r = this.stats.net;
    for (const f of this.fishes) {
      if (f.caught) continue;
      if (Phaser.Math.Distance.Between(f.sprite.x, f.sprite.y, this.diver.x, this.diver.y) < r) this.catchFish(f);
    }

    // Objetos que se recogen
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      if (Phaser.Math.Distance.Between(pk.sprite.x, pk.sprite.y, this.diver.x, this.diver.y) < 36) this.takePickup(pk);
    }

    // Peligros fijos
    if (this.hurtTimer <= 0) {
      for (const h of this.hazards) {
        if (Phaser.Math.Distance.Between(h.x, h.y, this.diver.x, this.diver.y) < h.r + DIVER_R) {
          this.hurt(h.damage, h.label);
          break;
        }
      }
    }
    if (this.hurtTimer <= 0) {
      for (const j of this.jellies) {
        if (Phaser.Math.Distance.Between(j.sprite.x, j.sprite.y, this.diver.x, this.diver.y) < 30) {
          this.hurt(3, '¡Medusa!');
          break;
        }
      }
    }

    this.updateEnemies(dt, true);
    this.updateHarpoon(dt);

    // Oscuridad en los niveles profundos
    if (this.level.darkness > 0) {
      const f = Phaser.Math.Clamp((this.diver.y / this.goalPx) * 1.4, 0, 1);
      this.dark.setPosition(this.diver.x, this.diver.y).setAlpha(this.level.darkness * f);
    }
    audio.setDepth(this.diver.y / this.goalPx);

    if (this.diver.y >= this.goalPx) {
      this.diver.y = this.goalPx;
      this.finish('goal');
    } else if (this.oxygen <= 0) {
      this.oxygen = 0;
      this.finish('oxygen');
    }
  }

  private hurt(seconds: number, label: string, bite = false): void {
    this.oxygen -= seconds;
    this.hurtTimer = 1.2;
    if (bite) audio.bite();
    else audio.hurt();
    this.cameras.main.shake(bite ? 260 : 160, bite ? 0.014 : 0.008);
    this.cameras.main.flash(120, 255, 60, 60);
    this.tweens.add({ targets: this.diver, alpha: 0.3, yoyo: true, repeat: 5, duration: 90, onComplete: () => this.diver.setAlpha(1) });
    this.bubbles.explode(10, this.diver.x, this.diver.y);
    const t = text(this, this.diver.x, this.diver.y - 44, `${label}\n-${seconds} s O₂`, 20, '#ff8ad8').setDepth(30);
    this.tweens.add({ targets: t, y: t.y - 50, alpha: 0, duration: 1000, onComplete: () => t.destroy() });
  }

  private catchFish(f: Fish): void {
    f.caught = true;
    const value = Math.round(f.def.value * this.level.coinMult);
    this.fishCount++;
    this.fishCoins += value;
    if (f.def === GOLD_FISH) audio.gold();
    else audio.catchFish(f.def.value);
    f.glow?.destroy();
    this.tweens.add({
      targets: f.sprite,
      x: this.diver.x,
      y: this.diver.y,
      scale: 0.2,
      alpha: 0,
      duration: 220,
      onComplete: () => f.sprite.destroy(),
    });
    const t = text(this, f.sprite.x, f.sprite.y - 10, `+${value}`, f.def === GOLD_FISH ? 28 : 20, '#ffe066').setDepth(30);
    this.tweens.add({ targets: t, y: t.y - 40, alpha: 0, duration: 700, onComplete: () => t.destroy() });
  }

  private takePickup(pk: Pickup): void {
    pk.taken = true;
    pk.glow.destroy();
    this.tweens.add({ targets: pk.sprite, scale: 1.8, alpha: 0, duration: 250, onComplete: () => pk.sprite.destroy() });
    let msg: string;
    if (pk.kind === 'harpoon') {
      this.ammo += HARPOON_AMMO;
      audio.pickup();
      msg = `¡Arpón! ×${HARPOON_AMMO}\nDispara solo a los enemigos cercanos`;
    } else {
      this.oxygen = Math.min(this.stats.oxygen, this.oxygen + 5);
      audio.air();
      msg = '+5 s O₂';
    }
    const t = text(this, this.diver.x, this.diver.y - 50, msg, 20, pk.kind === 'harpoon' ? '#ffe066' : '#9ff0ff').setDepth(30);
    this.tweens.add({ targets: t, y: t.y - 50, alpha: 0, duration: 1400, onComplete: () => t.destroy() });
  }

  private updateEnemies(dt: number, active: boolean): void {
    const camTop = this.cameras.main.scrollY - 500;
    const camBottom = camTop + GAME_H + 1000;
    for (const e of this.enemies) {
      if (e.dead) continue;
      const s = e.sprite;
      if (s.y < camTop || s.y > camBottom) continue;
      e.t += dt;
      const dxD = this.diver.x - s.x;
      const dyD = this.diver.y - s.y;
      const dist = Math.hypot(dxD, dyD);

      if (e.retreat > 0) {
        // Se aleja tras morder
        e.retreat -= dt;
        const dir = dxD > 0 ? -1 : 1;
        s.x += dir * e.def.speed * 1.6 * dt;
        s.setFlipX(dir < 0);
      } else if (active && e.def.chaseRange > 0 && dist < e.def.chaseRange) {
        // Persigue al buceador
        s.x += (dxD / dist) * e.def.chaseSpeed * dt;
        s.y += (dyD / dist) * e.def.chaseSpeed * 0.85 * dt;
        s.setFlipX(dxD < 0);
      } else {
        // Patrulla de lado a lado
        s.x += e.vx * dt;
        if (s.x < -160) s.x = GAME_W + 160;
        if (s.x > GAME_W + 160) s.x = -160;
        s.y += (e.baseY + Math.sin(e.t * 1.2) * 14 - s.y) * Math.min(1, dt * 1.5);
        s.setFlipX(e.vx < 0);
      }
      s.rotation = Math.sin(e.t * 6) * 0.03;

      // El "frente" del enemigo es donde está la boca: mejor sensación al morder
      if (active && this.hurtTimer <= 0 && e.retreat <= 0 && dist < e.def.r + DIVER_R) {
        this.hurt(e.def.damage, `¡${e.def.name}!`, true);
        e.retreat = 1.6;
      }
    }
  }

  private updateHarpoon(dt: number): void {
    this.shootCd = Math.max(0, this.shootCd - dt);
    if (this.ammo > 0 && this.shootCd <= 0) {
      let target: Enemy | null = null;
      let best = HARPOON_RANGE;
      for (const e of this.enemies) {
        if (e.dead) continue;
        const d = Phaser.Math.Distance.Between(e.sprite.x, e.sprite.y, this.diver.x, this.diver.y);
        if (d < best) {
          best = d;
          target = e;
        }
      }
      if (target) {
        const ang = Phaser.Math.Angle.Between(this.diver.x, this.diver.y, target.sprite.x, target.sprite.y);
        const sp = 950;
        const s = this.add.image(this.diver.x, this.diver.y, 'harpoonShot').setRotation(ang).setDepth(22);
        this.shots.push({ sprite: s, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: 0.5 });
        this.ammo--;
        this.shootCd = 0.45;
        audio.shoot();
      }
    }

    for (const sh of this.shots) {
      sh.life -= dt;
      sh.sprite.x += sh.vx * dt;
      sh.sprite.y += sh.vy * dt;
      if (sh.life <= 0) continue;
      for (const e of this.enemies) {
        if (e.dead) continue;
        if (Phaser.Math.Distance.Between(sh.sprite.x, sh.sprite.y, e.sprite.x, e.sprite.y) < e.def.r + 10) {
          sh.life = 0;
          this.damageEnemy(e);
          break;
        }
      }
    }
    this.shots = this.shots.filter((sh) => {
      if (sh.life > 0) return true;
      sh.sprite.destroy();
      return false;
    });
  }

  private damageEnemy(e: Enemy): void {
    e.hp--;
    e.sprite.setTintFill(0xffffff);
    this.time.delayedCall(80, () => e.sprite.clearTint());
    if (e.hp > 0) {
      audio.hit();
      e.retreat = 0.6;
      const t = text(this, e.sprite.x, e.sprite.y - 40, `${'♥'.repeat(e.hp)}`, 20, '#ff6b6b').setDepth(30);
      this.tweens.add({ targets: t, y: t.y - 30, alpha: 0, duration: 700, onComplete: () => t.destroy() });
      return;
    }
    e.dead = true;
    audio.kill();
    const coins = Math.round(e.def.coins * this.level.coinMult);
    this.enemyCount++;
    this.enemyCoins += coins;
    this.tweens.add({
      targets: e.sprite,
      y: e.sprite.y - 80,
      alpha: 0,
      rotation: Math.PI,
      duration: 1200,
      onComplete: () => e.sprite.destroy(),
    });
    const t = text(this, e.sprite.x, e.sprite.y - 30, `¡Derrotado!\n+${coins}`, 24, '#7dffb0').setDepth(30);
    this.tweens.add({ targets: t, y: t.y - 60, alpha: 0, duration: 1300, onComplete: () => t.destroy() });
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
    const cam = this.cameras.main;
    const camTop = cam.scrollY - 200;
    const camBottom = camTop + GAME_H + 400;

    for (const f of this.fishes) {
      if (f.caught) continue;
      const s = f.sprite;
      if (s.y < camTop || s.y > camBottom) continue;
      s.x += f.vx * dt;
      if (s.x < -30) s.x = GAME_W + 30;
      if (s.x > GAME_W + 30) s.x = -30;
      s.scaleY = 1 + Math.sin(this.time0 * 9 + f.phase) * 0.07;
      s.rotation = Math.sin(this.time0 * 4 + f.phase) * 0.06;
      f.glow?.setPosition(s.x, s.y);
    }
    for (const j of this.jellies) {
      j.t += dt;
      j.sprite.y = j.baseY + Math.sin(j.t * 1.5) * 30;
      j.sprite.scaleY = 1 + Math.sin(j.t * 3) * 0.08;
    }
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      pk.t += dt;
      pk.sprite.y = pk.baseY + Math.sin(pk.t * 2) * 6;
      pk.glow.setPosition(pk.sprite.x, pk.sprite.y).setScale(0.8 + Math.sin(pk.t * 4) * 0.1);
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
    if (this.phase !== 'water') this.updateEnemies(dt, false);

    // Acantilados del fondo con parallax (solo bajo el agua)
    const top = Math.max(0, -cam.scrollY);
    const h = GAME_H - top;
    this.cliffs.setVisible(h > 0);
    if (h > 0) {
      this.cliffs.setPosition(0, top);
      this.cliffs.setSize(GAME_W, h);
      this.cliffs.tilePositionY = (cam.scrollY + top) * 0.5;
    }

    // Olas en la superficie
    if (cam.scrollY < 80) {
      const g = this.waves;
      g.clear();
      const pts: Phaser.Geom.Point[] = [];
      for (let x = 0; x <= GAME_W; x += 12) pts.push(new Phaser.Geom.Point(x, Math.sin(x * 0.03 + this.time0 * 2.2) * 5 + Math.sin(x * 0.07 - this.time0 * 1.3) * 2));
      g.fillStyle(this.level.surface);
      g.fillPoints([...pts, new Phaser.Geom.Point(GAME_W, 40), new Phaser.Geom.Point(0, 40)], true);
      g.lineStyle(3, 0xffffff, 0.7);
      g.strokePoints(pts);
    }

    // Algas del fondo meciéndose
    if (this.goalPx - cam.scrollY < GAME_H + 100) {
      const g = this.kelp;
      g.clear();
      for (let i = 0; i < 9; i++) {
        const bx = 20 + i * 62 + (i % 2) * 14;
        if (Math.abs(bx - GAME_W / 2) < 60) continue;
        const hgt = 70 + ((i * 37) % 60);
        g.lineStyle(6, i % 2 ? 0x2f9e5a : 0x3fbf6e, 0.9);
        g.beginPath();
        g.moveTo(bx, this.goalPx + 34);
        for (let k = 1; k <= 8; k++) {
          const sway = Math.sin(this.time0 * 1.6 + i + k * 0.5) * k * 1.6;
          g.lineTo(bx + sway, this.goalPx + 34 - (hgt * k) / 8);
        }
        g.strokePath();
      }
    }

    // La nieve marina nace por debajo de la pantalla
    this.snow.setPosition(0, cam.scrollY + GAME_H + 10);

    // El color del agua se oscurece con la profundidad
    if (this.diver.y > 0) {
      const t = Phaser.Math.Clamp(this.diver.y / this.goalPx, 0, 1);
      const a = Phaser.Display.Color.IntegerToColor(this.level.surface);
      const b = Phaser.Display.Color.IntegerToColor(this.level.deep);
      const c = Phaser.Display.Color.Interpolate.ColorWithColor(a, b, 100, Math.round(t * 100));
      cam.setBackgroundColor(Phaser.Display.Color.GetColor(c.r, c.g, c.b));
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
      enemies: this.enemyCount,
      enemyCoins: this.enemyCoins,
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
      audio.outOfAir();
      // El buceador sube flotando
      this.tweens.add({ targets: this.diver, y: this.diver.y - 120, rotation: 0, duration: 1400 });
    } else {
      audio.goal();
      this.cameras.main.flash(300, 255, 230, 120);
      const p = this.add.particles(this.diver.x, this.diver.y, 'coin', {
        speed: { min: 150, max: 380 },
        angle: { min: 200, max: 340 },
        gravityY: 500,
        scale: { start: 1, end: 0.4 },
        lifespan: 1400,
        emitting: false,
      });
      p.setDepth(95);
      p.explode(40);
    }
    this.time.delayedCall(1700, () => this.scene.start('Result', result));
  }
}

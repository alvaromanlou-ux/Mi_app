import Phaser from 'phaser';
import { arenaBtn, controls, inJoyZone } from '../controls';
import { audio } from '../audio';
import { ENEMIES, GAME_H, GAME_W, LEVELS, PX_PER_M, RES, UPGRADES } from '../config';
import { GRAD, label, lt, modal, pill, pinToScreen } from '../kit';
import { cosmeticColor } from '../meta';
import { Diver3D } from '../models3d';
import { currentEquip, getMeta, getSave, getSettings, persist, vibrate } from '../save';
import { setupCamera } from '../ui';
import { World3D } from '../three3d';
import type { DiveResult } from './DiveScene';
import { PolarBearModel } from '../bosses3d';

/**
 * Cueva de hielo de Nanuk, el oso polar (jefe final del Mar de Hielo).
 * La cueva no está llena de agua: arriba hay aire y un témpano flotando donde vive el oso.
 * Nanuk se tira al agua a por ti (mordiscos y zarpazos), caza peces y los lanza a su témpano;
 * de vez en cuando sube a comérselos y recarga su escudo. Arma: arpón-ancla.
 */

const WW = 1600;
const WH = 1400;
const GATE_X = 420;
const WATER_Y = 430;
const MAX_HP = 24;
const MAX_SHIELD = 6;
const DIVER_R = 15;
const BEAR_L = 220;
const BEAR_H = 110;
const PILE_MAX = 9;
let BTN = arenaBtn();
const PAUSE = { x: 40, y: 122 };

function ceilAt(x: number): number {
  const main = 90 + 30 * Math.sin(x * 0.007) + 18 * Math.sin(x * 0.019 + 2);
  const ante = 780 + 12 * Math.sin(x * 0.03);
  if (x < GATE_X) return ante;
  if (x < GATE_X + 160) {
    const f = (x - GATE_X) / 160;
    const e = f * f * (3 - 2 * f);
    return ante + (main - ante) * e;
  }
  return main;
}
function floorAt(x: number): number {
  return 1290 + 16 * Math.sin(x * 0.008) + 9 * Math.sin(x * 0.023);
}

type BState = 'idle' | 'onIce' | 'paw' | 'dive' | 'swim' | 'hunt' | 'toss' | 'biteWind' | 'bite' | 'swipeWind' | 'swipe' | 'leapGo' | 'leap' | 'return' | 'climb' | 'eat' | 'fall' | 'stunned' | 'dying';

interface Fish {
  x: number;
  y: number;
  vx: number;
  vy: number;
  tx: number;
  ty: number;
  t: number;
}

export class PolarArenaScene extends Phaser.Scene {
  private carry!: DiveResult;
  private world!: World3D;
  private diver!: Diver3D;
  private bear!: PolarBearModel;
  private g!: Phaser.GameObjects.Graphics;
  private floeG!: Phaser.GameObjects.Graphics;
  private fx!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Graphics;
  private pedestalG!: Phaser.GameObjects.Graphics;
  private bubbles!: Phaser.GameObjects.Particles.ParticleEmitter;
  private hudItems: Phaser.GameObjects.GameObject[] = [];
  private btnIcon!: Phaser.GameObjects.Text;

  // Buceador
  private px = 110;
  private py = 1000;
  private vx = 0;
  private vy = 0;
  private facing = 0;
  private kick = 0;
  private oxygen = 30;
  private maxO2 = 30;
  private speed = 60;
  private armor = 1;
  private hurtT = 0;
  private flash = 0;
  private knock: { vx: number; vy: number; t: number } | null = null;
  private hasWeapon = false;
  private harpoonCd = 0;
  private harpoon: { x: number; y: number; vx: number; vy: number; life: number } | null = null;
  private rope: { x: number; y: number; t: number } | null = null;
  private breathHint = false;
  private joyPtr: Phaser.Input.Pointer | null = null;
  private joyO = { x: 0, y: 0 };
  private joy = { x: 0, y: 0 };
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  // Nanuk
  private bx = 1100;
  private by = 360;
  private bvx = 0;
  private bvy = 0;
  private face = -1;
  private bState: BState = 'idle';
  private bT = 0;
  private hp = MAX_HP;
  private shield = MAX_SHIELD;
  private leapCd = 8;
  private waves: { x: number; y: number; r: number; life: number; hit: boolean }[] = [];
  private wavesHit = false;
  private bFlash = 0;
  private mouth = 0;
  private swipe = 0;
  private stand = 1;
  private eat = 0;
  private dead = 0;
  private lockX = 0;
  private lockY = 0;
  private hitThis = false;
  private atkCd = 2;
  private huntCd = 4;
  private pawCd = 0;
  private sinceEat = 0;
  private nextBite = true;
  private phaseShown = 1;
  private target: Fish | null = null;

  // Témpano y peces
  private floe = { x: 1120, w: 400, tilt: 0, tiltV: 0, yankCd: 0 };
  private pile = 3;
  private fish: Fish[] = [];
  private thrown: { x: number; y: number; vx: number; vy: number; t: number; off?: boolean }[] = [];
  private fishT = 0;

  private gateY = 0;
  private camTarget: { x: number; y: number } | null = null;
  private hitStop = 0;
  private t = 0;
  private over = false;
  private paused = false;
  private fighting = false;

  constructor() {
    super('PolarArena');
  }

  init(data: { carry: DiveResult }): void {
    this.carry = data.carry;
    const up = getSave().upgrades;
    const val = (id: string) => UPGRADES.find((u) => u.id === id)!.value(up[id as keyof typeof up] ?? 0);
    this.maxO2 = val('oxygen') + 15;
    this.speed = val('suit') * PX_PER_M;
    this.armor = val('armor');
    Object.assign(this, {
      px: 110, py: floorAt(110) - 200, vx: 0, vy: 0, facing: 0, oxygen: this.maxO2, hurtT: 0, flash: 0, knock: null, hasWeapon: false, harpoonCd: 0, harpoon: null, rope: null, breathHint: false, joyPtr: null,
      bx: 1120, by: 0, bvx: 0, bvy: 0, face: -1, bState: 'idle', bT: 0, hp: MAX_HP, bFlash: 0, mouth: 0, swipe: 0, stand: 1, eat: 0, dead: 0, hitThis: false, shield: MAX_SHIELD, leapCd: 8, waves: [], wavesHit: false,
      atkCd: 2, huntCd: 4, pawCd: 0, sinceEat: 0, nextBite: true, phaseShown: 1, target: null,
      floe: { x: 1120, w: 400, tilt: 0, tiltV: 0, yankCd: 0 }, pile: 3, fish: [], thrown: [], fishT: 0,
      gateY: 0, camTarget: null, hitStop: 0, t: 0, over: false, paused: false, fighting: false,
    });
    this.by = this.floeTop() - BEAR_H * 0.42;
  }

  // ------------------------------------------------------------------ geometría

  private bob(): number {
    return Math.sin(this.t * 1.3) * 3 + Math.sin((0.6 - this.slamT) * 16) * this.slamT * 30;
  }
  private floeTop(x = this.floe.x): number {
    return WATER_Y - 22 + this.bob() + (x - this.floe.x) * Math.tan(this.floe.tilt);
  }
  private floeBottom(x = this.floe.x): number {
    return WATER_Y + 34 + this.bob() + (x - this.floe.x) * Math.tan(this.floe.tilt);
  }
  private underFloe(x: number): boolean {
    return Math.abs(x - this.floe.x) < this.floe.w / 2;
  }
  private onIce(): boolean {
    return ['idle', 'onIce', 'paw', 'climb', 'eat'].includes(this.bState);
  }
  private head(): { x: number; y: number } {
    return { x: this.bx + this.face * BEAR_L * 0.5, y: this.by - BEAR_H * 0.05 };
  }
  private bearDist(x: number, y: number): number {
    const ax = this.bx - this.face * BEAR_L * 0.35;
    const bx = this.bx + this.face * BEAR_L * 0.45;
    const vx = bx - ax;
    const u = Phaser.Math.Clamp((x - ax) / (vx || 1), 0, 1);
    return Math.hypot(ax + vx * u - x, this.by - y) - BEAR_H * 0.36;
  }

  create(): void {
    BTN = arenaBtn();
    setupCamera(this);
    this.cameras.main.fadeIn(500, 0, 0, 0);
    audio.setMusic('dive');
    audio.setTheme(3);
    audio.setBoss(false);
    this.buildBackground();
    this.pedestalG = this.add.graphics().setDepth(4);
    this.g = this.add.graphics().setDepth(5);
    this.world = new World3D(this, 10);
    this.world.setWater(0x9cc8de, 0xffffff);
    this.floeG = this.add.graphics().setDepth(12);
    this.fx = this.add.graphics().setDepth(20);
    this.hud = this.add.graphics().setDepth(100).setScrollFactor(0);
    this.bubbles = this.add.particles(0, 0, 'bubble', { speed: { min: 20, max: 80 }, speedY: { min: -120, max: -40 }, scale: { min: 0.3, max: 0.9 }, lifespan: 1400, alpha: { start: 0.8, end: 0 }, emitting: false }).setDepth(21);

    const meta = getMeta();
    const sc = cosmeticColor(meta, 'suit');
    const suit = sc >= 0 ? sc : [0xd9573e, 0xd97a2e, 0x2fa866, 0x2f7fbf, 0x8455a8, 0x30353d][Math.min(5, Math.floor(getSave().upgrades.suit / 5))];
    this.diver = new Diver3D(suit, cosmeticColor(meta, 'helmet'), cosmeticColor(meta, 'fins'), currentEquip());
    this.world.scene.add(this.diver.root);
    this.bear = new PolarBearModel(BEAR_L, BEAR_H);
    this.world.scene.add(this.bear.obj);
    for (let k = 0; k < 7; k++) this.spawnFish();

    const btnBg = this.add.graphics().setDepth(100).setScrollFactor(0);
    btnBg.fillStyle(0x000000, 0.25);
    btnBg.fillCircle(BTN.x, BTN.y + 4, BTN.r);
    this.btnIcon = label(this, BTN.x, BTN.y - 2, '⚓', 40, '#ffffff', 800).setScale(BTN.r / 50).setDepth(102).setScrollFactor(0);
    const btnL = label(this, BTN.x, BTN.y + BTN.r * 0.68, 'ANCLA', 11, '#ffffff', 900).setDepth(102).setScrollFactor(0).setLetterSpacing(1);
    const bossName = lt(this, GAME_W / 2, 74, '👑 NANUK', 16, '#ffb03a', 900).setDepth(101).setScrollFactor(0);
    this.hudItems = [btnBg, this.btnIcon, btnL, bossName];
    this.showHud(false);
    lt(this, PAUSE.x, PAUSE.y, '⏸', 26, '#ffffff', 800).setDepth(102).setScrollFactor(0);

    this.input.addPointer(2);
    this.keys = this.input.keyboard!.addKeys('LEFT,RIGHT,UP,DOWN,A,D,W,S,SPACE') as Record<string, Phaser.Input.Keyboard.Key>;
    this.input.keyboard!.on('keydown-SPACE', () => this.fire());
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.paused || this.over) return;
      const x = p.x / RES;
      const y = p.y / RES;
      if (this.hasWeapon && Math.hypot(x - BTN.x, y - BTN.y) < BTN.r + 12) {
        this.fire();
        return;
      }
      if (Math.hypot(x - PAUSE.x, y - PAUSE.y) < 34) {
        this.openPause();
        return;
      }
      if (!this.joyPtr && inJoyZone(x, y)) {
        const c = controls();
        this.joyPtr = p;
        this.joyO = { x: c.joyX, y: c.joyY };
        this.joy = { x: 0, y: 0 };
        return;
      }
      if (this.hasWeapon) this.fire(this.worldPoint(p));
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p === this.joyPtr) {
        this.joyPtr = null;
        this.joy = { x: 0, y: 0 };
      }
    });
    this.cameras.main.setScroll(Phaser.Math.Clamp(this.px - GAME_W / 2, 0, WW - GAME_W), Phaser.Math.Clamp(this.py - GAME_H / 2, 0, WH - GAME_H));
  }

  private worldPoint(p: Phaser.Input.Pointer): { x: number; y: number } {
    const cam = this.cameras.main;
    return { x: cam.scrollX + p.x / RES, y: cam.scrollY + p.y / RES };
  }

  private showHud(v: boolean): void {
    this.hudItems.forEach((o) => (o as unknown as { setVisible: (x: boolean) => void }).setVisible(v));
  }

  // ---------------------------------------------------------------- escena

  private buildBackground(): void {
    const key = 'arena-nanuk';
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, WW, WH)!;
      const c = tex.getContext();
      // Aire de la cueva, arriba
      const air = c.createLinearGradient(0, 0, 0, WATER_Y);
      air.addColorStop(0, '#0f2236');
      air.addColorStop(1, '#2c5a78');
      c.fillStyle = air;
      c.fillRect(0, 0, WW, WATER_Y);
      // Luz que entra por grietas del techo
      c.globalAlpha = 0.12;
      c.fillStyle = '#dff6ff';
      for (const x0 of [700, 1010, 1350]) {
        c.beginPath();
        c.moveTo(x0, 0);
        c.lineTo(x0 + 50, 0);
        c.lineTo(x0 + 10, WATER_Y);
        c.lineTo(x0 - 60, WATER_Y);
        c.fill();
      }
      c.globalAlpha = 1;
      // Agua
      const wg = c.createLinearGradient(0, WATER_Y, 0, WH);
      wg.addColorStop(0, '#4d9cc4');
      wg.addColorStop(0.5, '#1d5a80');
      wg.addColorStop(1, '#0a2640');
      c.fillStyle = wg;
      c.fillRect(0, WATER_Y, WW, WH - WATER_Y);
      c.globalAlpha = 0.08;
      c.fillStyle = '#ffffff';
      for (let k = 0; k < 6; k++) {
        const x = 560 + k * 170;
        c.beginPath();
        c.moveTo(x, WATER_Y);
        c.lineTo(x + 60, WATER_Y);
        c.lineTo(x - 100, WH);
        c.lineTo(x - 170, WH);
        c.fill();
      }
      c.globalAlpha = 1;
      // Hielo de las paredes
      const ice = document.createElement('canvas');
      ice.width = WW;
      ice.height = WH;
      const r = ice.getContext('2d')!;
      const ig = r.createLinearGradient(0, 0, 0, WH);
      ig.addColorStop(0, '#cfeaf8');
      ig.addColorStop(0.5, '#86b8d4');
      ig.addColorStop(1, '#3c6684');
      r.fillStyle = ig;
      r.fillRect(0, 0, WW, WH);
      r.strokeStyle = 'rgba(255,255,255,0.35)';
      r.lineWidth = 2;
      for (let k = 0; k < 80; k++) {
        const x = (k * 397) % WW;
        const y = (k * 211) % WH;
        r.beginPath();
        r.moveTo(x, y);
        r.lineTo(x + 30 - ((k * 13) % 60), y + 40);
        r.lineTo(x + 50 - ((k * 7) % 40), y + 70);
        r.stroke();
      }
      const room = new Path2D();
      room.moveTo(30, ceilAt(30));
      for (let x = 30; x <= WW - 30; x += 10) room.lineTo(x, ceilAt(x));
      for (let x = WW - 30; x >= 30; x -= 10) room.lineTo(x, floorAt(x));
      room.closePath();
      r.globalCompositeOperation = 'destination-out';
      r.fillStyle = '#000000';
      r.fill(room);
      r.globalCompositeOperation = 'source-over';
      r.strokeStyle = 'rgba(255,255,255,0.6)';
      r.lineWidth = 5;
      r.stroke(room);
      c.drawImage(ice, 0, 0);
      // Carámbanos colgando del techo de la cueva
      c.fillStyle = 'rgba(230,248,255,0.9)';
      for (let x = GATE_X + 200; x < WW - 50; x += 46 + ((x * 7) % 30)) {
        const y = ceilAt(x);
        const h = 30 + ((x * 13) % 70);
        c.beginPath();
        c.moveTo(x - 9, y - 2);
        c.lineTo(x + 9, y - 2);
        c.lineTo(x + 1, y + h);
        c.closePath();
        c.fill();
      }
      // Nieve en el fondo
      c.fillStyle = '#e6f4fb';
      c.beginPath();
      c.moveTo(30, floorAt(30));
      for (let x = 30; x <= WW - 30; x += 10) c.lineTo(x, floorAt(x));
      for (let x = WW - 30; x >= 30; x -= 10) c.lineTo(x, floorAt(x) - 14 - 5 * Math.sin(x * 0.04));
      c.fill();
      tex.refresh();
    }
    this.add.image(0, 0, key).setOrigin(0);
    this.add.tileSprite(0, WATER_Y, WW, WH - WATER_Y, 'caustics').setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.06).setTileScale(1.6);
  }

  // ------------------------------------------------------------------ bucle

  update(_t: number, dms: number): void {
    const dt = Math.min(0.05, dms / 1000);
    if (this.paused) return;
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      this.render(0);
      return;
    }
    this.t += dt;
    if (!this.over) {
      this.updateDiver(dt);
      this.updatePedestal(dt);
      this.updateHarpoon(dt);
      if (this.fighting) {
        this.oxygen -= dt;
        if (this.oxygen <= 0) this.lose();
      }
    }
    this.updateFloe(dt);
    this.updateWaves(dt);
    this.updateFish(dt);
    this.updateBear(dt);
    this.updateCamera(dt);
    this.render(dt);
  }

  private phase(): number {
    return this.hp > 16 ? 1 : this.hp > 8 ? 2 : 3;
  }

  private updateCamera(dt: number): void {
    const cam = this.cameras.main;
    const tgt = this.camTarget ?? { x: this.px, y: this.py - 60 };
    const k = Math.min(1, dt * (this.camTarget ? 2.5 : 5));
    const nx = Phaser.Math.Clamp(cam.scrollX + (tgt.x - GAME_W / 2 - cam.scrollX) * k, 0, WW - GAME_W);
    const ny = Phaser.Math.Clamp(cam.scrollY + (tgt.y - GAME_H * 0.5 - cam.scrollY) * k, 0, WH - GAME_H);
    cam.setScroll(nx, ny);
    this.world.syncCamera(cam.scrollX, cam.scrollY);
  }

  private gateOpen(): boolean {
    return this.gateY >= 0.95;
  }

  /** Techo para el buceador: la roca, la superficie del agua o el témpano. */
  private topAt(x: number): number {
    let top = Math.max(ceilAt(x), WATER_Y + 6);
    if (this.underFloe(x)) top = Math.max(top, this.floeBottom(x) + 4);
    return top;
  }

  // ------------------------------------------------------------- buceador

  private updateDiver(dt: number): void {
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.flash = Math.max(0, this.flash - dt * 3);
    this.harpoonCd = Math.max(0, this.harpoonCd - dt);
    let ix = 0;
    let iy = 0;
    const p = this.joyPtr;
    if (p && p.isDown) {
      let ddx = p.x / RES - this.joyO.x;
      let ddy = p.y / RES - this.joyO.y;
      const l = Math.hypot(ddx, ddy);
      const R = (controls().joyR * 0.85) / getSettings().sensitivity;
      if (l > R) {
        ddx = (ddx / l) * R;
        ddy = (ddy / l) * R;
      }
      this.joy = { x: ddx / R, y: ddy / R };
      if (l > 6) {
        ix = this.joy.x;
        iy = this.joy.y;
      }
    }
    const k = this.keys;
    if (k.LEFT.isDown || k.A.isDown) ix = -1;
    if (k.RIGHT.isDown || k.D.isDown) ix = 1;
    if (k.UP.isDown || k.W.isDown) iy = -1;
    if (k.DOWN.isDown || k.S.isDown) iy = 1;
    if (Math.hypot(ix, iy) > 1) {
      const l = Math.hypot(ix, iy);
      ix /= l;
      iy /= l;
    }
    if (Math.hypot(ix, iy) > 0.2) this.joy = { x: ix, y: iy };
    const im = Math.min(1, Math.hypot(ix, iy));
    const resp = Math.min(1, dt * 4);
    this.vx += (ix * this.speed - this.vx) * resp;
    this.vy += ((im > 0.01 ? iy * this.speed : 6) - this.vy) * resp;
    if (im > 0.2) {
      let da = Math.atan2(iy, ix) - this.facing;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      this.facing += da * Math.min(1, dt * 8);
    }
    let kx = 0;
    let ky = 0;
    if (this.knock) {
      this.knock.t -= dt;
      const f = Math.max(0, this.knock.t / 0.5);
      kx = this.knock.vx * f;
      ky = this.knock.vy * f;
      if (this.knock.t <= 0) this.knock = null;
    }
    const mvx = this.vx + kx;
    const mvy = this.vy + ky;
    const steps = Math.max(1, Math.ceil((Math.hypot(mvx, mvy) * dt) / 10));
    for (let s = 0; s < steps; s++) {
      let nx = Phaser.Math.Clamp(this.px + (mvx * dt) / steps, 30 + DIVER_R + 2, WW - 30 - DIVER_R - 2);
      const ny = Phaser.Math.Clamp(this.py + (mvy * dt) / steps, this.topAt(nx) + DIVER_R, floorAt(nx) - DIVER_R - 2);
      if (!this.gateOpen() && nx > GATE_X - DIVER_R - 10) nx = GATE_X - DIVER_R - 10;
      this.px = nx;
      this.py = ny;
    }
    // Respirar en la superficie (fuera del témpano)
    if (this.fighting && this.py < WATER_Y + 6 + DIVER_R + 10 && !this.underFloe(this.px)) {
      this.oxygen = Math.min(this.maxO2, this.oxygen + dt * 4.5);
      if (Math.random() < 0.2) this.bubbles.explode(1, this.px, WATER_Y + 4);
      if (!this.breathHint) {
        this.breathHint = true;
        this.floatText(this.px, this.py - 50, 'Respiras en la superficie', '#bff6ff', 16, 1400);
      }
    }
    this.kick += dt * (4 + Math.hypot(this.vx, this.vy) / 30);
  }

  private hurt(raw: number, txt: string, bite: boolean): void {
    if (this.over || this.hurtT > 0) return;
    const s = Math.round(raw * this.armor * 10) / 10;
    this.oxygen -= s;
    this.hurtT = 1.2;
    this.flash = 1;
    this.carry.noHit = false;
    if (bite) audio.bite();
    else audio.hurt();
    vibrate(bite ? [40, 30, 70] : 35);
    this.cameras.main.shake(bite ? 280 : 160, bite ? 0.014 : 0.006);
    if (bite) this.hitStop = 0.08;
    this.bubbles.explode(12, this.px, this.py);
    this.floatText(this.px, this.py - 46, `${txt}\n-${s} s O₂`, '#ff8ad8', 20);
    if (this.oxygen <= 0) this.lose();
  }

  // ------------------------------------------------------------- arpón-ancla

  private fire(pt?: { x: number; y: number }): void {
    if (!this.hasWeapon || this.over || this.paused || this.harpoonCd > 0 || this.harpoon) return;
    let ax = Math.cos(this.facing);
    let ay = Math.sin(this.facing);
    if (pt) {
      const d = Math.hypot(pt.x - this.px, pt.y - this.py) || 1;
      ax = (pt.x - this.px) / d;
      ay = (pt.y - this.py) / d;
    }
    this.facing = Math.atan2(ay, ax);
    this.harpoonCd = 0.75;
    this.harpoon = { x: this.px + ax * 20, y: this.py + ay * 20, vx: ax * 640, vy: ay * 640, life: 0.75 };
    this.diver.fire();
    audio.shoot();
    vibrate(15);
  }

  private updateHarpoon(dt: number): void {
    if (this.rope) {
      this.rope.t -= dt;
      if (this.rope.t <= 0) this.rope = null;
    }
    const h = this.harpoon;
    if (!h) return;
    h.life -= dt;
    const steps = 4;
    for (let s = 0; s < steps && this.harpoon; s++) {
      h.x += (h.vx * dt) / steps;
      h.y += (h.vy * dt) / steps;
      // El témpano: se clava y tira de él
      if (this.underFloe(h.x) && h.y < this.floeBottom(h.x) + 6 && h.y > this.floeTop(h.x) - 4) {
        this.harpoon = null;
        this.yankFloe(h.x);
        return;
      }
      // No sale del agua
      if (h.y < WATER_Y + 2) {
        this.harpoon = null;
        this.bubbles.explode(4, h.x, WATER_Y + 4);
        return;
      }
      if (h.x < 30 || h.x > WW - 30 || h.y > floorAt(h.x) || h.y < ceilAt(h.x)) {
        this.harpoon = null;
        this.bubbles.explode(4, h.x, h.y);
        return;
      }
      // Nanuk (solo si está en el agua)
      if (this.fighting && !this.onIce() && this.bState !== 'dying' && this.bearDist(h.x, h.y) < 6) {
        this.harpoon = null;
        this.hitBear(h.x, h.y);
        return;
      }
    }
    if (h.life <= 0) this.harpoon = null;
  }

  /** El ancla se clava en el témpano: tira de él, lo inclina y lo que haya encima resbala al agua. */
  private yankFloe(x: number): void {
    this.rope = { x, y: this.floeBottom(x), t: 0.35 };
    if (this.floe.yankCd > 0) {
      this.floatText(x, this.floeBottom(x) + 30, '¡Clonk!', '#cbd5e1', 18, 700);
      audio.hit();
      return;
    }
    this.floe.yankCd = 4.5;
    const dir = x < this.floe.x ? 1 : -1;
    this.floe.tiltV += -dir * 1.4;
    audio.hit();
    vibrate([30, 30, 50]);
    this.cameras.main.shake(260, 0.008);
    this.bubbles.explode(14, x, this.floeBottom(x));
    // Los peces del montón vuelven al agua
    if (this.pile > 0) {
      const ex = this.floe.x - dir * (this.floe.w / 2 + 20);
      for (let k = 0; k < this.pile; k++) {
        this.thrown.push({ x: this.floe.x + (Math.random() - 0.5) * 120, y: this.floeTop() - 10, vx: -dir * (260 + Math.random() * 160), vy: -140 - Math.random() * 80, t: 0, off: true });
      }
      this.floatText(ex, WATER_Y - 40, '¡Peces al agua!', '#ffe0b0', 18, 1000);
      this.pile = 0;
    }
    // Si Nanuk estaba en el témpano, se cae al agua
    if (this.onIce() && this.fighting && this.bState !== 'idle') {
      this.bState = 'fall';
      this.bvx = -dir * 160;
      this.bvy = -80;
      this.bT = 0;
      this.eat = 0;
      this.floatText(this.bx, this.by - 80, '¡Al agua!', '#ffe066', 24, 1000);
    }
  }

  private hitBear(x: number, y: number): void {
    this.bFlash = 1;
    this.bubbles.explode(10, x, y);
    // Aturdido tras caerse del témpano: sin escudo que valga
    if (this.shield > 0 && this.bState !== 'stunned') {
      this.shield -= 1;
      audio.hit();
      this.blasts(x, y, 0x9fdcff);
      this.floatText(x, y - 40, '🛡 ¡Escudo!', '#9fdcff', 18, 700);
      return;
    }
    this.hp -= 1;
    this.hitStop = 0.08;
    audio.kill();
    vibrate([30, 20, 60]);
    this.cameras.main.shake(180, 0.01);
    this.floatText(x, y - 40, '¡Toma!', '#ffe066', 20, 700);
    if (this.hp <= 0) {
      this.win();
      return;
    }
    if (this.phase() !== this.phaseShown) {
      this.phaseShown = this.phase();
      audio.bossIntro();
      audio.growl();
      this.cameras.main.flash(250, 220, 240, 255);
    }
  }

  private blastsList: { x: number; y: number; r: number; life: number; color: number }[] = [];
  private blasts(x: number, y: number, color: number, r = 40): void {
    this.blastsList.push({ x, y, r, life: 0.3, color });
  }

  // ------------------------------------------------------- pedestal y reja

  private pedestal(): { x: number; y: number } {
    return { x: 260, y: floorAt(260) - 70 };
  }

  private updatePedestal(dt: number): void {
    if (this.hasWeapon) {
      if (this.gateY < 1 && this.fighting) this.gateY = Math.min(1, this.gateY + dt * 0.45);
      return;
    }
    const pd = this.pedestal();
    if (Math.hypot(this.px - pd.x, this.py - (pd.y - 30)) < 60) this.pickWeapon();
  }

  /** Coge el arpón-ancla: solo se explica lo que hace el arma. */
  private pickWeapon(): void {
    this.hasWeapon = true;
    this.joyPtr = null;
    audio.pickup();
    vibrate([20, 40, 20]);
    this.cameras.main.flash(250, 220, 240, 255);
    this.paused = true;
    const layer = modal(this, GAME_W - 60, 400, GRAD.night, 0x7dd3fc, 160);
    const y0 = (GAME_H - 400) / 2;
    layer.add(label(this, GAME_W / 2, y0 + 56, '⚓', 46, '#ffffff', 800));
    layer.add(label(this, GAME_W / 2, y0 + 112, 'ARPÓN-ANCLA', 26, '#ffffff', 900).setLetterSpacing(1));
    layer.add(label(this, GAME_W / 2, y0 + 200,
      'Toca la pantalla (o pulsa ⚓) para lanzar\nel ancla hacia ese punto.\n\nHace daño y, si se clava en algo\nque flota, tira de ello con fuerza.', 16, '#e5e7eb', 800).setLineSpacing(3));
    layer.add(pill(this, GAME_W / 2, y0 + 344, GAME_W - 140, 56, 'Entendido', () => {
      layer.destroy();
      this.paused = false;
      this.showHud(true);
      this.startFight();
    }, { size: 19 }));
    pinToScreen(layer);
  }

  private startFight(): void {
    this.fighting = true;
    audio.setBoss(true);
    this.cameras.main.shake(500, 0.006);
    this.camTarget = { x: this.floe.x, y: WATER_Y - 40 };
    this.bState = 'onIce';
    this.bT = 3.6;
    const top = this.add.rectangle(0, -90, GAME_W, 90, 0x000000).setOrigin(0).setDepth(150).setScrollFactor(0);
    const bot = this.add.rectangle(0, GAME_H, GAME_W, 90, 0x000000).setOrigin(0).setDepth(150).setScrollFactor(0);
    this.tweens.add({ targets: top, y: 0, duration: 300 });
    this.tweens.add({ targets: bot, y: GAME_H - 90, duration: 300 });
    const name = lt(this, GAME_W / 2, GAME_H * 0.72, 'NANUK', 54, '#ffb03a', 900).setDepth(151).setAlpha(0).setScale(1.6).setScrollFactor(0);
    const sub = lt(this, GAME_W / 2, GAME_H * 0.72 + 50, 'el oso polar', 22, '#e0f2ff', 700).setDepth(151).setAlpha(0).setScrollFactor(0);
    this.time.delayedCall(700, () => {
      audio.bossIntro();
      audio.growl();
      vibrate([60, 40, 120]);
      this.mouth = 1;
      this.tweens.add({ targets: name, alpha: 1, scale: 1, duration: 350, ease: 'Back.Out' });
      this.tweens.add({ targets: sub, alpha: 1, delay: 350, duration: 400 });
    });
    this.time.delayedCall(2900, () => {
      this.tweens.add({ targets: [name, sub], alpha: 0, duration: 300, onComplete: () => { name.destroy(); sub.destroy(); } });
      this.tweens.add({ targets: top, y: -90, duration: 300 });
      this.tweens.add({ targets: bot, y: GAME_H, duration: 300, onComplete: () => { top.destroy(); bot.destroy(); } });
      this.camTarget = null;
    });
  }

  // ------------------------------------------------------- témpano y peces

  private updateFloe(dt: number): void {
    const f = this.floe;
    f.yankCd = Math.max(0, f.yankCd - dt);
    // Muelle: vuelve a quedarse plano
    f.tiltV += (-f.tilt * 9 - f.tiltV * 2.2) * dt;
    f.tilt = Phaser.Math.Clamp(f.tilt + f.tiltV * dt, -0.45, 0.45);
  }

  private spawnFish(): void {
    const x = Phaser.Math.Between(GATE_X + 200, WW - 100);
    const y = Phaser.Math.Between(WATER_Y + 140, floorAt(x) - 80);
    this.fish.push({ x, y, vx: 0, vy: 0, tx: x, ty: y, t: 0 });
  }

  private updateFish(dt: number): void {
    this.fishT -= dt;
    if (this.fishT <= 0 && this.fish.length < 9 && this.fighting) {
      this.fishT = 5;
      this.spawnFish();
    }
    for (const f of this.fish) {
      f.t -= dt;
      if (f.t <= 0) {
        f.t = 2 + Math.random() * 2;
        f.tx = Phaser.Math.Clamp(f.x + (Math.random() - 0.5) * 360, GATE_X + 160, WW - 80);
        f.ty = Phaser.Math.Clamp(f.y + (Math.random() - 0.5) * 220, WATER_Y + 110, floorAt(f.x) - 60);
      }
      let ax = f.tx - f.x;
      let ay = f.ty - f.y;
      const l = Math.hypot(ax, ay) || 1;
      let sp = 55;
      // Huyen del oso
      const db = Math.hypot(f.x - this.bx, f.y - this.by);
      if (!this.onIce() && db < 170) {
        ax = f.x - this.bx;
        ay = f.y - this.by;
        sp = 120;
      }
      const al = Math.hypot(ax, ay) || l;
      f.vx += ((ax / al) * sp - f.vx) * Math.min(1, dt * 2);
      f.vy += ((ay / al) * sp - f.vy) * Math.min(1, dt * 2);
      f.x = Phaser.Math.Clamp(f.x + f.vx * dt, GATE_X + 140, WW - 60);
      f.y = Phaser.Math.Clamp(f.y + f.vy * dt, WATER_Y + 90, floorAt(f.x) - 40);
    }
    // Peces lanzados al témpano (o que vuelven al agua)
    const g = 900;
    for (const p of this.thrown) {
      p.t += dt;
      p.vy += (p.y < WATER_Y ? g : 200) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (!p.off && p.vy > 0 && this.underFloe(p.x) && Math.abs(p.y - this.floeTop(p.x)) < 14 && p.y < WATER_Y) {
        p.t = 99;
        this.pile = Math.min(PILE_MAX, this.pile + 1);
      } else if (p.off && this.underFloe(p.x) && p.y > this.floeTop(p.x) - 4) {
        // Resbala por el hielo inclinado hasta el borde
        p.y = this.floeTop(p.x) - 4;
        p.vy = 0;
      } else if (p.vy > 0 && p.y > WATER_Y + 20) {
        // Ha caído al agua: vuelve a nadar
        p.t = 99;
        this.fish.push({ x: p.x, y: p.y, vx: p.vx * 0.3, vy: 40, tx: p.x, ty: p.y + 80, t: 0.5 });
        this.bubbles.explode(4, p.x, WATER_Y + 4);
      }
    }
    this.thrown = this.thrown.filter((p) => p.t < 5);
  }

  // ------------------------------------------------------------------ Nanuk

  /** Nanuk cae sobre el témpano: el hielo se hunde y lanza ondas de corriente hacia el fondo. */
  private landSlam(): void {
    audio.hit();
    audio.splash();
    vibrate([60, 40, 90]);
    this.cameras.main.shake(420, 0.016);
    this.floe.tiltV += (this.bx < this.floe.x ? -1 : 1) * 0.9;
    this.slamT = 0.6;
    this.wavesHit = false;
    for (let k = 0; k < 3; k++) this.waves.push({ x: this.floe.x, y: this.floeBottom(), r: 40 - k * 150, life: 2.2, hit: false });
    this.bubbles.explode(30, this.floe.x, this.floeBottom() + 10);
    this.floatText(this.bx, this.by - 90, '¡Va a comer!', '#ffb0b0', 20, 1000);
  }

  private slamT = 0;

  /** Ondas de corriente: anillos que bajan desde el témpano; si te pillan, te empujan hacia el fondo. */
  private updateWaves(dt: number): void {
    this.slamT = Math.max(0, this.slamT - dt);
    for (const w of this.waves) {
      w.life -= dt;
      w.r += 330 * dt;
      if (w.r < 20 || w.hit || this.over) continue;
      const dx = this.px - w.x;
      const dy = this.py - w.y;
      const d = Math.hypot(dx, dy);
      if (dy > -10 && Math.abs(d - w.r) < 34 + DIVER_R) {
        w.hit = true;
        this.wavesHit = true;
        const l = d || 1;
        this.knock = { vx: (dx / l) * 380, vy: Math.max(0.6, dy / l) * 820, t: 1.1 };
        this.hurt(2, '¡Corriente!', false);
        this.floatText(this.px, this.py - 60, '¡Al fondo!', '#bff6ff', 18, 900);
      }
    }
    if (this.waves.length && this.waves.every((w) => w.life <= 0)) {
      if (!this.wavesHit && this.fighting) this.floatText(this.px, this.py - 60, '¡Esquivado!', '#bff6ff', 18, 900);
      this.waves = [];
    }
    this.waves = this.waves.filter((w) => w.life > 0 || this.waves.some((q) => q.life > 0));
  }

  private approach(v: number, to: number, sp: number, dt: number): number {
    return v + Phaser.Math.Clamp(to - v, -sp * dt, sp * dt);
  }

  private updateBear(dt: number): void {
    this.bT -= dt;
    this.bFlash = Math.max(0, this.bFlash - dt * 3);
    this.atkCd -= dt;
    this.huntCd -= dt;
    this.pawCd -= dt;
    if (this.fighting) this.sinceEat += dt;
    const ph = this.phase();
    const dx = this.px - this.bx;
    const dy = this.py - this.by;
    const dist = Math.hypot(dx, dy) || 1;
    const swimSp = [0, 150, 168, 186][ph];
    this.leapCd -= dt;
    const toward = (tx: number, ty: number, sp: number) => {
      const ax = tx - this.bx;
      const ay = ty - this.by;
      const l = Math.hypot(ax, ay) || 1;
      this.bvx += ((ax / l) * sp - this.bvx) * Math.min(1, dt * 2.2);
      this.bvy += ((ay / l) * sp - this.bvy) * Math.min(1, dt * 2.2);
      if (Math.abs(ax) > 8) this.face = ax > 0 ? 1 : -1;
    };
    const standOnFloe = () => {
      this.bvx = 0;
      this.bvy = 0;
      this.bx = Phaser.Math.Clamp(this.bx, this.floe.x - this.floe.w / 2 + 70, this.floe.x + this.floe.w / 2 - 70);
      this.by = this.floeTop(this.bx) - BEAR_H * 0.42;
      this.stand = this.approach(this.stand, 1, 3, dt);
    };
    this.mouth = this.approach(this.mouth, 0, 2, dt);
    this.swipe = this.approach(this.swipe, 0, 3, dt);
    switch (this.bState) {
      case 'idle':
        standOnFloe();
        this.face = this.px > this.bx ? 1 : -1;
        break;
      case 'onIce': {
        standOnFloe();
        this.eat = this.approach(this.eat, 0, 3, dt);
        this.face = this.px > this.bx ? 1 : -1;
        // Zarpazo desde el hielo si te acercas a la superficie junto al témpano
        const near = Math.abs(this.px - this.floe.x) < this.floe.w / 2 + 200 && this.py < WATER_Y + 150;
        if (near && this.pawCd <= 0) {
          this.bState = 'paw';
          this.bT = ph === 3 ? 0.42 : 0.55;
          this.lockX = Phaser.Math.Clamp(this.px, this.floe.x - this.floe.w / 2 - 150, this.floe.x + this.floe.w / 2 + 150);
          this.lockY = WATER_Y + 46;
          audio.growl();
        } else if (this.bT <= 0 && this.fighting) {
          this.bState = 'dive';
          this.bvx = Phaser.Math.Clamp((this.px - this.bx) * 1.1, -440, 440);
          this.bvy = -300;
          this.face = this.bvx >= 0 ? 1 : -1;
          audio.growl();
        }
        break;
      }
      case 'paw': {
        standOnFloe();
        this.face = this.lockX > this.bx ? 1 : -1;
        this.swipe = Math.min(0.5, this.swipe + dt * 2);
        if (this.bT <= 0) {
          this.swipe = 1;
          audio.slash();
          this.cameras.main.shake(200, 0.008);
          this.bubbles.explode(16, this.lockX, this.lockY);
          this.blasts(this.lockX, this.lockY, 0xffffff, 90);
          if (Math.hypot(this.px - this.lockX, this.py - this.lockY) < 95 + DIVER_R) {
            this.hurt(5, '¡Zarpazo!', true);
            this.knock = { vx: (this.px - this.lockX) * 4, vy: 520, t: 0.45 };
          }
          this.pawCd = ph === 3 ? 1.6 : 2.4;
          this.bState = 'onIce';
          this.bT = Math.max(this.bT, 1.4);
        }
        break;
      }
      case 'dive': {
        // Se tira al agua de un salto
        this.stand = this.approach(this.stand, 0, 3, dt);
        this.bvy += 900 * dt;
        this.bx += this.bvx * dt;
        this.by += this.bvy * dt;
        if (this.by > WATER_Y + 30 && !this.underFloe(this.bx)) {
          this.bvy *= 0.35;
          this.bvx *= 0.6;
          this.cameras.main.shake(260, 0.01);
          audio.splash();
          this.bubbles.explode(26, this.bx, WATER_Y + 10);
          this.blasts(this.bx, WATER_Y + 20, 0xffffff, 120);
          if (Math.hypot(this.px - this.bx, this.py - this.by) < 120 + DIVER_R) this.hurt(5, '¡Panzazo!', true);
          this.bState = 'swim';
          this.atkCd = 1.2;
        }
        return this.moveBear(dt, true);
      }
      case 'swim': {
        this.stand = this.approach(this.stand, 0, 3, dt);
        this.eat = 0;
        toward(this.px, this.py, swimSp);
        // Sube a comer: al perder vida, al quedarse sin escudo o cada cierto tiempo, si tiene peces
        const breathing = this.py < WATER_Y + 90 && !this.underFloe(this.px);
        if (this.leapCd <= 0 && this.pile >= 1 && (dist < 520 || breathing)) {
          // Va a saltar a su témpano: al caer, el hielo empuja el agua hacia abajo
          this.bState = 'leapGo';
          this.bT = 4;
          this.leapCd = [0, 12, 10, 8][ph];
          audio.growl();
        } else if (this.huntCd <= 0 && this.fish.length && this.pile < PILE_MAX && (this.shield < MAX_SHIELD || this.pile < 4)) {
          this.bState = 'hunt';
          this.target = this.fish.reduce((a, b) => (Math.hypot(a.x - this.bx, a.y - this.by) < Math.hypot(b.x - this.bx, b.y - this.by) ? a : b));
          this.bT = 5;
        } else if (dist < 190 && this.atkCd <= 0) {
          if (this.nextBite) {
            this.bState = 'biteWind';
            this.bT = ph === 3 ? 0.38 : 0.5;
          } else {
            this.bState = 'swipeWind';
            this.bT = ph === 3 ? 0.34 : 0.45;
          }
          this.nextBite = !this.nextBite;
          audio.growl();
        }
        break;
      }
      case 'hunt': {
        const f = this.target;
        if (!f || !this.fish.includes(f) || this.bT <= 0) {
          this.bState = 'swim';
          this.huntCd = 3;
          break;
        }
        toward(f.x, f.y, swimSp * 1.2);
        if (Math.hypot(this.head().x - f.x, this.head().y - f.y) < 50) {
          // Lo atrapa y lo lanza a su témpano
          this.fish = this.fish.filter((q) => q !== f);
          const h = this.head();
          const T = 1.0;
          const tx = this.floe.x + (Math.random() - 0.5) * 140;
          const ty = this.floeTop(tx) - 6;
          this.thrown.push({ x: h.x, y: h.y, vx: (tx - h.x) / T, vy: (ty - h.y - 0.5 * 900 * T * T) / T, t: 0 });
          this.mouth = 1;
          this.bState = 'toss';
          this.bT = 0.4;
          this.huntCd = ph === 3 ? 2.5 : 3.5;
          audio.pop();
        }
        break;
      }
      case 'toss':
        this.bvx *= 0.9;
        this.bvy *= 0.9;
        if (this.bT <= 0) this.bState = 'swim';
        break;
      case 'biteWind': {
        this.face = dx > 0 ? 1 : -1;
        this.mouth = Math.min(1, this.mouth + dt * 4);
        this.bvx *= 0.9;
        this.bvy *= 0.9;
        if (this.bT <= 0) {
          this.bState = 'bite';
          this.bT = 0.35;
          this.lockX = dx / dist;
          this.lockY = dy / dist;
          this.hitThis = false;
        }
        break;
      }
      case 'bite': {
        this.mouth = 1;
        this.bvx = this.lockX * 470;
        this.bvy = this.lockY * 470;
        const h = this.head();
        if (!this.hitThis && Math.hypot(h.x - this.px, h.y - this.py) < 46 + DIVER_R) {
          this.hitThis = true;
          this.hurt(6, '¡Mordisco!', true);
          this.knock = { vx: this.lockX * 520, vy: this.lockY * 520, t: 0.4 };
        }
        if (this.bT <= 0) {
          this.bState = 'swim';
          this.atkCd = ph === 3 ? 1.0 : 1.5;
          // Fase 3: a veces repite el mordisco
          if (ph === 3 && !this.hitThis && Math.random() < 0.5) {
            this.bState = 'biteWind';
            this.bT = 0.3;
          }
        }
        break;
      }
      case 'swipeWind': {
        this.face = dx > 0 ? 1 : -1;
        this.swipe = Math.min(0.45, this.swipe + dt * 2);
        this.bvx *= 0.85;
        this.bvy *= 0.85;
        if (this.bT <= 0) {
          this.bState = 'swipe';
          this.bT = 0.25;
          this.hitThis = false;
          audio.slash();
        }
        break;
      }
      case 'swipe': {
        this.swipe = 1;
        const sx = this.bx + this.face * BEAR_L * 0.3;
        const sy = this.by;
        const ddx = this.px - sx;
        const ddy = this.py - sy;
        if (!this.hitThis && Math.hypot(ddx, ddy) < 170 + DIVER_R && ddx * this.face > -30) {
          this.hitThis = true;
          this.hurt(5, '¡Zarpazo!', true);
          const l = Math.hypot(ddx, ddy) || 1;
          this.knock = { vx: (ddx / l) * 650, vy: (ddy / l) * 650, t: 0.5 };
        }
        if (this.bT <= 0) {
          this.bState = 'swim';
          this.atkCd = ph === 3 ? 1.1 : 1.6;
        }
        break;
      }
      case 'leapGo': {
        // Nada deprisa hasta debajo del borde del témpano
        const side = this.bx < this.floe.x ? -1 : 1;
        const ex = this.floe.x + side * (this.floe.w / 2 + 70);
        toward(ex, WATER_Y + 150, swimSp * 1.6);
        if (Math.hypot(ex - this.bx, WATER_Y + 150 - this.by) < 50 || this.bT <= 0) {
          this.bState = 'leap';
          this.bvx = (this.floe.x - this.bx) * 1.15;
          this.bvy = -760;
          this.face = this.bvx >= 0 ? 1 : -1;
          audio.splash();
          this.bubbles.explode(18, this.bx, WATER_Y + 6);
        }
        break;
      }
      case 'leap': {
        // Sale del agua de un salto y cae sobre el témpano
        this.stand = this.approach(this.stand, 0.6, 3, dt);
        this.bvy += 1300 * dt;
        const landY = this.floeTop(this.bx) - BEAR_H * 0.42;
        if (this.bvy > 0 && this.underFloe(this.bx) && this.by >= landY) {
          this.by = landY;
          this.landSlam();
          this.bState = 'eat';
          this.bT = 0.5;
          this.sinceEat = 0;
        } else if (this.bvy > 0 && this.by > WATER_Y + 40) {
          // Se quedó corto: otra vez al agua
          this.bState = 'swim';
        }
        return this.moveBear(dt, true);
      }
      case 'return': {
        // Nada hasta el borde del témpano para subirse
        const side = this.bx < this.floe.x ? -1 : 1;
        const ex = this.floe.x + side * (this.floe.w / 2 + 40);
        toward(ex, WATER_Y + 50, swimSp * 1.7);
        if (Math.hypot(ex - this.bx, WATER_Y + 50 - this.by) < 40) {
          this.bState = 'climb';
          this.bT = 0.35;
          this.face = -side;
        }
        break;
      }
      case 'climb': {
        const ex = this.floe.x + (this.bx < this.floe.x ? -1 : 1) * (this.floe.w / 2 - 80);
        const f = Phaser.Math.Clamp(1 - this.bT / 0.35, 0, 1);
        this.bx += (ex - this.bx) * Math.min(1, dt * 5);
        this.by += (this.floeTop(ex) - BEAR_H * 0.42 - this.by) * f * Math.min(1, dt * 8);
        this.stand = f;
        if (this.bT <= 0) {
          this.bState = 'eat';
          this.bT = 0.4;
          this.sinceEat = 0;
          this.floatText(this.bx, this.by - 90, '¡Va a comer!', '#ffe0b0', 18, 1000);
        }
        break;
      }
      case 'eat': {
        standOnFloe();
        this.eat = this.approach(this.eat, 1, 3, dt);
        this.mouth = 0.4 + 0.3 * Math.sin(this.t * 12);
        if (this.bT <= 0) {
          if (this.pile > 0) {
            // Cada pez: escudo y algo de vida
            this.pile--;
            this.shield = Math.min(MAX_SHIELD, this.shield + 1);
            this.hp = Math.min(MAX_HP, this.hp + 1);
            this.floatText(this.bx, this.by - 90, '+🛡 +❤', '#9fdcff', 20, 700);
            this.bT = 0.6;
          } else {
            this.bState = 'onIce';
            this.bT = 1.8;
          }
        }
        break;
      }
      case 'fall': {
        this.stand = this.approach(this.stand, 0, 4, dt);
        this.eat = 0;
        this.bvy += 700 * dt;
        this.bx += this.bvx * dt;
        this.by += this.bvy * dt;
        if (this.by > WATER_Y + 40 && !this.underFloe(this.bx)) {
          audio.splash();
          this.bubbles.explode(24, this.bx, WATER_Y + 8);
          this.bState = 'stunned';
          this.bT = ph === 3 ? 1.6 : 2.0;
          this.bvx *= 0.3;
          this.bvy = 30;
        } else if (this.by > WATER_Y + 40) {
          // Cae junto al témpano: lo empuja fuera de él
          this.bx += (this.bx < this.floe.x ? -1 : 1) * 260 * dt;
        }
        return this.moveBear(dt, true);
      }
      case 'stunned':
        this.bvx *= 0.95;
        this.bvy = this.approach(this.bvy, 15, 60, dt);
        this.mouth = 0.3;
        if (this.bT <= 0) {
          this.bState = 'swim';
          this.atkCd = 0.8;
          this.huntCd = 2;
        }
        break;
      case 'dying':
        this.dead = Math.min(1, this.dead + dt * 0.6);
        this.bvx *= 0.95;
        this.bvy = 25;
        break;
    }
    if (!this.onIce()) this.moveBear(dt, false);
  }

  private moveBear(dt: number, free: boolean): void {
    this.bx += this.bvx * dt;
    this.by += this.bvy * dt;
    if (free) return;
    // Dentro del agua de la cueva, sin meterse bajo el témpano ni en la antesala
    this.bx = Phaser.Math.Clamp(this.bx, GATE_X + 140, WW - 140);
    const top = (this.underFloe(this.bx) ? this.floeBottom(this.bx) : WATER_Y) + BEAR_H * 0.3;
    this.by = Phaser.Math.Clamp(this.by, top, floorAt(this.bx) - BEAR_H * 0.45);
    if (!this.gateOpen()) this.bx = Math.max(this.bx, GATE_X + 200);
  }

  // ---------------------------------------------------------------- dibujo

  private render(dt: number): void {
    const g = this.g;
    g.clear();
    const t = this.t;
    const cam = this.cameras.main;
    // Pedestal con el ancla
    const pg = this.pedestalG;
    pg.clear();
    const pd = this.pedestal();
    const fy = floorAt(pd.x);
    pg.fillStyle(0x6c8ca4);
    pg.fillRect(pd.x - 26, pd.y, 52, fy - pd.y);
    pg.fillStyle(0xcfe8f6);
    pg.fillRoundedRect(pd.x - 42, pd.y - 10, 84, 18, 6);
    pg.fillRoundedRect(pd.x - 40, fy - 20, 80, 20, 6);
    if (!this.hasWeapon) {
      const bob = Math.sin(t * 2) * 5;
      pg.fillStyle(0xbfe8ff, 0.2 + 0.08 * Math.sin(t * 3));
      pg.fillCircle(pd.x, pd.y - 36 + bob, 46);
      pg.lineStyle(4, 0x8a9aa8);
      pg.lineBetween(pd.x, pd.y - 70 + bob, pd.x, pd.y - 14 + bob);
      pg.lineStyle(5, 0x5a6a78);
      pg.beginPath();
      pg.arc(pd.x, pd.y - 30 + bob, 18, 0.2, Math.PI - 0.2, false);
      pg.strokePath();
      pg.fillStyle(0x5a6a78);
      pg.fillCircle(pd.x, pd.y - 72 + bob, 6);
    }
    // Reja
    const gTop = ceilAt(GATE_X);
    const gBot = floorAt(GATE_X);
    const hgt = Math.max(0, (gBot - gTop) * (1 - this.gateY));
    g.fillStyle(0x2a3a4a);
    for (let k = 0; k < 4; k++) g.fillRect(GATE_X - 12 + k * 8, gTop, 5, hgt);
    if (hgt > 4) g.fillRect(GATE_X - 14, gTop + hgt - 8, 34, 8);
    // Peces que nadan
    for (const f of this.fish) {
      const a = Math.atan2(f.vy, f.vx);
      const s = f.vx >= 0 ? 1 : -1;
      g.fillStyle(0xb8a878);
      g.fillEllipse(f.x, f.y, 26, 10);
      g.fillStyle(0xf0ecd8);
      g.fillEllipse(f.x + s * 2, f.y + 2, 18, 4);
      g.fillStyle(0x8a7a50);
      g.fillTriangle(f.x - s * 12, f.y, f.x - s * 20, f.y - 6 + Math.sin(t * 10 + a) * 2, f.x - s * 20, f.y + 6);
    }

    // Témpano, montón de peces y superficie del agua
    const fg = this.floeG;
    fg.clear();
    const fl = this.floe;
    const pts = (top: boolean) => {
      const out: Phaser.Geom.Point[] = [];
      for (let k = 0; k <= 12; k++) {
        const x = fl.x - fl.w / 2 + (k / 12) * fl.w;
        const jag = top ? Math.sin(k * 2.1) * 3 : Math.sin(k * 1.7) * 6;
        out.push(new Phaser.Geom.Point(x, (top ? this.floeTop(x) : this.floeBottom(x)) + jag));
      }
      return out;
    };
    const topP = pts(true);
    const botP = pts(false).reverse();
    fg.fillStyle(0x9fd2ea, 0.92);
    fg.fillPoints([...topP, ...botP], true);
    fg.fillStyle(0xf6fcff);
    fg.fillPoints([...topP, ...topP.slice().reverse().map((p) => new Phaser.Geom.Point(p.x, p.y + 12))], true);
    fg.lineStyle(2, 0xffffff, 0.8);
    fg.strokePoints(topP, false);
    // Montón de peces
    for (let k = 0; k < this.pile; k++) {
      const x = fl.x - 70 + (k % 5) * 30 + Math.floor(k / 5) * 14;
      const y = this.floeTop(x) - 6 - Math.floor(k / 5) * 8;
      fg.fillStyle(0xb8a878);
      fg.fillEllipse(x, y, 24, 9);
      fg.fillStyle(0x8a7a50);
      fg.fillTriangle(x + 11, y, x + 18, y - 5, x + 18, y + 5);
    }
    // Superficie del agua (ondas) a ambos lados del témpano
    fg.lineStyle(3, 0xe8f8ff, 0.7);
    fg.beginPath();
    let started = false;
    for (let x = GATE_X + 120; x <= WW - 30; x += 12) {
      if (this.underFloe(x)) {
        started = false;
        continue;
      }
      const y = WATER_Y + Math.sin(x * 0.03 + t * 2.2) * 3;
      if (!started) {
        fg.moveTo(x, y);
        started = true;
      } else fg.lineTo(x, y);
    }
    fg.strokePath();
    fg.fillStyle(0xbfe8ff, 0.08);
    fg.fillRect(GATE_X + 120, WATER_Y, WW - GATE_X - 150, 26);

    const fx = this.fx;
    fx.clear();
    // Peces en el aire
    for (const p of this.thrown) {
      fx.fillStyle(0xb8a878);
      fx.fillEllipse(p.x, p.y, 24, 9);
    }
    // Aviso del zarpazo desde el hielo
    if (this.bState === 'paw') {
      const al = 0.25 + 0.2 * Math.sin(t * 30);
      fx.fillStyle(0xff4d3a, al);
      fx.fillCircle(this.lockX, this.lockY, 95);
    }
    if (this.bState === 'biteWind' || this.bState === 'swipeWind') {
      const h = this.head();
      fx.lineStyle(4, 0xff4d3a, 0.5 + 0.4 * Math.sin(t * 30));
      fx.strokeCircle(h.x, h.y, this.bState === 'swipeWind' ? 70 : 46);
    }
    // Ondas de corriente bajando desde el témpano
    for (const w of this.waves) {
      if (w.r < 20 || w.life <= 0) continue;
      const al = Math.min(1, w.life / 0.8) * 0.7;
      for (const dr of [-14, 0, 14]) {
        fx.lineStyle(dr === 0 ? 5 : 2, 0xe8f8ff, al * (dr === 0 ? 1 : 0.5));
        fx.beginPath();
        fx.arc(w.x, w.y, w.r + dr, 0.15, Math.PI - 0.15, false);
        fx.strokePath();
      }
      // Flechas hacia abajo dentro de la onda
      for (let a = 0.5; a < Math.PI - 0.4; a += 0.45) {
        const x = w.x + Math.cos(a) * w.r;
        const y = w.y + Math.sin(a) * w.r;
        fx.lineStyle(3, 0xffffff, al * 0.8);
        fx.lineBetween(x, y - 10, x, y + 10);
        fx.lineBetween(x - 6, y + 4, x, y + 10);
        fx.lineBetween(x + 6, y + 4, x, y + 10);
      }
    }
    if (this.bState === 'stunned') {
      fx.lineStyle(3, 0xffe066, 0.8);
      for (let k = 0; k < 3; k++) {
        const a = t * 4 + (k * Math.PI * 2) / 3;
        fx.strokeCircle(this.bx + Math.cos(a) * 40, this.by - BEAR_H * 0.6 + Math.sin(a) * 10, 6);
      }
    }
    // Ancla y cuerda
    if (this.harpoon || this.rope) {
      const hx = this.harpoon ? this.harpoon.x : this.rope!.x;
      const hy = this.harpoon ? this.harpoon.y : this.rope!.y;
      fx.lineStyle(2.5, 0xd8c8a0, 0.9);
      fx.lineBetween(this.px, this.py, hx, hy);
      fx.fillStyle(0x5a6a78);
      fx.fillCircle(hx, hy, 6);
    }
    for (const b of this.blastsList) {
      b.life -= dt;
      fx.lineStyle(3, b.color, Math.max(0, b.life / 0.3));
      fx.strokeCircle(b.x, b.y, b.r * (1.3 - b.life / 0.3 * 0.3));
    }
    this.blastsList = this.blastsList.filter((b) => b.life > 0);
    {
      const c = controls();
      const on = !!(this.joyPtr && this.joyPtr.isDown);
      fx.lineStyle(3, 0xffffff, on ? 0.4 : 0.22);
      fx.strokeCircle(cam.scrollX + c.joyX, cam.scrollY + c.joyY, c.joyR);
      fx.fillStyle(0xffffff, on ? 0.32 : 0.16);
      fx.fillCircle(cam.scrollX + c.joyX + (on ? this.joy.x : 0) * c.joyR * 0.85, cam.scrollY + c.joyY + (on ? this.joy.y : 0) * c.joyR * 0.85, c.joyR * 0.42);
    }

    // Modelos
    const blink = this.hurtT > 0 && Math.floor(t * 12) % 2 === 0;
    this.diver.root.visible = !blink || this.over;
    this.diver.update({
      x: this.px, y: this.py, angle: this.facing, kick: this.kick, kickAmp: 0.5, weapon: this.hasWeapon ? 'speargun' : 'knife', ammo: 1,
      aim: this.facing, slash: 0, flash: this.flash, boost: 0, dt,
    });
    const tilt = this.onIce() ? 0 : Phaser.Math.Clamp(-this.bvy / 400, -0.5, 0.5) * this.face;
    this.bear.update({
      x: this.bx, y: this.by, face: this.face, tilt, swim: t * (this.onIce() ? 0 : 4), mouth: this.mouth, swipe: this.swipe,
      stand: this.stand, eat: this.eat, flash: this.bFlash, dead: this.dead,
    }, dt);
    this.drawHud();
  }

  private drawHud(): void {
    const h = this.hud;
    h.clear();
    h.fillStyle(0x021a33, 0.5);
    h.fillRoundedRect(14, 12, GAME_W - 28, 50, 25);
    const frac = Phaser.Math.Clamp(this.oxygen / this.maxO2, 0, 1);
    const w = GAME_W - 104;
    h.fillStyle(0x0b2540, 0.95);
    h.fillRoundedRect(64, 30, w, 14, 7);
    const low = frac <= 0.25;
    h.fillStyle(frac > 0.5 ? 0x5ce1ff : !low ? 0xffc531 : 0xff4d4d, low ? 0.6 + 0.4 * Math.sin(this.t * 12) : 1);
    if (frac > 0) h.fillRoundedRect(64, 30, Math.max(14, w * frac), 14, 7);
    h.fillStyle(0xbff6ff);
    h.fillCircle(42, 37, 9);
    h.fillStyle(0x0b2540);
    h.fillCircle(42, 37, 5);
    h.fillStyle(0x021a33, 0.5);
    h.fillCircle(PAUSE.x, PAUSE.y, 24);
    if (!this.fighting) return;
    // Vida (3 tramos) y escudo
    const bw = GAME_W - 140;
    const bx = (GAME_W - bw) / 2;
    const segW = (bw - 8) / 3;
    for (let s = 0; s < 3; s++) {
      const x = bx + s * (segW + 4);
      h.fillStyle(0x000000, 0.45);
      h.fillRoundedRect(x, 88, segW, 12, 6);
      const hpIn = Phaser.Math.Clamp(this.hp - (2 - s) * 8, 0, 8);
      if (hpIn > 0) {
        h.fillStyle(0xff7a2f);
        h.fillRoundedRect(x, 88, (segW * hpIn) / 8, 12, 6);
      }
    }
    const pw = (bw - 5 * 4) / MAX_SHIELD;
    for (let k = 0; k < MAX_SHIELD; k++) {
      h.fillStyle(k < this.shield ? 0x7fd0ff : 0x000000, k < this.shield ? 1 : 0.35);
      h.fillRoundedRect(bx + k * (pw + 4), 106, pw, 8, 4);
    }
    if (this.hasWeapon) {
      const ready = this.harpoonCd <= 0 && !this.harpoon;
      h.fillStyle(0x0ea5e9, ready ? 1 : 0.5);
      h.fillCircle(BTN.x, BTN.y, BTN.r);
      h.lineStyle(4, 0xffffff, 0.8);
      h.strokeCircle(BTN.x, BTN.y, BTN.r);
    }
  }

  private floatText(x: number, y: number, msg: string, color: string, size: number, dur = 1100): void {
    const t = lt(this, x, y, msg, size, color, 900).setDepth(60);
    this.tweens.add({ targets: t, y: y - 50, alpha: 0, duration: dur, onComplete: () => t.destroy() });
  }

  // ---------------------------------------------------------------- final

  private win(): void {
    this.over = true;
    this.bState = 'dying';
    audio.setBoss(false);
    audio.goal();
    vibrate([80, 40, 160]);
    this.hitStop = 0.3;
    this.cameras.main.flash(500, 255, 255, 255);
    this.cameras.main.shake(600, 0.014);
    const title = lt(this, GAME_W / 2, GAME_H * 0.42, '👑 ¡NANUK\nDERROTADO!', 40, '#ffe066', 900).setDepth(120).setScale(0.3).setScrollFactor(0);
    this.tweens.add({ targets: title, scale: 1, duration: 500, ease: 'Back.Out' });
    const p = this.add.particles(this.bx, this.by, 'coin', { speed: { min: 150, max: 380 }, angle: { min: 200, max: 340 }, gravityY: 500, scale: { start: 1, end: 0.4 }, lifespan: 1400, emitting: false }).setDepth(110);
    p.explode(50);
    const meta = getMeta();
    meta.killTotal++;
    meta.kills.polarBear = (meta.kills.polarBear ?? 0) + 1;
    if (!meta.bosses.includes('polarBear')) meta.bosses.push('polarBear');
    if (!meta.seen.includes('e:polarBear')) {
      meta.seen.push('e:polarBear');
      this.carry.newSeen++;
    }
    persist();
    const lv = LEVELS[this.carry.level];
    const bossCoins = Math.round(ENEMIES.polarBear.coins * lv.coinMult);
    this.time.delayedCall(2600, () => this.scene.start('Result', {
      ...this.carry, enemies: this.carry.enemies + 1, enemyCoins: this.carry.enemyCoins + bossCoins, reachedGoal: true, reason: 'goal',
    } as DiveResult));
  }

  private lose(): void {
    if (this.over) return;
    this.over = true;
    this.oxygen = 0;
    audio.outOfAir();
    audio.setBoss(false);
    this.time.delayedCall(700, () => {
      const layer = modal(this, GAME_W - 60, 400, GRAD.red, 0xf87171, 160);
      const y0 = (GAME_H - 400) / 2;
      layer.add(label(this, GAME_W / 2, y0 + 62, '🫧', 52, '#ffffff', 800));
      layer.add(label(this, GAME_W / 2, y0 + 128, '¡SIN OXÍGENO!', 32, '#ffffff', 900));
      layer.add(label(this, GAME_W / 2, y0 + 166, 'La puerta guarda tu progreso: vuelves\na la cueva con la botella llena', 14, '#fecaca', 800));
      layer.add(pill(this, GAME_W / 2, y0 + 248, GAME_W - 140, 58, 'Reintentar  ↻', () => this.scene.restart({ carry: this.carry }), { color: '#991b1b', size: 19 }));
      layer.add(pill(this, GAME_W / 2, y0 + 322, GAME_W - 140, 52, 'Rendirse', () => this.giveUp(), { outline: 0xffffff, color: '#ffffff', size: 17 }));
      pinToScreen(layer);
    });
  }

  private giveUp(): void {
    const frac = Math.max(0, this.hp / MAX_HP);
    const bossInfo = frac < 1 ? { name: 'Nanuk', frac, coins: Math.round(ENEMIES.polarBear.coins * LEVELS[this.carry.level].coinMult * (1 - frac) * 0.4) } : undefined;
    this.scene.start('Result', { ...this.carry, goalCoins: 0, reachedGoal: false, reason: 'oxygen', bossInfo } as DiveResult);
  }

  private openPause(): void {
    if (this.paused || this.over) return;
    this.paused = true;
    this.tweens.pauseAll();
    this.time.paused = true;
    this.joyPtr = null;
    const layer = modal(this, GAME_W - 80, 380, GRAD.night, 0x7dd3fc, 190);
    const y0 = (GAME_H - 380) / 2;
    layer.add(label(this, GAME_W / 2, y0 + 60, 'PAUSA', 32, '#ffffff', 900).setLetterSpacing(2));
    layer.add(label(this, GAME_W / 2, y0 + 94, '👑 Cueva de Nanuk', 14, '#cbd5e1', 800));
    const resume = () => {
      this.tweens.resumeAll();
      this.time.paused = false;
    };
    layer.add(pill(this, GAME_W / 2, y0 + 160, GAME_W - 140, 56, '▶  Continuar', () => {
      layer.destroy();
      resume();
      window.setTimeout(() => (this.paused = false), 80);
    }, { size: 19 }));
    layer.add(pill(this, GAME_W / 2, y0 + 232, GAME_W - 140, 52, '↻  Empezar de nuevo', () => {
      resume();
      this.scene.restart({ carry: this.carry });
    }, { outline: 0xffffff, color: '#ffffff', size: 16 }));
    layer.add(pill(this, GAME_W / 2, y0 + 300, GAME_W - 140, 52, '🏳️  Rendirse', () => {
      resume();
      this.giveUp();
    }, { outline: 0xffffff, color: '#ffffff', size: 16 }));
    pinToScreen(layer);
  }
}

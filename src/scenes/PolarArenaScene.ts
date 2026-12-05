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
import { BearPawModel, PolarBearModel } from '../bosses3d';

/**
 * Nanuk, el oso polar (jefe final del Mar de Hielo), cazando en los agujeros de respiración.
 * Bajo una placa de hielo gruesa solo hay aire en unos pocos agujeros. El oso camina por encima, se aposta en el
 * agujero al que te acercas y mete la zarpa de golpe. Tras el golpe se queda un momento con la cabeza bajo el hielo:
 * es cuando se le puede herir. Arma: señuelo de foca (lo engaña y lo deja aturdido) y el arpón de siempre.
 */

const WW = 1800;
const WH = 1120;
const GATE_X = 420;
const ICE_TOP = 150; // superficie del hielo (por encima no se ve nada)
const ICE_BOT = 192; // cara de abajo: una capa fina
const WATER_LVL = ICE_TOP + 4; // en un agujero, el agua llega casi arriba
const HOLE_W = 72;
const PAW_T = 0.5; // duración del zarpazo con la pata
const MAX_HP = 18;
const DIVER_R = 15;
const BEAR_L = 220;
const BEAR_H = 110;
const DECOY_MAX = 2;
const DECOY_RECHARGE = 16;
let BTN = arenaBtn();
const PAUSE = { x: 40, y: 122 };

function ceilAt(x: number): number {
  const main = 110 + 26 * Math.sin(x * 0.007) + 16 * Math.sin(x * 0.019 + 2);
  const ante = 640 + 12 * Math.sin(x * 0.03);
  if (x < GATE_X) return ante;
  if (x < GATE_X + 120) return ICE_BOT;
  return main;
}
function floorAt(x: number): number {
  return 1040 + 16 * Math.sin(x * 0.008) + 9 * Math.sin(x * 0.023);
}

type BState = 'idle' | 'walk' | 'wait' | 'strikeWind' | 'strike' | 'stuck' | 'dazed' | 'pull' | 'plunge' | 'swim' | 'biteWind' | 'bite' | 'swipeWind' | 'swipe' | 'climb' | 'wdazed' | 'dying';

interface Hole {
  x: number;
  frozen: number; // 0 abierto → 1 congelado
}

interface Decoy {
  x: number;
  y: number;
  hole: number;
  life: number;
  popped: boolean;
  free: boolean; // soltado con el oso en el agua: se queda flotando donde está, de cebo
}

export class PolarArenaScene extends Phaser.Scene {
  private carry!: DiveResult;
  private world!: World3D;
  private diver!: Diver3D;
  private bear!: PolarBearModel;
  private g!: Phaser.GameObjects.Graphics;
  private iceG!: Phaser.GameObjects.Graphics;
  private fx!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Graphics;
  private pedestalG!: Phaser.GameObjects.Graphics;
  private bubbles!: Phaser.GameObjects.Particles.ParticleEmitter;
  private crumbs!: Phaser.GameObjects.Particles.ParticleEmitter;
  private hudItems: Phaser.GameObjects.GameObject[] = [];
  private btnIcon!: Phaser.GameObjects.Text;
  private btnCount!: Phaser.GameObjects.Text;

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
  private shotCd = 0;
  private shots: { x: number; y: number; vx: number; vy: number; life: number }[] = [];
  private decoys: Decoy[] = [];
  private decoyN = DECOY_MAX;
  private decoyT = 0;
  private breathHint = false;
  private greaseHint = false;
  private farT = 0;
  private joyPtr: Phaser.Input.Pointer | null = null;
  private joyO = { x: 0, y: 0 };
  private joy = { x: 0, y: 0 };
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  // Nanuk
  private bx = 1100;
  private by = 300;
  private bvx = 0;
  private bvy = 0;
  private face = -1;
  private bState: BState = 'idle';
  private bT = 0;
  private hp = MAX_HP;
  private bFlash = 0;
  private mouth = 0;
  private swipe = 0;
  private stand = 1;
  private eat = 0;
  private tilt = 0;
  private walkAnim = 0;
  private dead = 0;
  private hole = 2;
  private reTarget = 0;
  private waitT = 0;
  private hitThis = false;
  private atkCd = 0;
  private lockX = 0;
  private lockY = 0;
  private plungeCd = 14;
  private underT = 0;
  private phaseShown = 1;
  private feint = false;
  private pawStrike = false;
  private pawReach = 0;
  private paw!: BearPawModel;
  private shade!: Phaser.GameObjects.Image;
  private strikeFx = 0;
  private holes: Hole[] = [];
  private chunks: { x: number; y: number; vy: number }[] = [];
  private blasts: { x: number; y: number; r: number; life: number; color: number }[] = [];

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
    // Agua helada: la botella dura menos que en otras salas
    this.maxO2 = Math.round(Math.min(22, 14 + val('oxygen') * 0.06));
    this.speed = val('suit') * PX_PER_M;
    this.armor = val('armor');
    Object.assign(this, {
      px: 110, py: floorAt(110) - 220, vx: 0, vy: 0, facing: 0, oxygen: this.maxO2, hurtT: 0, flash: 0, knock: null, hasWeapon: false, shotCd: 0, shots: [], decoys: [], decoyN: DECOY_MAX, decoyT: 0,
      breathHint: false, greaseHint: false, farT: 0, joyPtr: null,
      bx: 1180, by: ICE_TOP - BEAR_H * 0.42, bvx: 0, bvy: 0, face: -1, bState: 'idle', bT: 0, hp: MAX_HP, bFlash: 0, mouth: 0, swipe: 0, stand: 1, eat: 0, tilt: 0, walkAnim: 0, dead: 0,
      hole: 2, reTarget: 0, waitT: 0, hitThis: false, atkCd: 0, plungeCd: 14, underT: 0, phaseShown: 1, feint: false, chunks: [], blasts: [],
      gateY: 0, camTarget: null, hitStop: 0, t: 0, over: false, paused: false, fighting: false,
    });
    this.holes = [640, 920, 1200, 1480, 1700].map((x) => ({ x, frozen: 0 }));
  }

  // ------------------------------------------------------------------ geometría

  private inHole(x: number, pad = 0): number {
    return this.holes.findIndex((h) => h.frozen < 0.9 && Math.abs(x - h.x) < HOLE_W / 2 - pad);
  }
  private nearestHole(x: number, exclude = -1): number {
    let best = -1;
    let bd = Infinity;
    this.holes.forEach((h, i) => {
      if (i === exclude || h.frozen > 0.5) return;
      const d = Math.abs(h.x - x);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best < 0 ? 0 : best;
  }
  /** Techo para el buceador: la placa de hielo o, dentro de un agujero, la superficie del agua. */
  private topAt(x: number): number {
    if (x < GATE_X + 120) return ceilAt(x);
    return this.inHole(x, DIVER_R * 0.4) >= 0 ? WATER_LVL : ICE_BOT;
  }
  /** Posición del cuerpo para que la cabeza quede metida en el agujero (oso inclinado hacia abajo). */
  private plungedPos(dip: number): { x: number; y: number } {
    const a = 1.45;
    const hx = this.holes[this.hole].x;
    const headY = ICE_BOT + dip;
    return { x: hx - this.face * BEAR_L * 0.5 * Math.cos(a), y: headY - BEAR_L * 0.5 * Math.sin(a) };
  }

  private standY(): number {
    return ICE_TOP - BEAR_H * 0.42;
  }
  /** Cabeza del oso metida en el agujero (el punto débil). */
  private headInHole(): { x: number; y: number } {
    if (this.bState === 'wdazed') return { x: this.bx + this.face * BEAR_L * 0.42, y: this.by - BEAR_H * 0.05 };
    return { x: this.holes[this.hole].x, y: ICE_BOT + (this.bState === 'dazed' ? 80 : 66) };
  }
  /** Sobre el hielo no se le ve: solo su sombra a través de la placa. */
  private hidden(): boolean {
    return ['idle', 'walk', 'wait', 'strikeWind'].includes(this.bState);
  }

  private headExposed(): boolean {
    return this.bState === 'stuck' || this.bState === 'dazed' || this.bState === 'wdazed' || (this.bState === 'strike' && !this.pawStrike);
  }
  private inWater(): boolean {
    return ['swim', 'biteWind', 'bite', 'swipeWind', 'swipe', 'climb', 'wdazed'].includes(this.bState);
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
    this.iceG = this.add.graphics().setDepth(12);
    this.fx = this.add.graphics().setDepth(20);
    // Sombra difusa del oso a través del hielo (degradado radial suave, sin bordes)
    if (!this.textures.exists('nanuk-shade')) {
      const tex = this.textures.createCanvas('nanuk-shade', 256, 128)!;
      const c = tex.getContext();
      const gr = c.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(2,8,14,0.62)');
      gr.addColorStop(0.45, 'rgba(2,8,14,0.4)');
      gr.addColorStop(1, 'rgba(2,8,14,0)');
      c.setTransform(2, 0, 0, 1, 0, 0);
      c.fillStyle = gr;
      c.fillRect(0, 0, 128, 128);
      tex.refresh();
    }
    this.shade = this.add.image(0, 0, 'nanuk-shade').setDepth(12.5).setDisplaySize(400, 120).setVisible(false);
    this.hud = this.add.graphics().setDepth(100).setScrollFactor(0);
    this.bubbles = this.add.particles(0, 0, 'bubble', { speed: { min: 20, max: 80 }, speedY: { min: -120, max: -40 }, scale: { min: 0.3, max: 0.9 }, lifespan: 1400, alpha: { start: 0.8, end: 0 }, emitting: false }).setDepth(21);
    this.crumbs = this.add.particles(0, 0, 'dot', { speed: { min: 30, max: 120 }, angle: { min: 60, max: 120 }, gravityY: 500, scale: { start: 0.8, end: 0.3 }, tint: 0xeaf8ff, lifespan: 900, emitting: false }).setDepth(21);

    const meta = getMeta();
    const sc = cosmeticColor(meta, 'suit');
    const suit = sc >= 0 ? sc : [0xd9573e, 0xd97a2e, 0x2fa866, 0x2f7fbf, 0x8455a8, 0x30353d][Math.min(5, Math.floor(getSave().upgrades.suit / 5))];
    this.diver = new Diver3D(suit, cosmeticColor(meta, 'helmet'), cosmeticColor(meta, 'fins'), currentEquip());
    this.world.scene.add(this.diver.root);
    this.bear = new PolarBearModel(BEAR_L, BEAR_H);
    this.world.scene.add(this.bear.obj);
    this.paw = new BearPawModel(150, BEAR_H);
    this.world.scene.add(this.paw.obj);

    const btnBg = this.add.graphics().setDepth(100).setScrollFactor(0);
    btnBg.fillStyle(0x000000, 0.25);
    btnBg.fillCircle(BTN.x, BTN.y + 4, BTN.r);
    this.btnIcon = label(this, BTN.x, BTN.y - 4, '🦭', 38, '#ffffff', 800).setScale(BTN.r / 50).setDepth(102).setScrollFactor(0);
    const btnL = label(this, BTN.x, BTN.y + BTN.r * 0.68, 'SEÑUELO', 11, '#ffffff', 900).setDepth(102).setScrollFactor(0).setLetterSpacing(1);
    this.btnCount = label(this, BTN.x + BTN.r * 0.72, BTN.y - BTN.r * 0.72, '', 16, '#ffffff', 900).setDepth(103).setScrollFactor(0);
    const bossName = lt(this, GAME_W / 2, 74, '👑 NANUK', 16, '#ffb03a', 900).setDepth(101).setScrollFactor(0);
    this.hudItems = [btnBg, this.btnIcon, btnL, this.btnCount, bossName];
    this.showHud(false);
    lt(this, PAUSE.x, PAUSE.y, '⏸', 26, '#ffffff', 800).setDepth(102).setScrollFactor(0);

    this.input.addPointer(2);
    this.keys = this.input.keyboard!.addKeys('LEFT,RIGHT,UP,DOWN,A,D,W,S,SPACE,E') as Record<string, Phaser.Input.Keyboard.Key>;
    this.input.keyboard!.on('keydown-E', () => this.dropDecoy());
    this.input.keyboard!.on('keydown-SPACE', () => this.shoot());
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.paused || this.over) return;
      const x = p.x / RES;
      const y = p.y / RES;
      if (this.hasWeapon && Math.hypot(x - BTN.x, y - BTN.y) < BTN.r + 12) {
        this.dropDecoy();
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
      if (this.hasWeapon) this.shoot(this.worldPoint(p));
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p === this.joyPtr) {
        this.joyPtr = null;
        this.joy = { x: 0, y: 0 };
      }
    });
    this.cameras.main.setScroll(0, Phaser.Math.Clamp(this.py - GAME_H / 2, ICE_TOP - 130, WH - GAME_H));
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
    const key = 'arena-nanuk3';
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, WW, WH)!;
      const c = tex.getContext();
      // Cueva de hielo por encima de la placa (aire)
      const air = c.createLinearGradient(0, 0, 0, ICE_TOP);
      air.addColorStop(0, '#0c1a2a');
      air.addColorStop(1, '#24465e');
      c.fillStyle = air;
      c.fillRect(0, 0, WW, ICE_TOP);
      // Agua bajo el hielo: oscura, con columnas de luz solo bajo los agujeros
      const wg = c.createLinearGradient(0, ICE_BOT, 0, WH);
      wg.addColorStop(0, '#2a6688');
      wg.addColorStop(0.5, '#123a56');
      wg.addColorStop(1, '#06182a');
      c.fillStyle = wg;
      c.fillRect(0, ICE_TOP, WW, WH - ICE_TOP);
      for (const hx of [640, 920, 1200, 1480, 1700]) {
        const lg = c.createLinearGradient(0, ICE_BOT, 0, ICE_BOT + 600);
        lg.addColorStop(0, 'rgba(200,240,255,0.32)');
        lg.addColorStop(1, 'rgba(200,240,255,0)');
        c.fillStyle = lg;
        c.beginPath();
        c.moveTo(hx - HOLE_W / 2, ICE_BOT);
        c.lineTo(hx + HOLE_W / 2, ICE_BOT);
        c.lineTo(hx + HOLE_W * 1.6, ICE_BOT + 600);
        c.lineTo(hx - HOLE_W * 1.6, ICE_BOT + 600);
        c.fill();
      }
      // Roca helada alrededor de la sala
      const ice = document.createElement('canvas');
      ice.width = WW;
      ice.height = WH;
      const r = ice.getContext('2d')!;
      const ig = r.createLinearGradient(0, 0, 0, WH);
      ig.addColorStop(0, '#b8d8ea');
      ig.addColorStop(0.5, '#6e9cba');
      ig.addColorStop(1, '#2e5068');
      r.fillStyle = ig;
      r.fillRect(0, 0, WW, WH);
      r.strokeStyle = 'rgba(255,255,255,0.3)';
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
      r.strokeStyle = 'rgba(255,255,255,0.55)';
      r.lineWidth = 5;
      r.stroke(room);
      c.drawImage(ice, 0, 0);
      // Carámbanos en el techo de la cueva
      c.fillStyle = 'rgba(225,245,255,0.85)';
      for (let x = GATE_X + 160; x < WW - 50; x += 50 + ((x * 7) % 34)) {
        const y = ceilAt(x);
        const h = 26 + ((x * 13) % 60);
        c.beginPath();
        c.moveTo(x - 8, y - 2);
        c.lineTo(x + 8, y - 2);
        c.lineTo(x + 1, y + h);
        c.closePath();
        c.fill();
      }
      c.fillStyle = '#d8ecf6';
      c.beginPath();
      c.moveTo(30, floorAt(30));
      for (let x = 30; x <= WW - 30; x += 10) c.lineTo(x, floorAt(x));
      for (let x = WW - 30; x >= 30; x -= 10) c.lineTo(x, floorAt(x) - 14 - 5 * Math.sin(x * 0.04));
      c.fill();
      tex.refresh();
    }
    this.add.image(0, 0, key).setOrigin(0);
    this.add.tileSprite(0, ICE_BOT, WW, WH - ICE_BOT, 'caustics').setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.04).setTileScale(1.6);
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
      this.updateShots(dt);
      this.updateDecoys(dt);
      if (this.fighting) {
        this.oxygen -= dt;
        if (this.oxygen <= 0) this.lose();
      }
    }
    this.updateChunks(dt);
    this.updateBear(dt);
    this.updateCamera(dt);
    this.render(dt);
  }

  private phase(): number {
    return this.hp > 12 ? 1 : this.hp > 6 ? 2 : 3;
  }

  private updateCamera(dt: number): void {
    const cam = this.cameras.main;
    // Bajo el hielo, la cámara sube un poco para ver también al oso
    const tgt = this.camTarget ?? { x: this.px, y: this.py - 60 };
    const k = Math.min(1, dt * (this.camTarget ? 2.5 : 5));
    const nx = Phaser.Math.Clamp(cam.scrollX + (tgt.x - GAME_W / 2 - cam.scrollX) * k, 0, WW - GAME_W);
    // Por encima del hielo no se ve nada: la cámara no sube más allá de su superficie
    const ny = Phaser.Math.Clamp(cam.scrollY + (tgt.y - GAME_H * 0.5 - cam.scrollY) * k, ICE_TOP - 130, WH - GAME_H);
    cam.setScroll(nx, ny);
    this.world.syncCamera(cam.scrollX, cam.scrollY);
  }

  private gateOpen(): boolean {
    return this.gateY >= 0.95;
  }

  // ------------------------------------------------------------- buceador

  private updateDiver(dt: number): void {
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.flash = Math.max(0, this.flash - dt * 3);
    this.shotCd = Math.max(0, this.shotCd - dt);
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
    const steps = Math.max(1, Math.ceil((Math.hypot(mvx, mvy) * dt) / 8));
    for (let s = 0; s < steps; s++) {
      let nx = Phaser.Math.Clamp(this.px + (mvx * dt) / steps, 30 + DIVER_R + 2, WW - 30 - DIVER_R - 2);
      if (!this.gateOpen() && nx > GATE_X - DIVER_R - 10) nx = GATE_X - DIVER_R - 10;
      // Dentro de un agujero no se puede atravesar el hielo de lado
      if (this.py < ICE_BOT + DIVER_R - 2 && this.topAt(nx) + DIVER_R > this.py + 1) nx = this.px;
      const ny = Phaser.Math.Clamp(this.py + (mvy * dt) / steps, this.topAt(nx) + DIVER_R, floorAt(nx) - DIVER_R - 2);
      this.px = nx;
      this.py = ny;
    }
    // Respirar: con la cabeza en un agujero
    const h = this.inHole(this.px);
    if (this.fighting && h >= 0 && this.py < WATER_LVL + DIVER_R + 14) {
      this.oxygen = Math.min(this.maxO2, this.oxygen + dt * 9);
      if (Math.random() < 0.25) this.bubbles.explode(1, this.px, WATER_LVL + 4);
      if (!this.breathHint) {
        this.breathHint = true;
        this.floatText(this.px, this.py + 50, 'Respiras', '#bff6ff', 16, 1000);
      }
    }
    // Lejos de los agujeros (para que el oso se tire al agua a por ti)
    const nearHole = Math.abs(this.holes[this.nearestHole(this.px)].x - this.px) < 260 && this.py < ICE_BOT + 330;
    this.farT = nearHole ? Math.max(0, this.farT - dt * 2) : this.farT + dt;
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

  // ------------------------------------------------------- arpón y señuelo

  private shoot(pt?: { x: number; y: number }): void {
    if (!this.hasWeapon || this.over || this.paused || this.shotCd > 0) return;
    let ax = Math.cos(this.facing);
    let ay = Math.sin(this.facing);
    if (pt) {
      const d = Math.hypot(pt.x - this.px, pt.y - this.py) || 1;
      ax = (pt.x - this.px) / d;
      ay = (pt.y - this.py) / d;
    }
    this.facing = Math.atan2(ay, ax);
    this.shotCd = 0.5;
    this.shots.push({ x: this.px + ax * 20, y: this.py + ay * 20, vx: ax * 720, vy: ay * 720, life: 0.6 });
    this.diver.fire();
    audio.shoot();
    vibrate(12);
  }

  private updateShots(dt: number): void {
    for (const s of this.shots) {
      s.life -= dt;
      for (let st = 0; st < 3 && s.life > 0; st++) {
        s.x += (s.vx * dt) / 3;
        s.y += (s.vy * dt) / 3;
        // El hielo (o el aire del agujero) frena el arpón
        if (s.y < this.topAt(s.x) || s.y > floorAt(s.x) || s.x < 30 || s.x > WW - 30) {
          s.life = 0;
          this.bubbles.explode(3, s.x, s.y);
          break;
        }
        if (!this.fighting || this.bState === 'dying') continue;
        if (this.headExposed()) {
          const hd = this.headInHole();
          if (Math.hypot(s.x - hd.x, s.y - hd.y) < 46) {
            s.life = 0;
            this.hitBear(s.x, s.y, this.bState === 'dazed' || this.bState === 'wdazed' ? 1.5 : 1);
          }
        } else if (this.inWater() && this.bearDist(s.x, s.y) < 4) {
          // En el agua, su capa de grasa le protege: el arpón rebota
          s.life = 0;
          this.bFlash = 0.4;
          audio.hit();
          this.floatText(s.x, s.y - 30, this.greaseHint ? '¡Clink!' : '¡Su grasa le protege!', '#cbd5e1', 16, 900);
          this.greaseHint = true;
        }
      }
    }
    this.shots = this.shots.filter((s) => s.life > 0);
  }

  /** Suelta un señuelo de foca: flota hasta el agujero más cercano. */
  private dropDecoy(): void {
    if (!this.hasWeapon || this.over || this.paused) return;
    if (this.decoyN <= 0) {
      audio.denied();
      this.floatText(this.px, this.py - 40, 'Sin señuelos', '#ffb0b0', 16, 700);
      return;
    }
    this.decoyN--;
    const h = this.nearestHole(this.px);
    // Con el oso en el agua, la foca se queda aquí flotando y él va a por ella
    const free = this.inWater() && this.py > ICE_BOT + 40;
    this.decoys.push({ x: this.px, y: this.py, hole: h, life: free ? 8 : 12, popped: false, free });
    audio.pop();
    vibrate(15);
  }

  private updateDecoys(dt: number): void {
    if (this.decoyN < DECOY_MAX && this.fighting) {
      this.decoyT += dt;
      if (this.decoyT >= DECOY_RECHARGE) {
        this.decoyT = 0;
        this.decoyN++;
      }
    }
    for (const d of this.decoys) {
      d.life -= dt;
      // Si el oso ha salido del agua, la foca suelta sube al agujero como siempre
      if (d.free && !this.inWater()) d.free = false;
      if (d.free) {
        d.y = Math.max(ICE_BOT + 40, d.y - 8 * dt);
        continue;
      }
      if (this.holes[d.hole].frozen > 0.5) d.hole = this.nearestHole(d.x);
      const tx = this.holes[d.hole].x;
      const ty = WATER_LVL + 12;
      const dx = tx - d.x;
      const dy = ty - d.y;
      const l = Math.hypot(dx, dy);
      if (l > 4) {
        // Sube flotando hasta el agujero, sin atravesar el hielo
        const sp = 150;
        let nx = d.x + (dx / l) * sp * dt;
        const ny = d.y + (dy / l) * sp * dt;
        if (ny < ICE_BOT + 14 && Math.abs(nx - tx) > HOLE_W / 2 - 10) nx = d.x + Math.sign(dx) * sp * dt;
        d.x = nx;
        d.y = Math.max(ny, Math.abs(nx - tx) < HOLE_W / 2 - 10 ? ty : ICE_BOT + 14);
      }
    }
    this.decoys = this.decoys.filter((d) => d.life > 0 && !d.popped);
  }

  private decoyAt(h: number): Decoy | undefined {
    return this.decoys.find((d) => d.hole === h && d.y < ICE_BOT - 4);
  }

  private hitBear(x: number, y: number, dmg: number): void {
    this.hp -= dmg;
    this.bFlash = 1;
    this.hitStop = 0.07;
    this.bubbles.explode(12, x, y);
    audio.kill();
    vibrate([30, 20, 60]);
    this.cameras.main.shake(160, 0.009);
    this.floatText(x, y + 30, '¡Toma!', '#ffe066', 20, 700);
    if (this.hp <= 0) {
      this.win();
      return;
    }
    if (this.phase() !== this.phaseShown) {
      this.phaseShown = this.phase();
      audio.bossIntro();
      audio.growl();
      this.cameras.main.flash(250, 220, 240, 255);
      // Fase 3: dos agujeros empiezan a congelarse
      if (this.phaseShown === 3) {
        const order = [0, 4, 1, 3, 2].filter((i) => i !== this.hole);
        this.holes[order[0]].frozen = 0.01;
        this.holes[order[1]].frozen = 0.01;
        this.floatText(this.px, this.py - 70, '¡Se congelan los agujeros!', '#cfeeff', 18, 1400);
      }
    }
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

  /** Coge el señuelo: solo se explica lo que hace el arma. */
  private pickWeapon(): void {
    this.hasWeapon = true;
    this.joyPtr = null;
    audio.pickup();
    vibrate([20, 40, 20]);
    this.cameras.main.flash(250, 220, 240, 255);
    this.paused = true;
    const layer = modal(this, GAME_W - 60, 420, GRAD.night, 0x7dd3fc, 160);
    const y0 = (GAME_H - 420) / 2;
    layer.add(label(this, GAME_W / 2, y0 + 56, '🦭', 46, '#ffffff', 800));
    layer.add(label(this, GAME_W / 2, y0 + 112, 'SEÑUELO DE FOCA', 26, '#ffffff', 900).setLetterSpacing(1));
    layer.add(label(this, GAME_W / 2, y0 + 210,
      'Pulsa 🦭 para soltar un señuelo hinchable:\nflota hasta el agujero más cercano (si algo\nnada cerca, se queda donde lo sueltes) y,\nsi algo lo muerde, revienta con fuerza.\nTienes dos; se recargan poco a poco.\n\nToca la pantalla para disparar el arpón.', 15, '#e5e7eb', 800).setLineSpacing(3));
    layer.add(pill(this, GAME_W / 2, y0 + 364, GAME_W - 140, 56, 'Entendido', () => {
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
    this.camTarget = { x: this.bx, y: ICE_BOT + 140 };
    this.bState = 'walk';
    this.bT = 3;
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

  // ------------------------------------------------------------------ Nanuk

  private approach(v: number, to: number, sp: number, dt: number): number {
    return v + Phaser.Math.Clamp(to - v, -sp * dt, sp * dt);
  }

  /** Agujero al que va el oso: el del señuelo si hay uno flotando; si no, el más cercano a ti. */
  private chooseHole(): number {
    const d = this.decoys.find((q) => q.y < ICE_BOT - 4 && this.holes[q.hole].frozen < 0.5);
    if (d) return d.hole;
    return this.nearestHole(this.px);
  }

  private updateChunks(dt: number): void {
    for (const c of this.chunks) {
      c.vy += 900 * dt;
      c.y += c.vy * dt;
      if (!this.over && Math.hypot(c.x - this.px, c.y - this.py) < 18 + DIVER_R) {
        c.y = WH + 100;
        this.hurt(3, '¡Hielo!', false);
      }
    }
    this.chunks = this.chunks.filter((c) => c.y < floorAt(c.x));
    // Agujeros que se congelan en la fase 3
    for (const h of this.holes) if (h.frozen > 0 && h.frozen < 1) h.frozen = Math.min(1, h.frozen + dt * 0.25);
  }

  private updateBear(dt: number): void {
    this.bT -= dt;
    this.bFlash = Math.max(0, this.bFlash - dt * 3);
    this.atkCd -= dt;
    if (this.fighting) this.plungeCd -= dt;
    const ph = this.phase();
    const walkSp = [0, 170, 200, 240][ph];
    const swimSp = [0, 160, 170, 190][ph];
    const dx = this.px - this.bx;
    const dy = this.py - this.by;
    const dist = Math.hypot(dx, dy) || 1;
    this.mouth = this.approach(this.mouth, 0, 2, dt);
    this.swipe = this.approach(this.swipe, 0, 3, dt);
    const hx = this.holes[this.hole].x;
    const onIce = () => {
      this.by = this.standY();
      this.stand = this.approach(this.stand, 1, 4, dt);
      this.tilt = this.approach(this.tilt, 0, 4, dt);
    };
    switch (this.bState) {
      case 'idle':
        onIce();
        this.face = this.px > this.bx ? 1 : -1;
        break;
      case 'walk': {
        onIce();
        this.eat = this.approach(this.eat, 0, 3, dt);
        this.reTarget -= dt;
        if (this.reTarget <= 0) {
          this.reTarget = ph === 3 ? 0.35 : 0.6;
          if (!this.feint) this.hole = this.chooseHole();
        }
        // Se coloca a un lado del agujero, mirándolo
        const side = this.bx < this.holes[this.hole].x ? -1 : 1;
        const tx = this.holes[this.hole].x + side * 70;
        const ddx = tx - this.bx;
        if (Math.abs(ddx) > 10) {
          this.face = ddx > 0 ? 1 : -1;
          this.bx += Math.sign(ddx) * Math.min(Math.abs(ddx), walkSp * dt);
          const prev = this.walkAnim;
          this.walkAnim += dt * 4.5 * (walkSp / 170);
          // Pisadas: caen trocitos de hielo de la placa
          if (Math.floor(prev / Math.PI) !== Math.floor(this.walkAnim / Math.PI)) {
            this.crumbs.explode(3, this.bx + (Math.random() - 0.5) * 120, ICE_BOT);
            if (Math.abs(this.px - this.bx) < 300) vibrate(8);
          }
        } else {
          this.feint = false;
          this.bState = 'wait';
          this.waitT = ph === 3 && Math.random() < 0.35 ? 0.6 : 4;
          this.feint = this.waitT < 1;
        }
        break;
      }
      case 'wait': {
        // Agazapado junto al agujero, mirando el agua
        onIce();
        this.eat = this.approach(this.eat, 0.8, 3, dt);
        this.face = hx >= this.bx ? 1 : -1;
        this.waitT -= dt;
        const decoy = this.decoyAt(this.hole);
        const diverClose = Math.abs(this.px - hx) < 90 && this.py < ICE_BOT + 170;
        if (decoy || (diverClose && !this.feint)) {
          this.bState = 'strikeWind';
          this.bT = [0, 0.5, 0.42, 0.34][ph];
          this.crumbs.explode(10, hx, ICE_BOT);
          audio.growl();
        } else if (this.fighting && this.plungeCd <= 0 && ph >= 2 && (this.farT > 2.5 || this.plungeCd < -6)) {
          // Te has ido lejos: se tira al agua a por ti
          this.bState = 'plunge';
          this.bT = 0.45;
          this.plungeCd = ph === 3 ? 11 : 15;
          audio.growl();
        } else if (this.waitT <= 0 || this.chooseHole() !== this.hole) {
          // Amago (fase 3) o te has movido: corre a otro agujero
          this.bState = 'walk';
          this.reTarget = this.feint ? 1.2 : 0;
          if (this.feint) this.hole = this.nearestHole(this.px, this.hole);
        }
        break;
      }
      case 'strikeWind': {
        // Se alza y toma impulso: caen trocitos de hielo del borde del agujero
        onIce();
        this.eat = this.approach(this.eat, 0, 6, dt);
        this.tilt = this.approach(this.tilt, 0.3, 3, dt);
        this.swipe = Math.min(0.5, this.swipe + dt * 2);
        if (Math.random() < 0.7) this.crumbs.explode(1, hx + (Math.random() - 0.5) * HOLE_W, WATER_LVL);
        if (Math.random() < 0.3) this.crumbs.explode(1, hx + (Math.random() - 0.5) * HOLE_W * 2, ICE_BOT);
        if (this.bT <= 0) {
          this.bState = 'strike';
          this.hitThis = false;
          this.pawStrike = ph >= 2 && Math.random() < 0.5;
          this.bT = this.pawStrike ? PAW_T : 0.3;
          // ¡Irrumpe! Rugido, espuma y sacudida
          audio.growl();
          audio.bite();
          vibrate([60, 30, 90]);
          this.cameras.main.shake(380, 0.022);
          this.cameras.main.flash(120, 255, 255, 255);
          this.bubbles.explode(36, hx, WATER_LVL + 20);
          this.bubbles.explode(20, hx, ICE_BOT + 30);
          this.blasts.push({ x: hx, y: ICE_BOT + 40, r: 100, life: 0.4, color: 0xffffff });
          this.crumbs.explode(26, hx, ICE_BOT + 10);
          this.strikeFx = 0.35;
          // Fase 3: el golpe suelta trozos de hielo
          if (ph === 3) for (const s of [-1, 1]) this.chunks.push({ x: hx + s * (HOLE_W / 2 + 20), y: ICE_BOT + 6, vy: 0 });
        }
        break;
      }
      case 'strike': {
        // Zarpazo de cabeza dentro del agujero
        this.stand = 1;
        this.mouth = 1;
        this.swipe = 1;
        if (this.pawStrike) {
          // Zarpazo: el oso se queda arriba; por el agujero solo baja la pata y barre
          this.pawReach = this.approach(this.pawReach, 1, 9, dt);
        } else {
          this.tilt = this.approach(this.tilt, -1.45, 18, dt);
          const pp = this.plungedPos(74);
          this.bx = this.approach(this.bx, pp.x, 2400, dt);
          this.by = this.approach(this.by, pp.y, 2400, dt);
        }
        const decoy = this.decoyAt(this.hole);
        if (decoy) {
          // ¡Era un señuelo! Revienta y lo deja aturdido con la cabeza dentro
          decoy.popped = true;
          this.bState = 'dazed';
          this.bT = 3.2;
          audio.hit();
          audio.pop();
          this.cameras.main.shake(300, 0.012);
          this.blasts.push({ x: hx, y: WATER_LVL + 10, r: 70, life: 0.4, color: 0xffffff });
          this.bubbles.explode(30, hx, WATER_LVL + 20);
          this.floatText(hx, ICE_BOT + 110, '¡Aturdido!', '#ffe066', 24, 1200);
          break;
        }
        if (!this.hitThis && Math.abs(this.px - hx) < (this.pawStrike ? 84 : 62) && this.py < ICE_BOT + 170) {
          this.hitThis = true;
          this.hurt(6, '¡Zarpazo!', true);
          this.knock = { vx: (this.px - hx) * 3, vy: 640, t: 0.5 };
        }
        if (this.bT <= 0) {
          this.bState = 'stuck';
          this.bT = [0, 1.7, 1.45, 1.15][ph];
          if (!this.hitThis) this.floatText(hx, ICE_BOT + 110, '¡Ahora!', '#ffe066', 20, 800);
        }
        break;
      }
      case 'stuck':
      case 'dazed': {
        // Cabeza metida bajo el hielo, buscándote (o aturdido por el señuelo)
        this.tilt = -1.45;
        this.stand = 1;
        {
          // Cabeza bajo el hielo; buscándote, la mueve a los lados
          const pp = this.plungedPos(this.bState === 'dazed' ? 80 : 66);
          this.bx = pp.x + (this.bState === 'stuck' ? Math.sin(this.t * 3) * 6 : 0);
          this.by = pp.y;
        }
        this.mouth = this.bState === 'dazed' ? 0.3 : 0.5 + 0.3 * Math.sin(this.t * 10);
        // Si te pegas a su cabeza mientras te busca, muerde
        if (this.bState === 'stuck' && Math.hypot(this.px - hx, this.py - this.headInHole().y) < 56 + DIVER_R && this.atkCd <= 0) {
          this.atkCd = 1;
          this.hurt(5, '¡Mordisco!', true);
          this.knock = { vx: (this.px - hx) * 4, vy: 420, t: 0.4 };
        }
        if (this.bT <= 0) {
          this.bState = 'pull';
          this.bT = 0.35;
        }
        break;
      }
      case 'pull':
        this.tilt = this.approach(this.tilt, 0, 6, dt);
        this.by = this.approach(this.by, this.standY(), 400, dt);
        this.bx = this.approach(this.bx, hx - this.face * 70, 300, dt);
        if (this.bT <= 0) {
          this.bState = 'walk';
          this.reTarget = 0;
        }
        break;
      case 'plunge': {
        // Se tira al agua por el agujero
        this.tilt = this.approach(this.tilt, -1.4, 8, dt);
        this.bx = this.approach(this.bx, hx, 500, dt);
        if (this.bT <= 0) {
          this.by += 420 * dt;
          if (this.by > ICE_BOT + 40) {
            this.bState = 'swim';
            this.underT = ph === 3 ? 7 : 6;
            this.bvx = 0;
            this.bvy = 200;
            this.stand = 0;
            audio.splash();
            this.bubbles.explode(24, hx, ICE_BOT + 30);
          }
        }
        break;
      }
      case 'swim': {
        this.stand = this.approach(this.stand, 0, 4, dt);
        this.tilt = Phaser.Math.Clamp(-this.bvy / 400, -0.5, 0.5) * this.face;
        this.underT -= dt;
        // Una foca suelta en el agua le puede más que tú: va a por ella y la muerde
        const bait = this.decoys.find((q) => q.free && !q.popped);
        if (bait) {
          this.underT = Math.max(this.underT, 1.5);
          this.steer(bait.x, bait.y, swimSp * 1.25, dt);
          const mx = this.bx + this.face * BEAR_L * 0.45;
          if (Math.hypot(mx - bait.x, this.by - bait.y) < 60) {
            bait.popped = true;
            this.bState = 'wdazed';
            this.bT = 3.2;
            this.underT = Math.max(this.underT, 2.5);
            this.mouth = 1;
            audio.bite();
            audio.pop();
            this.cameras.main.shake(260, 0.01);
            this.blasts.push({ x: bait.x, y: bait.y, r: 70, life: 0.4, color: 0xffffff });
            this.bubbles.explode(30, bait.x, bait.y);
            this.floatText(bait.x, bait.y - 60, '¡Aturdido!', '#ffe066', 24, 1200);
          }
          this.moveInWater(dt);
          break;
        }
        this.steer(this.px, this.py, swimSp, dt);
        if (this.underT <= 0) {
          this.bState = 'climb';
          this.hole = this.nearestHole(this.bx);
        } else if (dist < 190 && this.atkCd <= 0) {
          this.bState = Math.random() < 0.55 ? 'biteWind' : 'swipeWind';
          this.bT = ph === 3 ? 0.38 : 0.48;
          audio.growl();
        }
        this.moveInWater(dt);
        break;
      }
      case 'biteWind':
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
        this.moveInWater(dt);
        break;
      case 'bite': {
        this.mouth = 1;
        this.bvx = this.lockX * 480;
        this.bvy = this.lockY * 480;
        const h = { x: this.bx + this.face * BEAR_L * 0.5, y: this.by };
        if (!this.hitThis && Math.hypot(h.x - this.px, h.y - this.py) < 46 + DIVER_R) {
          this.hitThis = true;
          this.hurt(6, '¡Mordisco!', true);
          this.knock = { vx: this.lockX * 520, vy: this.lockY * 520, t: 0.4 };
        }
        if (this.bT <= 0) {
          this.bState = 'swim';
          this.atkCd = 1.3;
        }
        this.moveInWater(dt);
        break;
      }
      case 'swipeWind':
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
        this.moveInWater(dt);
        break;
      case 'swipe': {
        this.swipe = 1;
        const sx = this.bx + this.face * BEAR_L * 0.3;
        const ddx = this.px - sx;
        const ddy = this.py - this.by;
        if (!this.hitThis && Math.hypot(ddx, ddy) < 170 + DIVER_R && ddx * this.face > -30) {
          this.hitThis = true;
          this.hurt(5, '¡Zarpazo!', true);
          const l = Math.hypot(ddx, ddy) || 1;
          this.knock = { vx: (ddx / l) * 650, vy: (ddy / l) * 650, t: 0.5 };
        }
        if (this.bT <= 0) {
          this.bState = 'swim';
          this.atkCd = 1.4;
        }
        this.moveInWater(dt);
        break;
      }
      case 'wdazed': {
        // Aturdido tras morder la foca: flota quieto, de lado, con la cabeza al descubierto
        this.stand = this.approach(this.stand, 0, 4, dt);
        this.tilt = this.approach(this.tilt, 0.35 * this.face, 2, dt);
        this.mouth = 0.3;
        this.bvx *= 0.92;
        this.bvy = this.bvy * 0.92 + 10 * dt;
        this.moveInWater(dt);
        if (this.bT <= 0) {
          this.bState = 'swim';
          this.atkCd = 0.8;
        }
        break;
      }
      case 'climb': {
        // Vuelve a salir por un agujero
        const h = this.holes[this.hole];
        this.steer(h.x, ICE_BOT + 60, swimSp * 1.3, dt);
        this.moveInWater(dt);
        if (Math.abs(this.bx - h.x) < 40 && this.by < ICE_BOT + 110) {
          this.bx = h.x + 70;
          this.by = this.standY();
          this.stand = 1;
          this.tilt = 0;
          this.bState = 'walk';
          this.reTarget = 0;
          audio.splash();
          this.bubbles.explode(18, h.x, WATER_LVL + 10);
        }
        break;
      }
      case 'dying':
        this.dead = Math.min(1, this.dead + dt * 0.6);
        break;
    }
  }

  private steer(tx: number, ty: number, sp: number, dt: number): void {
    const ax = tx - this.bx;
    const ay = ty - this.by;
    const l = Math.hypot(ax, ay) || 1;
    this.bvx += ((ax / l) * sp - this.bvx) * Math.min(1, dt * 2.4);
    this.bvy += ((ay / l) * sp - this.bvy) * Math.min(1, dt * 2.4);
    if (Math.abs(ax) > 8) this.face = ax > 0 ? 1 : -1;
  }

  private moveInWater(dt: number): void {
    this.bx = Phaser.Math.Clamp(this.bx + this.bvx * dt, GATE_X + 180, WW - 140);
    this.by = Phaser.Math.Clamp(this.by + this.bvy * dt, ICE_BOT + BEAR_H * 0.32, floorAt(this.bx) - BEAR_H * 0.45);
  }

  // ---------------------------------------------------------------- dibujo

  private render(dt: number): void {
    const g = this.g;
    g.clear();
    const t = this.t;
    const cam = this.cameras.main;
    // Pedestal con el señuelo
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
      this.drawSeal(pg, pd.x, pd.y - 36 + bob, 1);
    }
    // Reja
    const gTop = ceilAt(GATE_X);
    const gBot = floorAt(GATE_X);
    const hgt = Math.max(0, (gBot - gTop) * (1 - this.gateY));
    g.fillStyle(0x2a3a4a);
    for (let k = 0; k < 4; k++) g.fillRect(GATE_X - 12 + k * 8, gTop, 5, hgt);
    if (hgt > 4) g.fillRect(GATE_X - 14, gTop + hgt - 8, 34, 8);

    // Capa fina de hielo con sus agujeros. Por encima, nada (oscuro): del oso solo se ve lo que asoma
    const ig = this.iceG;
    ig.clear();
    ig.fillStyle(0x08131c, 1);
    ig.fillRect(0, 0, WW, ICE_TOP);
    const x0 = GATE_X + 120;
    const edges: number[] = [x0];
    for (const h of this.holes) edges.push(h.x - HOLE_W / 2, h.x + HOLE_W / 2);
    edges.push(WW);
    for (let k = 0; k < edges.length; k += 2) {
      const a = edges[k];
      const b = edges[k + 1];
      ig.fillGradientStyle(0xcfe9f6, 0xcfe9f6, 0x8fc0da, 0x8fc0da, 1, 1, 1, 1);
      ig.fillRect(a, ICE_TOP, b - a, ICE_BOT - ICE_TOP);
      ig.lineStyle(1.5, 0xffffff, 0.45);
      for (let x = a + 24; x < b - 16; x += 56) ig.lineBetween(x, ICE_TOP + 6, x + 16, ICE_BOT - 6);
      ig.fillStyle(0xe6f6ff, 0.9);
      for (let x = a + 14; x < b - 8; x += 34) ig.fillTriangle(x - 5, ICE_BOT, x + 5, ICE_BOT, x, ICE_BOT + 9 + ((x * 7) % 9));
    }
    // Agujeros: el agua llega casi arriba; por encima, el aire gris de la superficie
    for (const h of this.holes) {
      const a = h.x - HOLE_W / 2;
      const shake = this.hole === this.holes.indexOf(h) && this.bState === 'strikeWind' ? 3 : 1;
      ig.lineStyle(2, 0xffffff, 0.9);
      ig.lineBetween(a, WATER_LVL + Math.sin(t * 9 + h.x) * shake, a + HOLE_W, WATER_LVL + Math.sin(t * 9 + h.x + 1) * shake);
      ig.lineStyle(3, 0xffffff, 0.8);
      ig.lineBetween(a, ICE_TOP, a, ICE_BOT);
      ig.lineBetween(a + HOLE_W, ICE_TOP, a + HOLE_W, ICE_BOT);
      if (h.frozen > 0) {
        ig.fillStyle(0xeaf8ff, 0.3 + h.frozen * 0.65);
        ig.fillRect(a, ICE_TOP, HOLE_W, (ICE_BOT - ICE_TOP) * Math.min(1, h.frozen * 1.2));
      }
    }
    // Donde está el oso, el hielo se ve más oscuro (luz tapada), sin forma definida
    const shadeOn = this.hidden() && this.fighting;
    this.shade.setVisible(shadeOn);
    if (shadeOn) {
      const near = this.bState === 'wait' || this.bState === 'strikeWind';
      this.shade.setPosition(this.bx + Math.sin(this.walkAnim) * 4, ICE_BOT - 4).setAlpha(near ? 1 : 0.8);
    }
    const fx = this.fx;
    fx.clear();
    // El oso encima tapa la luz del pozo: el haz de debajo se oscurece
    if (this.bState === 'wait' || this.bState === 'strikeWind') {
      const hx = this.holes[this.hole].x;
      fx.fillStyle(0x020a12, this.bState === 'strikeWind' ? 0.55 : 0.4);
      fx.fillPoints([
        new Phaser.Geom.Point(hx - HOLE_W / 2, ICE_BOT), new Phaser.Geom.Point(hx + HOLE_W / 2, ICE_BOT),
        new Phaser.Geom.Point(hx + HOLE_W * 1.6, ICE_BOT + 600), new Phaser.Geom.Point(hx - HOLE_W * 1.6, ICE_BOT + 600),
      ], true);
    }
    // Punto débil: la cabeza bajo el hielo
    if (this.headExposed() && this.bState !== 'strike' && this.fighting) {
      const hd = this.headInHole();
      const pulse = 0.5 + 0.5 * Math.sin(t * 10);
      fx.lineStyle(3, 0xffe066, 0.6 + 0.4 * pulse);
      fx.strokeCircle(hd.x, hd.y, 34 + pulse * 6);
      if (this.bState === 'dazed' || this.bState === 'wdazed') {
        for (let k = 0; k < 3; k++) {
          const a = t * 4 + (k * Math.PI * 2) / 3;
          fx.lineStyle(3, 0xffe066, 0.9);
          fx.strokeCircle(hd.x + Math.cos(a) * 36, hd.y + (this.bState === 'wdazed' ? -40 : 40) + Math.sin(a) * 8, 5);
        }
      }
    }
    // Líneas de impacto al irrumpir
    if (this.strikeFx > 0) {
      this.strikeFx -= dt;
      const hx = this.holes[this.hole].x;
      const k = this.strikeFx / 0.35;
      fx.lineStyle(4, 0xffffff, k * 0.9);
      for (let a = 0.2; a < Math.PI - 0.1; a += 0.32) {
        const r0 = 70 + (1 - k) * 60;
        fx.lineBetween(hx + Math.cos(a) * r0, ICE_BOT + 40 + Math.sin(a) * r0, hx + Math.cos(a) * (r0 + 60), ICE_BOT + 40 + Math.sin(a) * (r0 + 60));
      }
    }
    for (const d of this.decoys) this.drawSeal(fx, d.x, d.y, 0.9);
    for (const c of this.chunks) {
      fx.fillStyle(0xeaf8ff);
      fx.fillTriangle(c.x - 12, c.y - 10, c.x + 12, c.y - 10, c.x, c.y + 14);
    }
    for (const s of this.shots) {
      fx.lineStyle(3, 0xd0d6dc, 1);
      fx.lineBetween(s.x, s.y, s.x - s.vx * 0.03, s.y - s.vy * 0.03);
    }
    for (const b of this.blasts) {
      b.life -= dt;
      fx.lineStyle(3, b.color, Math.max(0, b.life / 0.4));
      fx.strokeCircle(b.x, b.y, b.r * (1.3 - (b.life / 0.4) * 0.3));
    }
    this.blasts = this.blasts.filter((b) => b.life > 0);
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
    const pawOn = this.bState === 'strike' && this.pawStrike;
    if (!pawOn) this.pawReach = 0;
    this.bear.obj.visible = !this.hidden() && !pawOn;
    this.paw.obj.visible = pawOn;
    if (pawOn) {
      // Barre de un lado a otro del agujero mientras baja
      const k = 1 - Math.max(0, this.bT) / PAW_T;
      this.paw.update(this.holes[this.hole].x - this.face * 18, ICE_TOP - 8, this.pawReach, -0.55 + k * 1.1, this.face, this.bFlash);
    }
    this.bear.update({
      x: this.bx, y: this.by, face: this.face, tilt: this.tilt, swim: this.inWater() ? t * (this.bState === 'wdazed' ? 1 : 4) : this.walkAnim, mouth: this.mouth, swipe: this.swipe,
      stand: this.stand, eat: this.eat, flash: this.bFlash, dead: this.dead, walk: this.bState === 'walk' ? 1 : 0,
    }, dt);
    this.drawHud();
  }

  /** Señuelo de foca hinchable. */
  private drawSeal(g: Phaser.GameObjects.Graphics, x: number, y: number, s: number): void {
    const bob = Math.sin(this.t * 3 + x) * 2;
    g.fillStyle(0x7a828c);
    g.fillEllipse(x, y + bob, 46 * s, 20 * s);
    g.fillStyle(0xb8c0c8);
    g.fillEllipse(x + 2 * s, y + 4 * s + bob, 36 * s, 9 * s);
    g.fillStyle(0x7a828c);
    g.fillCircle(x + 22 * s, y - 3 * s + bob, 10 * s);
    g.fillTriangle(x - 22 * s, y + bob, x - 32 * s, y - 7 * s + bob, x - 32 * s, y + 7 * s + bob);
    g.fillStyle(0x111111);
    g.fillCircle(x + 26 * s, y - 5 * s + bob, 2 * s);
    g.fillStyle(0xff6b3a);
    g.fillRect(x - 4 * s, y - 10 * s + bob, 8 * s, 4 * s);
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
    const low = frac <= 0.3;
    h.fillStyle(frac > 0.5 ? 0x5ce1ff : !low ? 0xffc531 : 0xff4d4d, low ? 0.6 + 0.4 * Math.sin(this.t * 12) : 1);
    if (frac > 0) h.fillRoundedRect(64, 30, Math.max(14, w * frac), 14, 7);
    h.fillStyle(0xbff6ff);
    h.fillCircle(42, 37, 9);
    h.fillStyle(0x0b2540);
    h.fillCircle(42, 37, 5);
    h.fillStyle(0x021a33, 0.5);
    h.fillCircle(PAUSE.x, PAUSE.y, 24);
    if (!this.fighting) return;
    const bw = GAME_W - 140;
    const bx = (GAME_W - bw) / 2;
    const segW = (bw - 8) / 3;
    for (let s = 0; s < 3; s++) {
      const x = bx + s * (segW + 4);
      h.fillStyle(0x000000, 0.45);
      h.fillRoundedRect(x, 90, segW, 12, 6);
      const hpIn = Phaser.Math.Clamp(this.hp - (2 - s) * 6, 0, 6);
      if (hpIn > 0) {
        h.fillStyle(0xff7a2f);
        h.fillRoundedRect(x, 90, (segW * hpIn) / 6, 12, 6);
      }
    }
    if (this.hasWeapon) {
      const ready = this.decoyN > 0;
      h.fillStyle(0x0ea5e9, ready ? 1 : 0.45);
      h.fillCircle(BTN.x, BTN.y, BTN.r);
      if (this.decoyN < DECOY_MAX) {
        h.fillStyle(0x000000, 0.35);
        h.slice(BTN.x, BTN.y, BTN.r, -Math.PI / 2, -Math.PI / 2 + (1 - this.decoyT / DECOY_RECHARGE) * Math.PI * 2, false);
        h.fillPath();
      }
      h.lineStyle(4, 0xffffff, 0.8);
      h.strokeCircle(BTN.x, BTN.y, BTN.r);
      this.btnCount.setText(`${this.decoyN}`);
      this.btnIcon.setAlpha(ready ? 1 : 0.5);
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
    const p = this.add.particles(this.px, this.py - 80, 'coin', { speed: { min: 150, max: 380 }, angle: { min: 200, max: 340 }, gravityY: 500, scale: { start: 1, end: 0.4 }, lifespan: 1400, emitting: false }).setDepth(110);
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
    layer.add(label(this, GAME_W / 2, y0 + 94, '👑 Agujeros de Nanuk', 14, '#cbd5e1', 800));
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

import Phaser from 'phaser';
import { BOT, BoxCrabBot } from '../bot/bot';
import { audio } from '../audio';
import { ENEMIES, GAME_H, GAME_W, LEVELS, PX_PER_M, RES, UPGRADES } from '../config';
import { GRAD, label, lt, modal, pill, pinToScreen } from '../kit';
import { cosmeticColor } from '../meta';
import { Diver3D } from '../models3d';
import { currentEquip, getMeta, getSave, getSettings, persist, vibrate } from '../save';
import { setupCamera } from '../ui';
import { World3D } from '../three3d';
import type { DiveResult } from './DiveScene';
import { BOXCRAB, BoxCrabFrontModel, CrabArm } from '../bosses3d';

/**
 * Guarida de Acorazado, el cangrejo de caja (jefe final del Mar de Cristal).
 * El cangrejo se mueve despacio por el fondo en su postura defensiva, con las pinzas tapándole la cara.
 * De vez en cuando estira las pinzas y barre por encima de él. Arma: lanza de picado. Bajar en picado
 * contra el caparazón no sirve; tras esquivar el barrido, su cara queda al descubierto unos instantes.
 */

const WW = 1400;
const WH = 1260;
const GATE_X = 420;
const MAX_HP = 9;
const DIVER_R = 15;
const BTN = { x: GAME_W - 74, y: GAME_H - 104, r: 50 };
const PAUSE = { x: 40, y: 122 };

function ceilAt(x: number): number {
  const main = 140 + 35 * Math.sin(x * 0.006) + 25 * Math.sin(x * 0.015 + 1);
  const ante = 700 + 12 * Math.sin(x * 0.03);
  if (x < GATE_X) return ante;
  if (x < GATE_X + 140) {
    const f = (x - GATE_X) / 140;
    const e = f * f * (3 - 2 * f);
    return ante + (main - ante) * e;
  }
  return main;
}
function floorAt(x: number): number {
  return 1080 + 14 * Math.sin(x * 0.008) + 8 * Math.sin(x * 0.021);
}

type CState = 'idle' | 'guard' | 'windup' | 'sweep' | 'exposed' | 'jab' | 'dying';
type Attack = 'sweepR' | 'sweepL' | 'scissor' | 'jab';
interface ArmState {
  fold: number; // 1 = plegada delante de la cara
  ang: number; // ángulo en pantalla cuando está estirada
  ext: number; // 0–1, cuánto se estira
  open: number;
  from: number;
  to: number;
  active: boolean; // ataca en este golpe
}

export class BoxCrabArenaScene extends Phaser.Scene {
  private carry!: DiveResult;
  private world!: World3D;
  private diver!: Diver3D;
  private g!: Phaser.GameObjects.Graphics;
  private fx!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Graphics;
  private pedestalG!: Phaser.GameObjects.Graphics;
  private bubbles!: Phaser.GameObjects.Particles.ParticleEmitter;
  private hudItems: Phaser.GameObjects.GameObject[] = [];
  private btnIcon!: Phaser.GameObjects.Text;

  // Buceador
  private px = 110;
  private py = 900;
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
  private dive: { vx: number; vy: number; t: number } | null = null;
  private diveCd = 0;
  private dazed = 0;
  private hasWeapon = false;
  private joyPtr: Phaser.Input.Pointer | null = null;
  private joyO = { x: 0, y: 0 };
  private joy = { x: 0, y: 0 };
  private tapStart: { t: number; x: number; y: number } | null = null;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  // Acorazado
  private cx = 1000;
  private cState: CState = 'idle';
  private cT = 0;
  private hp = MAX_HP;
  private cFlash = 0;
  private arms: [ArmState, ArmState] = [BoxCrabArenaScene.arm(0), BoxCrabArenaScene.arm(1)];
  private attack: Attack = 'sweepR';
  private queue: Attack[] = [];
  private hitThisSweep = false;
  private phaseShown = 1;
  private hoverT = 0;
  private eyes = 0;
  private dead = 0;
  private model!: BoxCrabFrontModel;
  private walk = 0;

  private air: { x: number; y: number; t: number }[] = [];
  private vents = [620, 1240];
  private airT = 5;
  private gateY = 0;
  private camTarget: { x: number; y: number } | null = null;
  private hitStop = 0;
  private t = 0;
  private over = false;
  private paused = false;
  private fighting = false;

  private bot: BoxCrabBot | null = null;

  constructor() {
    super('BoxCrabArena');
  }

  init(data: { carry: DiveResult }): void {
    this.carry = data.carry;
    this.bot = null;
    const up = getSave().upgrades;
    const val = (id: string) => UPGRADES.find((u) => u.id === id)!.value(up[id as keyof typeof up] ?? 0);
    this.maxO2 = val('oxygen') + 15;
    this.speed = val('suit') * PX_PER_M;
    this.armor = val('armor');
    Object.assign(this, {
      px: 110, py: floorAt(110) - 200, vx: 0, vy: 0, facing: 0, oxygen: this.maxO2, hurtT: 0, flash: 0, knock: null, dive: null, diveCd: 0, dazed: 0, hasWeapon: false, joyPtr: null, tapStart: null,
      cx: 1000, cState: 'idle', cT: 0, hp: MAX_HP, cFlash: 0, arms: [BoxCrabArenaScene.arm(0), BoxCrabArenaScene.arm(1)], queue: [], hitThisSweep: false, phaseShown: 1, hoverT: 0, eyes: 0, dead: 0, walk: 0,
      air: [], airT: 5, gateY: 0, camTarget: null, hitStop: 0, t: 0, over: false, paused: false, fighting: false,
    });
  }

  private static arm(i: number): ArmState {
    const s = i === 0 ? 1 : -1;
    return { fold: 1, ang: -Math.PI / 2 + s * 0.1, ext: 0, open: 0, from: 0, to: 0, active: false };
  }

  /** Arena bajo el cangrejo, centro del cuerpo y cara (el punto débil, entre las pinzas). */
  private base(): number {
    return floorAt(this.cx);
  }
  private cy(): number {
    return this.base() - 90;
  }
  private face(): { x: number; y: number } {
    return { x: this.cx, y: this.base() - BOXCRAB.faceY };
  }
  /** La cara queda al descubierto cuando alguna pinza no está plegada delante. */
  private exposed(): boolean {
    return this.cState !== 'dying' && this.arms.some((a) => a.fold < 0.35);
  }

  /** Posición de cada brazo en el mundo: mezcla entre plegado (escudo) y estirado (ataque). */
  private armPose(i: number): CrabArm {
    const a = this.arms[i];
    const s = i === 0 ? 1 : -1;
    const b = this.base();
    const sx = this.cx + s * BOXCRAB.shoulderX;
    const sy = b - BOXCRAB.shoulderY;
    const l1 = 70 + 50 * a.ext;
    const l2 = 70 + 50 * a.ext;
    const dx = Math.cos(a.ang);
    const dy = Math.sin(a.ang);
    const exE = { x: sx + dx * l1, y: sy + dy * l1 - 18 };
    const exW = { x: sx + dx * (l1 + l2), y: sy + dy * (l1 + l2) };
    const fE = { x: this.cx + s * 80, y: b - 42 };
    const fW = { x: this.cx + s * 16, y: b - 22 };
    const fAng = -Math.PI / 2 + s * 0.1;
    const f = a.fold;
    const L = (u: number, v: number) => u + (v - u) * f;
    return { sx, sy, ex: L(exE.x, fE.x), ey: L(exE.y, fE.y), wx: L(exW.x, fW.x), wy: L(exW.y, fW.y), ang: L(a.ang, fAng), z: L(135, 150), open: a.open };
  }

  private armTip(p: CrabArm): { x: number; y: number } {
    return { x: p.wx + Math.cos(p.ang) * BOXCRAB.palmLen, y: p.wy + Math.sin(p.ang) * BOXCRAB.palmLen };
  }

  /** Distancia del buceador al brazo (hombro–codo–muñeca–punta de la pinza). */
  private armDist(p: CrabArm, x: number, y: number): number {
    const t = this.armTip(p);
    const seg = (ax: number, ay: number, bx: number, by: number, r: number) => {
      const vx = bx - ax;
      const vy = by - ay;
      const u = Phaser.Math.Clamp(((x - ax) * vx + (y - ay) * vy) / (vx * vx + vy * vy || 1), 0, 1);
      return Math.hypot(ax + vx * u - x, ay + vy * u - y) - r;
    };
    return Math.min(seg(p.sx, p.sy, p.ex, p.ey, 16), seg(p.ex, p.ey, p.wx, p.wy, 14), seg(p.wx, p.wy, t.x, t.y, 30));
  }

  create(): void {
    setupCamera(this);
    this.cameras.main.fadeIn(500, 0, 0, 0);
    audio.setMusic('dive');
    audio.setTheme(2);
    audio.setBoss(false);
    this.buildBackground();
    this.pedestalG = this.add.graphics().setDepth(4);
    this.g = this.add.graphics().setDepth(5);
    this.world = new World3D(this, 10);
    this.world.setWater(0x1a4f70, 0xdff4ff);
    this.fx = this.add.graphics().setDepth(20);
    this.hud = this.add.graphics().setDepth(100).setScrollFactor(0);
    this.bubbles = this.add.particles(0, 0, 'bubble', { speed: { min: 20, max: 80 }, speedY: { min: -120, max: -40 }, scale: { min: 0.3, max: 0.9 }, lifespan: 1400, alpha: { start: 0.8, end: 0 }, emitting: false }).setDepth(21);

    const meta = getMeta();
    const sc = cosmeticColor(meta, 'suit');
    const suit = sc >= 0 ? sc : [0xd9573e, 0xd97a2e, 0x2fa866, 0x2f7fbf, 0x8455a8, 0x30353d][Math.min(5, Math.floor(getSave().upgrades.suit / 5))];
    this.diver = new Diver3D(suit, cosmeticColor(meta, 'helmet'), cosmeticColor(meta, 'fins'), currentEquip());
    this.world.scene.add(this.diver.root);
    this.model = new BoxCrabFrontModel();
    this.world.scene.add(this.model.obj);

    const btnBg = this.add.graphics().setDepth(100).setScrollFactor(0);
    btnBg.fillStyle(0x000000, 0.25);
    btnBg.fillCircle(BTN.x, BTN.y + 4, BTN.r);
    this.btnIcon = label(this, BTN.x, BTN.y - 2, '🔱', 38, '#ffffff', 800).setDepth(102).setScrollFactor(0);
    const btnL = label(this, BTN.x, BTN.y + 34, 'PICADO', 11, '#ffffff', 900).setDepth(102).setScrollFactor(0).setLetterSpacing(1);
    const bossName = lt(this, GAME_W / 2, 78, '👑 ACORAZADO', 16, '#ffb03a', 900).setDepth(101).setScrollFactor(0);
    this.hudItems = [btnBg, this.btnIcon, btnL, bossName];
    this.showHud(false);
    lt(this, PAUSE.x, PAUSE.y, '⏸', 26, '#ffffff', 800).setDepth(102).setScrollFactor(0);

    this.input.addPointer(2);
    this.keys = this.input.keyboard!.addKeys('LEFT,RIGHT,UP,DOWN,A,D,W,S,SPACE') as Record<string, Phaser.Input.Keyboard.Key>;
    this.input.keyboard!.on('keydown-SPACE', () => this.startDive());
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.paused || this.over) return;
      const x = p.x / RES;
      const y = p.y / RES;
      if (this.hasWeapon && Math.hypot(x - BTN.x, y - BTN.y) < BTN.r + 12) {
        this.startDive();
        return;
      }
      if (Math.hypot(x - PAUSE.x, y - PAUSE.y) < 34) {
        this.openPause();
        return;
      }
      if (this.joyPtr) {
        if (this.hasWeapon) this.startDive(this.worldPoint(p));
        return;
      }
      this.joyPtr = p;
      this.joyO = { x, y };
      this.joy = { x: 0, y: 0 };
      this.tapStart = { t: this.t, x: p.x, y: p.y };
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p === this.joyPtr) {
        const ts = this.tapStart;
        if (ts && this.hasWeapon && this.t - ts.t < 0.22 && Math.hypot(p.x - ts.x, p.y - ts.y) < 14 * RES) this.startDive(this.worldPoint(p));
        this.tapStart = null;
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
    const key = 'arena-acorazado';
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, WW, WH)!;
      const c = tex.getContext();
      const grd = c.createLinearGradient(0, 0, 0, WH);
      grd.addColorStop(0, '#3a8fb0');
      grd.addColorStop(0.6, '#174866');
      grd.addColorStop(1, '#0a2238');
      c.fillStyle = grd;
      c.fillRect(0, 0, WW, WH);
      c.globalAlpha = 0.09;
      c.fillStyle = '#e8f6ff';
      for (let k = 0; k < 7; k++) {
        const x = 480 + k * 140;
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x + 50, 0);
        c.lineTo(x - 90, WH);
        c.lineTo(x - 150, WH);
        c.fill();
      }
      c.globalAlpha = 1;
      // Bosque de esponjas de cristal al fondo
      const vase = (x: number, base: number, h: number, a: number) => {
        const w = h * 0.38;
        c.fillStyle = `rgba(200,230,250,${a})`;
        c.beginPath();
        c.moveTo(x - w * 0.35, base);
        c.quadraticCurveTo(x - w * 0.85, base - h * 0.5, x - w * 0.55, base - h);
        c.lineTo(x + w * 0.55, base - h);
        c.quadraticCurveTo(x + w * 0.85, base - h * 0.5, x + w * 0.35, base);
        c.closePath();
        c.fill();
        c.strokeStyle = `rgba(255,255,255,${a + 0.15})`;
        c.lineWidth = 2;
        c.stroke();
      };
      for (let k = 0; k < 16; k++) {
        const x = 460 + k * 60 + ((k * 37) % 30);
        vase(x, floorAt(x) + 10, 90 + ((k * 53) % 160), k % 2 ? 0.14 : 0.22);
      }
      // Roca fuera de la sala
      const rock = document.createElement('canvas');
      rock.width = WW;
      rock.height = WH;
      const r = rock.getContext('2d')!;
      const rg = r.createLinearGradient(0, 0, 0, WH);
      rg.addColorStop(0, '#7a8a9a');
      rg.addColorStop(1, '#262e3a');
      r.fillStyle = rg;
      r.fillRect(0, 0, WW, WH);
      for (let k = 0; k < 600; k++) {
        r.fillStyle = `rgba(${k % 2 ? '230,240,255' : '20,26,36'},${0.05 + ((k * 37) % 10) / 100})`;
        r.beginPath();
        r.arc((k * 397) % WW, (k * 211) % WH, 6 + ((k * 13) % 24), 0, Math.PI * 2);
        r.fill();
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
      r.strokeStyle = 'rgba(220,240,255,0.4)';
      r.lineWidth = 5;
      r.stroke(room);
      c.drawImage(rock, 0, 0);
      // Arena gris y esponjas pequeñas delante
      c.fillStyle = '#b8c4cc';
      c.beginPath();
      c.moveTo(30, floorAt(30));
      for (let x = 30; x <= WW - 30; x += 10) c.lineTo(x, floorAt(x));
      for (let x = WW - 30; x >= 30; x -= 10) c.lineTo(x, floorAt(x) - 12 - 4 * Math.sin(x * 0.05));
      c.fill();
      for (let k = 0; k < 9; k++) {
        const x = 470 + k * 105;
        vase(x, floorAt(x) - 6, 38 + ((k * 29) % 30), 0.5);
      }
      const tg = c.createLinearGradient(30, 0, 160, 0);
      tg.addColorStop(0, 'rgba(2,8,16,0.9)');
      tg.addColorStop(1, 'rgba(2,8,16,0)');
      c.fillStyle = tg;
      c.fillRect(30, ceilAt(60), 160, floorAt(60) - ceilAt(60));
      tex.refresh();
    }
    this.add.image(0, 0, key).setOrigin(0);
    this.add.tileSprite(0, 0, WW, WH, 'caustics').setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.06).setTileScale(1.6);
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
      if (this.fighting) {
        this.updateAir(dt);
        this.oxygen -= dt;
        if (this.oxygen <= 0) this.lose();
      }
    }
    this.updateCrab(dt);
    this.updateCamera(dt);
    this.render(dt);
  }

  private phase(): number {
    return this.hp > 6 ? 1 : this.hp > 3 ? 2 : 3;
  }

  private updateCamera(dt: number): void {
    const cam = this.cameras.main;
    // En combate la cámara baja un poco para no perder de vista al cangrejo
    const fy = this.fighting ? Math.max(this.py, Math.min(this.py + 220, this.cy() - GAME_H * 0.24)) : this.py;
    const tgt = this.camTarget ?? { x: this.px, y: fy };
    const k = Math.min(1, dt * (this.camTarget ? 2.5 : 5));
    const nx = Phaser.Math.Clamp(cam.scrollX + (tgt.x - GAME_W / 2 - cam.scrollX) * k, 0, WW - GAME_W);
    const ny = Phaser.Math.Clamp(cam.scrollY + (tgt.y - GAME_H * 0.5 - cam.scrollY) * k, 0, WH - GAME_H);
    cam.setScroll(nx, ny);
    this.world.syncCamera(cam.scrollX, cam.scrollY);
  }

  private clampRoom(x: number, y: number, pad: number): { x: number; y: number } {
    const nx = Phaser.Math.Clamp(x, 30 + pad, WW - 30 - pad);
    const ny = Phaser.Math.Clamp(y, ceilAt(nx) + pad, floorAt(nx) - pad);
    return { x: nx, y: ny };
  }

  private gateOpen(): boolean {
    return this.gateY >= 0.95;
  }

  // ------------------------------------------------------------- buceador

  private updateDiver(dt: number): void {
    this.hurtT = Math.max(0, this.hurtT - dt);
    this.flash = Math.max(0, this.flash - dt * 3);
    this.diveCd = Math.max(0, this.diveCd - dt);
    this.dazed = Math.max(0, this.dazed - dt);
    let ix = 0;
    let iy = 0;
    const p = this.joyPtr;
    if (p && p.isDown && this.dazed <= 0) {
      let ddx = p.x / RES - this.joyO.x;
      let ddy = p.y / RES - this.joyO.y;
      const l = Math.hypot(ddx, ddy);
      const R = 56 / getSettings().sensitivity;
      if (l > R) {
        if (getSettings().joystick === 'floating') {
          this.joyO.x += (ddx / l) * (l - R);
          this.joyO.y += (ddy / l) * (l - R);
        }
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
    if (this.dazed <= 0) {
      if (k.LEFT.isDown || k.A.isDown) ix = -1;
      if (k.RIGHT.isDown || k.D.isDown) ix = 1;
      if (k.UP.isDown || k.W.isDown) iy = -1;
      if (k.DOWN.isDown || k.S.isDown) iy = 1;
    }
    if (Math.hypot(ix, iy) > 1) {
      const l = Math.hypot(ix, iy);
      ix /= l;
      iy /= l;
    }
    if (BOT.on) {
      this.bot ??= new BoxCrabBot();
      const o = this.bot.think(this, dt);
      ix = o.ix;
      iy = o.iy;
      if (o.fire) this.startDive(o.fire);
    }
    if (Math.hypot(ix, iy) > 0.2) this.joy = { x: ix, y: iy };
    const im = Math.min(1, Math.hypot(ix, iy));
    if (this.dive) {
      // Picado: lanza por delante, muy rápido
      this.dive.t -= dt;
      this.vx = this.dive.vx;
      this.vy = this.dive.vy;
      this.facing = Math.atan2(this.vy, this.vx);
      if (Math.random() < 0.8) this.bubbles.explode(1, this.px, this.py);
      this.checkDiveHit();
      if (this.dive && this.dive.t <= 0) {
        this.dive = null;
        this.vx *= 0.25;
        this.vy *= 0.25;
      }
    } else {
      const resp = Math.min(1, dt * 4);
      this.vx += (ix * this.speed - this.vx) * resp;
      this.vy += ((im > 0.01 ? iy * this.speed : 6) - this.vy) * resp;
      if (im > 0.2) {
        let da = Math.atan2(iy, ix) - this.facing;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        this.facing += da * Math.min(1, dt * 8);
      }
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
      const q = this.clampRoom(this.px + (mvx * dt) / steps, this.py + (mvy * dt) / steps, DIVER_R + 2);
      this.px = q.x;
      this.py = q.y;
      if (!this.gateOpen() && this.px > GATE_X - DIVER_R - 10) this.px = GATE_X - DIVER_R - 10;
    }
    // El caparazón es sólido: no se puede atravesar al cangrejo
    if (this.cState !== 'idle') {
      const ex = (this.px - this.cx) / 172;
      const ey = (this.py - this.cy()) / 88;
      const e = Math.hypot(ex, ey);
      const faceCol = this.exposed() && Math.abs(this.px - this.cx) < 70 && this.py < this.face().y + 20;
      if (e < 1 && e > 0.001 && !faceCol) {
        this.px = this.cx + (ex / e) * 172;
        this.py = this.cy() + (ey / e) * 88;
      }
    }
    this.kick += dt * (4 + Math.hypot(this.vx, this.vy) / 30);
  }

  private startDive(pt?: { x: number; y: number }): void {
    if (!this.hasWeapon || this.over || this.paused || this.diveCd > 0 || this.dive || this.dazed > 0) return;
    let ax: number;
    let ay: number;
    if (pt) {
      const d = Math.hypot(pt.x - this.px, pt.y - this.py) || 1;
      ax = (pt.x - this.px) / d;
      ay = (pt.y - this.py) / d;
    } else {
      // Sin punto: en picado hacia abajo (inclinado según el joystick)
      ax = Math.hypot(this.joy.x, this.joy.y) > 0.2 ? this.joy.x * 0.6 : 0;
      ay = 1;
      const l = Math.hypot(ax, ay);
      ax /= l;
      ay /= l;
    }
    this.diveCd = 1.3;
    this.dive = { vx: ax * 780, vy: ay * 780, t: 0.45 };
    this.diver.fire();
    audio.dash();
    vibrate(15);
  }

  /** Durante el picado: la cara (si está al descubierto) recibe daño; el caparazón o las pinzas te devuelven. */
  private checkDiveHit(): void {
    if (!this.dive || !this.fighting || this.cState === 'dying') return;
    const tipX = this.px + Math.cos(this.facing) * 24;
    const tipY = this.py + Math.sin(this.facing) * 24;
    const f = this.face();
    if (this.exposed() && Math.hypot(tipX - f.x, tipY - f.y) < 50) {
      this.dive = null;
      this.hitCrab();
      this.knock = { vx: -Math.cos(this.facing) * 300, vy: -480, t: 0.5 };
      return;
    }
    const ex = (tipX - this.cx) / 178;
    const ey = (tipY - this.cy()) / 94;
    const palm = [0, 1].some((i) => this.arms[i].fold > 0.6 && this.armDist(this.armPose(i), tipX, tipY) < 6);
    const faceCol = this.exposed() && Math.abs(tipX - this.cx) < 70 && tipY < f.y + 20;
    if ((Math.hypot(ex, ey) < 1 && !faceCol) || palm) {
      // ¡Clonk! contra el caparazón o contra el escudo de las pinzas
      this.dive = null;
      this.dazed = 0.4;
      this.knock = { vx: ex * 260, vy: -520, t: 0.5 };
      audio.hit();
      this.cameras.main.shake(160, 0.008);
      this.floatText(tipX, tipY - 30, '¡Clonk!', '#cbd5e1', 22, 800);
    }
  }

  private hitCrab(): void {
    this.hp -= 1;
    this.cFlash = 1;
    this.hitStop = 0.12;
    audio.kill();
    vibrate([40, 20, 70]);
    this.cameras.main.shake(220, 0.012);
    const f = this.face();
    this.bubbles.explode(18, f.x, f.y);
    this.floatText(f.x, f.y - 50, '¡En la cara!', '#ffe066', 24, 900);
    if (this.hp <= 0) {
      this.win();
      return;
    }
    // Se repliega en su caja
    this.cState = 'guard';
    this.cT = 1.8;
    this.queue = [];
    this.arms.forEach((a) => (a.active = false));
    if (this.phase() !== this.phaseShown) {
      this.phaseShown = this.phase();
      audio.bossIntro();
      this.cameras.main.flash(250, 255, 200, 140);
    }
  }

  private hurt(raw: number, txt: string, bite: boolean): void {
    if (this.over) return;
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

  /** Coge la lanza: solo se explica lo que hace el arma. */
  private pickWeapon(): void {
    this.hasWeapon = true;
    this.joyPtr = null;
    audio.pickup();
    vibrate([20, 40, 20]);
    this.cameras.main.flash(250, 220, 240, 255);
    if (BOT.on) {
      this.showHud(true);
      this.startFight();
      return;
    }
    this.paused = true;
    const layer = modal(this, GAME_W - 60, 400, GRAD.night, 0x7dd3fc, 160);
    const y0 = (GAME_H - 400) / 2;
    layer.add(label(this, GAME_W / 2, y0 + 56, '🔱', 46, '#ffffff', 800));
    layer.add(label(this, GAME_W / 2, y0 + 112, 'LANZA DE PICADO', 26, '#ffffff', 900).setLetterSpacing(1));
    layer.add(label(this, GAME_W / 2, y0 + 200,
      'Toca la pantalla (o pulsa 🔱) para lanzarte\nen picado hacia ese punto, con la\nlanza por delante.\n\nLo que es duro te devolverá hacia arriba.', 16, '#e5e7eb', 800).setLineSpacing(3));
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
    this.camTarget = { x: this.cx, y: this.cy() - 200 };
    this.cState = 'guard';
    this.cT = 3.4;
    const top = this.add.rectangle(0, -90, GAME_W, 90, 0x000000).setOrigin(0).setDepth(150).setScrollFactor(0);
    const bot = this.add.rectangle(0, GAME_H, GAME_W, 90, 0x000000).setOrigin(0).setDepth(150).setScrollFactor(0);
    this.tweens.add({ targets: top, y: 0, duration: 300 });
    this.tweens.add({ targets: bot, y: GAME_H - 90, duration: 300 });
    const name = lt(this, GAME_W / 2, GAME_H * 0.72, 'ACORAZADO', 50, '#ffb03a', 900).setDepth(151).setAlpha(0).setScale(1.6).setScrollFactor(0);
    const sub = lt(this, GAME_W / 2, GAME_H * 0.72 + 48, 'el cangrejo de caja', 22, '#e0f2ff', 700).setDepth(151).setAlpha(0).setScrollFactor(0);
    this.time.delayedCall(700, () => {
      audio.bossIntro();
      vibrate([60, 40, 120]);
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

  // ------------------------------------------------------------- Acorazado

  /** Elige el siguiente ataque según la fase y dónde estás. */
  private pickAttack(): Attack[] {
    const ph = this.phase();
    const right = this.px > this.cx;
    const above = Math.abs(this.px - this.cx) < 150 && this.py < this.cy() && this.cy() - this.py < 420;
    if (ph >= 2 && above && this.hoverT > 1.2) return ['jab'];
    const first: Attack = right ? 'sweepR' : 'sweepL';
    const second: Attack = right ? 'sweepL' : 'sweepR';
    if (ph === 1) return [first];
    if (ph === 2) return [first, second];
    return Math.random() < 0.5 ? ['scissor'] : [first, second];
  }

  private beginAttack(a: Attack): void {
    const ph = this.phase();
    this.attack = a;
    this.cState = 'windup';
    this.cT = a === 'jab' ? 0.5 : ph === 3 ? 0.55 : 0.8;
    const [R, Lf] = this.arms;
    R.active = a === 'sweepR' || a === 'scissor' || a === 'jab';
    Lf.active = a === 'sweepL' || a === 'scissor' || a === 'jab';
    // Ángulos en pantalla (y hacia abajo): la derecha barre de abajo-derecha hacia arriba-izquierda y al revés
    if (a === 'jab') {
      // Las dos pinzas se cierran por encima de su cabeza
      R.from = R.to = -Math.PI / 2 - 0.34;
      Lf.from = Lf.to = -Math.PI / 2 + 0.34;
    } else if (a === 'scissor') {
      R.from = 0.15;
      R.to = -Math.PI / 2 - 0.35;
      Lf.from = -Math.PI - 0.15;
      Lf.to = -Math.PI / 2 + 0.35;
    } else {
      R.from = 0.2;
      R.to = -Math.PI + 0.5;
      Lf.from = -Math.PI - 0.2;
      Lf.to = -0.5;
    }
    audio.growl();
  }

  private updateCrab(dt: number): void {
    this.cT -= dt;
    this.cFlash = Math.max(0, this.cFlash - dt * 3);
    const ph = this.phase();
    const approach = (v: number, to: number, sp: number) => v + Phaser.Math.Clamp(to - v, -sp * dt, sp * dt);
    const above = Math.abs(this.px - this.cx) < 150 && this.py < this.cy();
    this.hoverT = above ? this.hoverT + dt : Math.max(0, this.hoverT - dt * 2);
    for (const a of this.arms) a.open = approach(a.open, 0, 2);
    switch (this.cState) {
      case 'idle':
        break;
      case 'guard': {
        // Postura defensiva: las dos pinzas plegadas delante de la cara; anda de lado, despacio, hacia ti
        for (const a of this.arms) {
          a.fold = approach(a.fold, 1, 2.6);
          a.ext = approach(a.ext, 0, 2);
          a.active = false;
        }
        this.eyes = approach(this.eyes, 0.5, 2);
        const sp = ph === 3 ? 70 : 36;
        if (Math.abs(this.px - this.cx) > 50) {
          this.cx += Math.sign(this.px - this.cx) * sp * dt;
          this.walk += dt * sp * 0.1;
        }
        this.cx = Phaser.Math.Clamp(this.cx, GATE_X + 300, WW - 250);
        if (this.cT <= 0 && this.fighting && this.arms.every((a) => a.fold > 0.95)) {
          if (!this.queue.length) this.queue = this.pickAttack();
          this.beginAttack(this.queue.shift()!);
        }
        break;
      }
      case 'windup': {
        // Saca la pinza (o las dos) y la lleva a la posición de salida
        for (const a of this.arms) {
          if (!a.active) continue;
          a.fold = approach(a.fold, 0, 3.5);
          a.ang = a.from;
          a.ext = approach(a.ext, this.attack === 'jab' ? 0.15 : 0.55, 2);
          a.open = approach(a.open, 1, 3);
        }
        this.eyes = approach(this.eyes, 1, 3);
        if (this.cT <= 0) {
          this.cState = this.attack === 'jab' ? 'jab' : 'sweep';
          this.cT = this.attack === 'jab' ? 0.3 : ph === 3 ? 0.6 : 0.85;
          this.hitThisSweep = false;
          audio.slash();
        }
        break;
      }
      case 'sweep':
      case 'jab': {
        const dur = this.cState === 'jab' ? 0.3 : ph === 3 ? 0.6 : 0.85;
        const f = Phaser.Math.Clamp(1 - this.cT / dur, 0, 1);
        const e = f * f * (3 - 2 * f);
        for (const a of this.arms) {
          if (!a.active) {
            // La otra pinza se aparta a medias: la guardia se abre
            a.fold = approach(a.fold, 0.55, 2);
            continue;
          }
          a.fold = 0;
          a.ang = a.from + (a.to - a.from) * e;
          a.ext = this.cState === 'jab' ? 0.15 + 0.85 * Math.min(1, f * 2.2) : Math.min(1, a.ext + dt * 5);
          a.open = 1;
        }
        // Golpe de los brazos y las pinzas
        if (!this.hitThisSweep && this.hurtT <= 0) {
          for (let i = 0; i < 2; i++) {
            if (!this.arms[i].active) continue;
            const p = this.armPose(i);
            if (this.armDist(p, this.px, this.py) < DIVER_R) {
              this.hitThisSweep = true;
              this.hurt(5, '¡Pinzazo!', true);
              const l = Math.hypot(this.px - p.sx, this.py - p.sy) || 1;
              this.knock = { vx: ((this.px - p.sx) / l) * 700, vy: ((this.py - p.sy) / l) * 700 - 200, t: 0.5 };
              this.dive = null;
              break;
            }
          }
        }
        if (this.cT <= 0) {
          if (this.queue.length) {
            // Siguiente barrido sin volver a guardia: la primera pinza se recoge mientras sale la otra
            const prev = this.arms.map((a) => a.active);
            this.beginAttack(this.queue.shift()!);
            this.arms.forEach((a, i) => {
              if (prev[i] && !a.active) a.fold = 0.2;
            });
          } else {
            this.cState = 'exposed';
            this.cT = [0, 1.45, 1.25, 1.05][ph];
          }
        }
        break;
      }
      case 'exposed': {
        // Las pinzas quedan estiradas, apoyadas en la arena (o en alto tras el pinchazo): cara al descubierto
        for (let i = 0; i < 2; i++) {
          const a = this.arms[i];
          if (!a.active) {
            a.fold = approach(a.fold, 0.55, 2);
            continue;
          }
          const s = i === 0 ? 1 : -1;
          const rest = this.attack === 'jab' ? a.to : s > 0 ? 0.3 : -Math.PI - 0.3;
          a.ang += (rest - a.ang) * Math.min(1, dt * 4);
          a.ext = approach(a.ext, 0.8, 1);
        }
        this.eyes = approach(this.eyes, 1, 3);
        if (this.cT <= 0) {
          this.cState = 'guard';
          this.cT = [0, 3.0, 2.4, 1.9][ph];
        }
        break;
      }
      case 'dying':
        this.dead = Math.min(1, this.dead + dt * 0.6);
        for (const a of this.arms) {
          a.fold = approach(a.fold, 0.6, 1);
          a.ext = approach(a.ext, 0.2, 1);
        }
        break;
    }
  }

  private updateAir(dt: number): void {
    this.airT -= dt;
    if (this.airT <= 0) {
      this.airT = 6;
      const vx = this.vents[Math.floor(Math.random() * this.vents.length)];
      this.air.push({ x: vx, y: floorAt(vx) - 30, t: 0 });
    }
    for (const a of this.air) {
      a.t += dt;
      a.y -= 45 * dt;
      a.x += Math.sin(a.t * 2) * 20 * dt;
      if (Math.hypot(a.x - this.px, a.y - this.py) < 34) {
        a.t = 999;
        this.oxygen = Math.min(this.maxO2, this.oxygen + 6);
        audio.air();
        this.floatText(this.px, this.py - 40, '+6 s O₂', '#9ff0ff', 20);
      }
    }
    this.air = this.air.filter((a) => a.t < 20 && a.y > ceilAt(a.x) + 30);
  }

  // ---------------------------------------------------------------- dibujo

  private render(dt: number): void {
    const g = this.g;
    g.clear();
    const t = this.t;
    const cam = this.cameras.main;
    for (const vx of this.vents) {
      const vy = floorAt(vx) - 10;
      g.fillStyle(0x2f3a48);
      g.fillEllipse(vx, vy, 40, 14);
      g.fillStyle(0x0a1018);
      g.fillEllipse(vx, vy - 2, 22, 7);
      g.lineStyle(1.5, 0xdffcff, 0.6);
      for (let k = 0; k < 3; k++) {
        const f = (t * 0.6 + k / 3) % 1;
        g.strokeCircle(vx + Math.sin(t * 3 + k) * 4, vy - 10 - f * 60, 2 + f * 3);
      }
    }
    // Pedestal con la lanza
    const pg = this.pedestalG;
    pg.clear();
    const pd = this.pedestal();
    const fy = floorAt(pd.x);
    pg.fillStyle(0x2f3a48);
    pg.fillRect(pd.x - 26, pd.y, 52, fy - pd.y);
    pg.fillStyle(0x6a7a8a);
    pg.fillRoundedRect(pd.x - 42, pd.y - 10, 84, 18, 6);
    pg.fillRoundedRect(pd.x - 40, fy - 20, 80, 20, 6);
    if (!this.hasWeapon) {
      const bob = Math.sin(t * 2) * 5;
      pg.fillStyle(0xbfe8ff, 0.18 + 0.08 * Math.sin(t * 3));
      pg.fillCircle(pd.x, pd.y - 36 + bob, 46);
      pg.lineStyle(4, 0xd9a52b);
      pg.lineBetween(pd.x - 30, pd.y - 22 + bob, pd.x + 24, pd.y - 50 + bob);
      pg.fillStyle(0xe8eef4);
      pg.fillTriangle(pd.x + 22, pd.y - 58 + bob, pd.x + 36, pd.y - 56 + bob, pd.x + 26, pd.y - 46 + bob);
    }
    // Reja
    const gTop = ceilAt(GATE_X);
    const gBot = floorAt(GATE_X);
    const hgt = Math.max(0, (gBot - gTop) * (1 - this.gateY));
    g.fillStyle(0x1e2630);
    for (let k = 0; k < 4; k++) g.fillRect(GATE_X - 12 + k * 8, gTop, 5, hgt);
    if (hgt > 4) g.fillRect(GATE_X - 14, gTop + hgt - 8, 34, 8);
    // Aire
    for (const a of this.air) {
      g.lineStyle(2.5, 0xbff6ff, 0.9);
      g.fillStyle(0x9ff0ff, 0.25);
      g.fillCircle(a.x, a.y, 16);
      g.strokeCircle(a.x, a.y, 16);
      g.fillStyle(0xffffff, 0.8);
      g.fillCircle(a.x - 5, a.y - 6, 4);
    }

    const fx = this.fx;
    fx.clear();
    // Aviso: por dónde va a pasar la pinza (sector rojo) o columna del pinchazo
    if (this.cState === 'windup') {
      const al = 0.16 + 0.12 * Math.sin(t * 30);
      for (let i = 0; i < 2; i++) {
        const a = this.arms[i];
        if (!a.active) continue;
        const sx = this.cx + (i === 0 ? 1 : -1) * BOXCRAB.shoulderX;
        const sy = this.base() - BOXCRAB.shoulderY;
        const R = 240 + BOXCRAB.palmLen + 20;
        if (this.attack === 'jab') {
          const dx = Math.cos(a.to);
          const dy = Math.sin(a.to);
          const w = 40;
          fx.fillStyle(0xff4d3a, al + 0.06);
          fx.fillPoints([
            new Phaser.Geom.Point(sx - dy * w, sy + dx * w), new Phaser.Geom.Point(sx + dy * w, sy - dx * w),
            new Phaser.Geom.Point(sx + dx * R + dy * w, sy + dy * R - dx * w), new Phaser.Geom.Point(sx + dx * R - dy * w, sy + dy * R + dx * w),
          ], true);
        } else {
          const pts: Phaser.Geom.Point[] = [new Phaser.Geom.Point(sx, sy)];
          for (let k = 0; k <= 24; k++) {
            const ang = a.from + ((a.to - a.from) * k) / 24;
            pts.push(new Phaser.Geom.Point(sx + Math.cos(ang) * R, sy + Math.sin(ang) * R));
          }
          fx.fillStyle(0xff4d3a, al);
          fx.fillPoints(pts, true);
          fx.lineStyle(4, 0xff6b4a, 0.5 + al);
          fx.strokePoints(pts.slice(1), false);
        }
      }
    }
    // Cara al descubierto: brilla
    if (this.exposed() && this.fighting && !this.over) {
      const f = this.face();
      const pulse = 0.5 + 0.5 * Math.sin(t * 10);
      fx.fillStyle(0xffe066, 0.22 * pulse);
      fx.fillCircle(f.x, f.y, 44);
      fx.lineStyle(3, 0xffe066, 0.6 + 0.4 * pulse);
      fx.strokeCircle(f.x, f.y, 34 + pulse * 6);
    }
    // Picado: estela
    if (this.dive) {
      fx.lineStyle(3, 0xffffff, 0.5);
      fx.lineBetween(this.px, this.py, this.px - this.vx * 0.08, this.py - this.vy * 0.08);
    }
    if (this.joyPtr && this.joyPtr.isDown) {
      fx.lineStyle(3, 0xffffff, 0.3);
      fx.strokeCircle(cam.scrollX + this.joyO.x, cam.scrollY + this.joyO.y, 56);
      fx.fillStyle(0xffffff, 0.3);
      fx.fillCircle(cam.scrollX + this.joyO.x + this.joy.x * 56, cam.scrollY + this.joyO.y + this.joy.y * 56, 24);
    }

    // Modelos
    const blink = this.hurtT > 0 && Math.floor(t * 12) % 2 === 0;
    this.diver.root.visible = !blink || this.over;
    this.diver.update({
      x: this.px, y: this.py, angle: this.facing, kick: this.kick, kickAmp: this.dive ? 0.1 : 0.5, weapon: this.hasWeapon ? 'trident' : 'knife', ammo: 1,
      aim: this.facing, slash: 0, flash: this.flash, boost: this.dive ? 1 : 0, dt,
    });
    this.model.update({ x: this.cx, base: this.base(), walk: this.walk, arms: [this.armPose(0), this.armPose(1)], flash: this.cFlash, eyes: this.eyes, dead: this.dead }, t);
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
    const bw = GAME_W - 140;
    const bx = (GAME_W - bw) / 2;
    const segW = (bw - 8) / 3;
    for (let s = 0; s < 3; s++) {
      const x = bx + s * (segW + 4);
      h.fillStyle(0x000000, 0.45);
      h.fillRoundedRect(x, 92, segW, 12, 6);
      const hpIn = Phaser.Math.Clamp(this.hp - (2 - s) * 3, 0, 3);
      if (hpIn > 0) {
        h.fillStyle(0xff7a2f);
        h.fillRoundedRect(x, 92, (segW * hpIn) / 3, 12, 6);
      }
    }
    if (this.hasWeapon) {
      const ready = this.diveCd <= 0 && !this.dive && this.dazed <= 0;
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
    if (BOT.on) {
      BOT.arenaLog.push({ scene: this.scene.key, win: true, hpFrac: 0 });
      BOT.arenaTries = 0;
    }
    this.over = true;
    this.cState = 'dying';
    audio.setBoss(false);
    audio.goal();
    vibrate([80, 40, 160]);
    this.hitStop = 0.3;
    this.cameras.main.flash(500, 255, 240, 200);
    this.cameras.main.shake(600, 0.014);
    const title = lt(this, GAME_W / 2, GAME_H * 0.42, '👑 ¡ACORAZADO\nDERROTADO!', 40, '#ffe066', 900).setDepth(120).setScale(0.3).setScrollFactor(0);
    this.tweens.add({ targets: title, scale: 1, duration: 500, ease: 'Back.Out' });
    const p = this.add.particles(this.cx, this.cy(), 'coin', { speed: { min: 150, max: 380 }, angle: { min: 200, max: 340 }, gravityY: 500, scale: { start: 1, end: 0.4 }, lifespan: 1400, emitting: false }).setDepth(110);
    p.explode(50);
    const meta = getMeta();
    meta.killTotal++;
    meta.kills.boxCrab = (meta.kills.boxCrab ?? 0) + 1;
    if (!meta.bosses.includes('boxCrab')) meta.bosses.push('boxCrab');
    if (!meta.seen.includes('e:boxCrab')) {
      meta.seen.push('e:boxCrab');
      this.carry.newSeen++;
    }
    persist();
    const lv = LEVELS[this.carry.level];
    const bossCoins = Math.round(ENEMIES.boxCrab.coins * lv.coinMult);
    this.time.delayedCall(2600, () => this.scene.start('Result', {
      ...this.carry, enemies: this.carry.enemies + 1, enemyCoins: this.carry.enemyCoins + bossCoins, reachedGoal: true, reason: 'goal',
    } as DiveResult));
  }

  private lose(): void {
    if (this.over) return;
    this.over = true;
    if (BOT.on) {
      BOT.arenaTries++;
      BOT.arenaLog.push({ scene: this.scene.key, win: false, hpFrac: this.hp / MAX_HP });
      this.time.delayedCall(300, () => {
        if (BOT.arenaTries < 3) this.scene.restart({ carry: this.carry });
        else {
          BOT.arenaTries = 0;
          this.giveUp();
        }
      });
      return;
    }
    this.oxygen = 0;
    audio.outOfAir();
    audio.setBoss(false);
    this.time.delayedCall(700, () => {
      const layer = modal(this, GAME_W - 60, 400, GRAD.red, 0xf87171, 160);
      const y0 = (GAME_H - 400) / 2;
      layer.add(label(this, GAME_W / 2, y0 + 62, '🫧', 52, '#ffffff', 800));
      layer.add(label(this, GAME_W / 2, y0 + 128, '¡SIN OXÍGENO!', 32, '#ffffff', 900));
      layer.add(label(this, GAME_W / 2, y0 + 166, 'La puerta guarda tu progreso: vuelves\na la guarida con la botella llena', 14, '#fecaca', 800));
      layer.add(pill(this, GAME_W / 2, y0 + 248, GAME_W - 140, 58, 'Reintentar  ↻', () => this.scene.restart({ carry: this.carry }), { color: '#991b1b', size: 19 }));
      layer.add(pill(this, GAME_W / 2, y0 + 322, GAME_W - 140, 52, 'Rendirse', () => this.giveUp(), { outline: 0xffffff, color: '#ffffff', size: 17 }));
      pinToScreen(layer);
    });
  }

  private giveUp(): void {
    const frac = Math.max(0, this.hp / MAX_HP);
    const bossInfo = frac < 1 ? { name: 'Acorazado', frac, coins: Math.round(ENEMIES.boxCrab.coins * LEVELS[this.carry.level].coinMult * (1 - frac) * 0.4) } : undefined;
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
    layer.add(label(this, GAME_W / 2, y0 + 94, '👑 Guarida de Acorazado', 14, '#cbd5e1', 800));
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

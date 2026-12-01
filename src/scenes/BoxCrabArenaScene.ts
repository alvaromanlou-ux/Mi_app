import Phaser from 'phaser';
import { audio } from '../audio';
import { ENEMIES, GAME_H, GAME_W, LEVELS, PX_PER_M, RES, UPGRADES } from '../config';
import { GRAD, label, lt, modal, pill, pinToScreen } from '../kit';
import { cosmeticColor } from '../meta';
import { Diver3D } from '../models3d';
import { currentEquip, getMeta, getSave, getSettings, persist, vibrate } from '../save';
import { setupCamera } from '../ui';
import { World3D } from '../three3d';
import type { DiveResult } from './DiveScene';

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
const REACH = 250;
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

type CState = 'idle' | 'guard' | 'windup' | 'sweep' | 'exposed' | 'dying';

export class BoxCrabArenaScene extends Phaser.Scene {
  private carry!: DiveResult;
  private world!: World3D;
  private diver!: Diver3D;
  private crabG!: Phaser.GameObjects.Graphics;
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
  private extend = 0;
  private sweepA = 0; // ángulo actual de las pinzas (rad, 0 = derecha, PI = izquierda)
  private sweepFrom = Math.PI;
  private sweepTo = 0;
  private sweepsLeft = 0;
  private hitThisSweep = false;
  private phaseShown = 1;
  private faceRight = false;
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

  constructor() {
    super('BoxCrabArena');
  }

  init(data: { carry: DiveResult }): void {
    this.carry = data.carry;
    const up = getSave().upgrades;
    const val = (id: string) => UPGRADES.find((u) => u.id === id)!.value(up[id as keyof typeof up] ?? 0);
    this.maxO2 = val('oxygen') + 15;
    this.speed = val('suit') * PX_PER_M;
    this.armor = val('armor');
    Object.assign(this, {
      px: 110, py: floorAt(110) - 200, vx: 0, vy: 0, facing: 0, oxygen: this.maxO2, hurtT: 0, flash: 0, knock: null, dive: null, diveCd: 0, dazed: 0, hasWeapon: false, joyPtr: null, tapStart: null,
      cx: 1000, cState: 'idle', cT: 0, hp: MAX_HP, cFlash: 0, extend: 0, sweepA: Math.PI / 2, sweepsLeft: 0, hitThisSweep: false, phaseShown: 1, faceRight: false,
      air: [], airT: 5, gateY: 0, camTarget: null, hitStop: 0, t: 0, over: false, paused: false, fighting: false,
    });
  }

  /** Centro del caparazón, la cara (punto débil) y la base de las pinzas. */
  private cy(): number {
    return floorAt(this.cx) - 70;
  }
  private face(): { x: number; y: number } {
    return { x: this.cx + (this.faceRight ? 104 : -104), y: this.cy() - 6 };
  }
  private shoulder(): { x: number; y: number } {
    return { x: this.cx + (this.faceRight ? 80 : -80), y: this.cy() - 22 };
  }
  private clawTip(): { x: number; y: number } {
    const s = this.shoulder();
    const r = REACH * (0.35 + this.extend * 0.65) + 25;
    return { x: s.x + Math.cos(this.sweepA) * r, y: s.y - Math.sin(this.sweepA) * r };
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
    this.crabG = this.add.graphics().setDepth(8);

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
      const ex = (this.px - this.cx) / 125;
      const ey = (this.py - this.cy()) / 70;
      const e = Math.hypot(ex, ey);
      if (e < 1 && e > 0.001) {
        this.px = this.cx + (ex / e) * 125;
        this.py = this.cy() + (ey / e) * 70;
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

  /** Durante el picado: la cara (si está al descubierto) recibe daño; el caparazón te devuelve hacia arriba. */
  private checkDiveHit(): void {
    if (!this.dive || !this.fighting || this.cState === 'dying') return;
    const tipX = this.px + Math.cos(this.facing) * 24;
    const tipY = this.py + Math.sin(this.facing) * 24;
    const f = this.face();
    const exposed = this.cState === 'exposed' || this.cState === 'sweep';
    if (exposed && Math.hypot(tipX - f.x, tipY - f.y) < 52) {
      this.dive = null;
      this.hitCrab();
      this.knock = { vx: -Math.cos(this.facing) * 300, vy: -480, t: 0.5 };
      return;
    }
    const ex = (tipX - this.cx) / 132;
    const ey = (tipY - this.cy()) / 78;
    if (Math.hypot(ex, ey) < 1) {
      // ¡Clonk! contra el caparazón (o contra las pinzas que le tapan la cara)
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
    this.cT = 1.6;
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

  private updateCrab(dt: number): void {
    this.cT -= dt;
    this.cFlash = Math.max(0, this.cFlash - dt * 3);
    const ph = this.phase();
    switch (this.cState) {
      case 'idle':
        this.extend = 0;
        this.sweepA = Math.PI / 2;
        break;
      case 'guard': {
        // Postura defensiva: pinzas recogidas delante de la cara, avanza de lado muy despacio
        this.extend = Math.max(0, this.extend - dt * 2);
        this.faceRight = this.px > this.cx;
        const sp = ph === 3 ? 70 : 34;
        const dir = Math.sign(this.px - this.cx);
        if (Math.abs(this.px - this.cx) > 60) {
          this.cx += dir * sp * dt;
          this.walk += dt * sp * 0.12;
        }
        this.cx = Phaser.Math.Clamp(this.cx, GATE_X + 220, WW - 170);
        if (this.cT <= 0 && this.fighting && Math.abs(this.px - this.cx) < 520) {
          this.cState = 'windup';
          this.cT = ph === 3 ? 0.5 : 0.75;
          this.sweepsLeft = ph >= 2 ? 2 : 1;
          // Barre de fuera hacia dentro del lado donde estás
          this.sweepFrom = this.faceRight ? 0.15 : Math.PI - 0.15;
          this.sweepTo = this.faceRight ? Math.PI - 0.5 : 0.5;
          this.sweepA = this.sweepFrom;
          audio.growl();
        }
        break;
      }
      case 'windup': {
        this.extend = Math.min(0.5, this.extend + dt);
        if (this.cT <= 0) {
          this.cState = 'sweep';
          this.cT = ph === 3 ? 0.6 : 0.8;
          this.hitThisSweep = false;
          audio.slash();
        }
        break;
      }
      case 'sweep': {
        this.extend = Math.min(1, this.extend + dt * 6);
        const dur = ph === 3 ? 0.6 : 0.8;
        const f = Phaser.Math.Clamp(1 - this.cT / dur, 0, 1);
        this.sweepA = this.sweepFrom + (this.sweepTo - this.sweepFrom) * (f * f * (3 - 2 * f));
        // Golpe de las pinzas: la punta y el brazo hacen daño
        if (!this.hitThisSweep && this.hurtT <= 0) {
          const s = this.shoulder();
          const tip = this.clawTip();
          const vx = tip.x - s.x;
          const vy = tip.y - s.y;
          const u = Phaser.Math.Clamp(((this.px - s.x) * vx + (this.py - s.y) * vy) / (vx * vx + vy * vy), 0, 1);
          if (Math.hypot(s.x + vx * u - this.px, s.y + vy * u - this.py) < 34 + DIVER_R) {
            this.hitThisSweep = true;
            this.hurt(5, '¡Pinzazo!', true);
            const l = Math.hypot(this.px - s.x, this.py - s.y) || 1;
            this.knock = { vx: ((this.px - s.x) / l) * 700, vy: ((this.py - s.y) / l) * 700 - 200, t: 0.5 };
            this.dive = null;
          }
        }
        if (this.cT <= 0) {
          this.sweepsLeft--;
          if (this.sweepsLeft > 0) {
            // Segundo barrido de vuelta
            const a = this.sweepFrom;
            this.sweepFrom = this.sweepTo;
            this.sweepTo = a;
            this.cT = dur;
            this.hitThisSweep = false;
            audio.slash();
          } else {
            this.cState = 'exposed';
            this.cT = ph === 3 ? 1.0 : 1.35;
          }
        }
        break;
      }
      case 'exposed': {
        // Las pinzas quedan estiradas y bajas: la cara está al descubierto
        this.extend = Math.max(0.6, this.extend - dt * 0.3);
        this.sweepA += ((this.faceRight ? 0.2 : Math.PI - 0.2) - this.sweepA) * Math.min(1, dt * 3);
        if (this.cT <= 0) {
          this.cState = 'guard';
          this.cT = [0, 3.2, 2.6, 2.0][ph];
        }
        break;
      }
      case 'dying':
        this.extend = Math.max(0, this.extend - dt);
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
    // Aviso del barrido: arco de alcance de las pinzas
    if (this.cState === 'windup') {
      const s = this.shoulder();
      const al = 0.25 + 0.2 * Math.sin(t * 30);
      fx.lineStyle(26, 0xff4d3a, al);
      fx.beginPath();
      fx.arc(s.x, s.y, REACH, -Math.max(this.sweepFrom, this.sweepTo), -Math.min(this.sweepFrom, this.sweepTo), false);
      fx.strokePath();
    }
    // Cara al descubierto: brilla
    if ((this.cState === 'exposed' || this.cState === 'sweep') && !this.over) {
      const f = this.face();
      const pulse = 0.5 + 0.5 * Math.sin(t * 10);
      fx.fillStyle(0xffe066, 0.25 * pulse);
      fx.fillCircle(f.x, f.y, 34);
      fx.lineStyle(3, 0xffe066, 0.6 + 0.4 * pulse);
      fx.strokeCircle(f.x, f.y, 26 + pulse * 6);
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
    this.drawCrab();
    this.drawHud();
  }

  /** Acorazado dibujado a mano: caparazón abombado con tubérculos y pinzas planas con cresta. */
  private drawCrab(): void {
    const g = this.crabG;
    g.clear();
    const s = this.faceRight ? 1 : -1;
    const fl = floorAt(this.cx);
    const dying = this.cState === 'dying';
    const cx = this.cx;
    const base = fl - 24;
    const SHELL = 0xc9773a;
    const LIGHT = 0xe8a060;
    const DARK = 0x7a3f1c;
    const BUMP = 0xf2c286;
    const P = (x: number, y: number) => new Phaser.Geom.Point(cx + s * x, base + y);
    // Patas (cuatro pares asomando bajo el caparazón)
    for (let k = 0; k < 4; k++) {
      const lx = -90 + k * 34;
      const ph = this.walk * 2 + k * 1.3;
      const lift = Math.max(0, Math.sin(ph)) * 8;
      const kx = lx - 26 + Math.cos(ph) * 6;
      g.lineStyle(9, DARK);
      g.lineBetween(cx + s * lx, base - 8, cx + s * kx, base - 26 - lift);
      g.lineStyle(7, SHELL);
      g.lineBetween(cx + s * kx, base - 26 - lift, cx + s * (kx - 14), fl + 2 - lift * 0.3);
    }
    // Sombra
    g.fillStyle(0x000000, 0.25);
    g.fillEllipse(cx, fl + 2, 270, 18);
    // Caparazón: cúpula ancha, más alta por delante
    const dome: Phaser.Geom.Point[] = [];
    for (let k = 0; k <= 20; k++) {
      const a = Math.PI - (k / 20) * Math.PI;
      const r = 1 + 0.08 * Math.sin(k * 1.7);
      dome.push(P(Math.cos(a) * 128 * r, -Math.sin(a) * (118 + 10 * Math.cos(a)) * r));
    }
    dome.push(P(118, 6), P(-118, 6));
    g.fillStyle(DARK);
    g.fillPoints(dome.map((q) => new Phaser.Geom.Point(q.x, q.y + 5)), true);
    g.fillStyle(SHELL);
    g.fillPoints(dome, true);
    g.fillStyle(LIGHT, 0.7);
    g.fillEllipse(cx + s * 10, base - 80, 150, 50);
    // Tubérculos y surcos
    for (let k = 0; k < 18; k++) {
      const a = 0.35 + (k % 6) * 0.47;
      const rr = 0.45 + Math.floor(k / 6) * 0.2;
      const x = Math.cos(a) * 120 * rr;
      const y = -Math.sin(a) * 112 * rr - 14;
      g.fillStyle(DARK, 0.5);
      g.fillCircle(cx + s * x + 1, base + y + 2, 5 + (k % 3));
      g.fillStyle(BUMP);
      g.fillCircle(cx + s * x, base + y, 4 + (k % 3));
    }
    g.lineStyle(3, DARK, 0.6);
    g.beginPath();
    g.arc(cx, base + 10, 96, Math.PI + 0.3, -0.3);
    g.strokePath();
    // Borde serrado delante
    g.fillStyle(SHELL);
    for (let k = 0; k < 5; k++) g.fillTriangle(cx + s * (100 + k * 4), base - 30 - k * 16, cx + s * (122 + k * 3), base - 34 - k * 16, cx + s * (104 + k * 4), base - 44 - k * 16);
    // Ojos con pedúnculo
    for (const ex of [74, 92]) {
      g.lineStyle(4, DARK);
      g.lineBetween(cx + s * ex, base - 88, cx + s * (ex + 6), base - 108);
      g.fillStyle(0x111111);
      g.fillCircle(cx + s * (ex + 6), base - 110, 5);
      g.fillStyle(0xffffff, 0.8);
      g.fillCircle(cx + s * (ex + 7), base - 112, 1.6);
    }
    // Cara: piezas bucales (solo se ven con las pinzas fuera)
    const f = this.face();
    g.fillStyle(0x8a2f3a);
    g.fillEllipse(f.x, f.y, 30, 40);
    g.fillStyle(0x5a1a24);
    for (let k = -1; k <= 1; k++) g.fillRect(f.x - 2 + k * 7, f.y - 12, 3, 24);
    // Pinzas
    const sh = this.shoulder();
    const claw = (ox: number, oy: number, ang: number, len: number, open: number, fold: number) => {
      // Brazo (dos segmentos) desde el hombro hasta la palma
      const ux = Math.cos(ang);
      const uy = Math.sin(ang);
      const px = sh.x + ox + ux * len;
      const py = sh.y + oy + uy * len;
      if (fold < 1) {
        const ex = sh.x + ox + ux * len * 0.5 - uy * 20 * s;
        const ey = sh.y + oy + uy * len * 0.5 + ux * 20 * s;
        g.lineStyle(16, DARK);
        g.lineBetween(sh.x + ox, sh.y + oy, ex, ey);
        g.lineBetween(ex, ey, px, py);
        g.lineStyle(10, SHELL);
        g.lineBetween(sh.x + ox, sh.y + oy, ex, ey);
        g.lineBetween(ex, ey, px, py);
      }
      // Palma plana con cresta dentada
      const W = 46;
      const L = 92;
      const nx = -uy;
      const ny = ux;
      const Q = (a: number, b: number) => new Phaser.Geom.Point(px + ux * a + nx * b, py + uy * a + ny * b);
      const palm = [Q(-20, 0), Q(-8, W * 0.55), Q(L * 0.5, W * 0.6), Q(L * 0.82, W * 0.35), Q(L * 0.9, 0), Q(L * 0.7, -W * 0.45), Q(L * 0.2, -W * 0.5)];
      g.fillStyle(DARK);
      g.fillPoints(palm.map((q) => new Phaser.Geom.Point(q.x + 2, q.y + 4)), true);
      g.fillStyle(SHELL);
      g.fillPoints(palm, true);
      g.fillStyle(LIGHT, 0.8);
      g.fillPoints([Q(0, -W * 0.1), Q(L * 0.5, -W * 0.3), Q(L * 0.7, -W * 0.05), Q(L * 0.3, W * 0.15)], true);
      for (let k = 0; k < 6; k++) {
        const a = k * 13;
        g.fillStyle(BUMP);
        g.fillTriangle(Q(a - 6, W * 0.55).x, Q(a - 6, W * 0.55).y, Q(a + 6, W * 0.58).x, Q(a + 6, W * 0.58).y, Q(a, W * 0.8).x, Q(a, W * 0.8).y);
      }
      // Dedos en la punta (se abren al atacar)
      const ta = ang - open * s;
      const tb = ang + open * 0.6 * s;
      const tx = Q(L * 0.85, 0);
      g.lineStyle(11, DARK);
      g.lineBetween(tx.x, tx.y, tx.x + Math.cos(ta) * 34, tx.y + Math.sin(ta) * 34);
      g.lineBetween(tx.x, tx.y, tx.x + Math.cos(tb) * 28, tx.y + Math.sin(tb) * 28);
      g.fillStyle(0x3a1a08);
      g.fillCircle(tx.x + Math.cos(ta) * 34, tx.y + Math.sin(ta) * 34, 5);
      g.fillCircle(tx.x + Math.cos(tb) * 28, tx.y + Math.sin(tb) * 28, 4);
    };
    if (this.extend < 0.05) {
      // Postura defensiva: las dos pinzas plegadas tapando la cara, como un escudo
      const breathe = Math.sin(this.t * 1.5) * 2;
      const a = this.faceRight ? -Math.PI / 2 - 0.15 : -Math.PI / 2 + 0.15;
      claw(s * 34, 74 + breathe, a, 0, 0.05, 1);
      claw(s * 46, 66 + breathe, a + 0.12 * s, 0, 0.05, 1);
    } else {
      // Estiradas: siguen el ángulo del barrido
      const ang = -this.sweepA;
      const len = REACH * (0.35 + this.extend * 0.65) - 80;
      const open = this.cState === 'sweep' ? 0.55 : this.cState === 'windup' ? 0.35 : 0.15;
      claw(-s * 12, 10, ang + 0.16, Math.max(10, len - 30), open, 0);
      claw(0, 0, ang, Math.max(10, len), open, 0);
    }
    if (this.cFlash > 0) {
      g.fillStyle(0xffffff, this.cFlash * 0.5);
      g.fillPoints(dome, true);
    }
    g.setAlpha(dying ? Math.max(0.35, g.alpha - 0.01) : 1);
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

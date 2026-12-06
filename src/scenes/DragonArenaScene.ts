import Phaser from 'phaser';
import { arenaBtn, controls, inJoyZone } from '../controls';
import { BOT, FrondaBot } from '../bot/bot';
import { audio } from '../audio';
import { ENEMIES, GAME_H, GAME_W, LEVELS, PX_PER_M, RES, UPGRADES } from '../config';
import { setModelAlpha } from '../creatures3d';
import { LeafyDragonModel } from '../proposals3d';
import { GRAD, label, lt, modal, pill, pinToScreen } from '../kit';
import { cosmeticColor } from '../meta';
import { Diver3D } from '../models3d';
import { currentEquip, getMeta, getSave, getSettings, persist, vibrate } from '../save';
import { setupCamera } from '../ui';
import { World3D } from '../three3d';
import type { DiveResult } from './DiveScene';

/**
 * Guarida de Fronda, el dragón de las algas (jefe final del Océano Esmeralda).
 * Bosque de kelp con campos de algas en la arena. Fronda se esconde en ellos y solo se le ve
 * (y se le puede dar) mientras ataca: coletazos que empujan contra la roca o burbujas desde lejos.
 * Arma: red lastrada. Lo que atrapa queda enredado unos segundos y no puede volver a esconderse.
 */

const WW = 1600;
const WH = 1400;
const GATE_X = 420;
const MAX_HP = 9;
const DIVER_R = 15;
const DRAGON_LEN = 110;
let BTN = arenaBtn();
const PAUSE = { x: 40, y: 122 };

function ceilAt(x: number): number {
  const main = 150 + 40 * Math.sin(x * 0.005) + 30 * Math.sin(x * 0.013 + 2);
  const ante = 760 + 12 * Math.sin(x * 0.03);
  if (x < GATE_X) return ante;
  if (x < GATE_X + 140) {
    const f = (x - GATE_X) / 140;
    const e = f * f * (3 - 2 * f);
    return ante + (main - ante) * e;
  }
  return main;
}
function floorAt(x: number): number {
  return 1270 + 30 * Math.sin(x * 0.006 + 0.5) + 18 * Math.sin(x * 0.017);
}

interface Patch {
  x: number;
  y: number; // el dragón se esconde en (x, y - 34)
  kind: 'floor' | 'canopy' | 'hang'; // praderas del fondo, copa de un kelp alto o cortina de algas del techo
  w: number;
  rustle: number; // agitación (aviso de que va a salir)
  fake: number; // agitación falsa (fase 2+)
  seed: number;
}

type DState = 'idle' | 'hidden' | 'rustle' | 'emerge' | 'swipe' | 'spit' | 'exposed' | 'return' | 'entangled' | 'dying';

export class DragonArenaScene extends Phaser.Scene {
  private carry!: DiveResult;
  private world!: World3D;
  private diver!: Diver3D;
  private dragon!: LeafyDragonModel;
  private g!: Phaser.GameObjects.Graphics;
  private algae!: Phaser.GameObjects.Graphics;
  private algaeBack!: Phaser.GameObjects.Graphics;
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
  private netCd = 0;
  private hasWeapon = false;
  private joyPtr: Phaser.Input.Pointer | null = null;
  private joyO = { x: 0, y: 0 };
  private joy = { x: 0, y: 0 };
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  // Fronda
  private dx = 1200;
  private dy = 1200;
  private dAngle = Math.PI;
  private dState: DState = 'idle';
  private dT = 0;
  private patch = 3;
  private melee = true;
  private hp = MAX_HP;
  private dFlash = 0;
  private extend = 0;
  private alpha = 0;
  private spitLeft = 0;
  private phaseShown = 1;
  private hitThisAttack = false;

  private patches: Patch[] = [];
  private shots: { x: number; y: number; vx: number; vy: number; life: number }[] = [];
  private nets: { x: number; y: number; vx: number; vy: number; life: number }[] = [];
  private air: { x: number; y: number; t: number }[] = [];
  private vents = [700, 1240];
  private airT = 5;
  private gateY = 0;
  private camTarget: { x: number; y: number } | null = null;
  private hitStop = 0;
  private t = 0;
  private over = false;
  private paused = false;
  private fighting = false;

  private bot: FrondaBot | null = null;

  constructor() {
    super('DragonArena');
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
      px: 110, py: floorAt(110) - 200, vx: 0, vy: 0, facing: 0, oxygen: this.maxO2, hurtT: 0, flash: 0, knock: null, netCd: 0, hasWeapon: false, joyPtr: null,
      dAngle: Math.PI, dState: 'idle', dT: 0, patch: 3, melee: true, hp: MAX_HP, dFlash: 0, extend: 0, alpha: 0, spitLeft: 0, phaseShown: 1, hitThisAttack: false,
      shots: [], nets: [], air: [], airT: 5, gateY: 0, camTarget: null, hitStop: 0, t: 0, over: false, paused: false, fighting: false,
    });
    // Escondites a tres alturas: en el fondo, en la copa de un kelp y entre las algas que cuelgan del techo
    const spots: [number, Patch['kind'], number][] = [[560, 'floor', 0], [700, 'canopy', 760], [840, 'hang', 0], [980, 'floor', 0], [1110, 'canopy', 680], [1250, 'floor', 0], [1370, 'hang', 0], [1490, 'canopy', 820]];
    this.patches = spots.map(([x, kind, hy], i) => {
      const hide = kind === 'floor' ? floorAt(x) - 40 : kind === 'hang' ? ceilAt(x) + 170 : hy;
      return { x, y: hide + 34, kind, w: 130, rustle: 0, fake: 0, seed: i * 1.7 };
    });
    const p = this.patches[this.patch];
    this.dx = p.x;
    this.dy = p.y - 34;
  }

  create(): void {
    BTN = arenaBtn();
    setupCamera(this);
    this.cameras.main.fadeIn(500, 0, 0, 0);
    audio.setMusic('dive');
    audio.setTheme(1);
    audio.setBoss(false);
    this.buildBackground();
    this.pedestalG = this.add.graphics().setDepth(4);
    this.g = this.add.graphics().setDepth(5);
    this.world = new World3D(this, 10);
    this.world.setWater(0x1f6a5a, 0xcfffe0);
    // Las algas van por delante del dragón: cuando está escondido, lo tapan
    this.algae = this.add.graphics().setDepth(12);
    // Algas de ambiente (por detrás del buceador y del dragón)
    this.algaeBack = this.add.graphics().setDepth(6);
    this.fx = this.add.graphics().setDepth(20);
    this.hud = this.add.graphics().setDepth(100).setScrollFactor(0);
    this.bubbles = this.add.particles(0, 0, 'bubble', { speed: { min: 20, max: 80 }, speedY: { min: -120, max: -40 }, scale: { min: 0.3, max: 0.9 }, lifespan: 1400, alpha: { start: 0.8, end: 0 }, emitting: false }).setDepth(21);

    const meta = getMeta();
    const sc = cosmeticColor(meta, 'suit');
    const suit = sc >= 0 ? sc : [0xd9573e, 0xd97a2e, 0x2fa866, 0x2f7fbf, 0x8455a8, 0x30353d][Math.min(5, Math.floor(getSave().upgrades.suit / 5))];
    this.diver = new Diver3D(suit, cosmeticColor(meta, 'helmet'), cosmeticColor(meta, 'fins'), currentEquip());
    this.world.scene.add(this.diver.root);
    this.dragon = new LeafyDragonModel(DRAGON_LEN);
    this.world.scene.add(this.dragon.obj);
    setModelAlpha(this.dragon, 0);

    const btnBg = this.add.graphics().setDepth(100).setScrollFactor(0);
    btnBg.fillStyle(0x000000, 0.25);
    btnBg.fillCircle(BTN.x, BTN.y + 4, BTN.r);
    this.btnIcon = label(this, BTN.x, BTN.y - 2, '🕸️', 38, '#ffffff', 800).setScale(BTN.r / 50).setDepth(102).setScrollFactor(0);
    const btnL = label(this, BTN.x, BTN.y + BTN.r * 0.68, 'RED', 11, '#ffffff', 900).setDepth(102).setScrollFactor(0).setLetterSpacing(1);
    const bossName = lt(this, GAME_W / 2, 78, '👑 FRONDA', 16, '#ffb03a', 900).setDepth(101).setScrollFactor(0);
    this.hudItems = [btnBg, this.btnIcon, btnL, bossName];
    this.showHud(false);
    lt(this, PAUSE.x, PAUSE.y, '⏸', 26, '#ffffff', 800).setDepth(102).setScrollFactor(0);

    this.input.addPointer(2);
    this.keys = this.input.keyboard!.addKeys('LEFT,RIGHT,UP,DOWN,A,D,W,S,SPACE') as Record<string, Phaser.Input.Keyboard.Key>;
    this.input.keyboard!.on('keydown-SPACE', () => this.throwNet());
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.paused || this.over) return;
      const x = p.x / RES;
      const y = p.y / RES;
      if (this.hasWeapon && Math.hypot(x - BTN.x, y - BTN.y) < BTN.r + 12) {
        this.throwNet();
        return;
      }
      if (Math.hypot(x - PAUSE.x, y - PAUSE.y) < 34) {
        this.openPause();
        return;
      }
      // Joystick fijo abajo a la izquierda; tocar fuera de él usa el arma hacia ese punto
      if (!this.joyPtr && inJoyZone(x, y)) {
        const c = controls();
        this.joyPtr = p;
        this.joyO = { x: c.joyX, y: c.joyY };
        this.joy = { x: 0, y: 0 };
        return;
      }
      if (this.hasWeapon) this.throwNet(this.worldPoint(p));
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
    const key = 'arena-fronda3';
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, WW, WH)!;
      const c = tex.getContext();
      const grd = c.createLinearGradient(0, 0, 0, WH);
      grd.addColorStop(0, '#3fc4a0');
      grd.addColorStop(0.55, '#1a7a6a');
      grd.addColorStop(1, '#0b3a3a');
      c.fillStyle = grd;
      c.fillRect(0, 0, WW, WH);
      // Rayos de luz verdosa
      c.globalAlpha = 0.1;
      c.fillStyle = '#e8ffd0';
      for (let k = 0; k < 8; k++) {
        const x = 480 + k * 150;
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x + 60, 0);
        c.lineTo(x - 90, WH);
        c.lineTo(x - 160, WH);
        c.fill();
      }
      c.globalAlpha = 1;
      // Bosque de kelp al fondo, en dos capas con bruma: tallos con su copa de hojas largas (como Ecklonia)
      for (const [layer, n, alpha] of [[0, 26, 0.28], [1, 18, 0.45]] as [number, number, number][]) {
        for (let k = 0; k < n; k++) {
          const x = 420 + ((k * 1153 + layer * 389) % 1180);
          const base = floorAt(x) + 10;
          const top = ceilAt(x) + 120 + ((k * 211) % 380) + layer * 120;
          const colS = layer ? `rgba(70,96,40,${alpha})` : `rgba(30,80,70,${alpha})`;
          c.strokeStyle = colS;
          c.lineWidth = layer ? 5 : 4;
          c.beginPath();
          c.moveTo(x, base);
          for (let y = base; y > top; y -= 20) c.lineTo(x + Math.sin(y * 0.01 + k) * 14, y);
          c.stroke();
          c.fillStyle = layer ? `rgba(110,120,40,${alpha})` : `rgba(40,100,80,${alpha})`;
          // Hojas a lo largo del tallo, alternas, inclinadas con la corriente
          for (let y = base - 30; y > top; y -= 22) {
            const lx = x + Math.sin(y * 0.01 + k) * 14;
            const side = Math.floor(y / 22) % 2 ? 1 : -1;
            c.save();
            c.translate(lx, y);
            c.rotate(side * 0.9 + 0.35);
            c.beginPath();
            c.ellipse(0, -18, 5, 20, 0, 0, Math.PI * 2);
            c.fill();
            c.restore();
          }
        }
      }
      // Roca fuera de la sala
      const rock = document.createElement('canvas');
      rock.width = WW;
      rock.height = WH;
      const r = rock.getContext('2d')!;
      const rg = r.createLinearGradient(0, 0, 0, WH);
      rg.addColorStop(0, '#7a9a82');
      rg.addColorStop(1, '#2f4637');
      r.fillStyle = rg;
      r.fillRect(0, 0, WW, WH);
      for (let k = 0; k < 650; k++) {
        r.fillStyle = `rgba(${k % 2 ? '220,255,230' : '20,40,25'},${0.05 + ((k * 37) % 10) / 100})`;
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
      r.strokeStyle = 'rgba(200,255,210,0.4)';
      r.lineWidth = 5;
      r.stroke(room);
      c.drawImage(rock, 0, 0);
      // Arena
      c.fillStyle = '#d8c88a';
      c.beginPath();
      c.moveTo(30, floorAt(30));
      for (let x = 30; x <= WW - 30; x += 10) c.lineTo(x, floorAt(x));
      for (let x = WW - 30; x >= 30; x -= 10) c.lineTo(x, floorAt(x) - 14 - 5 * Math.sin(x * 0.05));
      c.fill();
      // Rocas del arrecife cubiertas de algas: flecos en el techo y matas en la base de las paredes
      for (let x = 440; x < WW - 40; x += 7) {
        const y = ceilAt(x);
        c.strokeStyle = ['rgba(110,120,40,0.85)', 'rgba(70,100,40,0.85)', 'rgba(150,130,50,0.8)'][x % 3];
        c.lineWidth = 3;
        c.beginPath();
        c.moveTo(x, y - 4);
        c.quadraticCurveTo(x + 6, y + 14, x + Math.sin(x) * 6, y + 22 + ((x * 13) % 18));
        c.stroke();
      }
      // Antesala en sombra con grabados de hojas
      const tg = c.createLinearGradient(30, 0, 160, 0);
      tg.addColorStop(0, 'rgba(2,14,10,0.9)');
      tg.addColorStop(1, 'rgba(2,14,10,0)');
      c.fillStyle = tg;
      c.fillRect(30, ceilAt(60), 160, floorAt(60) - ceilAt(60));
      c.strokeStyle = 'rgba(220,255,200,0.25)';
      c.lineWidth = 3;
      for (let k = 0; k < 3; k++) {
        const x = 150 + k * 90;
        const y = ceilAt(x) + 60;
        c.beginPath();
        c.ellipse(x, y, 22, 8, 0.4, 0, Math.PI * 2);
        c.moveTo(x - 22, y + 4);
        c.lineTo(x + 22, y - 4);
        c.stroke();
      }
      tex.refresh();
    }
    this.add.image(0, 0, key).setOrigin(0);
    this.add.tileSprite(0, 0, WW, WH, 'caustics').setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.07).setTileScale(1.6);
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
      this.updateNets(dt);
      if (this.fighting) {
        this.updateShots(dt);
        this.updateAir(dt);
        this.oxygen -= dt;
        if (this.oxygen <= 0) this.lose();
      }
    }
    this.updateDragon(dt);
    this.updateCamera(dt);
    this.render(dt);
  }

  private phase(): number {
    return this.hp > 6 ? 1 : this.hp > 3 ? 2 : 3;
  }

  private updateCamera(dt: number): void {
    const cam = this.cameras.main;
    const tgt = this.camTarget ?? { x: this.px, y: this.py };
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
    this.netCd = Math.max(0, this.netCd - dt);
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
    if (BOT.on) {
      this.bot ??= new FrondaBot();
      const o = this.bot.think(this, dt);
      ix = o.ix;
      iy = o.iy;
      if (o.fire) this.throwNet(o.fire);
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
    // Empujón del coletazo
    let kx = 0;
    let ky = 0;
    if (this.knock) {
      this.knock.t -= dt;
      const f = Math.max(0, this.knock.t / 0.6);
      kx = this.knock.vx * f;
      ky = this.knock.vy * f;
      this.vx *= 0.8;
      this.vy *= 0.8;
      if (this.knock.t <= 0) this.knock = null;
    }
    const mvx = this.vx + kx;
    const mvy = this.vy + ky;
    const steps = Math.max(1, Math.ceil((Math.hypot(mvx, mvy) * dt) / 10));
    let slammed = false;
    for (let s = 0; s < steps; s++) {
      const nx = this.px + (mvx * dt) / steps;
      const ny = this.py + (mvy * dt) / steps;
      const q = this.clampRoom(nx, ny, DIVER_R + 2);
      if (Math.hypot(q.x - nx, q.y - ny) > 1.5) slammed = true;
      this.px = q.x;
      this.py = q.y;
      if (!this.gateOpen() && this.px > GATE_X - DIVER_R - 10) this.px = GATE_X - DIVER_R - 10;
    }
    // Estampado contra la roca por un coletazo: daño extra
    if (slammed && this.knock && Math.hypot(kx, ky) > 300) {
      this.knock = null;
      this.hurtT = 0;
      this.hurt(5, '¡Contra la roca!', true);
      this.cameras.main.shake(320, 0.02);
      vibrate([80, 30, 80]);
    }
    this.kick += dt * (4 + Math.hypot(this.vx, this.vy) / 30);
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

  /** Coge la red: solo se explica lo que hace el arma. */
  private pickWeapon(): void {
    this.hasWeapon = true;
    this.joyPtr = null;
    audio.pickup();
    vibrate([20, 40, 20]);
    this.cameras.main.flash(250, 200, 255, 220);
    if (BOT.on) {
      this.showHud(true);
      this.startFight();
      return;
    }
    this.paused = true;
    const layer = modal(this, GAME_W - 60, 400, GRAD.night, 0x4ade80, 160);
    const y0 = (GAME_H - 400) / 2;
    layer.add(label(this, GAME_W / 2, y0 + 56, '🕸️', 46, '#ffffff', 800));
    layer.add(label(this, GAME_W / 2, y0 + 112, 'RED LASTRADA', 26, '#ffffff', 900).setLetterSpacing(1));
    layer.add(label(this, GAME_W / 2, y0 + 200,
      'Toca la pantalla (o pulsa 🕸️) para lanzar\nuna red con plomos hacia ese punto.\n\nLo que atrapa queda enredado\nunos segundos y no puede escapar.', 16, '#e5e7eb', 800).setLineSpacing(3));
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
    this.cameras.main.shake(500, 0.005);
    // La cámara mira los campos de algas: algo se mueve entre ellas
    const p = this.patches[3];
    this.camTarget = { x: p.x, y: p.y - 200 };
    p.rustle = 2.5;
    const top = this.add.rectangle(0, -90, GAME_W, 90, 0x000000).setOrigin(0).setDepth(150).setScrollFactor(0);
    const bot = this.add.rectangle(0, GAME_H, GAME_W, 90, 0x000000).setOrigin(0).setDepth(150).setScrollFactor(0);
    this.tweens.add({ targets: top, y: 0, duration: 300 });
    this.tweens.add({ targets: bot, y: GAME_H - 90, duration: 300 });
    const name = lt(this, GAME_W / 2, GAME_H * 0.72, 'FRONDA', 54, '#ffb03a', 900).setDepth(151).setAlpha(0).setScale(1.6).setScrollFactor(0);
    const sub = lt(this, GAME_W / 2, GAME_H * 0.72 + 50, 'el dragón de las algas', 22, '#e8ffd0', 700).setDepth(151).setAlpha(0).setScrollFactor(0);
    // Asoma un instante y vuelve a esconderse
    this.time.delayedCall(900, () => {
      this.dState = 'exposed';
      this.dT = 1.4;
      audio.bossIntro();
      vibrate([60, 40, 120]);
      this.tweens.add({ targets: name, alpha: 1, scale: 1, duration: 350, ease: 'Back.Out' });
      this.tweens.add({ targets: sub, alpha: 1, delay: 350, duration: 400 });
    });
    this.time.delayedCall(3100, () => {
      this.tweens.add({ targets: [name, sub], alpha: 0, duration: 300, onComplete: () => { name.destroy(); sub.destroy(); } });
      this.tweens.add({ targets: top, y: -90, duration: 300 });
      this.tweens.add({ targets: bot, y: GAME_H, duration: 300, onComplete: () => { top.destroy(); bot.destroy(); } });
      this.camTarget = null;
    });
  }

  // ------------------------------------------------------------------ red

  private visible(): boolean {
    return this.dState !== 'idle' && this.dState !== 'hidden' && this.dState !== 'rustle' && this.dState !== 'dying';
  }

  private throwNet(pt?: { x: number; y: number }): void {
    if (!this.hasWeapon || this.over || this.paused || this.netCd > 0) return;
    this.netCd = 1.2;
    let ax: number;
    let ay: number;
    if (pt) {
      // Apuntado manual: la red va hacia el punto tocado (no se dirige sola)
      const d = Math.hypot(pt.x - this.px, pt.y - this.py) || 1;
      ax = (pt.x - this.px) / d;
      ay = (pt.y - this.py) / d;
    } else {
      ax = Math.hypot(this.joy.x, this.joy.y) > 0.2 ? this.joy.x : Math.cos(this.facing);
      ay = Math.hypot(this.joy.x, this.joy.y) > 0.2 ? this.joy.y : Math.sin(this.facing);
      const l = Math.hypot(ax, ay) || 1;
      ax /= l;
      ay /= l;
    }
    this.facing = Math.atan2(ay, ax);
    this.nets.push({ x: this.px, y: this.py, vx: ax * 560, vy: ay * 560, life: 1 });
    this.diver.fire();
    audio.shoot();
    vibrate(15);
  }

  private updateNets(dt: number): void {
    for (const n of this.nets) {
      n.life -= dt;
      n.vy += 90 * dt; // los plomos tiran un poco hacia abajo
      n.x += n.vx * dt;
      n.y += n.vy * dt;
      const q = this.clampRoom(n.x, n.y, 6);
      if (q.x !== n.x || q.y !== n.y) n.life = 0;
      // Revienta burbujas
      for (const s of this.shots) {
        if (s.life > 0 && Math.hypot(s.x - n.x, s.y - n.y) < 26) {
          s.life = 0;
          n.life = 0;
          this.bubbles.explode(6, s.x, s.y);
          audio.pop();
        }
      }
      // Atrapa a Fronda solo si está a la vista
      if (n.life > 0 && this.visible() && Math.hypot(this.dx - n.x, this.dy - n.y) < 44) {
        n.life = 0;
        this.netHit();
      }
    }
    this.nets = this.nets.filter((n) => n.life > 0);
  }

  private netHit(): void {
    this.hp -= 1;
    this.dFlash = 1;
    this.hitStop = 0.09;
    audio.kill();
    vibrate([30, 20, 60]);
    this.cameras.main.shake(180, 0.01);
    this.bubbles.explode(16, this.dx, this.dy);
    if (this.hp <= 0) {
      this.win();
      return;
    }
    // Enredado: no puede volver a esconderse durante un rato
    if (this.dState !== 'entangled') {
      this.dState = 'entangled';
      this.dT = 2.2;
      this.floatText(this.dx, this.dy - 60, '¡Enredado!', '#bbf7d0', 22, 900);
    }
    if (this.phase() !== this.phaseShown) {
      this.phaseShown = this.phase();
      audio.bossIntro();
      this.cameras.main.flash(250, 180, 255, 160);
      this.dState = 'return';
    }
  }

  // ---------------------------------------------------------------- Fronda

  private nearestPatch(x: number, y: number, exclude = -1): number {
    let best = 0;
    let bd = Infinity;
    this.patches.forEach((p, i) => {
      if (i === exclude) return;
      const d = Math.hypot(p.x - x, p.y - y);
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }

  private updateDragon(dt: number): void {
    this.dT -= dt;
    this.dFlash = Math.max(0, this.dFlash - dt * 3);
    for (const p of this.patches) {
      p.rustle = Math.max(0, p.rustle - dt);
      p.fake = Math.max(0, p.fake - dt);
    }
    const ph = this.phase();
    const toD = { x: this.px - this.dx, y: this.py - this.dy };
    const dist = Math.hypot(toD.x, toD.y) || 1;
    const turnTo = (target: number, rate: number) => {
      let da = target - this.dAngle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      this.dAngle += Phaser.Math.Clamp(da, -rate * dt, rate * dt);
    };
    switch (this.dState) {
      case 'idle':
        break;
      case 'hidden': {
        if (this.dT <= 0 && this.fighting) {
          // Elige desde dónde atacar: el campo de algas más cercano si estás cerca; si no, escupe burbujas
          // Con escondites a tres alturas casi siempre hay uno cerca: el coletazo solo si estás muy cerca (y no
          // siempre); si no, escupe burbujas desde un escondite a media distancia, para que se vean venir
          const near = this.nearestPatch(this.px, this.py);
          const pn = this.patches[near];
          const dNear = Math.hypot(pn.x - this.px, pn.y - this.py);
          this.melee = dNear < 200 && Math.random() < (ph === 1 ? 0.5 : 0.42);
          if (this.melee) this.patch = near;
          else {
            const mid = this.patches.map((q, i) => ({ i, d: Math.hypot(q.x - this.px, q.y - this.py) })).filter((q) => q.i !== near && q.d > 260 && q.d < 620);
            this.patch = mid.length ? mid[Math.floor(Math.random() * mid.length)].i : this.nearestPatch(this.px, this.py, near);
          }
          const p = this.patches[this.patch];
          this.dx = p.x;
          this.dy = p.y - 34;
          this.dState = 'rustle';
          this.dT = ph === 3 ? 0.55 : 0.75;
          p.rustle = this.dT + 0.2;
          // Fase 2+: otras algas se agitan para despistar
          if (ph >= 2) {
            const fakes = ph === 3 ? 2 : 1;
            for (let k = 0; k < fakes; k++) {
              const i = Phaser.Math.Between(0, this.patches.length - 1);
              if (i !== this.patch) this.patches[i].fake = this.dT + 0.2;
            }
          }
        }
        break;
      }
      case 'rustle': {
        if (this.dT <= 0) {
          this.dState = this.melee ? 'emerge' : 'spit';
          this.dT = this.melee ? 0.7 : 0.5;
          this.spitLeft = ph === 3 ? 5 : 3;
          this.hitThisAttack = false;
          audio.growl();
          this.bubbles.explode(14, this.dx, this.dy);
        }
        break;
      }
      case 'emerge': {
        // Sale disparado hacia el buceador
        turnTo(Math.atan2(toD.y, toD.x), 8);
        const sp = 430 + ph * 30;
        this.dx += Math.cos(this.dAngle) * sp * dt;
        this.dy += Math.sin(this.dAngle) * sp * dt;
        if (dist < 95 || this.dT <= 0) {
          this.dState = 'swipe';
          this.dT = 0.32;
        }
        break;
      }
      case 'swipe': {
        // Se enrosca y suelta el coletazo
        this.extend = Math.min(1, this.extend + dt * 4);
        if (this.dT <= 0 && !this.hitThisAttack) {
          this.hitThisAttack = true;
          this.extend = 1;
          audio.slash();
          this.cameras.main.shake(140, 0.006);
          if (dist < 125 && this.hurtT <= 0) {
            this.hurt(4, '¡Coletazo!', true);
            this.knock = { vx: (toD.x / dist) * 950, vy: (toD.y / dist) * 950, t: 0.6 };
          }
          this.dState = 'exposed';
          this.dT = ph === 3 ? 1.0 : 1.3;
        }
        break;
      }
      case 'spit': {
        // Sube un poco sobre las algas y escupe burbujas que persiguen
        turnTo(Math.atan2(toD.y, toD.x), 6);
        this.dy -= 50 * dt;
        if (this.dT <= 0 && this.spitLeft > 0) {
          this.spitLeft--;
          this.dT = 0.28;
          const a = this.dAngle + (Math.random() - 0.5) * 0.5;
          const sx = this.dx + Math.cos(this.dAngle) * DRAGON_LEN * 0.5;
          const sy = this.dy + Math.sin(this.dAngle) * DRAGON_LEN * 0.5;
          this.shots.push({ x: sx, y: sy, vx: Math.cos(a) * 170, vy: Math.sin(a) * 170, life: 4.5 });
          audio.pop();
        } else if (this.spitLeft <= 0 && this.dT <= 0) {
          this.dState = 'exposed';
          this.dT = 1.2;
        }
        break;
      }
      case 'exposed': {
        this.extend = Math.max(0, this.extend - dt * 2);
        this.dx += Math.cos(this.dAngle) * 20 * dt;
        this.dy += Math.sin(this.t * 2) * 15 * dt;
        if (this.dT <= 0) this.dState = 'return';
        break;
      }
      case 'entangled': {
        this.extend = Math.max(0, this.extend - dt * 2);
        this.dy += 10 * dt;
        this.dAngle += Math.sin(this.t * 14) * dt * 2;
        if (this.dT <= 0) this.dState = 'return';
        break;
      }
      case 'return': {
        // Vuelve nadando al campo de algas más cercano
        this.extend = Math.max(0, this.extend - dt * 2);
        const i = this.nearestPatch(this.dx, this.dy);
        const p = this.patches[i];
        const tx = p.x - this.dx;
        const ty = p.y - 34 - this.dy;
        const d = Math.hypot(tx, ty);
        turnTo(Math.atan2(ty, tx), 6);
        this.dx += (tx / (d || 1)) * Math.min(d, 320 * dt);
        this.dy += (ty / (d || 1)) * Math.min(d, 320 * dt);
        if (d < 12) {
          this.dState = 'hidden';
          this.dT = [0, 2.8, 2.2, 1.6][ph];
          p.rustle = 0.4;
        }
        break;
      }
      case 'dying': {
        this.dy += 25 * dt;
        this.dAngle += dt * 0.5;
        break;
      }
    }
    if (this.dState !== 'dying') {
      const q = this.clampRoom(this.dx, this.dy, 20);
      this.dx = q.x;
      this.dy = q.y;
    }
    // Se ve solo mientras ataca
    const target = this.visible() ? 1 : 0;
    this.alpha += (target - this.alpha) * Math.min(1, dt * (target ? 10 : 6));
  }

  private updateShots(dt: number): void {
    for (const s of this.shots) {
      s.life -= dt;
      // Burbujas que persiguen despacio
      const a = Math.atan2(this.py - s.y, this.px - s.x);
      let cur = Math.atan2(s.vy, s.vx);
      let da = a - cur;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      cur += Phaser.Math.Clamp(da, -1.1 * dt, 1.1 * dt);
      s.vx = Math.cos(cur) * 170;
      s.vy = Math.sin(cur) * 170;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      if (Math.hypot(s.x - this.px, s.y - this.py) < 16 + DIVER_R && this.hurtT <= 0) {
        s.life = 0;
        this.hurt(2, '¡Burbuja!', false);
        this.knock = { vx: s.vx * 1.5, vy: s.vy * 1.5, t: 0.3 };
        this.bubbles.explode(8, s.x, s.y);
      }
    }
    this.shots = this.shots.filter((s) => s.life > 0);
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

    // Respiraderos
    for (const vx of this.vents) {
      const vy = floorAt(vx) - 10;
      g.fillStyle(0x2f4637);
      g.fillEllipse(vx, vy, 40, 14);
      g.fillStyle(0x0a1a12);
      g.fillEllipse(vx, vy - 2, 22, 7);
      g.lineStyle(1.5, 0xdffcff, 0.6);
      for (let k = 0; k < 3; k++) {
        const f = (t * 0.6 + k / 3) % 1;
        g.strokeCircle(vx + Math.sin(t * 3 + k) * 4, vy - 10 - f * 60, 2 + f * 3);
      }
    }

    // Pedestal
    const pg = this.pedestalG;
    pg.clear();
    const pd = this.pedestal();
    const fy = floorAt(pd.x);
    pg.fillStyle(0x2f4637);
    pg.fillRect(pd.x - 26, pd.y, 52, fy - pd.y);
    pg.fillStyle(0x5a7a62);
    pg.fillRoundedRect(pd.x - 42, pd.y - 10, 84, 18, 6);
    pg.fillRoundedRect(pd.x - 40, fy - 20, 80, 20, 6);
    if (!this.hasWeapon) {
      const bob = Math.sin(t * 2) * 5;
      pg.fillStyle(0xbbf7d0, 0.18 + 0.08 * Math.sin(t * 3));
      pg.fillCircle(pd.x, pd.y - 36 + bob, 46);
      // Red recogida con plomos
      pg.lineStyle(1.5, 0xe8f0e0, 0.9);
      for (let k = -2; k <= 2; k++) {
        pg.lineBetween(pd.x - 22, pd.y - 36 + bob + k * 7, pd.x + 22, pd.y - 36 + bob + k * 7);
        pg.lineBetween(pd.x + k * 9, pd.y - 54 + bob, pd.x + k * 9, pd.y - 18 + bob);
      }
      pg.fillStyle(0x6b7078);
      for (let k = -2; k <= 2; k++) pg.fillCircle(pd.x + k * 10, pd.y - 16 + bob, 3.5);
    }

    // Reja
    const gTop = ceilAt(GATE_X);
    const gBot = floorAt(GATE_X);
    const hgt = Math.max(0, (gBot - gTop) * (1 - this.gateY));
    g.fillStyle(0x24302a);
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

    // Algas: pradera y kelp de ambiente detrás; los escondites (fondo, copa de kelp, cortina del techo) delante
    this.drawAlgae(t);

    // Burbujas de Fronda
    const fx = this.fx;
    fx.clear();
    for (const s of this.shots) {
      fx.fillStyle(0xd9f99d, 0.35);
      fx.fillCircle(s.x, s.y, 14);
      fx.lineStyle(2.5, 0xecfccb, 0.9);
      fx.strokeCircle(s.x, s.y, 14);
      fx.fillStyle(0xffffff, 0.8);
      fx.fillCircle(s.x - 4, s.y - 5, 3.5);
    }
    // Redes en vuelo
    for (const n of this.nets) {
      const a = Math.atan2(n.vy, n.vx);
      const r = 14 + (1 - n.life) * 10;
      fx.lineStyle(1.5, 0xf0f5e8, 0.95);
      for (let k = -2; k <= 2; k++) {
        fx.lineBetween(n.x - Math.sin(a) * k * 6 - Math.cos(a) * r * 0.6, n.y + Math.cos(a) * k * 6 - Math.sin(a) * r * 0.6, n.x - Math.sin(a) * k * 6 + Math.cos(a) * r * 0.6, n.y + Math.cos(a) * k * 6 + Math.sin(a) * r * 0.6);
      }
      fx.strokeCircle(n.x, n.y, r);
      fx.fillStyle(0x6b7078);
      for (let k = 0; k < 4; k++) fx.fillCircle(n.x + Math.cos(a + k * 1.57) * r, n.y + Math.sin(a + k * 1.57) * r, 3);
    }
    // Enredado: malla encima del dragón
    if (this.dState === 'entangled') {
      fx.lineStyle(2, 0xf0f5e8, 0.85);
      for (let k = -3; k <= 3; k++) {
        fx.lineBetween(this.dx - 50, this.dy + k * 9, this.dx + 50, this.dy + k * 9 + 6);
        fx.lineBetween(this.dx + k * 14, this.dy - 30, this.dx + k * 14 + 4, this.dy + 30);
      }
    }
    // Aviso del coletazo
    if (this.dState === 'swipe') {
      fx.lineStyle(4, 0xff6b3a, 0.5 + 0.4 * Math.sin(t * 30));
      fx.strokeCircle(this.dx, this.dy, 125);
    }
    // Joystick
    {
      // Joystick fijo, siempre visible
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
      x: this.px, y: this.py, angle: this.facing, kick: this.kick, kickAmp: 0.5, weapon: this.hasWeapon ? 'bubble' : 'knife', ammo: 1,
      aim: this.facing, slash: 0, flash: this.flash, boost: this.knock ? 0.6 : 0, dt,
    });
    setModelAlpha(this.dragon, this.alpha < 0.02 ? 0 : this.alpha);
    this.dragon.obj.visible = this.alpha > 0.02;
    this.dragon.update({ x: this.dx, y: this.dy, angle: this.dAngle, phase: t * 4, mouth: 0, flash: this.dFlash, freeze: 0, extend: this.extend, dead: this.dState === 'dying' }, dt);
    this.drawHud();
  }

  /** Hoja de alga en cinta: de (x, y) en la dirección a, con curva, ondulación y borde rizado. */
  private blade(g: Phaser.GameObjects.Graphics, x: number, y: number, a: number, len: number, w: number, bend: number, sway: number, color: number, alpha = 1): void {
    const n = 9;
    const left: Phaser.Math.Vector2[] = [];
    const right: Phaser.Math.Vector2[] = [];
    let px = x;
    let py = y;
    let ang = a;
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      const ww = w * Math.sin(Math.PI * Math.min(1, f * 0.9 + 0.08)) * (1 + 0.15 * Math.sin(f * 14 + x));
      const nx = -Math.sin(ang);
      const ny = Math.cos(ang);
      left.push(new Phaser.Math.Vector2(px + nx * ww, py + ny * ww));
      right.push(new Phaser.Math.Vector2(px - nx * ww, py - ny * ww));
      ang += (bend + sway * Math.sin(f * 3)) / n;
      px += Math.cos(ang) * (len / n);
      py += Math.sin(ang) * (len / n);
    }
    g.fillStyle(color, alpha);
    g.fillPoints([...left, ...right.reverse()], true);
  }

  /** Ramita de sargazo: tallo fino con hojitas y vesículas (flotadores). */
  private sprig(g: Phaser.GameObjects.Graphics, x: number, y: number, a: number, len: number, sway: number, color: number): void {
    let px = x;
    let py = y;
    let ang = a;
    g.lineStyle(2, color, 1);
    g.beginPath();
    g.moveTo(px, py);
    for (let k = 1; k <= 8; k++) {
      ang += sway * 0.12;
      const qx = px + Math.cos(ang) * (len / 8);
      const qy = py + Math.sin(ang) * (len / 8);
      g.lineTo(qx, qy);
      px = qx;
      py = qy;
      if (k % 2 === 0) {
        g.fillStyle(color, 1);
        g.fillEllipse(px + Math.cos(ang + 1.2) * 5, py + Math.sin(ang + 1.2) * 5, 9, 4);
        g.fillEllipse(px + Math.cos(ang - 1.2) * 5, py + Math.sin(ang - 1.2) * 5, 9, 4);
        g.fillStyle(0xc8a040, 1);
        g.fillCircle(px, py, 2.2);
      }
    }
    g.strokePath();
  }

  /**
   * Kelp gigante: tallo que sube ondulando, con hojas alargadas alternas a lo largo y vesículas en su base.
   * Si se da dense (la altura de un escondite), alrededor de ella las hojas son más largas y tupidas.
   */
  private kelpStalk(g: Phaser.GameObjects.Graphics, x: number, base: number, top: number, t: number, seed: number, amp: number, step: number, dense = -1, sp = 1.1): void {
    const KELP = [0x8a7a2a, 0xa08a34, 0x6f7a2a, 0xb09a40];
    const xAt = (y: number) => x + Math.sin(y * 0.008 + seed) * 12 + Math.sin(t * 0.8 + seed) * (base - y) * 0.03;
    g.lineStyle(4, 0x5f5a20, 1);
    g.beginPath();
    g.moveTo(x, base);
    for (let y = base; y >= top; y -= 16) g.lineTo(xAt(y), y);
    g.strokePath();
    let k = 0;
    for (let y = base - 24; y > top; y -= dense >= 0 && Math.abs(y - dense) < 80 ? step * 0.45 : step) {
      const side = k % 2 ? 1 : -1;
      const near = dense >= 0 ? Math.max(0, 1 - Math.abs(y - dense) / 80) : 0;
      const sw = Math.sin(t * sp + k * 0.8 + seed) * amp;
      const lx = xAt(y);
      this.blade(g, lx, y, -Math.PI / 2 + side * (0.75 + near * 0.4) + 0.25, 34 + near * 40 + (k % 3) * 6, 6 + near * 3, side * 0.5 + 0.2, sw, KELP[(k + seed) % 4]);
      g.fillStyle(0xc8a040, 1);
      g.fillCircle(lx + side * 3, y - 2, 2.5);
      k++;
    }
  }

  private drawAlgae(t: number): void {
    const back = this.algaeBack;
    back.clear();
    // Pradera de fanerógamas en todo el fondo, meciéndose despacio
    for (let x = 440; x < WW - 40; x += 8) {
      const fy = floorAt(x) - 4;
      const h = 34 + ((x * 37) % 30);
      const sway = Math.sin(t * 1.3 + x * 0.03) * 6;
      back.lineStyle(3, [0x5f8a2a, 0x7aa030, 0x4a7a2a, 0x8aa83a][x % 4], 0.95);
      back.beginPath();
      back.moveTo(x, fy);
      back.lineTo(x + sway * 0.4, fy - h * 0.5);
      back.lineTo(x + sway, fy - h);
      back.strokePath();
    }
    // Kelp gigante de ambiente entre los escondites: tallos con hojas a lo largo, mecidos por la corriente
    for (const kx of [630, 905, 1180, 1430, 1545]) this.kelpStalk(back, kx, floorAt(kx), ceilAt(kx) + 120 + ((kx * 7) % 200), t, kx, 0.12, 22);
    // Algas que cuelgan del techo a lo largo de toda la sala
    for (let x = 450; x < WW - 40; x += 26) {
      const cy = ceilAt(x) + 2;
      this.sprig(back, x, cy, Math.PI / 2 + Math.sin(t * 0.8 + x) * 0.15, 40 + ((x * 13) % 50), Math.sin(t + x) * 0.4, [0x8a7a30, 0x6a8a30][x % 2]);
    }

    // Escondites: por delante del dragón, lo tapan mientras está oculto
    const al = this.algae;
    al.clear();
    const KELP = [0x8a7a2a, 0xa08a34, 0x6f7a2a, 0xb09a40];
    const GRASS = [0x6a9a2a, 0x9cbf3a, 0xc7c24a, 0x4f7f2a];
    for (const p of this.patches) {
      const shake = Math.max(p.rustle, p.fake) > 0 ? 1 : 0;
      const sp = 1.3 + shake * 9;
      const amp = 0.12 + shake * 0.55;
      const hx = p.x;
      const hy = p.y - 34;
      if (p.kind === 'floor') {
        // Mata densa de pradera con algún kelp corto y ramitas de sargazo
        const fy = floorAt(hx) - 2;
        for (let k = 0; k < 14; k++) {
          const bx = hx - p.w / 2 + (k / 13) * p.w;
          const sw = Math.sin(t * sp + k * 0.7 + p.seed) * amp;
          this.blade(al, bx, fy, -Math.PI / 2 + (k - 6.5) * 0.05, 70 + ((k * 37 + p.seed * 50) % 45), 5, (k % 2 ? 0.25 : -0.25), sw, GRASS[k % 4]);
        }
        for (let k = 0; k < 4; k++) {
          const sw = Math.sin(t * sp + k * 1.3 + p.seed) * amp;
          this.blade(al, hx - 40 + k * 27, fy, -Math.PI / 2 + (k - 1.5) * 0.3, 85 + k * 8, 10, (k - 1.5) * 0.35, sw, KELP[k % 4]);
        }
        for (let k = 0; k < 3; k++) this.sprig(al, hx - 50 + k * 50, fy, -Math.PI / 2 + (k - 1) * 0.4, 75, Math.sin(t * sp + k) * (0.3 + shake), 0xa08a34);
      } else if (p.kind === 'canopy') {
        // Kelp gigante: tres tallos desde el fondo; a la altura del escondite las hojas se apiñan en una masa densa
        const fy = floorAt(hx);
        for (const ox of [-22, 0, 20]) this.kelpStalk(al, hx + ox, fy, hy - 120 - Math.abs(ox) * 2, t, hx + ox, amp, 15, hy, sp);
      } else {
        // Cortina de sargazo y kelp colgando del techo, hasta algo por debajo del escondite
        const cy = ceilAt(hx) + 2;
        const len = hy + 60 - cy;
        for (let k = 0; k < 13; k++) {
          const bx = hx - p.w / 2 + (k / 12) * p.w;
          this.sprig(al, bx, cy, Math.PI / 2 + Math.sin(t * sp * 0.5 + k) * amp * 0.5, len * (0.8 + ((k * 17) % 5) / 20), Math.sin(t * sp + k + p.seed) * (0.3 + shake), [0xa08a34, 0x8a7a2a, 0x7a8a30][k % 3]);
        }
        for (let k = 0; k < 5; k++) {
          const sw = Math.sin(t * sp + k * 1.1 + p.seed) * amp;
          this.blade(al, hx - 48 + k * 24, cy, Math.PI / 2 + (k - 2) * 0.12, len * 0.95, 9, (k - 2) * 0.12, sw, KELP[k % 4]);
        }
      }
      if (shake) {
        // Burbujitas que delatan movimiento
        for (let k = 0; k < 3; k++) {
          const f = (t * 1.6 + k / 3) % 1;
          al.lineStyle(1.5, 0xe8ffe0, 0.7 * (1 - f));
          al.strokeCircle(hx + Math.sin(k * 3 + t) * 30, hy - 20 - f * 80, 3);
        }
      }
    }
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
      const ready = this.netCd <= 0;
      const chance = this.visible();
      h.fillStyle(chance ? 0x22c55e : 0x0ea5e9, ready ? 1 : 0.5);
      h.fillCircle(BTN.x, BTN.y, BTN.r);
      h.lineStyle(4, 0xffffff, chance ? 0.6 + 0.4 * Math.sin(this.t * 12) : 0.8);
      h.strokeCircle(BTN.x, BTN.y, BTN.r + (chance ? 4 : 0));
      this.btnIcon.setScale(chance ? 1.1 + 0.08 * Math.sin(this.t * 12) : 1);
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
    this.dState = 'dying';
    this.alpha = 1;
    audio.setBoss(false);
    audio.goal();
    vibrate([80, 40, 160]);
    this.hitStop = 0.3;
    this.cameras.main.flash(500, 220, 255, 180);
    this.cameras.main.shake(600, 0.014);
    const title = lt(this, GAME_W / 2, GAME_H * 0.42, '👑 ¡FRONDA\nDERROTADO!', 40, '#ffe066', 900).setDepth(120).setScale(0.3).setScrollFactor(0);
    this.tweens.add({ targets: title, scale: 1, duration: 500, ease: 'Back.Out' });
    const p = this.add.particles(this.dx, this.dy, 'coin', { speed: { min: 150, max: 380 }, angle: { min: 200, max: 340 }, gravityY: 500, scale: { start: 1, end: 0.4 }, lifespan: 1400, emitting: false }).setDepth(110);
    p.explode(50);
    const meta = getMeta();
    meta.killTotal++;
    if (!meta.bosses.includes('seadragon')) meta.bosses.push('seadragon');
    persist();
    const lv = LEVELS[this.carry.level];
    const bossCoins = Math.round(ENEMIES.octoBoss.coins * lv.coinMult);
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
    const bossInfo = frac < 1 ? { name: 'Fronda', frac, coins: Math.round(ENEMIES.octoBoss.coins * LEVELS[this.carry.level].coinMult * (1 - frac) * 0.4) } : undefined;
    this.scene.start('Result', { ...this.carry, goalCoins: 0, reachedGoal: false, reason: 'oxygen', bossInfo } as DiveResult);
  }

  private openPause(): void {
    if (this.paused || this.over) return;
    this.paused = true;
    this.tweens.pauseAll();
    this.time.paused = true;
    this.joyPtr = null;
    const layer = modal(this, GAME_W - 80, 380, GRAD.night, 0x4ade80, 190);
    const y0 = (GAME_H - 380) / 2;
    layer.add(label(this, GAME_W / 2, y0 + 60, 'PAUSA', 32, '#ffffff', 900).setLetterSpacing(2));
    layer.add(label(this, GAME_W / 2, y0 + 94, '👑 Guarida de Fronda', 14, '#cbd5e1', 800));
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

import Phaser from 'phaser';
import { audio } from '../audio';
import { ENEMIES, GAME_H, GAME_W, LEVELS, PX_PER_M, RES, UPGRADES } from '../config';
import { Model3D, makeEnemyModel } from '../creatures3d';
import { GRAD, glass, label, lt, modal, pill, pinToScreen } from '../kit';
import { cosmeticColor } from '../meta';
import { Diver3D } from '../models3d';
import { currentEquip, getMeta, getSave, getSettings, persist, vibrate } from '../save';
import { setupCamera } from '../ui';
import { World3D } from '../three3d';
import type { DiveResult } from './DiveScene';

/**
 * Arena de Colmillo, el tigre de los arrecifes.
 * Arma especial: arpón de cadena. Sirve para engancharse a las rocas de coral (y esquivar)
 * y para arponear las agallas de Colmillo cuando queda aturdido tras chocar contra una roca.
 */

const CX = GAME_W / 2;
const CY = 520;
const RX = 248;
const RY = 372;
const SHARK_SCALE = 0.68;
const SHARK_LEN = 270 * SHARK_SCALE;
const MAX_HP = 9;
const DIVER_R = 15;
const BTN = { x: GAME_W - 74, y: GAME_H - 104, r: 50 };
const PAUSE = { x: 40, y: 122 };

interface Rock {
  x: number;
  y: number;
  r: number;
  hits: number;
  alive: boolean;
  shake: number;
}

interface Remora {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  alive: boolean;
}

type SharkState = 'intro' | 'circle' | 'windup' | 'charge' | 'bonk' | 'stunned' | 'dying';

export class ArenaScene extends Phaser.Scene {
  private carry!: DiveResult;
  private world!: World3D;
  private diver!: Diver3D;
  private shark!: Model3D;
  private g!: Phaser.GameObjects.Graphics;
  private fx!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Graphics;
  private bossName!: Phaser.GameObjects.Text;
  private btnIcon!: Phaser.GameObjects.Text;
  private bubbles!: Phaser.GameObjects.Particles.ParticleEmitter;

  // Buceador
  private px = CX;
  private py = CY + 250;
  private vx = 0;
  private vy = 0;
  private facing = -Math.PI / 2;
  private kick = 0;
  private oxygen = 30;
  private maxO2 = 30;
  private speed = 60;
  private armor = 1;
  private hurtT = 0;
  private flash = 0;
  private yank: { x: number; y: number; t: number } | null = null;
  private chain: { x: number; y: number; t: number; hit: boolean; kind: 'rock' | 'gill' | 'miss' } | null = null;
  private harpoonCd = 0;
  private joyPtr: Phaser.Input.Pointer | null = null;
  private joyO = { x: 0, y: 0 };
  private joy = { x: 0, y: 0 };
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  // Colmillo
  private sx = CX;
  private sy = CY - 200;
  private sAngle = 0;
  private sState: SharkState = 'intro';
  private sT = 0;
  private theta = -Math.PI / 2;
  private dir = { x: 1, y: 0 };
  private hp = MAX_HP;
  private sFlash = 0;
  private mouth = 0;
  private chargesLeft = 0;
  private stunRock: Rock | null = null;
  private phaseShown = 1;

  private rocks: Rock[] = [];
  private remoras: Remora[] = [];
  private air: { x: number; y: number; t: number }[] = [];
  private airT = 6;
  private hitStop = 0;
  private t = 0;
  private over = false;
  private paused = false;
  private started = false;

  constructor() {
    super('Arena');
  }

  init(data: { carry: DiveResult }): void {
    this.carry = data.carry;
    const up = getSave().upgrades;
    const val = (id: string) => UPGRADES.find((u) => u.id === id)!.value(up[id as keyof typeof up] ?? 0);
    this.maxO2 = val('oxygen') + 10; // la puerta rellena la botella y da un poco de margen
    this.oxygen = this.maxO2;
    this.speed = val('suit') * PX_PER_M;
    this.armor = val('armor');
    Object.assign(this, {
      px: CX, py: CY + 250, vx: 0, vy: 0, facing: -Math.PI / 2, hurtT: 0, flash: 0, yank: null, chain: null, harpoonCd: 0, joyPtr: null,
      sx: CX, sy: CY - 200, sAngle: 0, sState: 'intro', sT: 0, theta: -Math.PI / 2, hp: MAX_HP, sFlash: 0, mouth: 0, chargesLeft: 0, stunRock: null, phaseShown: 1,
      remoras: [], air: [], airT: 6, hitStop: 0, t: 0, over: false, paused: false, started: false,
    });
    this.rocks = [
      [150, 360], [390, 360], [270, 520], [150, 690], [390, 690],
    ].map(([x, y]) => ({ x, y, r: 36, hits: 0, alive: true, shake: 0 }));
  }

  create(): void {
    setupCamera(this);
    this.cameras.main.fadeIn(400, 0, 0, 0);
    audio.setMusic('dive');
    audio.setTheme(0);
    audio.setBoss(true);
    this.buildBackground();
    this.g = this.add.graphics().setDepth(5);
    this.world = new World3D(this, 10);
    this.world.syncCamera(0, 0);
    this.world.setWater(0x1a7ab0, 0xbfefff);
    this.fx = this.add.graphics().setDepth(20);
    this.hud = this.add.graphics().setDepth(100);
    this.bubbles = this.add.particles(0, 0, 'bubble', { speed: { min: 20, max: 80 }, speedY: { min: -120, max: -40 }, scale: { min: 0.3, max: 0.9 }, lifespan: 1400, alpha: { start: 0.8, end: 0 }, emitting: false }).setDepth(21);

    // Buceador con su equipo y Colmillo
    const meta = getMeta();
    const sc = cosmeticColor(meta, 'suit');
    const suit = sc >= 0 ? sc : [0xd9573e, 0xd97a2e, 0x2fa866, 0x2f7fbf, 0x8455a8, 0x30353d][Math.min(5, Math.floor(getSave().upgrades.suit / 5))];
    this.diver = new Diver3D(suit, cosmeticColor(meta, 'helmet'), cosmeticColor(meta, 'fins'), currentEquip());
    this.world.scene.add(this.diver.root);
    this.shark = makeEnemyModel(ENEMIES.tiger)!;
    this.shark.obj.scale.multiplyScalar(SHARK_SCALE);
    this.world.scene.add(this.shark.obj);

    // HUD
    this.bossName = lt(this, CX, 78, '👑 COLMILLO', 16, '#ffb03a', 900).setDepth(101);
    const btn = this.add.graphics().setDepth(100);
    btn.fillStyle(0x000000, 0.25);
    btn.fillCircle(BTN.x, BTN.y + 4, BTN.r);
    this.btnIcon = label(this, BTN.x, BTN.y - 2, '⚓', 40, '#ffffff', 800).setDepth(102);
    label(this, BTN.x, BTN.y + 34, 'ARPÓN', 11, '#ffffff', 900).setDepth(102).setLetterSpacing(1);
    lt(this, PAUSE.x, PAUSE.y, '⏸', 26, '#ffffff', 800).setDepth(102);

    // Controles
    this.input.addPointer(2);
    this.keys = this.input.keyboard!.addKeys('LEFT,RIGHT,UP,DOWN,A,D,W,S,SPACE') as Record<string, Phaser.Input.Keyboard.Key>;
    this.input.keyboard!.on('keydown-SPACE', () => this.fireHarpoon());
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.paused || this.over || !this.started) return;
      const x = p.x / RES;
      const y = p.y / RES;
      if (Math.hypot(x - BTN.x, y - BTN.y) < BTN.r + 12) {
        this.fireHarpoon();
        return;
      }
      if (Math.hypot(x - PAUSE.x, y - PAUSE.y) < 34) {
        this.openPause();
        return;
      }
      if (!this.joyPtr) {
        this.joyPtr = p;
        this.joyO = { x, y };
        this.joy = { x: 0, y: 0 };
      }
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p === this.joyPtr) {
        this.joyPtr = null;
        this.joy = { x: 0, y: 0 };
      }
    });

    this.intro();
  }

  // ---------------------------------------------------------------- escena

  private buildBackground(): void {
    const key = 'arena-colmillo';
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, GAME_W * RES, GAME_H * RES)!;
      const c = tex.getContext();
      c.scale(RES, RES);
      const grd = c.createLinearGradient(0, 0, 0, GAME_H);
      grd.addColorStop(0, '#3fd0f0');
      grd.addColorStop(1, '#0b4f80');
      c.fillStyle = grd;
      c.fillRect(0, 0, GAME_W, GAME_H);
      // Rayos de luz
      c.globalAlpha = 0.12;
      c.fillStyle = '#ffffff';
      for (let k = 0; k < 5; k++) {
        c.beginPath();
        c.moveTo(60 + k * 110, 0);
        c.lineTo(110 + k * 110, 0);
        c.lineTo(20 + k * 120, GAME_H);
        c.lineTo(-30 + k * 120, GAME_H);
        c.fill();
      }
      c.globalAlpha = 1;
      // Arena del fondo
      c.fillStyle = '#e8cf8a';
      c.beginPath();
      c.ellipse(CX, CY + RY - 20, RX + 20, 90, 0, Math.PI, 0, true);
      c.fill();
      // Roca alrededor: un anillo de arrecife
      const rock = document.createElement('canvas');
      rock.width = GAME_W * RES;
      rock.height = GAME_H * RES;
      const r = rock.getContext('2d')!;
      r.scale(RES, RES);
      const rg = r.createLinearGradient(0, 0, 0, GAME_H);
      rg.addColorStop(0, '#9a6f96');
      rg.addColorStop(1, '#4a2f52');
      r.fillStyle = rg;
      r.fillRect(0, 0, GAME_W, GAME_H);
      for (let k = 0; k < 260; k++) {
        r.fillStyle = `rgba(${k % 2 ? '255,220,240' : '40,20,50'},${0.05 + Math.random() * 0.08})`;
        r.beginPath();
        r.arc(Math.random() * GAME_W, Math.random() * GAME_H, 6 + Math.random() * 22, 0, Math.PI * 2);
        r.fill();
      }
      r.globalCompositeOperation = 'destination-out';
      r.fillStyle = '#000000';
      r.beginPath();
      r.ellipse(CX, CY, RX, RY, 0, 0, Math.PI * 2);
      r.fill();
      r.globalCompositeOperation = 'source-over';
      // Borde iluminado
      r.strokeStyle = 'rgba(255,200,230,0.5)';
      r.lineWidth = 5;
      r.beginPath();
      r.ellipse(CX, CY, RX + 2, RY + 2, 0, 0, Math.PI * 2);
      r.stroke();
      // Corales en el borde
      for (let k = 0; k < 34; k++) {
        const a = (k / 34) * Math.PI * 2;
        const x = CX + Math.cos(a) * (RX + 4);
        const y = CY + Math.sin(a) * (RY + 4);
        r.fillStyle = ['#ff8ab8', '#ffb347', '#7affd0', '#e27bff'][k % 4];
        for (let j = 0; j < 3; j++) {
          r.beginPath();
          r.arc(x - Math.cos(a) * (6 + j * 6) + (j - 1) * 5, y - Math.sin(a) * (6 + j * 6), 5 - j, 0, Math.PI * 2);
          r.fill();
        }
      }
      c.drawImage(rock, 0, 0, GAME_W, GAME_H);
      tex.refresh();
    }
    this.add.image(0, 0, key).setOrigin(0).setDisplaySize(GAME_W, GAME_H);
    this.add.tileSprite(0, 0, GAME_W, GAME_H, 'caustics').setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.08).setTileScale(1.6);
  }

  /** Presentación y explicación del arma. */
  private intro(): void {
    const top = this.add.rectangle(0, -90, GAME_W, 90, 0x000000).setOrigin(0).setDepth(150);
    const bot = this.add.rectangle(0, GAME_H, GAME_W, 90, 0x000000).setOrigin(0).setDepth(150);
    this.tweens.add({ targets: top, y: 0, duration: 300 });
    this.tweens.add({ targets: bot, y: GAME_H - 90, duration: 300 });
    const name = lt(this, CX, GAME_H * 0.7, 'COLMILLO', 54, '#ffb03a', 900).setDepth(151).setAlpha(0).setScale(1.6);
    const sub = lt(this, CX, GAME_H * 0.7 + 50, 'el tigre de los arrecifes', 22, '#ffe8c0', 700).setDepth(151).setAlpha(0);
    audio.bossIntro();
    vibrate([60, 40, 120]);
    this.tweens.add({ targets: name, alpha: 1, scale: 1, delay: 400, duration: 350, ease: 'Back.Out', onStart: () => this.cameras.main.shake(300, 0.01) });
    this.tweens.add({ targets: sub, alpha: 1, delay: 750, duration: 400 });
    this.time.delayedCall(2300, () => {
      this.tweens.add({ targets: [name, sub], alpha: 0, duration: 300, onComplete: () => { name.destroy(); sub.destroy(); } });
      this.tweens.add({ targets: top, y: -90, duration: 300 });
      this.tweens.add({ targets: bot, y: GAME_H, duration: 300, onComplete: () => { top.destroy(); bot.destroy(); this.weaponCard(); } });
    });
  }

  private weaponCard(): void {
    const layer = modal(this, GAME_W - 60, 470, GRAD.night, 0x38bdf8, 160);
    const y0 = (GAME_H - 470) / 2;
    layer.add(label(this, CX, y0 + 52, '⚓', 44, '#ffffff', 800));
    layer.add(label(this, CX, y0 + 104, 'ARPÓN DE CADENA', 26, '#ffffff', 900).setLetterSpacing(1));
    layer.add(label(this, CX, y0 + 136, 'Arma especial contra Colmillo', 14, '#93c5fd', 800));
    const tips = [
      '🪨  Pulsa ⚓ para engancharte a una roca\n      y salir disparado hacia ella.',
      '🦈  Colmillo ruge y embiste en línea recta.\n      ¡Que choque contra una roca!',
      '🎯  Aturdido, sus agallas brillan:\n      pulsa ⚓ cerca para arponearlas.',
    ];
    tips.forEach((tip, i) => layer.add(label(this, 56, y0 + 184 + i * 62, tip, 15, '#e5e7eb', 800).setOrigin(0, 0.5).setAlign('left').setLineSpacing(2)));
    layer.add(pill(this, CX, y0 + 420, GAME_W - 140, 58, '¡A por él!', () => {
      layer.destroy();
      this.started = true;
      this.sState = 'circle';
      this.sT = 2;
    }, { size: 20 }));
    pinToScreen(layer);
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
    if (this.started && !this.over) {
      this.updateDiver(dt);
      this.updateHarpoon(dt);
      this.updateRemoras(dt);
      this.updateAir(dt);
      this.oxygen -= dt;
      if (this.oxygen <= 0) this.lose();
    }
    this.updateShark(dt);
    this.render(dt);
  }

  private phase(): number {
    return this.hp > 6 ? 1 : this.hp > 3 ? 2 : 3;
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
      let dx = p.x / RES - this.joyO.x;
      let dy = p.y / RES - this.joyO.y;
      const l = Math.hypot(dx, dy);
      const R = 56 / getSettings().sensitivity;
      if (l > R) {
        if (getSettings().joystick === 'floating') {
          this.joyO.x += (dx / l) * (l - R);
          this.joyO.y += (dy / l) * (l - R);
        }
        dx = (dx / l) * R;
        dy = (dy / l) * R;
      }
      this.joy = { x: dx / R, y: dy / R };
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
    const im = Math.min(1, Math.hypot(ix, iy));
    if (Math.hypot(ix, iy) > 1) {
      const l = Math.hypot(ix, iy);
      ix /= l;
      iy /= l;
    }

    if (this.yank) {
      // Tirón de la cadena: sale disparado hacia la roca
      const dx = this.yank.x - this.px;
      const dy = this.yank.y - this.py;
      const d = Math.hypot(dx, dy);
      const sp = 820;
      this.yank.t -= dt;
      if (d < 46 || this.yank.t <= 0) {
        this.vx = (dx / (d || 1)) * 120;
        this.vy = (dy / (d || 1)) * 120;
        this.yank = null;
        this.chain = null;
      } else {
        this.vx = (dx / d) * sp;
        this.vy = (dy / d) * sp;
        this.facing = Math.atan2(dy, dx);
        if (Math.random() < 0.7) this.bubbles.explode(1, this.px, this.py);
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
    this.px += this.vx * dt;
    this.py += this.vy * dt;
    this.kick += dt * (4 + Math.hypot(this.vx, this.vy) / 30);
    // Dentro de la arena y fuera de las rocas
    const q = this.insideEllipse(this.px, this.py, DIVER_R + 4);
    this.px = q.x;
    this.py = q.y;
    for (const r of this.rocks) {
      if (!r.alive) continue;
      const dx = this.px - r.x;
      const dy = this.py - r.y;
      const d = Math.hypot(dx, dy);
      const min = r.r + DIVER_R;
      if (d < min && d > 0.01) {
        this.px = r.x + (dx / d) * min;
        this.py = r.y + (dy / d) * min;
      }
    }
  }

  private insideEllipse(x: number, y: number, pad: number): { x: number; y: number; out: boolean } {
    const ex = (x - CX) / (RX - pad);
    const ey = (y - CY) / (RY - pad);
    const e = Math.hypot(ex, ey);
    if (e <= 1) return { x, y, out: false };
    return { x: CX + (x - CX) / e, y: CY + (y - CY) / e, out: true };
  }

  private hurt(raw: number, label: string, bite: boolean): void {
    if (this.hurtT > 0 || this.yank || this.over) return;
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
    this.floatText(this.px, this.py - 46, `${label}\n-${s} s O₂`, '#ff8ad8', 20);
    if (this.oxygen <= 0) this.lose();
  }

  // ---------------------------------------------------------------- arpón

  private gill(): { x: number; y: number } {
    const a = this.sAngle;
    return { x: this.sx + Math.cos(a) * SHARK_LEN * 0.2, y: this.sy + Math.sin(a) * SHARK_LEN * 0.2 + 4 };
  }

  /** Elige objetivo: las agallas si Colmillo está aturdido y cerca; si no, la roca en la dirección del joystick. */
  private target(): { x: number; y: number; kind: 'rock' | 'gill' | 'miss'; rock?: Rock } {
    if (this.sState === 'stunned') {
      const gl = this.gill();
      if (Math.hypot(gl.x - this.px, gl.y - this.py) < 300) return { ...gl, kind: 'gill' };
    }
    const aimX = Math.hypot(this.joy.x, this.joy.y) > 0.2 ? this.joy.x : Math.cos(this.facing);
    const aimY = Math.hypot(this.joy.x, this.joy.y) > 0.2 ? this.joy.y : Math.sin(this.facing);
    const al = Math.hypot(aimX, aimY) || 1;
    let best: Rock | null = null;
    let bs = -Infinity;
    for (const r of this.rocks) {
      if (!r.alive) continue;
      const dx = r.x - this.px;
      const dy = r.y - this.py;
      const d = Math.hypot(dx, dy);
      if (d < r.r + 30 || d > 380) continue;
      const dot = (dx * aimX + dy * aimY) / (d * al);
      const score = dot * 2 - d / 380;
      if (score > bs) {
        bs = score;
        best = r;
      }
    }
    if (best && bs > -0.6) return { x: best.x, y: best.y, kind: 'rock', rock: best };
    return { x: this.px + (aimX / al) * 200, y: this.py + (aimY / al) * 200, kind: 'miss' };
  }

  private fireHarpoon(): void {
    if (!this.started || this.over || this.paused || this.harpoonCd > 0 || this.yank || this.chain) return;
    const tg = this.target();
    this.harpoonCd = 0.4;
    this.chain = { x: tg.x, y: tg.y, t: 0, hit: false, kind: tg.kind };
    this.facing = Math.atan2(tg.y - this.py, tg.x - this.px);
    this.diver.fire();
    audio.shoot();
    vibrate(15);
  }

  private updateHarpoon(dt: number): void {
    const c = this.chain;
    if (!c) return;
    c.t += dt;
    if (c.kind === 'gill' && this.sState === 'stunned') {
      const gl = this.gill();
      c.x = gl.x;
      c.y = gl.y;
    }
    if (!c.hit && c.t >= 0.12) {
      c.hit = true;
      if (c.kind === 'rock') {
        audio.hit();
        this.yank = { x: c.x, y: c.y, t: 0.7 };
      } else if (c.kind === 'gill' && this.sState === 'stunned') {
        this.hitShark();
      }
    }
    if (c.kind !== 'rock' && c.t > 0.3) this.chain = null;
  }

  private hitShark(): void {
    this.hp -= 1;
    this.sFlash = 1;
    this.hitStop = 0.09;
    audio.kill();
    vibrate([30, 20, 60]);
    this.cameras.main.shake(180, 0.01);
    const gl = this.gill();
    this.bubbles.explode(16, gl.x, gl.y);
    this.floatText(gl.x, gl.y - 30, '¡Agallas!', '#ffe066', 24);
    if (this.hp <= 0) {
      this.win();
      return;
    }
    // Cada fase solo deja dar tres golpes; al pasar de fase, Colmillo se recupera furioso
    if (this.phase() !== this.phaseShown) {
      this.phaseShown = this.phase();
      this.sState = 'circle';
      this.sT = 1.4;
      this.stunEnd();
      this.newPhase();
    }
  }

  private newPhase(): void {
    audio.growl();
    audio.bossIntro();
    this.cameras.main.flash(250, 255, 120, 80);
    const msg = this.phaseShown === 2 ? '¡Colmillo llama a sus rémoras!' : '¡Colmillo está furioso!\nLas rocas se rompen al chocar';
    this.floatText(CX, CY - 40, msg, '#ffb03a', 24, 2200);
    if (this.phaseShown === 2) this.spawnRemoras(4);
  }

  // -------------------------------------------------------------- Colmillo

  private updateShark(dt: number): void {
    this.sT -= dt;
    this.sFlash = Math.max(0, this.sFlash - dt * 3);
    const ph = this.phase();
    const turn = (target: number, rate: number) => {
      let da = target - this.sAngle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      this.sAngle += Phaser.Math.Clamp(da, -rate * dt, rate * dt);
    };
    switch (this.sState) {
      case 'intro': {
        // Patrulla tranquila mientras se presenta
        this.theta += dt * 0.5;
        this.circleMove(dt, 0.8);
        break;
      }
      case 'circle': {
        this.theta += dt * (0.7 + ph * 0.15);
        this.circleMove(dt, 3);
        this.mouth = 0.15;
        // Rozarlo al nadar en círculos hace algo de daño
        if (this.touchesDiver(22)) this.hurt(2, '¡Colmillo!', false);
        if (this.sT <= 0) {
          this.sState = 'windup';
          this.sT = ph === 3 ? 0.6 : 0.85;
          this.chargesLeft = ph >= 2 ? 1 : 0;
          audio.growl();
        }
        break;
      }
      case 'windup': {
        // Se gira hacia el buceador y fija la dirección de la embestida
        const ta = Math.atan2(this.py - this.sy, this.px - this.sx);
        turn(ta, 6);
        this.dir = { x: Math.cos(this.sAngle), y: Math.sin(this.sAngle) };
        this.mouth = 0.6 + Math.sin(this.t * 30) * 0.2;
        this.sx -= this.dir.x * 30 * dt;
        this.sy -= this.dir.y * 30 * dt;
        if (this.sT <= 0) {
          this.sState = 'charge';
          this.sT = 2.5;
          audio.boost();
        }
        break;
      }
      case 'charge': {
        const sp = [0, 640, 720, 820][ph];
        const steps = 4;
        for (let s = 0; s < steps && this.sState === 'charge'; s++) {
          this.sx += (this.dir.x * sp * dt) / steps;
          this.sy += (this.dir.y * sp * dt) / steps;
          const head = { x: this.sx + this.dir.x * SHARK_LEN * 0.42, y: this.sy + this.dir.y * SHARK_LEN * 0.42 };
          // Choque contra una roca: queda aturdido
          const rock = this.rocks.find((r) => r.alive && Math.hypot(head.x - r.x, head.y - r.y) < r.r + 12);
          if (rock) {
            this.stun(rock);
            break;
          }
          // Choque contra la pared: rebota sin aturdirse
          if (this.insideEllipse(head.x, head.y, 6).out) {
            this.sState = 'bonk';
            this.sT = 0.6;
            this.cameras.main.shake(160, 0.006);
            audio.hit();
            break;
          }
        }
        this.mouth = 0.9;
        if (this.touchesDiver(26)) this.hurt(7, '¡Mordisco!', true);
        if (this.sT <= 0) {
          this.sState = 'circle';
          this.sT = 1.5;
        }
        break;
      }
      case 'bonk': {
        this.sx -= this.dir.x * 60 * dt;
        this.sy -= this.dir.y * 60 * dt;
        this.mouth = 0.3;
        if (this.sT <= 0) {
          if (this.chargesLeft > 0) {
            // A partir de la fase 2 encadena una segunda embestida
            this.chargesLeft--;
            this.sState = 'windup';
            this.sT = 0.55;
            audio.growl();
          } else {
            this.sState = 'circle';
            this.sT = 2.2 - ph * 0.3;
            this.syncTheta();
          }
        }
        break;
      }
      case 'stunned': {
        // Aturdido: flota quieto, ladeado, con las agallas al descubierto
        this.sy += 8 * dt;
        this.mouth = 0.4;
        if (this.sT <= 0) {
          this.stunEnd();
          this.sState = 'circle';
          this.sT = 1.8;
          this.syncTheta();
        }
        break;
      }
      case 'dying': {
        this.sy += 30 * dt;
        this.sAngle += dt * 0.4;
        this.mouth = 0.5;
        break;
      }
    }
    // Colmillo no sale de la arena
    if (this.sState !== 'dying') {
      const q = this.insideEllipse(this.sx, this.sy, 40);
      this.sx = q.x;
      this.sy = q.y;
    }
    for (const r of this.rocks) r.shake = Math.max(0, r.shake - dt * 3);
  }

  /** Nada siguiendo un óvalo dentro de la arena. */
  private circleMove(dt: number, rate: number): void {
    const tx = CX + Math.cos(this.theta) * (RX - 80);
    const ty = CY + Math.sin(this.theta) * (RY - 110);
    const dx = tx - this.sx;
    const dy = ty - this.sy;
    const d = Math.hypot(dx, dy);
    const sp = Math.min(260, d * rate + 60);
    if (d > 1) {
      this.sx += (dx / d) * sp * dt;
      this.sy += (dy / d) * sp * dt;
      let da = Math.atan2(dy, dx) - this.sAngle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      this.sAngle += Phaser.Math.Clamp(da, -4 * dt, 4 * dt);
    }
  }

  private syncTheta(): void {
    this.theta = Math.atan2((this.sy - CY) / (RY - 110), (this.sx - CX) / (RX - 80));
  }

  private touchesDiver(r: number): boolean {
    const ax = this.sx + Math.cos(this.sAngle) * SHARK_LEN * 0.45;
    const ay = this.sy + Math.sin(this.sAngle) * SHARK_LEN * 0.45;
    const bx = this.sx - Math.cos(this.sAngle) * SHARK_LEN * 0.4;
    const by = this.sy - Math.sin(this.sAngle) * SHARK_LEN * 0.4;
    const vx = bx - ax;
    const vy = by - ay;
    const t = Phaser.Math.Clamp(((this.px - ax) * vx + (this.py - ay) * vy) / (vx * vx + vy * vy), 0, 1);
    return Math.hypot(ax + vx * t - this.px, ay + vy * t - this.py) < r + DIVER_R;
  }

  private stun(rock: Rock): void {
    this.sState = 'stunned';
    this.sT = this.phase() === 3 ? 2.3 : 2.8;
    this.stunRock = rock;
    rock.hits++;
    rock.shake = 1;
    this.hitStop = 0.12;
    this.cameras.main.shake(320, 0.016);
    vibrate([50, 30, 80]);
    audio.bite();
    this.bubbles.explode(24, rock.x, rock.y);
    this.floatText(this.sx, this.sy - 70, '¡Aturdido!', '#ffe066', 26, 1200);
  }

  private stunEnd(): void {
    const r = this.stunRock;
    this.stunRock = null;
    // En la fase 3 la roca se rompe tras el choque
    if (r && this.phase() === 3 && r.hits >= 1 && this.rocks.filter((x) => x.alive).length > 2) {
      r.alive = false;
      this.bubbles.explode(30, r.x, r.y);
      this.cameras.main.shake(200, 0.01);
      audio.hit();
    }
  }

  // --------------------------------------------------------------- rémoras

  private spawnRemoras(n: number): void {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      this.remoras.push({ x: CX + Math.cos(a) * (RX - 40), y: CY + Math.sin(a) * (RY - 50), vx: 0, vy: 0, life: 16, alive: true });
    }
  }

  private updateRemoras(dt: number): void {
    for (const r of this.remoras) {
      if (!r.alive) continue;
      r.life -= dt;
      if (r.life <= 0) {
        r.alive = false;
        continue;
      }
      const dx = this.px - r.x;
      const dy = this.py - r.y;
      const d = Math.hypot(dx, dy) || 1;
      r.vx += ((dx / d) * 130 - r.vx) * dt * 2;
      r.vy += ((dy / d) * 130 - r.vy) * dt * 2;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      if (d < 20) {
        this.hurt(1.5, '¡Rémora!', false);
        r.vx = -r.vx * 2;
        r.vy = -r.vy * 2;
      }
      // La cadena del arpón las aparta
      if (this.chain && Math.hypot(r.x - (this.px + this.chain.x) / 2, r.y - (this.py + this.chain.y) / 2) < 40) {
        r.alive = false;
        this.bubbles.explode(6, r.x, r.y);
      }
      // Un tirón las atropella
      if (this.yank && d < 34) {
        r.alive = false;
        this.bubbles.explode(6, r.x, r.y);
      }
    }
  }

  // ---------------------------------------------------------------- oxígeno

  private updateAir(dt: number): void {
    this.airT -= dt;
    if (this.airT <= 0) {
      this.airT = 7;
      this.air.push({ x: CX + Phaser.Math.Between(-170, 170), y: CY + RY - 60, t: 0 });
    }
    for (const a of this.air) {
      a.t += dt;
      a.y -= 40 * dt;
      a.x += Math.sin(a.t * 2) * 20 * dt;
      if (Math.hypot(a.x - this.px, a.y - this.py) < 34) {
        a.t = 999;
        this.oxygen = Math.min(this.maxO2, this.oxygen + 6);
        audio.air();
        this.floatText(this.px, this.py - 40, '+6 s O₂', '#9ff0ff', 20);
      }
    }
    this.air = this.air.filter((a) => a.t < 12 && a.y > CY - RY + 40);
  }

  // ---------------------------------------------------------------- dibujo

  private render(dt: number): void {
    const g = this.g;
    g.clear();
    const t = this.t;
    // Rocas de coral
    for (const r of this.rocks) {
      if (!r.alive) {
        g.fillStyle(0x5e3f62, 0.9);
        for (let k = 0; k < 5; k++) g.fillCircle(r.x - 24 + k * 12, CY + RY - 34 + (k % 2) * 4, 7);
        continue;
      }
      const sh = r.shake * Math.sin(t * 60) * 4;
      const x = r.x + sh;
      g.fillStyle(0x000000, 0.18);
      g.fillEllipse(x + 4, r.y + 8, r.r * 2.1, r.r * 1.6);
      g.fillStyle(0x5e3f62);
      g.fillCircle(x, r.y, r.r);
      g.fillStyle(0x9a6f96);
      g.fillCircle(x - 6, r.y - 6, r.r * 0.82);
      g.fillStyle(0xe0aedc, 0.5);
      g.fillCircle(x - 14, r.y - 14, r.r * 0.3);
      // Corales encima
      const cols = [0xff8ab8, 0xffb347, 0x7affd0];
      for (let k = 0; k < 3; k++) {
        g.fillStyle(cols[k]);
        const bx = x - 16 + k * 16;
        g.fillRect(bx - 2, r.y - r.r - 8, 4, 14);
        g.fillCircle(bx, r.y - r.r - 10, 5);
        g.fillCircle(bx + 5, r.y - r.r - 2, 3.5);
      }
      // Grietas cuando ya ha recibido golpes
      if (r.hits > 0) {
        g.lineStyle(2.5, 0x2a1a30, 0.9);
        g.beginPath();
        g.moveTo(x - 4, r.y - r.r + 6);
        g.lineTo(x + 6, r.y - 6);
        g.lineTo(x - 6, r.y + 8);
        g.lineTo(x + 4, r.y + r.r - 6);
        g.strokePath();
      }
      if (this.phase() === 3) {
        g.lineStyle(2, 0xff6040, 0.3 + 0.2 * Math.sin(t * 6));
        g.strokeCircle(x, r.y, r.r + 4);
      }
    }
    // Burbujas de aire
    for (const a of this.air) {
      g.lineStyle(2.5, 0xbff6ff, 0.9);
      g.fillStyle(0x9ff0ff, 0.25);
      g.fillCircle(a.x, a.y, 16);
      g.strokeCircle(a.x, a.y, 16);
      g.fillStyle(0xffffff, 0.8);
      g.fillCircle(a.x - 5, a.y - 6, 4);
    }
    // Rémoras
    for (const r of this.remoras) {
      if (!r.alive) continue;
      const a = Math.atan2(r.vy, r.vx);
      g.fillStyle(0x4a5a6a);
      g.fillEllipse(r.x, r.y, 26, 10);
      g.fillStyle(0x2a3540);
      g.fillTriangle(r.x - Math.cos(a) * 13, r.y - Math.sin(a) * 13, r.x - Math.cos(a) * 20 - 4, r.y - Math.sin(a) * 20 - 5, r.x - Math.cos(a) * 20 + 4, r.y - Math.sin(a) * 20 + 5);
      g.fillStyle(0xffffff);
      g.fillCircle(r.x + Math.cos(a) * 9, r.y + Math.sin(a) * 9 - 2, 2);
    }
    // Aviso de embestida: línea roja
    const fx = this.fx;
    fx.clear();
    if (this.sState === 'windup') {
      const a = 0.25 + 0.25 * Math.sin(t * 30);
      fx.lineStyle(20, 0xff3030, a);
      fx.lineBetween(this.sx, this.sy, this.sx + this.dir.x * 900, this.sy + this.dir.y * 900);
      fx.lineStyle(3, 0xffffff, a + 0.2);
      fx.lineBetween(this.sx, this.sy, this.sx + this.dir.x * 900, this.sy + this.dir.y * 900);
    }
    // Agallas brillantes y estrellas al estar aturdido
    if (this.sState === 'stunned') {
      const gl = this.gill();
      const pulse = 0.6 + 0.4 * Math.sin(t * 10);
      fx.fillStyle(0xff9a3a, 0.35 * pulse);
      fx.fillCircle(gl.x, gl.y, 30);
      fx.fillStyle(0xffe066, 0.8 * pulse);
      fx.fillCircle(gl.x, gl.y, 10);
      fx.lineStyle(3, 0xffe066, pulse);
      fx.strokeCircle(gl.x, gl.y, 22 + pulse * 6);
      for (let k = 0; k < 4; k++) {
        const a = t * 4 + (k / 4) * Math.PI * 2;
        const hx = this.sx + Math.cos(this.sAngle) * SHARK_LEN * 0.32;
        const hy = this.sy - 48;
        fx.fillStyle(0xffe066);
        const sx = hx + Math.cos(a) * 26;
        const sy = hy + Math.sin(a) * 9;
        const pts: Phaser.Math.Vector2[] = [];
        for (let j = 0; j < 10; j++) {
          const rr = j % 2 ? 3 : 7;
          const aa = (j / 10) * Math.PI * 2 - Math.PI / 2;
          pts.push(new Phaser.Math.Vector2(sx + Math.cos(aa) * rr, sy + Math.sin(aa) * rr));
        }
        fx.fillPoints(pts, true);
      }
      // Alcance del arpón
      if (Math.hypot(gl.x - this.px, gl.y - this.py) < 300) {
        fx.lineStyle(2, 0xffffff, 0.35);
        fx.lineBetween(this.px, this.py, gl.x, gl.y);
      }
    }
    // Cadena del arpón
    if (this.chain) {
      const c = this.chain;
      const f = Math.min(1, c.t / 0.12);
      const ex = this.px + (c.x - this.px) * f;
      const ey = this.py + (c.y - this.py) * f;
      const n = Math.max(3, Math.floor(Math.hypot(ex - this.px, ey - this.py) / 10));
      fx.lineStyle(2, 0xd0d8e0, 1);
      for (let k = 0; k < n; k++) {
        const u = k / n;
        fx.strokeCircle(this.px + (ex - this.px) * u, this.py + (ey - this.py) * u, 2.6);
      }
      fx.fillStyle(0xdfe7ee);
      const a = Math.atan2(ey - this.py, ex - this.px);
      fx.fillTriangle(ex + Math.cos(a) * 10, ey + Math.sin(a) * 10, ex + Math.cos(a + 2.5) * 7, ey + Math.sin(a + 2.5) * 7, ex + Math.cos(a - 2.5) * 7, ey + Math.sin(a - 2.5) * 7);
    } else if (this.started && !this.over) {
      // Muestra a qué roca se engancharía
      const tg = this.target();
      if (tg.kind === 'rock' && tg.rock) {
        fx.lineStyle(2, 0xffffff, 0.25 + 0.15 * Math.sin(t * 6));
        fx.strokeCircle(tg.rock.x, tg.rock.y, tg.rock.r + 8);
      }
    }
    // Joystick
    if (this.joyPtr && this.joyPtr.isDown) {
      fx.lineStyle(3, 0xffffff, 0.3);
      fx.strokeCircle(this.joyO.x, this.joyO.y, 56);
      fx.fillStyle(0xffffff, 0.3);
      fx.fillCircle(this.joyO.x + this.joy.x * 56, this.joyO.y + this.joy.y * 56, 24);
    }

    // Modelos 3D
    const blink = this.hurtT > 0 && Math.floor(t * 12) % 2 === 0;
    this.diver.root.visible = !blink || this.over;
    this.diver.update({
      x: this.px, y: this.py, angle: this.facing, kick: this.kick, kickAmp: this.yank ? 0.1 : 0.5, weapon: 'speargun', ammo: this.chain ? 0 : 1,
      aim: this.facing, slash: 0, flash: this.flash, boost: this.yank ? 1 : 0, dt,
    });
    const stunTilt = this.sState === 'stunned' ? 0.25 * Math.sin(t * 3) : 0;
    this.shark.update({
      x: this.sx, y: this.sy, angle: this.sAngle + stunTilt, phase: t * (this.sState === 'charge' ? 14 : 6), mouth: this.mouth,
      flash: Math.max(this.sFlash, this.sState === 'windup' ? 0.35 : 0), freeze: 0, extend: 0, dead: this.sState === 'dying',
    }, dt);

    this.drawHud();
  }

  private drawHud(): void {
    const h = this.hud;
    h.clear();
    // Oxígeno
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
    // Vida de Colmillo en tres tramos (uno por fase)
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
    // Botón del arpón
    const ready = this.harpoonCd <= 0 && !this.yank && !this.chain;
    const stunReady = this.sState === 'stunned' && Math.hypot(this.gill().x - this.px, this.gill().y - this.py) < 300;
    h.fillStyle(stunReady ? 0xffb03a : 0x0ea5e9, ready ? 1 : 0.5);
    h.fillCircle(BTN.x, BTN.y, BTN.r);
    h.lineStyle(4, 0xffffff, stunReady ? 0.6 + 0.4 * Math.sin(this.t * 12) : 0.8);
    h.strokeCircle(BTN.x, BTN.y, BTN.r + (stunReady ? 4 : 0));
    this.btnIcon.setScale(stunReady ? 1.1 + 0.08 * Math.sin(this.t * 12) : 1);
    // Pausa
    h.fillStyle(0x021a33, 0.5);
    h.fillCircle(PAUSE.x, PAUSE.y, 24);
    void this.bossName;
  }

  private floatText(x: number, y: number, msg: string, color: string, size: number, dur = 1100): void {
    const t = lt(this, x, y, msg, size, color, 900).setDepth(60);
    this.tweens.add({ targets: t, y: y - 50, alpha: 0, duration: dur, onComplete: () => t.destroy() });
  }

  // ---------------------------------------------------------------- final

  private win(): void {
    this.over = true;
    this.sState = 'dying';
    this.chain = null;
    this.yank = null;
    audio.setBoss(false);
    audio.goal();
    vibrate([80, 40, 160]);
    this.hitStop = 0.3;
    this.cameras.main.flash(500, 255, 240, 160);
    this.cameras.main.shake(600, 0.014);
    const title = lt(this, CX, CY - 60, '👑 ¡COLMILLO\nDERROTADO!', 40, '#ffe066', 900).setDepth(120).setScale(0.3);
    this.tweens.add({ targets: title, scale: 1, duration: 500, ease: 'Back.Out' });
    const p = this.add.particles(CX, CY, 'coin', { speed: { min: 150, max: 380 }, angle: { min: 200, max: 340 }, gravityY: 500, scale: { start: 1, end: 0.4 }, lifespan: 1400, emitting: false }).setDepth(110);
    p.explode(50);
    // Bestiario y logros
    const meta = getMeta();
    meta.killTotal++;
    meta.kills.tiger = (meta.kills.tiger ?? 0) + 1;
    if (!meta.bosses.includes('tiger')) meta.bosses.push('tiger');
    if (!meta.seen.includes('e:tiger')) {
      meta.seen.push('e:tiger');
      this.carry.newSeen++;
    }
    persist();
    const lv = LEVELS[this.carry.level];
    const bossCoins = Math.round(ENEMIES.tiger.coins * lv.coinMult);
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
      layer.add(label(this, CX, y0 + 62, '🫧', 52, '#ffffff', 800));
      layer.add(label(this, CX, y0 + 128, '¡SIN OXÍGENO!', 32, '#ffffff', 900));
      layer.add(label(this, CX, y0 + 166, 'La puerta guarda tu progreso: vuelves\na la arena con la botella llena', 14, '#fecaca', 800));
      layer.add(pill(this, CX, y0 + 248, GAME_W - 140, 58, 'Reintentar  ↻', () => this.scene.restart({ carry: this.carry }), { color: '#991b1b', size: 19 }));
      layer.add(pill(this, CX, y0 + 322, GAME_W - 140, 52, 'Rendirse', () => this.giveUp(), { outline: 0xffffff, color: '#ffffff', size: 17 }));
      pinToScreen(layer);
    });
  }

  private giveUp(): void {
    this.scene.start('Result', { ...this.carry, goalCoins: 0, reachedGoal: false, reason: 'oxygen' } as DiveResult);
  }

  private openPause(): void {
    if (this.paused || this.over) return;
    this.paused = true;
    this.tweens.pauseAll();
    this.time.paused = true;
    this.joyPtr = null;
    const layer = modal(this, GAME_W - 80, 380, GRAD.night, 0x60a5fa, 190);
    const y0 = (GAME_H - 380) / 2;
    layer.add(label(this, CX, y0 + 60, 'PAUSA', 32, '#ffffff', 900).setLetterSpacing(2));
    layer.add(label(this, CX, y0 + 94, '👑 Colmillo, el tigre de los arrecifes', 14, '#cbd5e1', 800));
    const close = () => {
      layer.destroy();
      this.tweens.resumeAll();
      this.time.paused = false;
      window.setTimeout(() => (this.paused = false), 80);
    };
    layer.add(pill(this, CX, y0 + 160, GAME_W - 140, 56, '▶  Continuar', close, { size: 19 }));
    layer.add(pill(this, CX, y0 + 232, GAME_W - 140, 52, '↻  Empezar la batalla de nuevo', () => {
      this.tweens.resumeAll();
      this.time.paused = false;
      this.scene.restart({ carry: this.carry });
    }, { outline: 0xffffff, color: '#ffffff', size: 16 }));
    layer.add(pill(this, CX, y0 + 300, GAME_W - 140, 52, '🏳️  Rendirse', () => {
      this.tweens.resumeAll();
      this.time.paused = false;
      this.giveUp();
    }, { outline: 0xffffff, color: '#ffffff', size: 16 }));
    pinToScreen(layer);
    void glass;
  }
}

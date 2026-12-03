import Phaser from 'phaser';
import { BOT, ColmilloBot } from '../bot/bot';
import { audio } from '../audio';
import { ENEMIES, GAME_H, GAME_W, LEVELS, PX_PER_M, RES, UPGRADES } from '../config';
import { Model3D, makeEnemyModel } from '../creatures3d';
import { drawWeapon } from '../draw';
import { GRAD, label, lt, modal, pill, pinToScreen } from '../kit';
import { cosmeticColor } from '../meta';
import { Diver3D } from '../models3d';
import { currentEquip, getMeta, getSave, getSettings, persist, vibrate } from '../save';
import { setupCamera } from '../ui';
import { World3D } from '../three3d';
import type { DiveResult } from './DiveScene';

/**
 * Guarida de Colmillo, el tigre de los arrecifes.
 * Sala grande vista de lado, con corales que salen del suelo y cuelgan del techo.
 * Cada coral tiene ramas blandas (Colmillo las atraviesa y las rompe) y un núcleo de roca dura.
 * Arma: arpón de cadena, que se engancha a cualquier coral y tira del buceador.
 */

const WW = 1700;
const WH = 1500;
const GATE_X = 440;
const SHARK_SCALE = 0.68;
const SHARK_LEN = 270 * SHARK_SCALE;
const MAX_HP = 9;
const DIVER_R = 15;
const HOOK_RANGE = 430;
const SIGHT = 760;
const BTN = { x: GAME_W - 74, y: GAME_H - 104, r: 50 };
const PAUSE = { x: 40, y: 122 };

/** Techo y suelo de la sala (la antesala de la izquierda es más baja). */
function ceilAt(x: number): number {
  const main = 170 + 50 * Math.sin(x * 0.006) + 36 * Math.sin(x * 0.017 + 1);
  const ante = 830 + 14 * Math.sin(x * 0.03);
  if (x < GATE_X) return ante;
  if (x < GATE_X + 140) {
    const f = (x - GATE_X) / 140;
    const e = f * f * (3 - 2 * f);
    return ante + (main - ante) * e;
  }
  return main;
}
function floorAt(x: number): number {
  return 1360 + 34 * Math.sin(x * 0.005 + 1) + 20 * Math.sin(x * 0.013);
}

interface Blob {
  x: number;
  y: number;
  r: number;
  alive: boolean;
  color: number;
  from: { x: number; y: number }; // punto del que crece (tronco o rama)
  parent: Blob | null;
}

interface Core {
  x: number;
  y: number;
  r: number;
  hits: number;
  alive: boolean;
  shake: number;
}

interface Coral {
  x: number;
  hang: boolean;
  base: { x: number; y: number };
  tip: { x: number; y: number };
  blobs: Blob[];
  core: Core;
}

interface Remora {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  alive: boolean;
}

type SharkState = 'idle' | 'stalk' | 'search' | 'windup' | 'charge' | 'bonk' | 'stunned' | 'dying';
type HookKind = 'blob' | 'core' | 'gill' | 'miss';

export class ArenaScene extends Phaser.Scene {
  private carry!: DiveResult;
  private world!: World3D;
  private diver!: Diver3D;
  private shark!: Model3D;
  private g!: Phaser.GameObjects.Graphics;
  private fx!: Phaser.GameObjects.Graphics;
  private hud!: Phaser.GameObjects.Graphics;
  private bubbles!: Phaser.GameObjects.Particles.ParticleEmitter;
  private hudItems: Phaser.GameObjects.GameObject[] = [];
  private btnIcon!: Phaser.GameObjects.Text;
  private eyeText!: Phaser.GameObjects.Text;
  private pedestalG!: Phaser.GameObjects.Graphics;

  // Buceador
  private px = 110;
  private py = 1150;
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
  private yank: { x: number; y: number; t: number } | null = null;
  private chain: { x: number; y: number; t: number; hit: boolean; kind: HookKind } | null = null;
  private harpoonCd = 0;
  private hasWeapon = false;
  private joyPtr: Phaser.Input.Pointer | null = null;
  private joyO = { x: 0, y: 0 };
  private joy = { x: 0, y: 0 };
  private tapStart: { t: number; x: number; y: number } | null = null;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  // Colmillo
  private sx = 1350;
  private sy = 700;
  private sAngle = Math.PI;
  private sState: SharkState = 'idle';
  private sT = 0;
  private orbit = 0;
  private dir = { x: 1, y: 0 };
  private hp = MAX_HP;
  private sFlash = 0;
  private mouth = 0;
  private chargesLeft = 0;
  private chargeDist = 0;
  private stunCore: Core | null = null;
  private phaseShown = 1;
  private sees = false;
  private lastSeen = { x: 0, y: 0 };
  private lostT = 0;
  private searchT = 0;
  private wander = { x: 1200, y: 700 };

  private corals: Coral[] = [];
  private remoras: Remora[] = [];
  private air: { x: number; y: number; t: number }[] = [];
  private vents = [700, 1180, 1520];
  private airT = 5;
  private gateY = 0; // 0 cerrada → 1 abierta
  private camTarget: { x: number; y: number } | null = null;
  private hitStop = 0;
  private t = 0;
  private over = false;
  private paused = false;
  private fighting = false;

  private bot: ColmilloBot | null = null;

  constructor() {
    super('Arena');
  }

  init(data: { carry: DiveResult }): void {
    this.carry = data.carry;
    this.bot = null;
    const up = getSave().upgrades;
    const val = (id: string) => UPGRADES.find((u) => u.id === id)!.value(up[id as keyof typeof up] ?? 0);
    this.maxO2 = val('oxygen') + 15; // la puerta rellena la botella y da algo de margen
    this.speed = val('suit') * PX_PER_M;
    this.armor = val('armor');
    Object.assign(this, {
      px: 110, py: floorAt(110) - 200, vx: 0, vy: 0, facing: 0, oxygen: this.maxO2, hurtT: 0, flash: 0, yank: null, chain: null, harpoonCd: 0, hasWeapon: false, joyPtr: null,
      sx: 1350, sy: 720, sAngle: Math.PI, sState: 'idle', sT: 0, orbit: 0, hp: MAX_HP, sFlash: 0, mouth: 0, chargesLeft: 0, stunCore: null, phaseShown: 1,
      sees: false, lostT: 0, searchT: 0, remoras: [], air: [], airT: 5, gateY: 0, camTarget: null, hitStop: 0, t: 0, over: false, paused: false, fighting: false,
    });
    this.buildCorals();
  }

  /** Corales: tronco con ramas blandas y un núcleo de roca dura a cierta altura. */
  private buildCorals(): void {
    const specs: [number, boolean, number, number][] = [
      // x, cuelga del techo, largo, altura del núcleo (desde la base)
      [640, false, 520, 270],
      [880, true, 430, 300],
      [1090, false, 700, 440],
      [1300, false, 380, 190],
      [1470, true, 400, 230],
      [1590, false, 600, 360],
    ];
    const cols = [0xff7aa8, 0xff9a4a, 0xf472b6, 0xfb923c, 0xe879f9];
    let seed = 7;
    const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    this.corals = specs.map(([x, hang, len, coreAt], ci) => {
      const by = hang ? ceilAt(x) : floorAt(x);
      const d = hang ? 1 : -1;
      const base = { x, y: by };
      const tip = { x: x + (rnd() - 0.5) * 40, y: by + d * len };
      const core: Core = { x: x + (tip.x - x) * (coreAt / len), y: by + d * coreAt, r: 30, hits: 0, alive: true, shake: 0 };
      const blobs: Blob[] = [];
      const color = cols[ci % cols.length];
      // Tronco algo ondulado; el núcleo de roca queda incrustado en él
      let prev: { x: number; y: number } = base;
      let prevBlob: Blob | null = null;
      const trunk: Blob[] = [];
      for (let s = 26; s <= len; s += 28) {
        const f = s / len;
        const bx = x + (tip.x - x) * f + Math.sin(s * 0.03 + ci) * 10;
        const bY = by + d * s;
        if (Math.hypot(bx - core.x, bY - core.y) < core.r + 6) {
          prev = { x: core.x, y: core.y };
          prevBlob = null;
          continue;
        }
        const bl: Blob = { x: bx, y: bY, r: 20 - f * 9, alive: true, color, from: prev, parent: prevBlob };
        blobs.push(bl);
        trunk.push(bl);
        prev = { x: bx, y: bY };
        prevBlob = bl;
      }
      // Ramas que salen del tronco, cada vez más finas
      const nb = 3 + Math.floor(len / 200);
      for (let k = 0; k < nb; k++) {
        const s = len * (0.22 + 0.72 * (k / nb));
        const f = s / len;
        const ox = x + (tip.x - x) * f + Math.sin(s * 0.03 + ci) * 10;
        const oy = by + d * s;
        if (Math.hypot(ox - core.x, oy - core.y) < core.r + 10) continue;
        const parent = trunk.reduce<Blob | null>((best, t) => (!best || Math.abs(t.y - oy) < Math.abs(best.y - oy) ? t : best), null);
        const side = k % 2 ? 1 : -1;
        let ang = (hang ? Math.PI / 2 : -Math.PI / 2) + side * (0.8 + rnd() * 0.4);
        let from = { x: ox, y: oy };
        let par = parent;
        const n = 3 + Math.floor(rnd() * 2);
        for (let j = 1; j <= n; j++) {
          ang += side * -0.18;
          const bx = from.x + Math.cos(ang) * 24;
          const bY = from.y + Math.sin(ang) * 24;
          if (Math.hypot(bx - core.x, bY - core.y) < core.r + 8) break;
          const bl: Blob = { x: bx, y: bY, r: 12 - j * 1.8, alive: true, color: cols[(ci + j) % cols.length], from, parent: par };
          blobs.push(bl);
          from = { x: bx, y: bY };
          par = bl;
        }
      }
      return { x, hang, base, tip, blobs, core };
    });
  }

  create(): void {
    setupCamera(this);
    this.cameras.main.fadeIn(500, 0, 0, 0);
    audio.setMusic('dive');
    audio.setTheme(0);
    audio.setBoss(false);
    this.buildBackground();
    this.pedestalG = this.add.graphics().setDepth(4);
    this.g = this.add.graphics().setDepth(5);
    this.world = new World3D(this, 10);
    this.world.setWater(0x1a7ab0, 0xbfefff);
    this.fx = this.add.graphics().setDepth(20);
    this.hud = this.add.graphics().setDepth(100).setScrollFactor(0);
    this.bubbles = this.add.particles(0, 0, 'bubble', { speed: { min: 20, max: 80 }, speedY: { min: -120, max: -40 }, scale: { min: 0.3, max: 0.9 }, lifespan: 1400, alpha: { start: 0.8, end: 0 }, emitting: false }).setDepth(21);

    const meta = getMeta();
    const sc = cosmeticColor(meta, 'suit');
    const suit = sc >= 0 ? sc : [0xd9573e, 0xd97a2e, 0x2fa866, 0x2f7fbf, 0x8455a8, 0x30353d][Math.min(5, Math.floor(getSave().upgrades.suit / 5))];
    this.diver = new Diver3D(suit, cosmeticColor(meta, 'helmet'), cosmeticColor(meta, 'fins'), currentEquip());
    this.world.scene.add(this.diver.root);
    this.shark = makeEnemyModel(ENEMIES.tiger)!;
    this.shark.obj.scale.multiplyScalar(SHARK_SCALE);
    this.world.scene.add(this.shark.obj);

    // HUD (el botón del arpón aparece al cogerlo)
    const btnBg = this.add.graphics().setDepth(100).setScrollFactor(0);
    btnBg.fillStyle(0x000000, 0.25);
    btnBg.fillCircle(BTN.x, BTN.y + 4, BTN.r);
    this.btnIcon = label(this, BTN.x, BTN.y - 2, '⚓', 40, '#ffffff', 800).setDepth(102).setScrollFactor(0);
    const btnL = label(this, BTN.x, BTN.y + 34, 'ARPÓN', 11, '#ffffff', 900).setDepth(102).setScrollFactor(0).setLetterSpacing(1);
    const bossName = lt(this, GAME_W / 2, 78, '👑 COLMILLO', 16, '#ffb03a', 900).setDepth(101).setScrollFactor(0);
    this.hudItems = [btnBg, this.btnIcon, btnL, bossName];
    this.showHud(false);
    this.eyeText = lt(this, GAME_W / 2 + 112, 78, '', 15, '#ffffff', 800).setDepth(101).setScrollFactor(0);
    lt(this, PAUSE.x, PAUSE.y, '⏸', 26, '#ffffff', 800).setDepth(102).setScrollFactor(0);

    // Controles
    this.input.addPointer(2);
    this.keys = this.input.keyboard!.addKeys('LEFT,RIGHT,UP,DOWN,A,D,W,S,SPACE') as Record<string, Phaser.Input.Keyboard.Key>;
    this.input.keyboard!.on('keydown-SPACE', () => this.fireHarpoon());
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.paused || this.over) return;
      const x = p.x / RES;
      const y = p.y / RES;
      if (this.hasWeapon && Math.hypot(x - BTN.x, y - BTN.y) < BTN.r + 12) {
        this.fireHarpoon();
        return;
      }
      if (Math.hypot(x - PAUSE.x, y - PAUSE.y) < 34) {
        this.openPause();
        return;
      }
      if (this.joyPtr) {
        // Segundo dedo: dispara hacia el punto tocado
        if (this.hasWeapon) this.fireHarpoon(this.worldPoint(p));
        return;
      }
      this.joyPtr = p;
      this.joyO = { x, y };
      this.joy = { x: 0, y: 0 };
      this.tapStart = { t: this.t, x: p.x, y: p.y };
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p === this.joyPtr) {
        // Un toque rápido sin arrastrar también dispara
        const ts = this.tapStart;
        if (ts && this.hasWeapon && this.t - ts.t < 0.22 && Math.hypot(p.x - ts.x, p.y - ts.y) < 14 * RES) this.fireHarpoon(this.worldPoint(p));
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
    const key = 'arena-colmillo-2';
    if (!this.textures.exists(key)) {
      const tex = this.textures.createCanvas(key, WW, WH)!;
      const c = tex.getContext();
      const grd = c.createLinearGradient(0, 0, 0, WH);
      grd.addColorStop(0, '#3fc6ea');
      grd.addColorStop(0.6, '#1679a8');
      grd.addColorStop(1, '#0b3f68');
      c.fillStyle = grd;
      c.fillRect(0, 0, WW, WH);
      // Rayos de luz
      c.globalAlpha = 0.1;
      c.fillStyle = '#ffffff';
      for (let k = 0; k < 9; k++) {
        const x = 500 + k * 150;
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x + 60, 0);
        c.lineTo(x - 80, WH);
        c.lineTo(x - 150, WH);
        c.fill();
      }
      c.globalAlpha = 1;
      // Siluetas lejanas de arrecife
      c.fillStyle = 'rgba(10,60,100,0.35)';
      for (let k = 0; k < 14; k++) {
        const x = 480 + k * 90;
        const h = 120 + ((k * 53) % 170);
        c.beginPath();
        c.ellipse(x, floorAt(x) - h / 2 + 30, 34, h / 2, 0, 0, Math.PI * 2);
        c.fill();
      }
      // Roca fuera de la sala
      const rock = document.createElement('canvas');
      rock.width = WW;
      rock.height = WH;
      const r = rock.getContext('2d')!;
      const rg = r.createLinearGradient(0, 0, 0, WH);
      rg.addColorStop(0, '#a77ea2');
      rg.addColorStop(1, '#4a2f52');
      r.fillStyle = rg;
      r.fillRect(0, 0, WW, WH);
      for (let k = 0; k < 700; k++) {
        r.fillStyle = `rgba(${k % 2 ? '255,220,240' : '40,20,50'},${0.05 + ((k * 37) % 10) / 100})`;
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
      r.strokeStyle = 'rgba(255,200,230,0.45)';
      r.lineWidth = 5;
      r.stroke(room);
      c.drawImage(rock, 0, 0);
      // Arena del suelo
      c.fillStyle = '#e8cf8a';
      c.beginPath();
      c.moveTo(30, floorAt(30));
      for (let x = 30; x <= WW - 30; x += 10) c.lineTo(x, floorAt(x));
      for (let x = WW - 30; x >= 30; x -= 10) c.lineTo(x, floorAt(x) - 16 - 6 * Math.sin(x * 0.05));
      c.fill();
      // Corales pequeños de decoración en suelo y techo
      const deco = ['#ff8ab8', '#ffb347', '#7affd0', '#e27bff'];
      for (let x = 50; x < WW - 40; x += 34) {
        c.fillStyle = deco[Math.floor(x / 34) % 4];
        const fy = floorAt(x) - 14;
        for (let j = 0; j < 3; j++) {
          c.beginPath();
          c.arc(x + (j - 1) * 6, fy - j * 8, 6 - j, 0, Math.PI * 2);
          c.fill();
        }
        if (x > GATE_X) {
          const cy = ceilAt(x) + 6;
          c.beginPath();
          c.moveTo(x - 5, cy);
          c.lineTo(x + 5, cy);
          c.lineTo(x, cy + 14 + ((x * 7) % 18));
          c.fill();
        }
      }
      // Antesala: entrada en sombra y grabados de tiburones en la pared
      const tg = c.createLinearGradient(30, 0, 160, 0);
      tg.addColorStop(0, 'rgba(2,10,20,0.9)');
      tg.addColorStop(1, 'rgba(2,10,20,0)');
      c.fillStyle = tg;
      c.fillRect(30, ceilAt(60), 160, floorAt(60) - ceilAt(60));
      c.strokeStyle = 'rgba(255,230,200,0.25)';
      c.lineWidth = 3;
      for (let k = 0; k < 3; k++) {
        const x = 150 + k * 90;
        const y = ceilAt(x) + 60;
        c.beginPath();
        c.ellipse(x, y, 26, 8, 0, 0, Math.PI * 2);
        c.moveTo(x - 6, y - 8);
        c.lineTo(x, y - 20);
        c.lineTo(x + 6, y - 8);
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
      this.updateHarpoon(dt);
      if (this.fighting) {
        this.updateRemoras(dt);
        this.updateAir(dt);
        this.oxygen -= dt;
        if (this.oxygen <= 0) this.lose();
      }
    }
    this.updateShark(dt);
    this.updateCamera(dt);
    this.render(dt);
  }

  private phase(): number {
    return this.hp > 6 ? 1 : this.hp > 3 ? 2 : 3;
  }

  private updateCamera(dt: number): void {
    const cam = this.cameras.main;
    const tgt = this.camTarget ?? { x: this.px, y: this.py };
    const tx = tgt.x - GAME_W / 2;
    const ty = tgt.y - GAME_H * 0.5;
    const k = Math.min(1, dt * (this.camTarget ? 2.5 : 5));
    const nx = Phaser.Math.Clamp(cam.scrollX + (tx - cam.scrollX) * k, 0, WW - GAME_W);
    const ny = Phaser.Math.Clamp(cam.scrollY + (ty - cam.scrollY) * k, 0, WH - GAME_H);
    cam.setScroll(nx, ny);
    this.world.syncCamera(cam.scrollX, cam.scrollY);
  }

  // ---------------------------------------------------------------- sala

  private inside(x: number, y: number, pad = 0): boolean {
    if (x < 30 + pad || x > WW - 30 - pad) return false;
    return y > ceilAt(x) + pad && y < floorAt(x) - pad;
  }

  private clampRoom(x: number, y: number, pad: number): { x: number; y: number } {
    const nx = Phaser.Math.Clamp(x, 30 + pad, WW - 30 - pad);
    const ny = Phaser.Math.Clamp(y, ceilAt(nx) + pad, floorAt(nx) - pad);
    return { x: nx, y: ny };
  }

  /** Línea de visión: la tapan la roca de la sala y los núcleos duros (las ramas no). */
  private lineOfSight(ax: number, ay: number, bx: number, by: number): boolean {
    const d = Math.hypot(bx - ax, by - ay);
    const n = Math.ceil(d / 30);
    for (let k = 1; k < n; k++) {
      const x = ax + ((bx - ax) * k) / n;
      const y = ay + ((by - ay) * k) / n;
      if (!this.inside(x, y)) return false;
      for (const c of this.corals) if (c.core.alive && Math.hypot(x - c.core.x, y - c.core.y) < c.core.r) return false;
    }
    return true;
  }

  private gateOpen(): boolean {
    return this.gateY >= 0.95;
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
    if (Math.hypot(ix, iy) > 1) {
      const l = Math.hypot(ix, iy);
      ix /= l;
      iy /= l;
    }
    if (BOT.on) {
      this.bot ??= new ColmilloBot();
      const o = this.bot.think(this, dt);
      ix = o.ix;
      iy = o.iy;
      if (o.fire) this.fireHarpoon(o.fire);
    }
    if (Math.hypot(ix, iy) > 0.2) this.joy = { x: ix, y: iy };
    const im = Math.min(1, Math.hypot(ix, iy));

    if (this.yank) {
      // Tirón de la cadena: sale disparado hacia el coral
      const dx = this.yank.x - this.px;
      const dy = this.yank.y - this.py;
      const d = Math.hypot(dx, dy);
      this.yank.t -= dt;
      if (d < 40 || this.yank.t <= 0) {
        this.vx = (dx / (d || 1)) * 140;
        this.vy = (dy / (d || 1)) * 140;
        this.yank = null;
        this.chain = null;
      } else {
        this.vx = (dx / d) * 860;
        this.vy = (dy / d) * 860;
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
    const steps = Math.max(1, Math.ceil((Math.hypot(this.vx, this.vy) * dt) / 10));
    for (let s = 0; s < steps; s++) {
      this.px += (this.vx * dt) / steps;
      this.py += (this.vy * dt) / steps;
      const q = this.clampRoom(this.px, this.py, DIVER_R + 2);
      this.px = q.x;
      this.py = q.y;
      // La reja cierra la antesala hasta que se abre
      if (!this.gateOpen() && this.px > GATE_X - DIVER_R - 10) this.px = GATE_X - DIVER_R - 10;
      for (const c of this.corals) {
        const cr = c.core;
        if (!cr.alive) continue;
        const dx = this.px - cr.x;
        const dy = this.py - cr.y;
        const d = Math.hypot(dx, dy);
        const min = cr.r + DIVER_R;
        if (d < min && d > 0.01) {
          this.px = cr.x + (dx / d) * min;
          this.py = cr.y + (dy / d) * min;
        }
      }
    }
    this.kick += dt * (4 + Math.hypot(this.vx, this.vy) / 30);
  }

  private hurt(raw: number, txt: string, bite: boolean): void {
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
    this.floatText(this.px, this.py - 46, `${txt}\n-${s} s O₂`, '#ff8ad8', 20);
    if (this.oxygen <= 0) this.lose();
  }

  // ------------------------------------------------------- pedestal y reja

  private pedestal(): { x: number; y: number } {
    return { x: 270, y: floorAt(270) - 70 };
  }

  private updatePedestal(dt: number): void {
    if (this.hasWeapon) {
      if (this.gateY < 1 && this.fighting) this.gateY = Math.min(1, this.gateY + dt * 0.45);
      return;
    }
    const pd = this.pedestal();
    if (Math.hypot(this.px - pd.x, this.py - (pd.y - 30)) < 60) this.pickWeapon();
  }

  /** Coge el arpón: solo se explica lo que hace el arma, no lo que hay que hacer con ella. */
  private pickWeapon(): void {
    this.hasWeapon = true;
    this.joyPtr = null;
    audio.pickup();
    vibrate([20, 40, 20]);
    this.cameras.main.flash(250, 200, 240, 255);
    if (BOT.on) {
      this.showHud(true);
      this.startFight();
      return;
    }
    this.paused = true;
    const layer = modal(this, GAME_W - 60, 400, GRAD.night, 0x38bdf8, 160);
    const y0 = (GAME_H - 400) / 2;
    layer.add(label(this, GAME_W / 2, y0 + 56, '⚓', 46, '#ffffff', 800));
    layer.add(label(this, GAME_W / 2, y0 + 112, 'ARPÓN DE CADENA', 26, '#ffffff', 900).setLetterSpacing(1));
    layer.add(label(this, GAME_W / 2, y0 + 200,
      'Toca la pantalla (o pulsa ⚓) para lanzar\nla cadena hacia ese punto: se engancha\nal coral y tira de ti hacia él.\n\nSu punta se clava en lo que\nencuentra a su paso.', 16, '#e5e7eb', 800).setLineSpacing(3));
    layer.add(pill(this, GAME_W / 2, y0 + 344, GAME_W - 140, 56, 'Entendido', () => {
      layer.destroy();
      this.paused = false;
      this.showHud(true);
      this.startFight();
    }, { size: 19 }));
    pinToScreen(layer);
  }

  /** La reja se abre y Colmillo se presenta. */
  private startFight(): void {
    this.fighting = true;
    audio.setBoss(true);
    audio.growl();
    this.cameras.main.shake(500, 0.006);
    this.sState = 'idle';
    this.camTarget = { x: this.sx, y: this.sy };
    const top = this.add.rectangle(0, -90, GAME_W, 90, 0x000000).setOrigin(0).setDepth(150).setScrollFactor(0);
    const bot = this.add.rectangle(0, GAME_H, GAME_W, 90, 0x000000).setOrigin(0).setDepth(150).setScrollFactor(0);
    this.tweens.add({ targets: top, y: 0, duration: 300 });
    this.tweens.add({ targets: bot, y: GAME_H - 90, duration: 300 });
    const name = lt(this, GAME_W / 2, GAME_H * 0.72, 'COLMILLO', 54, '#ffb03a', 900).setDepth(151).setAlpha(0).setScale(1.6).setScrollFactor(0);
    const sub = lt(this, GAME_W / 2, GAME_H * 0.72 + 50, 'el tigre de los arrecifes', 22, '#ffe8c0', 700).setDepth(151).setAlpha(0).setScrollFactor(0);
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
      this.sState = 'search';
      this.lastSeen = { x: this.px, y: this.py };
      this.searchT = 0;
    });
  }

  // ---------------------------------------------------------------- arpón

  private gill(): { x: number; y: number } {
    const a = this.sAngle;
    return { x: this.sx + Math.cos(a) * SHARK_LEN * 0.2, y: this.sy + Math.sin(a) * SHARK_LEN * 0.2 + 4 };
  }

  private aim(): { x: number; y: number } {
    const ax = Math.hypot(this.joy.x, this.joy.y) > 0.2 ? this.joy.x : Math.cos(this.facing);
    const ay = Math.hypot(this.joy.x, this.joy.y) > 0.2 ? this.joy.y : Math.sin(this.facing);
    const l = Math.hypot(ax, ay) || 1;
    return { x: ax / l, y: ay / l };
  }

  /** Objetivo: las agallas si están a tiro; si no, el coral (rama o núcleo) hacia el que apuntas. */
  private target(pt?: { x: number; y: number }): { x: number; y: number; kind: HookKind } {
    if (pt) {
      // Apuntado manual: las agallas si tocas cerca de ellas; si no, el coral más cercano al punto tocado
      if (this.sState === 'stunned') {
        const gl = this.gill();
        if (Math.hypot(gl.x - pt.x, gl.y - pt.y) < 80 && Math.hypot(gl.x - this.px, gl.y - this.py) < 340) return { ...gl, kind: 'gill' };
      }
      let best: { x: number; y: number; kind: HookKind } | null = null;
      let bd = 90;
      for (const c of this.corals) {
        const cands: [number, number, HookKind, number][] = c.blobs.filter((b) => b.alive).map((b) => [b.x, b.y, 'blob', 0]);
        if (c.core.alive) cands.push([c.core.x, c.core.y, 'core', 20]);
        for (const [x, y, kind, bonus] of cands) {
          const d = Math.hypot(x - pt.x, y - pt.y) - bonus;
          if (d < bd && Math.hypot(x - this.px, y - this.py) < HOOK_RANGE) {
            bd = d;
            best = { x, y, kind };
          }
        }
      }
      if (best) return best;
      const dx = pt.x - this.px;
      const dy = pt.y - this.py;
      const l = Math.hypot(dx, dy) || 1;
      return { x: this.px + (dx / l) * Math.min(l, 240), y: this.py + (dy / l) * Math.min(l, 240), kind: 'miss' };
    }
    const a = this.aim();
    if (this.sState === 'stunned') {
      const gl = this.gill();
      if (Math.hypot(gl.x - this.px, gl.y - this.py) < 320) return { ...gl, kind: 'gill' };
    }
    let best: { x: number; y: number; kind: HookKind } | null = null;
    let bs = -Infinity;
    const consider = (x: number, y: number, kind: HookKind) => {
      const dx = x - this.px;
      const dy = y - this.py;
      const d = Math.hypot(dx, dy);
      if (d < 50 || d > HOOK_RANGE) return;
      const dot = (dx * a.x + dy * a.y) / d;
      if (dot < 0.55) return;
      const score = dot * 1.6 - d / HOOK_RANGE;
      if (score > bs) {
        bs = score;
        best = { x, y, kind };
      }
    };
    for (const c of this.corals) {
      if (c.core.alive) consider(c.core.x, c.core.y, 'core');
      for (const b of c.blobs) if (b.alive) consider(b.x, b.y, 'blob');
    }
    return best ?? { x: this.px + a.x * 220, y: this.py + a.y * 220, kind: 'miss' };
  }

  private fireHarpoon(pt?: { x: number; y: number }): void {
    if (!this.hasWeapon || this.over || this.paused || this.harpoonCd > 0 || this.yank || this.chain) return;
    const tg = this.target(pt);
    this.harpoonCd = 0.35;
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
      if (c.kind === 'blob' || c.kind === 'core') {
        audio.hit();
        this.yank = { x: c.x, y: c.y, t: 0.75 };
      } else if (c.kind === 'gill' && this.sState === 'stunned') {
        this.hitShark();
      } else if (c.kind === 'miss' && this.sState !== 'dying' && Math.hypot(c.x - this.sx, c.y - this.sy) < 70) {
        // La punta rebota en la piel dura de Colmillo
        this.sFlash = 0.5;
        this.floatText(this.sx, this.sy - 50, '¡Clink!', '#cbd5e1', 18, 700);
      }
    }
    if (c.kind !== 'blob' && c.kind !== 'core' && c.t > 0.3) this.chain = null;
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
    if (this.hp <= 0) {
      this.win();
      return;
    }
    if (this.phase() !== this.phaseShown) {
      this.phaseShown = this.phase();
      this.stunEnd();
      this.sState = 'stalk';
      this.sT = 1.5;
      this.newPhase();
    }
  }

  private newPhase(): void {
    audio.growl();
    audio.bossIntro();
    this.cameras.main.flash(250, 255, 120, 80);
    if (this.phaseShown === 2) this.spawnRemoras(4);
  }

  // -------------------------------------------------------------- Colmillo

  private turnTo(target: number, rate: number, dt: number): void {
    let da = target - this.sAngle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    this.sAngle += Phaser.Math.Clamp(da, -rate * dt, rate * dt);
  }

  /** Nada hacia un punto girando como un tiburón (avanza hacia donde mira). */
  private swimTo(tx: number, ty: number, maxSp: number, dt: number): number {
    const dx = tx - this.sx;
    const dy = ty - this.sy;
    const d = Math.hypot(dx, dy);
    if (d > 2) {
      const sp = Math.min(maxSp, d * 2 + 40);
      this.turnTo(Math.atan2(dy, dx), 3.5, dt);
      this.sx += Math.cos(this.sAngle) * sp * dt;
      this.sy += Math.sin(this.sAngle) * sp * dt;
    }
    return d;
  }

  private updateShark(dt: number): void {
    this.sT -= dt;
    this.sFlash = Math.max(0, this.sFlash - dt * 3);
    const ph = this.phase();
    const dist = Math.hypot(this.px - this.sx, this.py - this.sy);
    if (this.fighting && this.sState !== 'dying') {
      this.sees = dist < SIGHT && this.lineOfSight(this.sx, this.sy, this.px, this.py);
      if (this.sees) {
        this.lastSeen = { x: this.px, y: this.py };
        this.lostT = 0;
      } else this.lostT += dt;
    }
    switch (this.sState) {
      case 'idle': {
        // Patrulla lenta por la sala (se le ve tras la reja)
        this.orbit += dt * 0.4;
        this.swimTo(1150 + Math.cos(this.orbit) * 300, 650 + Math.sin(this.orbit * 1.3) * 160, 120, dt);
        this.mouth = 0.15;
        break;
      }
      case 'search': {
        // Va adonde te vio por última vez; luego da vueltas olfateando
        this.mouth = 0.2;
        this.searchT -= dt;
        const tgt = this.searchT > 0 ? this.wander : this.lastSeen;
        const d = this.swimTo(tgt.x, tgt.y, 190 + ph * 20, dt);
        if (d < 60) {
          this.searchT = 2.5;
          this.wander = this.clampRoom(this.lastSeen.x + Phaser.Math.Between(-400, 400), this.lastSeen.y + Phaser.Math.Between(-250, 250), 90);
        }
        if (this.sees) {
          this.sState = 'stalk';
          this.sT = 1.2;
          audio.growl();
          this.floatText(this.sx, this.sy - 70, '❗', '#ff4d4d', 34, 700);
        }
        break;
      }
      case 'stalk': {
        // Ronda alrededor del buceador antes de embestir
        this.orbit += dt * (0.9 + ph * 0.15);
        const p = this.clampRoom(this.px + Math.cos(this.orbit) * 300, this.py + Math.sin(this.orbit) * 210, 80);
        this.swimTo(p.x, p.y, 240 + ph * 20, dt);
        this.mouth = 0.15;
        if (this.touchesDiver(20)) this.hurt(2, '¡Colmillo!', false);
        if (this.lostT > 1.6) {
          this.sState = 'search';
          this.searchT = 0;
        } else if (this.sT <= 0 && this.sees) {
          this.sState = 'windup';
          this.sT = ph === 3 ? 0.6 : 0.85;
          this.chargesLeft = ph >= 2 ? 1 : 0;
          audio.growl();
        }
        break;
      }
      case 'windup': {
        this.turnTo(Math.atan2(this.py - this.sy, this.px - this.sx), 6, dt);
        this.dir = { x: Math.cos(this.sAngle), y: Math.sin(this.sAngle) };
        this.mouth = 0.6 + Math.sin(this.t * 30) * 0.2;
        this.sx -= this.dir.x * 30 * dt;
        this.sy -= this.dir.y * 30 * dt;
        if (this.sT <= 0) {
          this.sState = 'charge';
          this.chargeDist = 0;
          audio.boost();
        }
        break;
      }
      case 'charge': {
        const sp = [0, 680, 760, 860][ph];
        const steps = 5;
        for (let s = 0; s < steps && this.sState === 'charge'; s++) {
          const step = (sp * dt) / steps;
          this.sx += this.dir.x * step;
          this.sy += this.dir.y * step;
          this.chargeDist += step;
          const hx = this.sx + this.dir.x * SHARK_LEN * 0.42;
          const hy = this.sy + this.dir.y * SHARK_LEN * 0.42;
          // Núcleo de roca dura: queda aturdido
          const core = this.corals.map((c) => c.core).find((c) => c.alive && Math.hypot(hx - c.x, hy - c.y) < c.r + 14);
          if (core) {
            this.stun(core);
            break;
          }
          // Ramas blandas: las atraviesa y las rompe
          for (const c of this.corals) for (const b of c.blobs) {
            if (b.alive && Math.hypot(hx - b.x, hy - b.y) < b.r + 16) {
              b.alive = false;
              this.bubbles.explode(5, b.x, b.y);
            }
          }
          // Lo que crecía de una rama rota también cae
          for (const c of this.corals) for (const b of c.blobs) {
            if (b.alive && b.parent && !b.parent.alive) b.alive = false;
          }
          // Roca de la sala: rebota sin aturdirse
          if (!this.inside(hx, hy, 4)) {
            this.sState = 'bonk';
            this.sT = 0.6;
            this.cameras.main.shake(160, 0.006);
            audio.hit();
            break;
          }
        }
        this.mouth = 0.9;
        if (this.touchesDiver(26)) this.hurt(7, '¡Mordisco!', true);
        if (this.sState === 'charge' && this.chargeDist > 1100) {
          this.sState = 'stalk';
          this.sT = 1.4;
        }
        break;
      }
      case 'bonk': {
        this.sx -= this.dir.x * 60 * dt;
        this.sy -= this.dir.y * 60 * dt;
        this.mouth = 0.3;
        if (this.sT <= 0) {
          if (this.chargesLeft > 0 && this.sees) {
            this.chargesLeft--;
            this.sState = 'windup';
            this.sT = 0.55;
            audio.growl();
          } else {
            this.sState = 'stalk';
            this.sT = 2.2 - ph * 0.3;
          }
        }
        break;
      }
      case 'stunned': {
        this.sy += 8 * dt;
        this.mouth = 0.4;
        if (this.sT <= 0) {
          this.stunEnd();
          this.sState = 'stalk';
          this.sT = 1.8;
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
    if (this.sState !== 'dying') {
      const q = this.clampRoom(this.sx, this.sy, 40);
      this.sx = q.x;
      this.sy = q.y;
      if (!this.gateOpen()) this.sx = Math.max(this.sx, GATE_X + 90);
    }
    for (const c of this.corals) c.core.shake = Math.max(0, c.core.shake - dt * 3);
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

  private stun(core: Core): void {
    this.sState = 'stunned';
    this.sT = this.phase() === 3 ? 2.4 : 2.9;
    this.stunCore = core;
    core.hits++;
    core.shake = 1;
    this.hitStop = 0.12;
    this.cameras.main.shake(320, 0.016);
    vibrate([50, 30, 80]);
    audio.bite();
    this.bubbles.explode(24, core.x, core.y);
  }

  private stunEnd(): void {
    const c = this.stunCore;
    this.stunCore = null;
    // En la fase 3 los núcleos se agrietan y acaban rompiéndose (siempre quedan al menos dos)
    if (c && this.phase() === 3 && c.hits >= 2 && this.corals.filter((x) => x.core.alive).length > 2) {
      c.alive = false;
      this.bubbles.explode(30, c.x, c.y);
      this.cameras.main.shake(200, 0.01);
      audio.hit();
    }
  }

  // --------------------------------------------------------------- rémoras

  private spawnRemoras(n: number): void {
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const p = this.clampRoom(this.sx + Math.cos(a) * 80, this.sy + Math.sin(a) * 60, 40);
      this.remoras.push({ x: p.x, y: p.y, vx: 0, vy: 0, life: 18, alive: true });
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
      r.vx += ((dx / d) * 140 - r.vx) * dt * 2;
      r.vy += ((dy / d) * 140 - r.vy) * dt * 2;
      r.x += r.vx * dt;
      r.y += r.vy * dt;
      // Si te encuentran, delatan dónde estás
      if (d < 220) this.lastSeen = { x: this.px, y: this.py };
      if (d < 20) {
        this.hurt(1.5, '¡Rémora!', false);
        r.vx = -r.vx * 2;
        r.vy = -r.vy * 2;
      }
      if ((this.chain && Math.hypot(r.x - (this.px + this.chain.x) / 2, r.y - (this.py + this.chain.y) / 2) < 40) || (this.yank && d < 34)) {
        r.alive = false;
        this.bubbles.explode(6, r.x, r.y);
      }
    }
  }

  // ---------------------------------------------------------------- oxígeno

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
    const vis = (x: number, y: number, m: number) => x > cam.scrollX - m && x < cam.scrollX + GAME_W + m && y > cam.scrollY - m && y < cam.scrollY + GAME_H + m;

    // Respiraderos del suelo
    for (const vx of this.vents) {
      const vy = floorAt(vx) - 10;
      if (!vis(vx, vy, 60)) continue;
      g.fillStyle(0x5e3f62);
      g.fillEllipse(vx, vy, 40, 14);
      g.fillStyle(0x1a1020);
      g.fillEllipse(vx, vy - 2, 22, 7);
      g.lineStyle(1.5, 0xdffcff, 0.6);
      for (let k = 0; k < 3; k++) {
        const f = (t * 0.6 + k / 3) % 1;
        g.strokeCircle(vx + Math.sin(t * 3 + k) * 4, vy - 10 - f * 60, 2 + f * 3);
      }
    }

    // Corales
    for (const c of this.corals) {
      if (!vis(c.x, (c.base.y + c.tip.y) / 2, 500)) continue;
      // Ramas: segmentos gruesos que se estrechan, con brillo y pólipos
      const dark = (col: number) => Phaser.Display.Color.IntegerToColor(col).darken(28).color;
      for (const b of c.blobs) {
        if (!b.alive) continue;
        const sway = Math.sin(t * 1.4 + b.y * 0.015) * (b.r < 12 ? 3 : 1.5);
        g.lineStyle(b.r * 1.7, dark(b.color), 1);
        g.lineBetween(b.from.x, b.from.y, b.x + sway, b.y);
      }
      for (const b of c.blobs) {
        if (!b.alive) continue;
        const sway = Math.sin(t * 1.4 + b.y * 0.015) * (b.r < 12 ? 3 : 1.5);
        g.lineStyle(b.r * 1.1, b.color, 1);
        g.lineBetween(b.from.x, b.from.y, b.x + sway, b.y);
        g.fillStyle(b.color);
        g.fillCircle(b.x + sway, b.y, b.r * 0.62);
        g.fillStyle(0xffffff, 0.22);
        g.fillCircle(b.x + sway - b.r * 0.2, b.y - b.r * 0.2, b.r * 0.25);
        // Pólipos
        g.fillStyle(0xfff3f8, 0.85);
        g.fillCircle(b.x + sway + b.r * 0.45, b.y - b.r * 0.1, 1.8);
        g.fillCircle(b.x + sway - b.r * 0.4, b.y + b.r * 0.3, 1.5);
      }
      // Muñones de lo que ha roto Colmillo
      g.fillStyle(0xf1e4ea, 0.75);
      for (const b of c.blobs) if (!b.alive && (!b.parent || b.parent.alive)) g.fillCircle(b.from.x + (b.x - b.from.x) * 0.3, b.from.y + (b.y - b.from.y) * 0.3, Math.max(3, b.r * 0.45));
      // Núcleo de roca dura
      const cr = c.core;
      if (cr.alive) {
        const sh = cr.shake * Math.sin(t * 60) * 4;
        g.fillStyle(0x000000, 0.25);
        g.fillCircle(cr.x + 4 + sh, cr.y + 5, cr.r + 2);
        g.fillStyle(0x2f6b4a, 0.9);
        g.fillCircle(cr.x + sh, cr.y + 3, cr.r + 7);
        g.fillStyle(0x3b3f4a);
        g.fillCircle(cr.x + sh, cr.y, cr.r + 3);
        g.fillStyle(0x5b6270);
        g.fillCircle(cr.x - 4 + sh, cr.y - 4, cr.r - 4);
        g.fillStyle(0x8a93a3, 0.7);
        g.fillCircle(cr.x - 12 + sh, cr.y - 12, cr.r * 0.3);
        g.lineStyle(2, 0xbfe8ff, 0.35 + 0.15 * Math.sin(t * 2 + cr.x));
        g.beginPath();
        g.moveTo(cr.x - 18 + sh, cr.y + 6);
        g.lineTo(cr.x - 4 + sh, cr.y - 2);
        g.lineTo(cr.x + 14 + sh, cr.y + 10);
        g.strokePath();
        if (cr.hits > 0) {
          g.lineStyle(2.5, 0x111318, 0.9);
          g.beginPath();
          g.moveTo(cr.x - 2 + sh, cr.y - cr.r + 4);
          g.lineTo(cr.x + 8 + sh, cr.y - 6);
          g.lineTo(cr.x - 6 + sh, cr.y + 8);
          g.lineTo(cr.x + 4 + sh, cr.y + cr.r - 4);
          g.strokePath();
        }
      } else {
        g.fillStyle(0x3b3f4a, 0.8);
        for (let k = 0; k < 4; k++) g.fillCircle(cr.x - 15 + k * 10, floorAt(cr.x) - 22 + (k % 2) * 4, 6);
      }
    }

    // Pedestal del arma
    const pg = this.pedestalG;
    pg.clear();
    const pd = this.pedestal();
    const fy = floorAt(pd.x);
    pg.fillStyle(0x5e3f62);
    pg.fillRect(pd.x - 26, pd.y, 52, fy - pd.y);
    pg.fillStyle(0x9a6f96);
    pg.fillRoundedRect(pd.x - 42, pd.y - 10, 84, 18, 6);
    pg.fillRoundedRect(pd.x - 40, fy - 20, 80, 20, 6);
    pg.lineStyle(2, 0xffe0f0, 0.35);
    pg.lineBetween(pd.x - 14, pd.y + 16, pd.x - 14, fy - 24);
    pg.lineBetween(pd.x + 14, pd.y + 16, pd.x + 14, fy - 24);
    if (!this.hasWeapon) {
      const bob = Math.sin(t * 2) * 5;
      pg.fillStyle(0x9ff0ff, 0.16 + 0.08 * Math.sin(t * 3));
      pg.fillCircle(pd.x, pd.y - 36 + bob, 46);
      drawWeapon(pg, { x: pd.x - 22, y: pd.y - 36 + bob }, 0, 'speargun', 1, 0, 1);
      pg.lineStyle(2, 0xd0d8e0, 0.9);
      for (let k = 0; k < 6; k++) pg.strokeCircle(pd.x - 26 + Math.sin(k) * 3, pd.y - 30 + bob + k * 5, 2.5);
    }

    // Reja de la antesala
    const gTop = ceilAt(GATE_X);
    const gBot = floorAt(GATE_X);
    const hgt = Math.max(0, (gBot - gTop) * (1 - this.gateY));
    g.fillStyle(0x2a2e34);
    for (let k = 0; k < 4; k++) g.fillRect(GATE_X - 12 + k * 8, gTop, 5, hgt);
    if (hgt > 4) {
      g.fillRect(GATE_X - 14, gTop + hgt - 8, 34, 8);
      for (let k = 0; k < 4; k++) g.fillTriangle(GATE_X - 12 + k * 8, gTop + hgt, GATE_X - 7 + k * 8, gTop + hgt, GATE_X - 9.5 + k * 8, gTop + hgt + 10);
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

    const fx = this.fx;
    fx.clear();
    // Aviso de embestida
    if (this.sState === 'windup') {
      const al = 0.25 + 0.25 * Math.sin(t * 30);
      fx.lineStyle(20, 0xff3030, al);
      fx.lineBetween(this.sx, this.sy, this.sx + this.dir.x * 1100, this.sy + this.dir.y * 1100);
      fx.lineStyle(3, 0xffffff, al + 0.2);
      fx.lineBetween(this.sx, this.sy, this.sx + this.dir.x * 1100, this.sy + this.dir.y * 1100);
    }
    // Aturdido: agallas brillantes y estrellas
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
        const hx = this.sx + Math.cos(this.sAngle) * SHARK_LEN * 0.32 + Math.cos(a) * 26;
        const hy = this.sy - 48 + Math.sin(a) * 9;
        const pts: Phaser.Math.Vector2[] = [];
        for (let j = 0; j < 10; j++) {
          const rr = j % 2 ? 3 : 7;
          const aa = (j / 10) * Math.PI * 2 - Math.PI / 2;
          pts.push(new Phaser.Math.Vector2(hx + Math.cos(aa) * rr, hy + Math.sin(aa) * rr));
        }
        fx.fillStyle(0xffe066);
        fx.fillPoints(pts, true);
      }
    }
    // Cadena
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
      const a = Math.atan2(ey - this.py, ex - this.px);
      fx.fillStyle(0xdfe7ee);
      fx.fillTriangle(ex + Math.cos(a) * 10, ey + Math.sin(a) * 10, ex + Math.cos(a + 2.5) * 7, ey + Math.sin(a + 2.5) * 7, ex + Math.cos(a - 2.5) * 7, ey + Math.sin(a - 2.5) * 7);
    } else if (this.hasWeapon && !this.over && !this.paused) {
      // Dónde se engancharía la cadena
      const tg = this.target();
      if (tg.kind !== 'miss') {
        fx.lineStyle(2, 0xffffff, 0.3 + 0.15 * Math.sin(t * 6));
        fx.strokeCircle(tg.x, tg.y, tg.kind === 'core' ? 38 : 22);
      }
    }

    // Modelos 3D
    const blink = this.hurtT > 0 && Math.floor(t * 12) % 2 === 0;
    this.diver.root.visible = !blink || this.over;
    this.diver.update({
      x: this.px, y: this.py, angle: this.facing, kick: this.kick, kickAmp: this.yank ? 0.1 : 0.5, weapon: this.hasWeapon ? 'speargun' : 'knife', ammo: this.chain ? 0 : 1,
      aim: this.facing, slash: 0, flash: this.flash, boost: this.yank ? 1 : 0, dt,
    });
    const stunTilt = this.sState === 'stunned' ? 0.25 * Math.sin(t * 3) : 0;
    this.shark.update({
      x: this.sx, y: this.sy, angle: this.sAngle + stunTilt, phase: t * (this.sState === 'charge' ? 14 : 6), mouth: this.mouth,
      flash: Math.max(this.sFlash, this.sState === 'windup' ? 0.35 : 0), freeze: 0, extend: 0, dead: this.sState === 'dying',
    }, dt);

    // Joystick
    if (this.joyPtr && this.joyPtr.isDown) {
      fx.lineStyle(3, 0xffffff, 0.3);
      fx.strokeCircle(cam.scrollX + this.joyO.x, cam.scrollY + this.joyO.y, 56);
      fx.fillStyle(0xffffff, 0.3);
      fx.fillCircle(cam.scrollX + this.joyO.x + this.joy.x * 56, cam.scrollY + this.joyO.y + this.joy.y * 56, 24);
    }
    this.drawHud();
  }

  private drawHud(): void {
    const h = this.hud;
    h.clear();
    const cam = this.cameras.main;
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
    h.fillStyle(0x021a33, 0.5);
    h.fillCircle(PAUSE.x, PAUSE.y, 24);
    if (!this.fighting) {
      this.eyeText.setText('');
      return;
    }
    // Vida en tres tramos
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
    this.eyeText.setText(this.sState === 'dying' ? '' : this.sees ? '👁' : '🫥').setAlpha(this.sees ? 1 : 0.7);
    // Colmillo fuera de la pantalla: flecha en el borde
    const sx = this.sx - cam.scrollX;
    const sy = this.sy - cam.scrollY;
    if (this.sState !== 'dying' && (sx < -20 || sx > GAME_W + 20 || sy < 110 || sy > GAME_H + 20)) {
      const cx = Phaser.Math.Clamp(sx, 30, GAME_W - 30);
      const cy = Phaser.Math.Clamp(sy, 140, GAME_H - 30);
      const a = Math.atan2(sy - GAME_H / 2, sx - GAME_W / 2);
      const danger = this.sState === 'windup' || this.sState === 'charge';
      h.fillStyle(danger ? 0xff3030 : 0xffb03a, danger ? 0.6 + 0.4 * Math.sin(this.t * 20) : 0.85);
      h.fillTriangle(cx + Math.cos(a) * 18, cy + Math.sin(a) * 18, cx + Math.cos(a + 2.4) * 13, cy + Math.sin(a + 2.4) * 13, cx + Math.cos(a - 2.4) * 13, cy + Math.sin(a - 2.4) * 13);
      h.fillCircle(cx - Math.cos(a) * 6, cy - Math.sin(a) * 6, 7);
    }
    // Botón del arpón
    if (this.hasWeapon) {
      const ready = this.harpoonCd <= 0 && !this.yank && !this.chain;
      const gl = this.gill();
      const stunReady = this.sState === 'stunned' && Math.hypot(gl.x - this.px, gl.y - this.py) < 320;
      h.fillStyle(stunReady ? 0xffb03a : 0x0ea5e9, ready ? 1 : 0.5);
      h.fillCircle(BTN.x, BTN.y, BTN.r);
      h.lineStyle(4, 0xffffff, stunReady ? 0.6 + 0.4 * Math.sin(this.t * 12) : 0.8);
      h.strokeCircle(BTN.x, BTN.y, BTN.r + (stunReady ? 4 : 0));
      this.btnIcon.setScale(stunReady ? 1.1 + 0.08 * Math.sin(this.t * 12) : 1);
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
    this.sState = 'dying';
    this.chain = null;
    this.yank = null;
    audio.setBoss(false);
    audio.goal();
    vibrate([80, 40, 160]);
    this.hitStop = 0.3;
    this.cameras.main.flash(500, 255, 240, 160);
    this.cameras.main.shake(600, 0.014);
    const title = lt(this, GAME_W / 2, GAME_H * 0.42, '👑 ¡COLMILLO\nDERROTADO!', 40, '#ffe066', 900).setDepth(120).setScale(0.3).setScrollFactor(0);
    this.tweens.add({ targets: title, scale: 1, duration: 500, ease: 'Back.Out' });
    const p = this.add.particles(this.sx, this.sy, 'coin', { speed: { min: 150, max: 380 }, angle: { min: 200, max: 340 }, gravityY: 500, scale: { start: 1, end: 0.4 }, lifespan: 1400, emitting: false }).setDepth(110);
    p.explode(50);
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
    const bossInfo = frac < 1 ? { name: 'Colmillo', frac, coins: Math.round(ENEMIES.tiger.coins * LEVELS[this.carry.level].coinMult * (1 - frac) * 0.4) } : undefined;
    this.scene.start('Result', { ...this.carry, goalCoins: 0, reachedGoal: false, reason: 'oxygen', bossInfo } as DiveResult);
  }

  private openPause(): void {
    if (this.paused || this.over) return;
    this.paused = true;
    this.tweens.pauseAll();
    this.time.paused = true;
    this.joyPtr = null;
    const layer = modal(this, GAME_W - 80, 380, GRAD.night, 0x60a5fa, 190);
    const y0 = (GAME_H - 380) / 2;
    layer.add(label(this, GAME_W / 2, y0 + 60, 'PAUSA', 32, '#ffffff', 900).setLetterSpacing(2));
    layer.add(label(this, GAME_W / 2, y0 + 94, '👑 Guarida de Colmillo', 14, '#cbd5e1', 800));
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

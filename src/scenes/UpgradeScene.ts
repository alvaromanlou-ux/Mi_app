import Phaser from 'phaser';
import * as THREE from 'three';
import { audio } from '../audio';
import { ENDLESS_DARK_M, GAME_W, LEVELS, UPGRADES, UpgradeDef, upgradeCost, upgradeTier } from '../config';
import { makeDroneModel } from '../creatures3d';
import { drawBoat } from '../draw';
import { L, glass, header, label, panel, pill, segmented } from '../kit';
import { menuOcean } from '../menuBg';
import { cosmeticColor } from '../meta';
import { Diver3D } from '../models3d';
import { currentEquip, getMeta, getMode, getSave, lightUnlocked, persist } from '../save';
import { setupCamera } from '../ui';
import { World3D } from '../three3d';

const STAGE_Y = 128;
const STAGE_H = 262;
const SURFACE = STAGE_Y + STAGE_H - 50;
const VIEW_TOP = STAGE_Y + STAGE_H + 14;
const VIEW_BOT = 856;
const CARD_H = 92;
const CARD_STEP = 102;
const BOAT_X = 150;
const DIVER = { x: 420, y: STAGE_Y + 118 };

/** Color de la tarjeta de cada mejora. */
const UP_COLOR: Record<string, number> = { suit: 0x2563eb, oxygen: 0x06b6d4, launcher: 0xf97316, net: 0x10b981, light: 0xf59e0b, armor: 0x64748b, skills: 0x9333ea, drone: 0xdb2777 };

/** Taller: el buceador 3D gira mostrando su equipo; cada 10 niveles cambia de verdad. */
export class UpgradeScene extends Phaser.Scene {
  private coinsText?: Phaser.GameObjects.Text;
  private refreshers: (() => void)[] = [];
  private content!: Phaser.GameObjects.Container;
  private scrollY = 0;
  private maxScroll = 0;
  private taps: { y0: number; y1: number; x0: number; fn: () => void }[] = [];
  private boatG!: Phaser.GameObjects.Graphics;
  private netG!: Phaser.GameObjects.Graphics;
  private world!: World3D;
  private pivot!: THREE.Group;
  private diver: Diver3D | null = null;
  private drone: ReturnType<typeof makeDroneModel> | null = null;
  private t = 0;
  private animFish: (dt: number) => void = () => undefined;
  private spin = 0;
  private busy = false;

  constructor() {
    super('Upgrades');
  }

  create(): void {
    this.refreshers = [];
    this.taps = [];
    this.busy = false;
    this.scrollY = 0;
    this.spin = 0;
    this.diver = null;
    this.drone = null;
    setupCamera(this);
    this.animFish = menuOcean(this, Math.floor(getSave().level / 12), false);
    audio.setMusic('menu');
    const save = getSave();

    // Escena: cielo, mar, barco y el buceador en 3D
    panel(this, 16, STAGE_Y, GAME_W - 32, STAGE_H, [0x8fd8ff, 0xe0f4ff], { radius: 28, shadow: true });
    const sea = this.add.graphics();
    sea.fillStyle(0x1fa2d6);
    sea.fillRoundedRect(16, SURFACE, GAME_W - 32, STAGE_Y + STAGE_H - SURFACE, { tl: 0, tr: 0, bl: 28, br: 28 });
    sea.fillStyle(0xffffff, 0.45);
    for (let x = 30; x < GAME_W - 30; x += 34) sea.fillEllipse(x, SURFACE + 1, 26, 5);
    sea.fillStyle(0xffffff, 0.9);
    for (const [x, y, r] of [[60, STAGE_Y + 40, 14], [80, STAGE_Y + 34, 18], [100, STAGE_Y + 42, 12], [300, STAGE_Y + 30, 12], [318, STAGE_Y + 24, 15]]) sea.fillCircle(x, y, r);
    this.boatG = this.add.graphics();
    this.netG = this.add.graphics().setDepth(4);
    // Pedestal de luz bajo el buceador
    const ped = this.add.graphics();
    ped.fillStyle(0xffffff, 0.25);
    ped.fillEllipse(DIVER.x, STAGE_Y + STAGE_H - 22, 130, 22);

    this.world = new World3D(this, 5);
    this.world.scene.fog = null;
    this.world.syncCamera(0, 0);
    this.pivot = new THREE.Group();
    this.pivot.position.set(DIVER.x, -DIVER.y, 0);
    this.world.scene.add(this.pivot);
    this.buildDiver();
    this.drawStage();

    const h = header(this, 'Taller', { back: () => this.scene.start('Shop'), coins: save.coins });
    this.coinsText = h.coins;
    segmented(this, GAME_W / 2, 100, GAME_W - 40, ['🔧  Equipo', '🔱  Armería'], 0, () => this.scene.start('Armory'), 40);

    // Tarjetas desplazables
    this.content = this.add.container(0, VIEW_TOP);
    const maskG = this.make.graphics({}, false);
    maskG.fillStyle(0xffffff);
    maskG.fillRect(0, VIEW_TOP - 8, GAME_W, VIEW_BOT - VIEW_TOP + 8);
    this.content.setMask(maskG.createGeometryMask());
    UPGRADES.forEach((def, i) => this.buildCard(def, i));
    this.maxScroll = Math.max(0, UPGRADES.length * CARD_STEP - (VIEW_BOT - VIEW_TOP) + 10);
    this.setupScroll();

    pill(this, GAME_W / 2, 904, GAME_W - 40, 62, '¡A BUCEAR!  →', () => this.scene.start('Dive', { level: getMode() === 'endless' ? 0 : save.level }), { size: 21 });
    this.refresh();
  }

  update(_t: number, dms: number): void {
    const dt = dms / 1000;
    this.animFish(dt);
    this.t += dt;
    // Gira despacio, como en un expositor
    this.pivot.rotation.y = this.t * 0.7 + this.spin;
    this.pivot.position.y = -DIVER.y + Math.sin(this.t * 1.6) * 4;
    this.diver?.update({ x: 0, y: 0, angle: -Math.PI / 2, kick: this.t * 5, kickAmp: 0.35, weapon: getSave().weapons.equipped, ammo: 3, aim: 0, slash: 0, flash: 0, boost: 0, dt, upright: true });
    if (this.drone) {
      this.drone.obj.position.set(DIVER.x - 92 + Math.sin(this.t * 1.3) * 8, -(STAGE_Y + 62) + Math.sin(this.t * 2.1) * 5, 40);
      this.drone.prop.rotation.x += dt * 30;
      if (this.drone.top) this.drone.top.rotation.y += dt * 25;
      if (this.drone.ring) this.drone.ring.rotation.set(1.2 + Math.sin(this.t) * 0.5, this.t * 2, 0);
    }
    this.drawNet();
  }

  // ---------------------------------------------------------------- escena

  private buildDiver(): void {
    if (this.diver) {
      this.pivot.remove(this.diver.root);
      this.disposeObj(this.diver.root);
    }
    const save = getSave();
    const meta = getMeta();
    const sc = cosmeticColor(meta, 'suit');
    const suit = sc >= 0 ? sc : [0xd9573e, 0xd97a2e, 0x2fa866, 0x2f7fbf, 0x8455a8, 0x30353d][Math.min(5, Math.floor(save.upgrades.suit / 5))];
    this.diver = new Diver3D(suit, cosmeticColor(meta, 'helmet'), cosmeticColor(meta, 'fins'), currentEquip());
    this.diver.root.scale.setScalar(1.65);
    this.pivot.add(this.diver.root);
    // Dron
    if (this.drone) {
      this.world.scene.remove(this.drone.obj);
      this.disposeObj(this.drone.obj);
      this.drone = null;
    }
    const dl = save.upgrades.drone ?? 0;
    if (dl > 0) {
      this.drone = makeDroneModel(Math.min(2, Math.floor(dl / 10)));
      this.world.scene.add(this.drone.obj);
    }
  }

  private disposeObj(o: THREE.Object3D): void {
    o.traverse((x) => {
      const m = x as THREE.Mesh;
      m.geometry?.dispose();
    });
  }

  private drawStage(): void {
    const up = getSave().upgrades;
    this.boatG.clear();
    this.boatG.setScale(0.78);
    // Coordenadas escaladas: el barco se dibuja a 0.78
    drawBoat(this.boatG, BOAT_X / 0.78, up.launcher, 70 + Math.min(9, up.launcher) * 7, (SURFACE + 10) / 0.78);
  }

  /** La red también cambia de aspecto con su etapa. */
  private drawNet(): void {
    const g = this.netG;
    g.clear();
    const tier = Math.min(4, Math.floor((getSave().upgrades.net ?? 0) / 10));
    const x = DIVER.x + 6;
    const y = DIVER.y + Math.sin(this.t * 1.6) * 4;
    const r = 70 + tier * 6;
    const t = this.t;
    const a0 = 0.5;
    if (tier === 0) {
      g.lineStyle(2, 0xffffff, a0);
      g.strokeEllipse(x, y, r * 2, r * 0.6);
    } else if (tier === 1) {
      g.lineStyle(2.5, 0xffffff, a0);
      g.strokeEllipse(x, y, r * 2, r * 0.6);
      for (let k = 0; k < 8; k++) {
        const a = t * 0.8 + (k / 8) * Math.PI * 2;
        g.fillStyle(0xff7a2f);
        g.fillCircle(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.3, 4);
      }
    } else if (tier === 2) {
      g.lineStyle(1.5, 0xffffff, 0.35);
      for (let k = -4; k <= 4; k++) g.lineBetween(x + k * r * 0.22, y - r * 0.28, x + k * r * 0.22, y + r * 0.28);
      g.lineStyle(3, 0xffffff, 0.7);
      g.strokeEllipse(x, y, r * 2, r * 0.6);
    } else if (tier === 3) {
      g.lineStyle(3, 0x22d3ee, 0.6 + Math.sin(t * 8) * 0.25);
      g.strokeEllipse(x, y, r * 2, r * 0.6);
      for (let k = 0; k < 5; k++) {
        const a = t * 3 + k * 1.3;
        g.fillStyle(0xcffafe, 0.9);
        g.fillCircle(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.3, 2.5);
      }
    } else {
      g.lineStyle(4, 0xffd23f, 0.85);
      g.strokeEllipse(x, y, r * 2, r * 0.6);
      g.lineStyle(2, 0xffd23f, 0.5);
      g.strokeEllipse(x, y, r * 1.7, r * 0.48);
    }
  }

  // ---------------------------------------------------------------- tarjetas

  private buildCard(def: UpgradeDef, i: number): void {
    const save = getSave();
    const y = i * CARD_STEP;
    const color = UP_COLOR[def.id] ?? 0x2563eb;
    const card = glass(this, 20, y, GAME_W - 40, CARD_H, 22, 0.5);
    const ic = this.add.graphics();
    ic.fillStyle(color, 0.35);
    ic.fillCircle(56, y + 40, 25);
    const icon = label(this, 56, y + 41, def.icon, 25, '#ffffff', 800);
    const name = label(this, 94, y + 22, '', 17, '#ffffff', 900).setOrigin(0, 0.5);
    const tier = label(this, 94, y + 43, '', 13, L.gold, 900).setOrigin(0, 0.5);
    const effect = label(this, 94, y + 62, '', 12, L.soft, 700).setOrigin(0, 0.5);
    const bar = this.add.graphics();
    const btn = this.add.graphics();
    const btnT = label(this, GAME_W - 92, y + 38, '', 16, '#ffffff', 900);
    this.content.add([card, ic, icon, name, tier, effect, bar, btn, btnT]);
    this.taps.push({ y0: y, y1: y + CARD_H, x0: GAME_W - 170, fn: () => this.buy(def, i) });

    this.refreshers.push(() => {
      const lvl = save.upgrades[def.id] ?? 0;
      const maxed = lvl >= def.maxLevel;
      const locked = def.id === 'light' && !lightUnlocked();
      bar.clear();
      btn.clear();
      if (locked) {
        name.setText(`${def.name}  🔒`);
        tier.setText(getMode() === 'endless' ? `Se desbloquea a ${ENDLESS_DARK_M} m` : 'Se desbloquea en el Mar de Cristal');
        effect.setText('donde empieza la oscuridad');
        btn.fillStyle(0xffffff, 0.18);
        btn.fillRoundedRect(GAME_W - 150, y + 18, 116, 42, 21);
        btnT.setText('🔒');
        return;
      }
      name.setText(`${def.name}  ·  Nv ${lvl}`);
      tier.setText(upgradeTier(def.id, lvl));
      const nextTier = Math.min(def.maxLevel, (Math.floor(lvl / 10) + 1) * 10);
      const change = nextTier > lvl && upgradeTier(def.id, nextTier) !== upgradeTier(def.id, lvl);
      effect.setText(maxed ? `${def.describe(lvl)} · ¡al máximo!` : change ? `${def.describe(lvl)} · Nv ${nextTier}: ${upgradeTier(def.id, nextTier)}` : `${def.describe(lvl)} → ${def.describe(lvl + 1)}`);
      // Barra de 10 casillas hasta la siguiente etapa
      const segs = 10;
      const filled = maxed ? segs : lvl % 10;
      const sw = (GAME_W - 270) / segs;
      for (let k = 0; k < segs; k++) {
        bar.fillStyle(k < filled ? color : 0xffffff, k < filled ? 1 : 0.18);
        bar.fillRoundedRect(94 + k * sw, y + CARD_H - 15, sw - 3, 6, 3);
      }
      const cost = upgradeCost(def, lvl);
      const can = !maxed && save.coins >= cost;
      btn.fillStyle(0x000000, 0.1);
      btn.fillRoundedRect(GAME_W - 150, y + 21, 116, 42, 21);
      btn.fillStyle(maxed ? 0x9ca3af : can ? 0x22c55e : 0x3a5a6a);
      btn.fillRoundedRect(GAME_W - 150, y + 17, 116, 42, 21);
      btnT.setText(maxed ? 'MAX' : `🪙 ${cost}`).setColor(can || maxed ? '#ffffff' : '#a9c2cf');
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
    this.burst(GAME_W - 92, VIEW_TOP + i * CARD_STEP + 38 - this.scrollY);
    const after = upgradeTier(def.id, lvl + 1);
    if (after !== before) this.transform(def, before, after);
    else this.drawStage();
    this.refresh();
  }

  /** Cambio de etapa: gira rápido, crece, destella y aparece con el equipo nuevo. */
  private transform(def: UpgradeDef, before: string, after: string): void {
    this.busy = true;
    audio.perfect();
    if (def.id === 'launcher') {
      // El lanzador gira y se convierte en el siguiente
      const px = BOAT_X + 60;
      const py = SURFACE - 60;
      const holder = this.add.container(px, py);
      this.boatG.setPosition(-px, -py);
      holder.add(this.boatG);
      this.tweens.add({
        targets: holder, scale: 1.3, angle: 360, duration: 700, ease: 'Cubic.In', onComplete: () => {
          holder.remove(this.boatG);
          holder.destroy();
          this.add.existing(this.boatG);
          this.boatG.setPosition(0, 0);
          this.finishTransform(def, before, after, px, py);
        },
      });
      return;
    }
    // El buceador (o el dron) gira muy rápido y crece
    const s0 = this.pivot.scale.x;
    this.tweens.addCounter({
      from: 0, to: 1, duration: 750, ease: 'Cubic.In',
      onUpdate: (tw) => {
        const v = tw.getValue() ?? 0;
        this.spin = v * Math.PI * 6;
        this.pivot.scale.setScalar(s0 * (1 + v * 0.35));
      },
      onComplete: () => {
        this.spin = 0;
        this.buildDiver();
        this.pivot.scale.setScalar(s0 * 1.3);
        this.tweens.addCounter({ from: 1.3, to: 1, duration: 450, ease: 'Back.Out', onUpdate: (tw) => this.pivot.scale.setScalar(s0 * (tw.getValue() ?? 1)) });
        this.finishTransform(def, before, after, DIVER.x, DIVER.y);
      },
    });
  }

  private finishTransform(def: UpgradeDef, before: string, after: string, px: number, py: number): void {
    this.cameras.main.flash(240, 255, 255, 255);
    audio.gold();
    this.drawStage();
    const p = this.add.particles(px, py, 'coin', { speed: { min: 120, max: 300 }, scale: { start: 0.9, end: 0 }, lifespan: 800, emitting: false }).setDepth(20);
    p.explode(26);
    this.time.delayedCall(900, () => p.destroy());
    this.banner(`${def.icon} ${before} → ${after}`);
    this.busy = false;
  }

  private banner(msg: string): void {
    const c = this.add.container(GAME_W / 2, STAGE_Y + 60).setDepth(40).setScale(0.3).setAlpha(0);
    const t1 = label(this, 0, -13, '¡NUEVA ETAPA!', 14, '#fbbf24', 900).setLetterSpacing(2);
    const t2 = label(this, 0, 12, msg, 18, '#ffffff', 900);
    const w = Math.max(300, t2.width + 50);
    const g = this.add.graphics();
    g.fillStyle(0x111827, 0.95);
    g.fillRoundedRect(-w / 2, -34, w, 68, 34);
    c.add([g, t1, t2]);
    this.tweens.add({ targets: c, scale: 1, alpha: 1, duration: 350, ease: 'Back.Out', hold: 1900, yoyo: true, onComplete: () => c.destroy() });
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
    this.coinsText?.setText(`${getSave().coins}`);
    this.refreshers.forEach((r) => r());
  }

  private burst(x: number, y: number): void {
    const p = this.add.particles(x, y, 'coin', { speed: { min: 80, max: 220 }, scale: { start: 0.8, end: 0 }, lifespan: 600, emitting: false }).setDepth(20);
    p.explode(12);
    this.time.delayedCall(700, () => p.destroy());
  }
}

void LEVELS;

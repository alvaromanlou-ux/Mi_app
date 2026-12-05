import Phaser from 'phaser';
import { audio } from '../audio';
import { Cave, Pt } from '../cave';
import {
  ARENA_BOSS, BOSS_TITLES, GUARDIANS, RES as RES_Z,
  ABILITIES, AbilityDef, AbilityId, droneNet, droneZapCd, droneZapDmg,
  ENEMIES,
  EnemyDef,
  FishDef,
  ENDLESS_BOSSES,
  ENDLESS_LEVEL,
  LEVELS_PER_OCEAN,
  OCEANS,
  bandAt,
  GAME_H,
  GAME_W,
  GOLD_FISH,
  LEVELS,
  LevelDef,
  PX_PER_M,
  QUALITY,
  RES,
  UPGRADES,
  UpgradeId,
  WEAPONS,
  weaponStats,
  WeaponKind,
  boostTau,
  launcherKind,
  launcherName,
} from '../config';
import { drawAirBubble, drawBoat, drawChest, drawCrate, drawEnemy, mix } from '../draw';
import { Rng, clamp } from '../rng';
import { abilityUnlocked, currentEquip, getMeta, getMode, getSave, getSettings, persist, vibrate } from '../save';
import { openSettings } from '../settingsUi';
import { C, GRAD, PillOpts, label, modal, pill, pinToScreen } from '../kit';
import { COLLECTIONS, cosmeticColor, endlessRelic, levelRelic, relicInfo } from '../meta';
import { setupCamera, text } from '../ui';
import * as THREE from 'three';
import { World3D } from '../three3d';
import { Creature3D, Diver3D, fishGeometry } from '../models3d';
import { makeRockDecoy } from '../bosses3d';
import { BOT, DiveBot } from '../bot/bot';
import { abilPos, controls, inJoyZone } from '../controls';
import { JellyModel, Model3D, makeBoulderModel, makeDroneModel, makeEnemyModel, makeFishSquid, makeMineModel, setModelAlpha } from '../creatures3d';

type Phase = 'aim' | 'air' | 'water' | 'over';

interface Fish {
  def: FishDef;
  x: number;
  y: number;
  angle: number;
  target: number;
  phase: number;
  speed: number;
  homeY: number;
  leader: Fish | null;
  ox: number;
  oy: number;
  turnT: number;
  caught: boolean;
}

interface Jelly {
  x: number;
  y: number;
  baseY: number;
  t: number;
  size: number;
  color: number;
}

type EState = 'patrol' | 'chase' | 'windup' | 'lunge' | 'recover' | 'hide' | 'dead' | 'stuck' | 'lash';

/** Tentáculo de la medusa melena de león (se puede cortar). */
interface Tentacle {
  nodes: { x: number; y: number; ox: number; oy: number }[]; // cadena física (siempre N nodos)
  active: number; // nodos que siguen unidos a la medusa
  seg: number;
  regrowT: number;
  pts: Pt[]; // nodos activos (para colisiones)
}

const TENT_N = 18;

interface Enemy {
  def: EnemyDef;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  phase: number;
  hp: number;
  maxHp: number;
  dmgMult: number;
  state: EState;
  t: number;
  homeX: number;
  homeY: number;
  tx: number;
  ty: number;
  mouth: number;
  flash: number;
  extend: number;
  ldx: number;
  ldy: number;
  // morena
  ax: number;
  ay: number;
  anx: number;
  any: number;
  reach: number;
  lostT: number;
  stun: number;
  freeze: number;
  group: number;
  revealed: boolean;
  elite: boolean; // guardia de élite: más grande y duro
  stones: number; // nutria: piedras que le quedan (camarón: veces que puede enterrarse)
  healT: number; // camarón moteado enterrado curándose
  spin?: number; // narval: giro de taladro (0–1)
  spinA?: number;
  carry?: boolean; // narval: lleva al buceador ensartado
  ext?: number; // medusa: cuánto se estiran los tentáculos
  tents?: Tentacle[];
  cloudT: number; // pulpo de anillos azules: próxima nube de veneno
  invisT: number; // tiempo que le queda invisible
  invisCd: number;
}

interface Vent {
  x: number;
  y: number;
  h: number;
  phase: number;
}

interface Whirl {
  x: number;
  y: number;
  r: number;
  s: number;
  phase: number;
}

interface Mine {
  x: number;
  y: number;
  ax: number;
  ay: number;
  state: 'idle' | 'armed' | 'gone';
  t: number;
  m: THREE.Object3D;
  mat: THREE.MeshToonMaterial;
}

interface Boulder {
  x: number;
  y: number;
  vy: number;
  r: number;
  state: 'wait' | 'warn' | 'fall' | 'rest';
  t: number;
  m: THREE.Object3D;
}

interface Icicle {
  x: number;
  y: number;
  len: number;
}

interface Pickup {
  kind: 'air' | 'weapon' | 'chest' | 'relic';
  relic?: string;
  x: number;
  y: number;
  t: number;
  taken: boolean;
  weapon: WeaponKind;
  value: number;
}

interface Shot {
  kind: WeaponKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  stuck: number;
  dmg: number;
  hit: Set<Enemy>;
  target: Enemy | null;
}

interface Blast {
  x: number;
  y: number;
  r: number;
  life: number;
  color: number;
}

interface Bolt {
  pts: Pt[];
  life: number;
}

interface Current {
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  wall?: boolean;
}

export interface DiveResult {
  level: number;
  depth: number;
  fish: number;
  fishCoins: number;
  enemies: number;
  enemyCoins: number;
  chestCoins: number;
  depthCoins: number;
  goalCoins: number;
  reachedGoal: boolean;
  reason: 'oxygen' | 'goal';
  endless?: boolean;
  relics: string[];
  noHit: boolean;
  newSeen: number;
  /** Si perdiste contra un jefe o guardián tras hacerle daño: cuánta vida le quedaba y lo que se cobra por ello. */
  bossInfo?: { name: string; frac: number; coins: number };
}

/** Nombre corto de un jefe para los mensajes ("Guijarro"). */
export function bossShortName(kind: string, fallback: string): string {
  const t = (BOSS_TITLES as Record<string, [string, string] | undefined>)[kind];
  if (!t) return fallback;
  return t[0].charAt(0) + t[0].slice(1).toLowerCase();
}

const GRAVITY = 900;
const DIVER_R = 15;
const TILE_H = 640;
const MAP_SCALE = 8;
const ENDLESS_BAND_PX = 300 * PX_PER_M;
const MAP_W = 112;
const MAP_H = 150;

export class DiveScene extends Phaser.Scene {
  private levelIdx = 0;
  private endless = false;
  private curDecor = '';
  private level!: LevelDef;
  private cave!: Cave;
  private rng!: Rng;
  private stats!: Record<UpgradeId, number>;
  private launcherLvl = 0;
  private suitColor = 0xff5a3c;

  private phase: Phase = 'aim';
  private px = 0;
  private py = 0;
  private vx = 0;
  private vy = 0;
  private boostV = 0;
  private boostDir = Math.PI / 2;
  private tiles = new Map<string, { img: Phaser.GameObjects.Image; key: string; used: number; ready: boolean; tile: string }>();
  private workerSeen = 0;
  private pendingTiles = new Map<number, { img: Phaser.GameObjects.Image; key: string; used: number; ready: boolean; tile: string }>();
  private tileReq = 0;
  private worker: Worker | null = null;
  private rockScale = 1;
  private tileKeys: string[] = [];
  private rockCanvas!: HTMLCanvasElement;
  private rockBuf!: ImageData;
  private boss: Enemy | null = null;
  private miniBosses: Enemy[] = [];
  private rockDecoys: { x: number; y: number; seed: number; obj: THREE.Object3D | null }[] = [];
  private bossHintT = 0;
  private boostTau = 2;
  private facing = 0;
  private kick = 0;
  private kickAmp = 0;
  private flash = 0;
  private oxygen = 0;
  private hurtT = 0;
  private maxDepthPx = 0;
  private time0 = 0;
  private breathT = 0;
  private lowO2Beep = 0;
  private inCurrent = false;

  private fishCount = 0;
  private fishCoins = 0;
  private enemyCount = 0;
  private enemyCoins = 0;
  private chestCoins = 0;

  private weapon: WeaponKind = 'knife';
  private equipped: WeaponKind = 'knife';
  private wDmg = 1;
  private wCd = 0.5;
  private wMag = 0;
  private ammo = 0;
  private weaponCd = 0;
  private slash = 0;
  private aim = 0;
  // Apuntado manual: disparo pendiente hacia un punto tocado
  private pendingShot: Pt | null = null;
  private aimHold = 0;
  private marks: { x: number; y: number; t: number }[] = [];

  private fishes: Fish[] = [];
  private jellies: Jelly[] = [];
  private enemies: Enemy[] = [];
  private pickups: Pickup[] = [];
  private shots: Shot[] = [];
  private bolts: Bolt[] = [];
  private currents: Current[] = [];
  private vents: Vent[] = [];
  private icicles: Icicle[] = [];
  private whirls: Whirl[] = [];
  private clouds: { x: number; y: number; r: number; t: number; life: number }[] = [];
  private knock: { vx: number; vy: number; t: number } | null = null;
  private stones: { x: number; y: number; vx: number; vy: number; dmg: number; spin: number }[] = [];
  private jets: { x: number; y: number; vx: number; vy: number; life: number; dmg: number }[] = [];
  private inks: { x: number; y: number; r: number; t: number; life: number }[] = [];
  private inkT = 0;
  private inkWas = false;
  private fxLate: { x: number; y: number; r: number; c: number }[] = [];
  private mines: Mine[] = [];
  private boulders: Boulder[] = [];
  private groupSeq = 0;
  private blasts: Blast[] = [];

  // Capas de dibujo
  private eelG!: Phaser.GameObjects.Graphics;
  private decorG!: Phaser.GameObjects.Graphics;
  private currentG!: Phaser.GameObjects.Graphics;
  private pickupG!: Phaser.GameObjects.Graphics;
  private fishG!: Phaser.GameObjects.Graphics;
  private world3d!: World3D;
  private diver3d!: Diver3D;
  private fish3d = new Map<Fish, Creature3D | Model3D>();
  private enemy3d = new Map<Enemy, Model3D>();
  private jelly3d = new Map<Jelly, JellyModel>();
  private world3dBack!: World3D;
  private bokeh!: Phaser.GameObjects.Particles.ParticleEmitter;
  private enemyG!: Phaser.GameObjects.Graphics;
  private diverG!: Phaser.GameObjects.Graphics;
  private fxG!: Phaser.GameObjects.Graphics;
  private glowG!: Phaser.GameObjects.Graphics;
  private waves!: Phaser.GameObjects.Graphics;
  private bgG!: Phaser.GameObjects.Graphics;
  private farLayer!: Phaser.GameObjects.TileSprite;
  private midLayer!: Phaser.GameObjects.TileSprite;
  private caustics!: Phaser.GameObjects.TileSprite;
  private caustics2!: Phaser.GameObjects.TileSprite;
  private rays: Phaser.GameObjects.Image[] = [];
  private dark!: Phaser.GameObjects.RenderTexture;
  private lightMask!: Phaser.GameObjects.Image;
  private beamFx!: Phaser.GameObjects.Image;
  private bubbles!: Phaser.GameObjects.Particles.ParticleEmitter;
  private snow!: Phaser.GameObjects.Particles.ParticleEmitter;
  private boat!: Phaser.GameObjects.Container;
  private startPos = { x: 0, y: 0 };

  // HUD
  private hudG!: Phaser.GameObjects.Graphics;
  private depthText!: Phaser.GameObjects.Text;
  private coinText!: Phaser.GameObjects.Text;
  private weaponText!: Phaser.GameObjects.Text;
  private bossText!: Phaser.GameObjects.Text;
  private hint!: Phaser.GameObjects.Text;
  private minimap!: Phaser.GameObjects.Image;
  private meter!: Phaser.GameObjects.Graphics;
  private meterT = 0;
  private launchMult = 1;

  // Joystick
  private joyActive = false;
  private joyPtr: Phaser.Input.Pointer | null = null;
  private lastIx = 0;
  private lastIy = 0;
  // Habilidades
  private abilities: AbilityDef[] = [];
  private abilCd: Record<AbilityId, number> = { dash: 0, sonar: 0, shield: 0 };
  private abilBtns: { def: AbilityDef; x: number; y: number; icon: Phaser.GameObjects.Text }[] = [];
  private dashT = 0;
  private dashDir = 0;
  private dashHinted = false;
  private sonarT = 0;
  private sonarRing = -1;
  private shieldT = 0;
  private poisonT = 0;
  // Dron compañero
  private droneLvl = 0;
  private drone: { x: number; y: number; vx: number; vy: number; zapT: number; zap: { x: number; y: number; t: number } | null; obj: THREE.Group; prop: THREE.Mesh; top: THREE.Mesh | null; ring: THREE.Mesh | null } | null = null;
  private droneLight!: Phaser.GameObjects.Image;
  private relicsFound: string[] = [];
  private equip = currentEquip();
  private netTier = 0;
  // Sensación: pausa de impacto y presentación de jefes
  private hitStop = 0;
  private introT = 0;
  private introBoss: Enemy | null = null;
  private introDone = new Set<Enemy>();
  private camZoom = 1;
  private letterbox: Phaser.GameObjects.Rectangle[] = [];
  private introLayer: Phaser.GameObjects.Container | null = null;
  // Pausa y tutorial
  private paused = false;
  private bot: DiveBot | null = null;
  private pauseLayer: Phaser.GameObjects.Container | null = null;
  private pauseBtn!: Phaser.GameObjects.Text;
  private tutStep = -1;
  private tutT = 0;
  private tutBox: Phaser.GameObjects.Container | null = null;
  private tutText!: Phaser.GameObjects.Text;
  private tutG!: Phaser.GameObjects.Graphics;
  private tutStartX = 0;
  private tutStartY = 0;
  private tutDash = false;
  private bossFight = false;
  private tookHit = false;
  private seenNow = new Set<string>();
  private newSeen = 0;
  private joyOx = 0;
  private joyOy = 0;
  private joyX = 0;
  private joyY = 0;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;

  constructor() {
    super('Dive');
  }

  init(data: { level: number }): void {
    this.endless = getMode() === 'endless';
    this.levelIdx = this.endless ? 0 : clamp(data.level ?? 0, 0, LEVELS.length - 1);
    this.level = this.endless ? ENDLESS_LEVEL : LEVELS[this.levelIdx];
    this.rng = new Rng(this.endless ? 'infinito' : `nivel-${this.levelIdx}`);
    const save = getSave();
    this.abilities = ABILITIES.filter((a) => abilityUnlocked(a));
    this.abilCd = { dash: 0, sonar: 0, shield: 0 };
    this.dashT = 0;
    this.sonarT = 0;
    this.sonarRing = -1;
    this.shieldT = 0;
    this.poisonT = 0;
    this.droneLvl = save.upgrades.drone ?? 0;
    this.relicsFound = [];
    this.hitStop = 0;
    this.paused = false;
    this.pauseLayer = null;
    this.tutStep = -1;
    this.tutBox = null;
    this.tutDash = false;
    this.introT = 0;
    this.introBoss = null;
    this.introDone = new Set();
    this.camZoom = 1;
    this.bossFight = false;
    this.tookHit = false;
    this.seenNow = new Set(getMeta().seen);
    this.newSeen = 0;
    this.drone = null;
    this.joyPtr = null;
    this.stats = {} as Record<UpgradeId, number>;
    for (const u of UPGRADES) this.stats[u.id] = u.value(save.upgrades[u.id]);
    this.launcherLvl = save.upgrades.launcher;
    this.boostTau = boostTau(this.launcherLvl);
    // El traje cambia de color al mejorarlo
    const suitColors = [0xd9573e, 0xd97a2e, 0x2fa866, 0x2f7fbf, 0x8455a8, 0x30353d];
    this.suitColor = suitColors[Math.min(suitColors.length - 1, Math.floor(save.upgrades.suit / 5))];
    Object.assign(this, {
      phase: 'aim', vx: 0, vy: 0, boostV: 0, facing: 0, kick: 0, kickAmp: 0, flash: 0,
      oxygen: this.stats.oxygen, hurtT: 0, maxDepthPx: 0, time0: 0, breathT: 0, lowO2Beep: 0, inCurrent: false,
      fishCount: 0, fishCoins: 0, enemyCount: 0, enemyCoins: 0, chestCoins: 0,
      weaponCd: 0, slash: 0, aim: 0, meterT: 0,
      joyActive: false, joyX: 0, joyY: 0,
    });
    // Arma equipada desde la armería, con el cargador lleno
    const wsv = save.weapons;
    this.equipped = wsv.owned.includes(wsv.equipped) ? wsv.equipped : 'knife';
    const st = weaponStats(this.equipped, wsv.upg[this.equipped]);
    this.wDmg = st.damage;
    this.wCd = st.cooldown;
    this.wMag = st.mag;
    this.weapon = this.equipped;
    this.ammo = this.equipped === 'knife' ? 0 : st.mag;
    this.fishes = [];
    this.jellies = [];
    this.enemies = [];
    this.pickups = [];
    this.shots = [];
    this.bolts = [];
    this.currents = [];
    this.vents = [];
    this.icicles = [];
    this.whirls = [];
    this.clouds = [];
    this.knock = null;
    this.stones = [];
    this.jets = [];
    this.inks = [];
    this.inkT = 0;
    this.mines = [];
    this.boulders = [];
    this.groupSeq = 0;
    this.blasts = [];
    this.tiles = new Map();
    this.tileKeys = [];
    this.fish3d = new Map();
    this.enemy3d = new Map();
    this.jelly3d = new Map();
    this.boss = null;
    this.miniBosses = [];
    this.rockDecoys = [];
    this.bossHintT = 0;
    this.rays = [];
  }

  create(): void {
    setupCamera(this);
    this.cave = new Cave(this.level);
    const cam = this.cameras.main;
    cam.setBackgroundColor(this.level.biome.deep);
    audio.setMusic('dive');
    audio.setDepth(0);

    // Fondo: degradado de agua, dos capas de siluetas con parallax, cáusticas y rayos de luz
    this.bgG = this.add.graphics().setScrollFactor(0).setDepth(-12);
    const theme = this.level.biome.decor;
    this.farLayer = this.add.tileSprite(0, 0, GAME_W, GAME_H, `bg-far-${theme}`).setOrigin(0).setScrollFactor(0).setDepth(-11);
    this.midLayer = this.add.tileSprite(0, 0, GAME_W, GAME_H, `bg-mid-${theme}`).setOrigin(0).setScrollFactor(0).setDepth(-9);
    this.caustics = this.add.tileSprite(0, 0, GAME_W, GAME_H, 'caustics').setOrigin(0).setScrollFactor(0).setDepth(-7)
      .setBlendMode(Phaser.BlendModes.ADD).setTileScale(1.4);
    this.caustics2 = this.add.tileSprite(0, 0, GAME_W, GAME_H, 'caustics').setOrigin(0).setScrollFactor(0).setDepth(-7)
      .setBlendMode(Phaser.BlendModes.ADD).setTileScale(2.1);
    for (let k = 0; k < (QUALITY === 'alta' ? 7 : QUALITY === 'media' ? 4 : 0); k++) {
      const r = this.add.image(0, 0, 'ray').setOrigin(0.5, 0).setBlendMode(Phaser.BlendModes.ADD).setDepth(16);
      this.rays.push(r);
    }

    this.drawSky();
    this.eelG = this.add.graphics().setDepth(0);
    // La roca se pinta por baldosas cuando hace falta
    this.rockScale = QUALITY === 'baja' ? 2 : 1;
    this.rockCanvas = document.createElement('canvas');
    this.rockCanvas.width = GAME_W / this.rockScale;
    this.rockCanvas.height = TILE_H / this.rockScale;
    this.rockBuf = this.rockCanvas.getContext('2d')!.createImageData(GAME_W / this.rockScale, TILE_H / this.rockScale);
    this.pendingTiles = new Map();
    try {
      this.worker = new Worker(new URL('../rockWorker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (ev) => this.onTileReady(ev.data);
      // Si el navegador o la página no dejan cargar el worker, la roca se pinta aquí mismo
      this.worker.onerror = () => this.dropWorker();
      this.worker.onmessageerror = () => this.dropWorker();
      this.worker.postMessage({ type: 'init', src: this.cave.rockSource() });
    } catch {
      this.worker = null;
    }
    this.events.once('shutdown', () => {
      this.worker?.terminate();
      this.worker = null;
      for (const k of this.tileKeys) if (this.textures.exists(k)) this.textures.remove(k);
    });
    this.decorG = this.add.graphics().setDepth(2);
    this.currentG = this.add.graphics().setDepth(3);
    this.pickupG = this.add.graphics().setDepth(10);
    this.fishG = this.add.graphics().setDepth(11);
    this.enemyG = this.add.graphics().setDepth(13);
    this.diverG = this.add.graphics().setDepth(20);
    this.fxG = this.add.graphics().setDepth(22);
    this.glowG = this.add.graphics().setDepth(91).setBlendMode(Phaser.BlendModes.ADD);

    // Criaturas y buceador en 3D, dibujados en su capa dentro de Phaser
    this.world3d = new World3D(this, 12);
    // Capa 3D por detrás de la roca: las morenas salen de sus grietas y su cola queda tapada
    this.world3dBack = new World3D(this, 0.5);
    const meta = getMeta();
    const suitC = cosmeticColor(meta, 'suit');
    this.equip = currentEquip();
    this.diver3d = new Diver3D(suitC >= 0 ? suitC : this.suitColor, cosmeticColor(meta, 'helmet'), cosmeticColor(meta, 'fins'), this.equip);
    this.world3d.scene.add(this.diver3d.root);
    this.netTier = Math.floor((getSave().upgrades.net ?? 0) / 10);
    if (this.droneLvl > 0) {
      const d = makeDroneModel(Math.min(2, Math.floor(this.droneLvl / 10)));
      this.world3d.scene.add(d.obj);
      this.drone = { x: this.cave.boatX, y: -60, vx: 0, vy: 0, zapT: 2, zap: null, obj: d.obj, prop: d.prop, top: d.top, ring: d.ring };
    }
    this.world3d.hemi.color.set(mix(this.level.biome.surface, 0xffffff, 0.55));
    this.world3d.hemi.groundColor.set(mix(this.level.biome.deep, 0x000000, 0.3));
    this.drawGoal();
    this.populate(0, this.cave.endless ? this.cave.H - 400 : Infinity);
    this.drawBoatAndLauncher();

    this.startPos = this.launchStart();
    this.px = this.startPos.x;
    this.py = this.startPos.y;

    this.bubbles = this.add.particles(0, 0, 'bubble', {
      speedY: { min: -50, max: -110 },
      speedX: { min: -20, max: 20 },
      scale: { min: 0.3, max: 0.8 },
      alpha: { start: 0.85, end: 0 },
      lifespan: 1600,
      emitting: false,
    });
    this.bubbles.setDepth(18);
    this.snow = this.add.particles(0, 0, 'dot', {
      x: { min: 0, max: GAME_W },
      y: { min: 0, max: GAME_H },
      speedY: { min: -6, max: -16 },
      speedX: { min: -5, max: 5 },
      scale: { min: 0.12, max: 0.4 },
      alpha: { start: 0.5, end: 0 },
      lifespan: 5000,
      frequency: QUALITY === 'alta' ? 40 : QUALITY === 'media' ? 70 : 150,
      emitting: false,
    });
    this.snow.setDepth(15);
    // Destellos desenfocados en primer plano (profundidad de campo)
    this.bokeh = this.add.particles(0, 0, 'glow', {
      x: { min: 0, max: GAME_W },
      y: { min: 0, max: GAME_H },
      speedY: { min: -14, max: -4 },
      speedX: { min: -6, max: 6 },
      scale: { min: 0.25, max: 0.9 },
      alpha: { start: 0.1, end: 0 },
      lifespan: 6000,
      frequency: 280,
      tint: mix(this.level.biome.surface, 0xffffff, 0.6),
      blendMode: Phaser.BlendModes.ADD,
      emitting: false,
    });
    this.bokeh.setDepth(30);

    // Oscuridad real: capa negra con un agujero con forma de haz de linterna (máscara invertida)
    // Oscuridad: una capa negra en la que se "borran" el haz de la linterna y la luz del dron
    this.dark = this.add.renderTexture(0, 0, GAME_W, GAME_H).setOrigin(0).setScrollFactor(0).setDepth(90);
    this.lightMask = this.make.image({ x: 0, y: 0, key: 'lightbeam', add: false });
    this.droneLight = this.make.image({ x: 0, y: 0, key: 'glow', add: false });
    this.beamFx = this.add.image(0, 0, 'lightbeam').setBlendMode(Phaser.BlendModes.ADD).setDepth(89).setTint(0xfff0c0).setAlpha(0);
    if (QUALITY !== 'baja') this.add.image(0, 0, 'screenVig').setOrigin(0).setScrollFactor(0).setDisplaySize(GAME_W, GAME_H).setDepth(88);
    cam.setScroll(this.cave.boatX - GAME_W / 2, -GAME_H * 0.62);

    this.buildHud();
    const kb = this.input.keyboard!;
    this.keys = kb.addKeys('LEFT,RIGHT,UP,DOWN,A,D,W,S,SPACE') as Record<string, Phaser.Input.Keyboard.Key>;
    this.input.addPointer(2);
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      if (this.phase === 'aim') {
        this.launch();
        return;
      }
      if (this.paused || this.phase === 'over') return;
      const x = p.x / RES;
      const y = p.y / RES;
      // Botón de pausa
      if (x < 80 && y > 92 && y < 150) {
        this.openPause();
        return;
      }
      if (this.phase !== 'water' && this.phase !== 'air') return;
      // ¿Botón de habilidad?
      if (this.phase === 'water') {
        for (const b of this.abilBtns) {
          if (Math.hypot(x - b.x, y - b.y) < abilPos(0).r + 8) {
            this.useAbility(b.def.id);
            return;
          }
        }
      }
      // El joystick está fijo abajo a la izquierda; tocar fuera de él dispara hacia ese punto
      if (!this.joyActive && this.startJoy(p)) return;
      if (this.phase === 'water') this.queueShot(p);
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (p === this.joyPtr) {
        this.joyActive = false;
        this.joyPtr = null;
      }
    });
    for (const a of ABILITIES) kb.on(`keydown-${a.key}`, () => this.phase === 'water' && this.abilities.includes(a) && this.useAbility(a.id));
    kb.on('keydown-SPACE', () => {
      if (this.phase === 'aim') this.launch();
    });

    const oc = OCEANS[this.level.ocean];
    const title = text(this, GAME_W / 2, GAME_H * 0.22, this.endless ? `♾️ Modo infinito\n¿Hasta dónde llegarás?` : `${oc.icon} ${oc.name} · ${this.level.local + 1}/${LEVELS_PER_OCEAN}\n${this.level.name}`, 30, '#ffe066')
      .setScrollFactor(0)
      .setDepth(101)
      .setAlpha(0);
    this.tweens.add({ targets: title, alpha: 1, duration: 300, hold: 1500, yoyo: true, onComplete: () => title.destroy() });
  }

  // ---------------------------------------------------------------- escenario

  private drawSky(): void {
    const W = this.cave.W;
    const g = this.add.graphics().setDepth(-10);
    g.fillGradientStyle(0x7fd0ff, 0x7fd0ff, 0xe4f7ff, 0xe4f7ff, 1);
    g.fillRect(0, -1400, W, 1410);
    g.fillStyle(0xfff7c0, 0.35);
    g.fillCircle(W / 2 + 160, -480, 80);
    g.fillStyle(0xfff3a0);
    g.fillCircle(W / 2 + 160, -480, 48);
    g.fillStyle(0xffffff, 0.92);
    for (let k = 0; k < 7; k++) {
      const x = (k * 263) % W;
      const y = -360 - ((k * 157) % 520);
      g.fillEllipse(x, y, 120, 36);
      g.fillEllipse(x + 32, y - 15, 76, 36);
      g.fillEllipse(x - 30, y - 6, 64, 28);
    }
    this.waves = this.add.graphics().setDepth(4);
  }

  /** Jefe de arena de este nivel, si lo tiene. */
  private arena(): 'colmillo' | 'dragon' | 'boxcrab' | 'polarbear' | undefined {
    return this.endless ? undefined : ARENA_BOSS[this.levelIdx];
  }

  private drawGoal(): void {
    if (this.cave.endless) return;
    const gx = this.cave.goal.x;
    const gy = this.cave.floorY - 18;
    const g = this.add.graphics().setDepth(2);
    // Arena del fondo
    g.fillStyle(0xd8b86a);
    g.fillEllipse(gx, gy + 26, 300, 40);
    if (this.arena()) {
      this.drawArenaDoor(g, gx, gy);
      return;
    }
    drawChest(g, gx, gy, 0, 0);
    text(this, gx, gy - 70, `META ${this.level.goalM} m`, 24, '#ffe066').setDepth(92);
  }

  /** Puerta del jefe: tallada en una mole de roca del mismo color que la cueva, con un cartel de peligro. */
  private drawArenaDoor(g: Phaser.GameObjects.Graphics, gx: number, gy: number): void {
    const bm = this.level.biome;
    const base = gy + 22;
    const P = (x: number, y: number) => new Phaser.Geom.Point(gx + x, base + y);
    // Mole de roca que sale del suelo
    g.fillStyle(bm.rockDark);
    g.fillPoints([P(-170, 6), P(-150, -90), P(-120, -170), P(-70, -230), P(-10, -250), P(60, -236), P(115, -190), P(150, -110), P(172, 6)], true);
    g.fillStyle(bm.rock);
    g.fillPoints([P(-150, 4), P(-132, -86), P(-104, -160), P(-60, -214), P(-6, -232), P(54, -220), P(102, -178), P(134, -104), P(152, 4)], true);
    g.fillStyle(bm.rockLight, 0.45);
    g.fillPoints([P(-104, -160), P(-60, -214), P(-6, -232), P(-20, -200), P(-70, -170)], true);
    // Arco tallado
    g.fillStyle(bm.rockDark);
    g.fillRoundedRect(gx - 74, base - 196, 148, 196, { tl: 74, tr: 74, bl: 0, br: 0 });
    // Oscuridad del interior, cada vez más profunda
    [0x1a2a3a, 0x101c28, 0x08101a, 0x03070c].forEach((c, i) => {
      g.fillStyle(c);
      const w = 128 - i * 18;
      g.fillRoundedRect(gx - w / 2, base - 182 + i * 14, w, 182 - i * 14, { tl: w / 2, tr: w / 2, bl: 0, br: 0 });
    });
    // Ojos que brillan al fondo
    g.fillStyle(0xff3b3b, 0.9);
    g.fillEllipse(gx - 16, base - 96, 9, 5);
    g.fillEllipse(gx + 16, base - 96, 9, 5);
    g.fillStyle(0xff3b3b, 0.25);
    g.fillCircle(gx - 16, base - 96, 10);
    g.fillCircle(gx + 16, base - 96, 10);
    const dragon = this.arena() === 'dragon';
    const crab = this.arena() === 'boxcrab';
    const bear = this.arena() === 'polarbear';
    if (bear) {
      // Escarcha y carámbanos colgando del arco
      g.fillStyle(0xf2fbff, 0.95);
      for (let k = 0; k < 11; k++) {
        const a = Math.PI + (k / 10) * Math.PI;
        const x = gx + Math.cos(a) * 74;
        const y = base - 122 + Math.sin(a) * 74;
        const h = 18 + ((k * 7) % 4) * 8;
        g.fillTriangle(x - 7, y, x + 7, y, x, y + h);
      }
      g.fillStyle(0xffffff, 0.9);
      g.fillEllipse(gx, base - 196, 170, 20);
      for (const sx of [-130, 120]) g.fillEllipse(gx + sx, base - 4, 70, 14);
      // Huellas de oso en la arena
      g.fillStyle(0x3a4a5a, 0.5);
      for (let k = 0; k < 4; k++) {
        const x = gx - 200 + k * 46;
        const y = base + 8 + (k % 2) * 6;
        g.fillEllipse(x, y, 16, 10);
        for (let j = -1; j <= 1; j++) g.fillCircle(x + j * 6, y - 8, 2.5);
      }
    }
    if (crab) {
      // Esponjas de cristal enmarcando el arco
      for (const [sx, h] of [[-112, 120], [-92, 80], [96, 140], [118, 90]] as [number, number][]) {
        const w = h * 0.36;
        g.fillStyle(0xd8ecf8, 0.55);
        g.fillPoints([P(sx - w * 0.3, 0), P(sx - w * 0.6, -h * 0.5), P(sx - w * 0.5, -h), P(sx + w * 0.5, -h), P(sx + w * 0.6, -h * 0.5), P(sx + w * 0.3, 0)], true);
        g.lineStyle(1.5, 0xffffff, 0.6);
        for (let y = 14; y < h; y += 14) g.lineBetween(gx + sx - w * 0.5, base - y, gx + sx + w * 0.5, base - y);
        g.fillStyle(0x2a3440);
        g.fillEllipse(gx + sx, base - h, w, 7);
      }
      // Marcas de pinzas en la roca
      g.lineStyle(4, bm.rockLight, 0.8);
      for (const k of [-1, 1]) for (let j = 0; j < 3; j++) g.lineBetween(gx + k * (90 + j * 9), base - 214 + j * 6, gx + k * (64 + j * 9), base - 160 + j * 6);
    }
    if (dragon) {
      // Frondas de algas cubriendo el arco
      for (let k = 0; k < 14; k++) {
        const a = Math.PI + (k / 13) * Math.PI;
        const x = gx + Math.cos(a) * 70;
        const y = base - 122 + Math.sin(a) * 70;
        g.fillStyle([0x9cbf3a, 0x6a9a2a, 0xc7c24a][k % 3]);
        g.fillEllipse(x, y, 26, 11);
      }
      for (let k = 0; k < 7; k++) {
        g.lineStyle(4, [0x6a9a2a, 0x9cbf3a][k % 2], 1);
        g.lineBetween(gx - 60 + k * 20, base - 186 + (k % 2) * 8, gx - 58 + k * 20 + Math.sin(k) * 6, base - 130 + (k % 3) * 10);
      }
    }
    // Mandíbula de tiburón tallada alrededor del arco
    g.fillStyle(0xeee6d2);
    if (!dragon && !crab && !bear) {
    for (let k = 0; k < 9; k++) {
      const a = Math.PI + (k / 8) * Math.PI;
      const x = gx + Math.cos(a) * 66;
      const y = base - 122 + Math.sin(a) * 66;
      const nx = Math.cos(a);
      const ny = Math.sin(a);
      g.fillTriangle(x - ny * 7, y + nx * 7, x + ny * 7, y - nx * 7, x - nx * 18, y - ny * 18);
    }
    for (let k = 0; k < 5; k++) g.fillTriangle(gx - 60 + k * 30, base, gx - 44 + k * 30, base, gx - 52 + k * 30, base - 20);
    }
    // Cadenas colgando a los lados
    g.lineStyle(2.5, 0x6a6a70, 1);
    for (const sx of [-82, 82]) for (let y = base - 190; y < base - 70; y += 9) g.strokeEllipse(gx + sx + Math.sin(y * 0.1) * 2, y, 6, 9);
    // Algas
    g.lineStyle(5, 0x3f9a4a, 0.9);
    for (const [sx, h] of [[-140, 110], [-124, 80], [128, 120], [146, 70]] as [number, number][]) {
      g.beginPath();
      g.moveTo(gx + sx, base);
      for (let y = 0; y <= h; y += 10) g.lineTo(gx + sx + Math.sin(y * 0.08 + sx) * 8, base - y);
      g.strokePath();
    }
    // Huesos en la arena
    g.fillStyle(0xeee6d2);
    for (const [bx, r] of [[-110, 0.3], [96, -0.5], [-30, 0.1]] as [number, number][]) {
      g.fillRoundedRect(gx + bx - 12, base + 4 + r * 4, 24, 5, 2);
      g.fillCircle(gx + bx - 12, base + 6, 3.5);
      g.fillCircle(gx + bx + 12, base + 6, 3.5);
    }
    // Cartel de peligro en un poste de madera
    const sx = gx - 230;
    g.fillStyle(0x6d4c2a);
    g.fillRect(sx - 4, base - 120, 8, 124);
    g.fillStyle(0x8e6b3e);
    g.fillRoundedRect(sx - 62, base - 160, 124, 70, 6);
    g.lineStyle(3, 0x5a3a1a);
    g.strokeRoundedRect(sx - 62, base - 160, 124, 70, 6);
    g.fillStyle(0xffd23f);
    g.fillTriangle(sx - 46, base - 104, sx - 30, base - 136, sx - 14, base - 104);
    g.fillStyle(0x1a1a1a);
    g.fillRect(sx - 31.5, base - 128, 3, 14);
    g.fillCircle(sx - 30, base - 109, 2);
    g.fillStyle(0x1a1a1a);
    if (dragon) {
      // Alga con ojos en el cartel
      g.fillEllipse(sx + 22, base - 120, 14, 34);
      g.fillEllipse(sx + 10, base - 124, 16, 8);
      g.fillEllipse(sx + 34, base - 116, 16, 8);
      g.fillStyle(0xffd23f);
      g.fillCircle(sx + 19, base - 128, 2);
      g.fillCircle(sx + 25, base - 128, 2);
    } else if (bear) {
      // Huella de oso en el cartel
      g.fillEllipse(sx + 22, base - 114, 22, 16);
      for (let j = -1.5; j <= 1.5; j += 1) g.fillCircle(sx + 22 + j * 7, base - 128 - Math.abs(j) * -1, 3.5);
    } else if (crab) {
      // Pinza abierta en el cartel
      g.fillEllipse(sx + 18, base - 116, 30, 16);
      g.fillTriangle(sx + 26, base - 122, sx + 40, base - 140, sx + 30, base - 114);
      g.fillTriangle(sx + 28, base - 114, sx + 44, base - 120, sx + 30, base - 108);
    } else {
      // Silueta de tiburón en el cartel
      g.fillEllipse(sx + 22, base - 120, 46, 14);
      g.fillTriangle(sx + 16, base - 126, sx + 24, base - 142, sx + 30, base - 126);
      g.fillTriangle(sx - 2, base - 120, sx - 12, base - 130, sx - 12, base - 110);
    }
    text(this, sx, base - 150, dragon || crab || bear ? 'CUIDADO' : 'PELIGRO', 13, '#ffd23f').setDepth(3).setRotation(-0.04);
    text(this, sx + 6, base - 98, dragon ? 'ALGAS VIVAS' : crab ? 'PINZAS' : bear ? 'OSO POLAR' : 'TIBURONES', 11, '#f4e0b0', false).setDepth(3).setRotation(-0.04);
    text(this, gx, base - 270, `META ${this.level.goalM} m`, 18, '#ffe066').setDepth(92);
  }

  /** Cruza la puerta: empieza la batalla en la arena, con lo conseguido hasta aquí. */
  private enterArena(): void {
    if (this.phase === 'over') return;
    if (BOT.on && this.botSkipBoss(ENEMIES[({ colmillo: 'tiger', dragon: 'octoBoss', boxcrab: 'boxCrab', polarbear: 'polarBear' } as const)[this.arena()!]], this.py)) return;
    if (BOT.on) BOT.last = { ...(this.bot?.stats ?? {}), arena: true, reason: 'door', o2Left: this.oxygen };
    this.phase = 'over';
    this.joyActive = false;
    audio.setBoss(false);
    const carry: DiveResult = {
      level: this.levelIdx,
      depth: this.level.goalM,
      fish: this.fishCount,
      fishCoins: this.fishCoins,
      enemies: this.enemyCount,
      enemyCoins: this.enemyCoins,
      chestCoins: this.chestCoins,
      depthCoins: Math.round((this.level.goalM / 2) * this.coinAt(this.maxDepthPx)),
      endless: false,
      goalCoins: this.level.reward,
      reachedGoal: false,
      reason: 'oxygen',
      relics: this.relicsFound,
      noHit: !this.tookHit,
      newSeen: this.newSeen,
    };
    this.cameras.main.fadeOut(500, 0, 0, 0);
    this.time.delayedCall(550, () => this.scene.start({ colmillo: 'Arena', dragon: 'DragonArena', boxcrab: 'BoxCrabArena', polarbear: 'PolarArena' }[this.arena()!], { carry }));
  }

  private launcherHeight(): number {
    const kind = launcherKind(this.launcherLvl);
    return kind === 'trampoline' ? 70 + this.launcherLvl * 45 : 70;
  }

  private launchStart(): Pt {
    const kind = launcherKind(this.launcherLvl);
    const B = this.cave.boatX - 60;
    const h = this.launcherHeight();
    if (kind === 'trampoline') return { x: B + 110, y: -h - 22 };
    if (kind === 'slingshot') return { x: B + 40, y: -122 };
    if (kind === 'catapult') return { x: B - 40, y: -128 };
    return { x: B + 60, y: -100 };
  }

  private drawBoatAndLauncher(): void {
    const g = this.add.graphics();
    drawBoat(g, this.cave.boatX - 60, this.launcherLvl, this.launcherHeight());
    this.boat = this.add.container(0, 0, [g]).setDepth(5);
    this.tweens.add({ targets: this.boat, y: 5, duration: 1300, yoyo: true, repeat: -1, ease: 'Sine.InOut' });
  }

  // ------------------------------------------------------------ población

  /** Puebla un tramo vertical de la cueva (todo el nivel, o un tramo nuevo del modo infinito). */
  private populate(ry0 = 0, ry1 = Infinity): void {
    const lv = this.level;
    const cave = this.cave;
    const rng = lv.bands ? new Rng(`poblar-${ry0}`) : this.rng;
    const top = ry0;
    const goal = Math.min(cave.goalPx, ry1);
    const spanM = (goal - top) / PX_PER_M;
    const inRange = (y: number) => y >= top && y < goal;

    // Peces en bancos
    for (let y = Math.max(160, top); y < goal - 30; y += rng.range(70, 130)) {
      const p = cave.randomOpen(rng, y - 50, y + 50, 26);
      if (!p) continue;
      const band = bandAt(lv, p.y);
      const depthM = band ? p.y / PX_PER_M - band.fromM : p.y / PX_PER_M;
      const pool = (band?.fish ?? lv.fish).filter((f) => f.minDepth <= depthM);
      const idx = Math.min(pool.length - 1, Math.floor(Math.pow(rng.next(), 0.6) * pool.length));
      const def = rng.chance(lv.goldChance) ? GOLD_FISH : pool[idx];
      this.spawnSchool(def, p, rng);
    }
    // Peces dorados y bancos extra al final de los callejones: premio por explorar
    for (const tip of cave.tips) {
      if (!inRange(tip.y)) continue;
      if (lv.goldChance > 0) this.spawnSchool(GOLD_FISH, { x: tip.x + 30, y: tip.y - 20 }, rng);
      const tb = bandAt(lv, tip.y);
      const pool = (tb?.fish ?? lv.fish).filter((f) => f.minDepth <= (tb ? tip.y / PX_PER_M - tb.fromM : tip.y / PX_PER_M));
      if (pool.length) this.spawnSchool(pool[pool.length - 1], { x: tip.x - 30, y: tip.y + 10 }, rng);
    }

    // Medusas
    // Zona final tranquila: cerca del fondo no nacen criaturas hostiles (lo que ya te persigue sigue haciéndolo)
    const calmY = lv.bands ? goal - 80 : goal - Math.min(150, lv.goalM * 0.22) * PX_PER_M;
    const nJ = Math.round((lv.jellyPer100m * spanM) / 100);
    const jellyCols = lv.jellyColors;
    for (let k = 0; k < nJ; k++) {
      const p = cave.randomOpen(rng, Math.max(300, top), calmY, 34);
      if (!p) continue;
      this.jellies.push({ x: p.x, y: p.y, baseY: p.y, t: rng.range(0, 6), size: rng.range(14, 22), color: rng.pick(bandAt(lv, p.y)?.jellyColors ?? jellyCols) });
    }

    // Enemigos (modo infinito: los de cada franja)
    if (lv.bands) {
      const k0 = Math.floor(top / (300 * PX_PER_M));
      const k1 = Math.ceil(goal / (300 * PX_PER_M));
      for (let k = k0; k < k1; k++) {
        const band = bandAt(lv, k * 300 * PX_PER_M + 1)!;
        for (const spec of band.enemies) {
          const def = ENEMIES[spec.kind];
          const y0 = Math.max(top, band.fromM * PX_PER_M);
          const y1 = Math.min(band.toM * PX_PER_M, goal - 80);
          if (y1 <= y0) continue;
          const count = Math.round((spec.per100m * (band.toM - band.fromM)) / 100);
          for (let k = 0; k < count; k++) this.spawnOne(def, y0, y1, band.enemyHp, band.enemyDmg, rng);
        }
      }
    }
    // Minijefes del modo infinito, cada 1000 m
    if (lv.bands) {
      cave.bossSpots.forEach((sp, i) => {
        if (!inRange(sp.y)) return;
        const band = bandAt(lv, sp.y)!;
        const def = ENEMIES[ENDLESS_BOSSES[i % ENDLESS_BOSSES.length]];
        this.spawnEnemy(def, sp.x, sp.y, null, band.enemyHp * 0.6, band.enemyDmg * 0.8);
        this.miniBosses.push(this.enemies[this.enemies.length - 1]);
      });
    }
    for (const spec of lv.bands ? [] : lv.enemies) {
      const def = ENEMIES[spec.kind];
      const span = lv.goalM - spec.fromM;
      const count = Math.max(1, Math.round((spec.per100m * span) / 100));
      for (let k = 0; k < count; k++) this.spawnOne(def, spec.fromM * PX_PER_M, calmY, lv.enemyHp, lv.enemyDmg, rng);
    }

    // Guardián de mitad de océano: espera junto a la meta y la cierra hasta que lo derrotas
    const guard = lv.bands ? undefined : GUARDIANS[this.levelIdx];
    if (guard) {
      const gd = ENEMIES[guard];
      if (gd.ambush) {
        // Parece una roca más del fondo, cerca de la meta
        const floors = cave.anchors.filter((a) => a.ny < -0.8 && Math.abs(a.y - cave.floorY) < 140 && Math.abs(a.x - cave.goal.x) > 120 && Math.abs(a.x - cave.goal.x) < 340);
        const a = floors.length ? rng.pick(floors) : { x: cave.goal.x + 200, y: cave.floorY };
        this.spawnEnemy(gd, a.x, a.y - gd.h * 0.45, null);
        // Otras rocas iguales alrededor: no se sabe cuál es hasta que se mueve
        const near = cave.anchors.filter((q) => q.ny < -0.8 && Math.abs(q.y - cave.floorY) < 220 && Math.abs(q.x - cave.goal.x) > 110 && Math.abs(q.x - cave.goal.x) < 520);
        const used = [a, { x: cave.goal.x, y: cave.floorY }];
        for (let k = 0; k < 40 && this.rockDecoys.length < 4 && near.length; k++) {
          const q = rng.pick(near);
          if (used.some((u) => Math.hypot(u.x - q.x, u.y - q.y) < 150)) continue;
          used.push(q);
          this.rockDecoys.push({ x: q.x, y: q.y - gd.h * 0.45, seed: 11 + k * 7, obj: null });
        }
      } else this.spawnEnemy(gd, cave.goal.x, cave.goalPx - 160, null);
      this.boss = this.enemies[this.enemies.length - 1];
      this.miniBosses.push(this.boss);
    }
    // Jefe: guarda el cofre del último nivel del océano (salvo si se pelea en su arena, tras la puerta)
    if (lv.boss && !this.arena()) {
      const def = ENEMIES[lv.boss];
      this.spawnEnemy(def, cave.goal.x, cave.goalPx - 150, null);
      this.boss = this.enemies[this.enemies.length - 1];
      // Armas de sobra cerca del jefe
      for (let k = 0; k < 3; k++) {
        const p = cave.randomOpen(rng, goal - 600, goal - 200, 30);
        if (p && this.equipped !== 'knife') this.addPickup('weapon', p.x, p.y, this.equipped, 0);
      }
    }

    // Peligros del océano
    const hz = (key: 'vents' | 'icicles', y: number) => bandAt(lv, y)?.hazards[key] ?? lv.hazards[key];
    const vents = lv.bands ? 0 : Math.round((lv.hazards.vents * lv.goalM) / 100);
    const floorAnchors = cave.anchors.filter((a) => a.ny < -0.85 && a.y > Math.max(300, top) && a.y < goal - 80);
    if (lv.bands) {
      for (const a of floorAnchors) if (hz('vents', a.y) > 0 && rng.chance(0.03)) this.vents.push({ x: a.x, y: a.y, h: rng.range(130, 200), phase: rng.range(0, 6) });
      for (const a of cave.anchors) if (a.ny > 0.85 && inRange(a.y) && hz('icicles', a.y) > 0 && rng.chance(0.05)) this.icicles.push({ x: a.x, y: a.y, len: rng.range(26, 46) });
    }
    for (let k = 0; k < vents && floorAnchors.length; k++) {
      const a = rng.pick(floorAnchors);
      this.vents.push({ x: a.x, y: a.y, h: rng.range(130, 200), phase: rng.range(0, 6) });
    }
    const ics = lv.bands ? 0 : Math.round((lv.hazards.icicles * lv.goalM) / 100);
    const ceilAnchors = cave.anchors.filter((a) => a.ny > 0.85 && a.y > 300 && a.y < goal - 80);
    for (let k = 0; k < ics && ceilAnchors.length; k++) {
      const a = rng.pick(ceilAnchors);
      this.icicles.push({ x: a.x, y: a.y, len: rng.range(26, 46) });
    }

    // Remolinos, minas y derrumbes
    const hz2 = (key: 'whirlpools' | 'mines' | 'boulders', y: number) => bandAt(lv, y)?.hazards[key] ?? lv.hazards[key];
    const midY = (top + goal) / 2;
    const nW = Math.round((hz2('whirlpools', midY) * spanM) / 100);
    for (let k = 0; k < nW; k++) {
      const p = cave.randomOpen(rng, Math.max(600, top), goal - 200, 90);
      if (p) this.whirls.push({ x: p.x, y: p.y, r: rng.range(110, 160), s: this.whirlPull(rng), phase: rng.range(0, 6) });
    }
    const nM = Math.round((hz2('mines', midY) * spanM) / 100);
    for (let k = 0; k < nM; k++) {
      const p = cave.randomOpen(rng, Math.max(500, top), goal - 120, 40);
      if (!p) continue;
      // Cadena hasta el suelo, si lo hay cerca
      let ay = p.y;
      while (ay < p.y + 320 && cave.sample(p.x, ay) < 0) ay += 12;
      const { obj, mat } = makeMineModel();
      this.world3d.scene.add(obj);
      obj.visible = false;
      this.mines.push({ x: p.x, y: p.y, ax: p.x, ay: cave.sample(p.x, ay) >= 0 ? ay : p.y, state: 'idle', t: 0, m: obj, mat });
    }
    const nB = Math.round((hz2('boulders', midY) * spanM) / 100);
    const ceilings = cave.anchors.filter((a) => a.ny > 0.8 && inRange(a.y) && a.y > 500 && cave.isOpen(a.x, a.y + 80, 30));
    for (let k = 0; k < nB && ceilings.length; k++) {
      const a = rng.pick(ceilings);
      const r = rng.range(16, 26);
      const m = makeBoulderModel(r, (bandAt(lv, a.y)?.biome ?? lv.biome).rock, k + Math.round(top));
      this.world3d.scene.add(m);
      m.visible = false;
      this.boulders.push({ x: a.x, y: a.y + r * 0.6, vy: 0, r, state: 'wait', t: 0, m });
    }

    // Retos del nivel
    if (!lv.bands && top === 0) this.placeTwists(goal, rng);

    // Pieza de colección escondida (tercera estrella): en el callejón más apartado del camino
    const hideSpot = (y0: number, y1: number): Pt | null => {
      let best: Pt | null = null;
      let bd = -1;
      for (const tip of cave.tips) {
        if (tip.y < y0 || tip.y >= y1) continue;
        let d = Infinity;
        for (const q of cave.path) d = Math.min(d, Math.hypot(q.x - tip.x, q.y - tip.y));
        if (d > bd) {
          bd = d;
          best = tip;
        }
      }
      return best ?? cave.randomOpen(rng, y0, y1, 24);
    };
    const usedTips = new Set<Pt>();
    if (!lv.bands && top === 0) {
      const sp = hideSpot(lv.goalM * PX_PER_M * 0.25, goal - 40);
      if (sp) {
        usedTips.add(sp);
        this.addPickup('relic', sp.x, sp.y - 4, 'knife', 0);
        this.pickups[this.pickups.length - 1].relic = levelRelic(this.levelIdx);
      }
    } else if (lv.bands) {
      const STEP = 400 * PX_PER_M;
      for (let k = Math.ceil(top / STEP); k * STEP < goal; k++) {
        if (k === 0) continue;
        const sp = hideSpot(k * STEP - 1500, k * STEP + 1500);
        if (!sp) continue;
        usedTips.add(sp);
        this.addPickup('relic', sp.x, sp.y - 4, 'knife', 0);
        this.pickups[this.pickups.length - 1].relic = endlessRelic(k - 1);
      }
    }

    // Callejones: cofres o armas
    cave.tips.forEach((tip, i) => {
      if (!inRange(tip.y) || usedTips.has(tip)) return;
      if (this.equipped !== 'knife' && i % 2 === 1) this.addPickup('weapon', tip.x, tip.y, this.equipped, 0);
      else this.addPickup('chest', tip.x, tip.y + 6, 'knife', Math.round(rng.range(20, 40) * this.coinAt(tip.y)));
    });
    // Armas por el camino
    // Munición por el camino (solo si el arma equipada la usa)
    if (this.equipped !== 'knife') {
      const n = Math.round((lv.weaponsPer100m * spanM) / 100);
      for (let k = 0; k < n; k++) {
        const p = cave.randomOpen(rng, Math.max(300, top), goal - 100, 30);
        if (p) this.addPickup('weapon', p.x, p.y, this.equipped, 0);
      }
    }
    // Burbujas de oxígeno
    const nA = Math.round((lv.airPer100m * spanM) / 100);
    for (let k = 0; k < nA; k++) {
      const p = cave.randomOpen(rng, Math.max(350, top), goal - 40, 24);
      if (p) this.addPickup('air', p.x, p.y, 'knife', 0);
    }

    // Corrientes a lo largo del camino principal (no en el pozo de entrada)
    const c = lv.currents;
    const nC = Math.round((c.per100m * spanM) / 100);
    const shaft = lv.cave.shaftM * PX_PER_M;
    const segIdx = cave.path.map((_, i) => i).filter((i) => i >= 1 && i < cave.path.length - 1 && inRange(cave.path[i].y));
    for (let k = 0; k < nC && segIdx.length; k++) {
      const i = rng.pick(segIdx);
      const a = cave.path[i];
      const b = cave.path[i + 1];
      const t = rng.range(0.15, 0.85);
      const cx = a.x + (b.x - a.x) * t;
      const cy = a.y + (b.y - a.y) * t;
      if (cy < shaft + 80 || cy > goal - 150) continue;
      const w = rng.range(260, 420);
      const h = rng.range(110, 200);
      let vx = 0;
      let vy = 0;
      const r = rng.next();
      // Las corrientes normales nunca superan al traje que pide el nivel (las murallas son el reto de traje)
      const ex = lv.bands ? 99 : lv.expectSpeed;
      if (r < c.lateralChance) vx = rng.sign() * Math.min(rng.range(c.lateralMs.min, c.lateralMs.max), ex * rng.range(0.5, 0.85)) * PX_PER_M;
      else if (r < c.lateralChance + c.downChance) vy = rng.range(3, 6) * PX_PER_M;
      else {
        const up = bandAt(lv, cy)?.upMs ?? c.upMs;
        vy = -Math.min(rng.range(up.min, up.max), ex * rng.range(0.3, 0.55)) * PX_PER_M;
      }
      const cur = { x: cx - w / 2, y: cy - h / 2, w, h, vx, vy };
      this.currents.push(cur);
      const label = vy < 0 ? `⬆ ${Math.round(-vy / PX_PER_M)} m/s` : vy > 0 ? `⬇ ${Math.round(vy / PX_PER_M)} m/s` : vx > 0 ? '➡' : '⬅';
      text(this, cx, cur.y + 14, label, 14, '#dffcff', false).setAlpha(0.55).setDepth(3);
    }

    // Minimapa
    cave.minimapCanvas(this, 'minimap', MAP_SCALE);
    if (this.minimap?.scene) this.minimap.setTexture('minimap');
  }

  private inWall(y: number, pad: number): boolean {
    return this.currents.some((c) => c.wall && y > c.y - pad && y < c.y + c.h + pad);
  }

  /** Fuerza de un remolino: siempre por debajo de la velocidad del traje que pide el nivel, para que se pueda salir nadando. */
  private whirlPull(rng: Rng): number {
    if (this.level.bands) return rng.range(160, 230);
    return rng.range(0.45, 0.62) * this.level.expectSpeed * PX_PER_M;
  }

  /** Retos de los niveles normales: muralla de corriente, remolinos y guardia de élite cerca de la meta. */
  private placeTwists(goal: number, rng: Rng): void {
    const lv = this.level;
    const cave = this.cave;
    if (lv.twists.includes('wall')) {
      // Corriente hacia arriba de lado a lado: hay que llevar el traje que pide el nivel (el acelerón ayuda)
      // Con el traje esperado se avanza a ~1,6 m/s; con mucho menos, cuesta demasiado oxígeno
      const up = Math.max(1.5, lv.expectSpeed - 2.4);
      // La primera muralla del juego, más corta
      const h = lv.ocean === 0 && lv.local < 6 ? 300 : 420;
      const y0 = Math.max(cave.path[1]?.y ?? 400, goal - 300 - h);
      this.currents.push({ x: 0, y: y0, w: cave.W, h, vx: 0, vy: -up * PX_PER_M, wall: true });
      const p = cave.path.reduce((b, q) => (Math.abs(q.y - (y0 + h / 2)) < Math.abs(b.y - (y0 + h / 2)) ? q : b), cave.path[0]);
      text(this, p.x, y0 + 18, `⬆ ${up.toFixed(1)} m/s · muralla de corriente`, 15, '#dffcff', true).setAlpha(0.85).setDepth(3);
    }
    if (lv.twists.includes('whirl')) {
      // Remolinos cerrando el camino hacia la meta
      const pts = cave.path.filter((q) => q.y > goal - 900 && q.y < goal - 250 && !this.inWall(q.y, 220));
      for (let k = 0; k < 3 && pts.length; k++) {
        const q = rng.pick(pts);
        const x = q.x + rng.range(-60, 60);
        const y = q.y + rng.range(-40, 40);
        if (cave.isOpen(x, y, 60)) this.whirls.push({ x, y, r: rng.range(120, 170), s: this.whirlPull(rng) * 1.1, phase: rng.range(0, 6) });
      }
    }
    // Un remolino dentro de una muralla de corriente la haría imposible: fuera
    this.whirls = this.whirls.filter((w) => !this.inWall(w.y, w.r + 40));
    if (lv.twists.includes('elite')) {
      // El enemigo más duro del océano, más grande y fuerte, guardando el tramo final
      const pool = lv.enemies.map((e) => ENEMIES[e.kind]).filter((d) => d.move === 'swim' && !d.ambush && !d.group);
      const def = pool.sort((a, b) => b.hp * b.damage - a.hp * a.damage)[0];
      // Nunca dentro de una muralla de corriente: ahí no hay forma de esquivarla
      const wallEnd = Math.max(0, ...this.currents.filter((c) => c.wall).map((c) => c.y + c.h));
      const y0 = Math.max(goal - 420, wallEnd + 40);
      const p = def && (cave.randomOpen(rng, y0, goal - 120, def.r + 20) ?? cave.randomOpen(rng, Math.max(goal - 700, wallEnd + 20), goal - 100, def.r + 10));
      if (def && p) {
        this.spawnEnemy(def, p.x, p.y, null, lv.enemyHp * 3, lv.enemyDmg * 1.1);
        const e = this.enemies[this.enemies.length - 1];
        e.elite = true;
      }
    }
  }

  /** Coloca un enemigo (o un banco, si caza en grupo) en un tramo vertical. */
  private spawnOne(def: EnemyDef, y0: number, y1: number, hp: number, dmg: number, rng: Rng): void {
    const cave = this.cave;
    if (def.move === 'anchored') {
      const a = cave.wallSpot(rng, y0, y1);
      if (a) this.spawnEnemy(def, a.x, a.y, a, hp, dmg);
    } else if (def.move === 'crawl' || def.style === 'stonefish') {
      // Sobre un suelo (el pez piedra se esconde ahí)
      const floors = cave.anchors.filter((a) => a.ny < -0.8 && a.y > y0 && a.y < y1);
      if (floors.length) {
        const a = rng.pick(floors);
        this.spawnEnemy(def, a.x, a.y - def.h * 0.5, null, hp, dmg);
      }
    } else if (def.ambush) {
      // Pegado a una pared, camuflado
      const walls = cave.anchors.filter((a) => a.y > y0 && a.y < y1 && cave.isOpen(a.x + a.nx * 40, a.y + a.ny * 40, 22));
      if (walls.length) {
        const a = rng.pick(walls);
        this.spawnEnemy(def, a.x + a.nx * 28, a.y + a.ny * 28, null, hp, dmg);
      }
    } else if (def.group) {
      // Banco que caza junto
      const p = cave.randomOpen(rng, y0, y1, 40);
      if (!p) return;
      const g = this.groupSeq++;
      const n = rng.int(def.group[0], def.group[1]);
      for (let k = 0; k < n; k++) {
        const x = p.x + rng.range(-50, 50);
        const y = p.y + rng.range(-35, 35);
        this.spawnEnemy(def, cave.isOpen(x, y, def.r) ? x : p.x, cave.isOpen(x, y, def.r) ? y : p.y, null, hp, dmg);
        const e = this.enemies[this.enemies.length - 1];
        e.group = g;
        e.homeX = p.x;
        e.homeY = p.y;
      }
    } else {
      const p = cave.randomOpen(rng, y0, y1, def.r + 10);
      if (p) this.spawnEnemy(def, p.x, p.y, null, hp, dmg);
    }
  }

  private spawnSchool(def: FishDef, p: Pt, rng: Rng): void {
    const n = rng.int(def.school[0], def.school[1]);
    const dir = rng.chance(0.5) ? 0 : Math.PI;
    let leader: Fish | null = null;
    for (let k = 0; k < n; k++) {
      const ox = k === 0 ? 0 : rng.range(-40, 40);
      const oy = k === 0 ? 0 : rng.range(-26, 26);
      const f: Fish = {
        def, x: p.x + ox, y: p.y + oy, angle: dir, target: dir, phase: rng.range(0, 6), speed: def.speed * rng.range(0.85, 1.15),
        homeY: p.y, leader, ox, oy, turnT: rng.range(1, 4), caught: false,
      };
      if (k === 0) leader = f;
      this.fishes.push(f);
    }
  }

  private spawnEnemy(def: EnemyDef, x: number, y: number, a: { x: number; y: number; nx: number; ny: number } | null, hpMult = this.level.enemyHp, dmgMult = this.level.enemyDmg): void {
    // Los enemigos normales persiguen algo más rápido que el traje que pide el nivel, pero no muchísimo más
    if (!def.boss && !this.level.bands) {
      const cap = this.level.expectSpeed * 1.3 * PX_PER_M;
      if (def.chaseSpeed > cap || def.speed > cap) def = { ...def, chaseSpeed: Math.min(def.chaseSpeed, cap), speed: Math.min(def.speed, cap) };
    }
    const e: Enemy = {
      def, x, y, vx: 0, vy: 0, angle: this.rng.chance(0.5) ? 0 : Math.PI, phase: this.rng.range(0, 6), hp: Math.round(def.hp * hpMult * 10) / 10, maxHp: Math.round(def.hp * hpMult * 10) / 10, dmgMult,
      state: def.kind === 'eel' || def.ambush ? 'hide' : 'patrol', t: 0, homeX: x, homeY: y, tx: x, ty: y, mouth: 0, flash: 0, extend: 0,
      ldx: 0, ldy: 0, ax: 0, ay: 0, anx: 0, any: 0, reach: 0, lostT: 0, stun: 0, freeze: 0, group: -1, revealed: !def.ambush, cloudT: 3, invisCd: 6, invisT: 0, elite: false, stones: def.kind === 'spotPrawn' ? 2 : 3, healT: 0,
    };
    if (def.kind === 'lionsMane') {
      e.ext = 0;
      e.tents = Array.from({ length: 8 }, (_, i) => {
        const seg = (440 * (0.85 + ((i * 37) % 10) / 66)) / TENT_N;
        const nodes = Array.from({ length: TENT_N }, (_, k) => ({ x: x + (i / 7 - 0.5) * def.len, y: y + k * seg, ox: x + (i / 7 - 0.5) * def.len, oy: y + k * seg }));
        return { nodes, active: TENT_N, seg, regrowT: 0, pts: [] };
      });
    }
    if (a) {
      e.ax = a.x;
      e.ay = a.y;
      e.anx = a.nx;
      e.any = a.ny;
      e.angle = Math.atan2(a.ny, a.nx);
      e.reach = 0;
    }
    this.enemies.push(e);
  }

  /** Red de pesca: su aspecto cambia con cada etapa de la mejora. */
  private drawNet(g: Phaser.GameObjects.Graphics, t: number): void {
    const r = this.stats.net;
    const x = this.px;
    const y = this.py;
    switch (Math.min(4, this.netTier)) {
      case 0: // Red de mano: círculo fino
        g.lineStyle(1.5, 0xffffff, 0.2);
        g.strokeCircle(x, y, r);
        break;
      case 1: // Red de cerco: aro con flotadores
        g.lineStyle(2, 0xffffff, 0.25);
        g.strokeCircle(x, y, r);
        for (let k = 0; k < 8; k++) {
          const a = t * 0.4 + (k / 8) * Math.PI * 2;
          g.fillStyle(0xff7a2f, 0.7);
          g.fillCircle(x + Math.cos(a) * r, y + Math.sin(a) * r, 3.2);
        }
        break;
      case 2: // Red de arrastre: malla visible
        g.lineStyle(1.2, 0xffffff, 0.16);
        for (let k = 0; k < 10; k++) {
          const a = t * 0.2 + (k / 10) * Math.PI;
          g.lineBetween(x + Math.cos(a) * r, y + Math.sin(a) * r, x - Math.cos(a) * r, y - Math.sin(a) * r);
        }
        g.strokeCircle(x, y, r * 0.5);
        g.lineStyle(2.5, 0xffffff, 0.3);
        g.strokeCircle(x, y, r);
        break;
      case 3: { // Red magnética: anillo eléctrico con chispas
        g.lineStyle(2.5, 0x5ff0ff, 0.45 + Math.sin(t * 8) * 0.15);
        g.strokeCircle(x, y, r);
        g.lineStyle(1.5, 0x5ff0ff, 0.6);
        for (let k = 0; k < 4; k++) {
          const a = t * 3 + (k / 4) * Math.PI * 2;
          g.beginPath();
          g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
          for (let j = 1; j <= 3; j++) {
            const aa = a + j * 0.12;
            const rr = r + (Math.random() - 0.5) * 10;
            g.lineTo(x + Math.cos(aa) * rr, y + Math.sin(aa) * rr);
          }
          g.strokePath();
        }
        break;
      }
      default: // Red gigante: doble aro dorado con malla
        g.lineStyle(1, 0xffe9a0, 0.18);
        for (let k = 0; k < 14; k++) {
          const a = (k / 14) * Math.PI;
          g.lineBetween(x + Math.cos(a) * r, y + Math.sin(a) * r, x - Math.cos(a) * r, y - Math.sin(a) * r);
        }
        g.lineStyle(3, 0xffd23f, 0.5);
        g.strokeCircle(x, y, r);
        g.lineStyle(1.5, 0xffd23f, 0.35);
        g.strokeCircle(x, y, r * 0.86);
    }
  }

  private drawRelic(g: Phaser.GameObjects.Graphics, x: number, y: number, id: string, t: number): void {
    const { col, idx } = relicInfo(id);
    const tint = col.id === 'pearl' ? [0xffffff, 0xffc0d8, 0xffe070, 0x9fd0ff, 0x3a3a48][idx % 5] : col.color;
    const pulse = 1 + Math.sin(t * 3) * 0.08;
    if (col.id === 'pearl') {
      // Concha abierta con la perla
      g.fillStyle(0xd890b0);
      g.fillEllipse(x, y + 6, 34, 14);
      g.fillStyle(0xf0b8d0);
      g.slice(x, y + 4, 17, Math.PI, 0, false);
      g.fillPath();
      g.fillStyle(tint);
      g.fillCircle(x, y - 2, 7 * pulse);
      g.fillStyle(0xffffff, 0.9);
      g.fillCircle(x - 2.5, y - 4.5, 2.4);
    } else if (col.id === 'fossil') {
      // Amonites: espiral en piedra
      g.fillStyle(0x8a7a60);
      g.fillCircle(x, y, 14 * pulse);
      g.lineStyle(2.5, 0xf0d8a0, 1);
      g.beginPath();
      for (let k = 0; k <= 30; k++) {
        const a = k * 0.42;
        const r = 1.5 + k * 0.4;
        if (k === 0) g.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
        else g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      g.strokePath();
    } else {
      // Ancla de bronce
      g.lineStyle(4, tint, 1);
      g.lineBetween(x, y - 13 * pulse, x, y + 11);
      g.lineBetween(x - 7, y - 6, x + 7, y - 6);
      g.beginPath();
      g.arc(x, y + 2, 10, 0.2, Math.PI - 0.2, false);
      g.strokePath();
      g.strokeCircle(x, y - 16 * pulse, 3.5);
    }
    // Destellos
    for (let k = 0; k < 3; k++) {
      const a = t * 1.5 + k * 2.1;
      const r = 20 + Math.sin(t * 2 + k) * 3;
      g.fillStyle(0xffffff, 0.5 + 0.5 * Math.sin(t * 4 + k * 2));
      g.fillCircle(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.7, 1.6);
    }
    void COLLECTIONS;
  }

  private addPickup(kind: Pickup['kind'], x: number, y: number, weapon: WeaponKind, value: number): void {
    this.pickups.push({ kind, x, y, t: this.rng.range(0, 6), taken: false, weapon, value });
  }

  // --------------------------------------------------------------------- HUD

  private buildHud(): void {
    this.minimap = this.add.image(0, 0, 'minimap').setOrigin(0).setScrollFactor(0).setDepth(100).setAlpha(0.9);
    this.hudG = this.add.graphics().setScrollFactor(0).setDepth(100);
    this.depthText = text(this, 26, 34, '0 m', 28).setOrigin(0, 0.5).setScrollFactor(0).setDepth(101);
    this.coinText = text(this, GAME_W - 26, 34, '🪙 0', 24, '#ffe066').setOrigin(1, 0.5).setScrollFactor(0).setDepth(101);
    this.weaponText = text(this, 26, GAME_H - 40, '', 20, '#ffffff').setOrigin(0, 0.5).setScrollFactor(0).setDepth(101);
    this.hint = text(this, GAME_W / 2, GAME_H - 220, `${launcherName(this.launcherLvl)} listo\nToca en el momento justo para saltar`, 22)
      .setScrollFactor(0)
      .setDepth(101);
    this.meter = this.add.graphics().setScrollFactor(0).setDepth(101);
    this.minimap.setVisible(false);
    this.bossText = text(this, GAME_W / 2, GAME_H - 126, '', 20, '#ffb03a').setScrollFactor(0).setDepth(101).setVisible(false);
    this.pauseBtn = text(this, 40, 120, '⏸', 30, '#ffffff', false).setScrollFactor(0).setDepth(102);
    // Pausa automática al salir de la app
    const onHide = () => {
      if (document.hidden && !this.paused && this.phase !== 'over' && this.phase !== 'aim') this.openPause();
    };
    document.addEventListener('visibilitychange', onHide);
    this.events.once('shutdown', () => document.removeEventListener('visibilitychange', onHide));
    this.abilBtns = this.abilities.map((def, i) => {
      const { x, y } = abilPos(i);
      return { def, x, y, icon: text(this, x, y, def.icon, 30, '#ffffff', false).setScrollFactor(0).setDepth(102).setVisible(false) };
    });
  }

  private drawHud(): void {
    const g = this.hudG;
    g.clear();
    const hide = this.introT > 0;
    this.depthText.setVisible(!hide);
    this.coinText.setVisible(!hide);
    this.weaponText.setVisible(!hide);
    this.pauseBtn.setVisible(!hide && this.phase !== 'over');
    if (!hide) {
      g.fillStyle(0x000000, 0.35);
      g.fillCircle(40, 120, 24);
    }
    if (hide) for (const b of this.abilBtns) b.icon.setVisible(false);
    if (hide) {
      this.minimap.setVisible(false);
      this.bossText.setVisible(false);
      return;
    }
    const depthM = Math.max(0, Math.floor(this.py / PX_PER_M));
    this.depthText.setText(this.endless ? `${depthM} m · récord ${getSave().best[0] ?? 0}` : `${depthM} / ${this.level.goalM} m`);
    this.coinText.setText(`🪙 ${this.fishCoins + this.enemyCoins + this.chestCoins}`);
    const wd = WEAPONS[this.weapon];
    this.weaponText.setText(this.phase === 'water' ? `${wd.icon} ${wd.name}${this.weapon === 'knife' ? '' : ` ×${this.ammo}`}` : '');

    g.fillStyle(0x000000, 0.35);
    g.fillRoundedRect(12, 12, GAME_W - 24, 72, 18);
    // Oxígeno
    const frac = clamp(this.oxygen / this.stats.oxygen, 0, 1);
    const w = GAME_W - 104;
    g.fillStyle(0x0b2540, 0.95);
    g.fillRoundedRect(62, 58, w, 16, 8);
    const low = frac <= 0.25;
    const col = frac > 0.5 ? 0x5ce1ff : !low ? 0xffc531 : 0xff4d4d;
    g.fillStyle(col, low ? 0.6 + 0.4 * Math.sin(this.time0 * 12) : 1);
    if (frac > 0) g.fillRoundedRect(62, 58, Math.max(16, w * frac), 16, 8);
    g.fillStyle(0xffffff, 0.3);
    if (frac > 0) g.fillRoundedRect(66, 60, Math.max(8, w * frac - 8), 5, 3);
    g.fillStyle(0xbff6ff);
    g.fillCircle(42, 66, 9);
    g.fillStyle(0x0b2540);
    g.fillCircle(42, 66, 5);

    // Minimapa
    if (this.phase === 'water' || this.phase === 'air') {
      const mx = GAME_W - MAP_W - 16;
      const my = 96;
      const cx = clamp(this.px / MAP_SCALE - MAP_W / 2, 0, Math.max(0, this.cave.W / MAP_SCALE - MAP_W));
      const cy = clamp(this.py / MAP_SCALE - MAP_H / 2, 0, Math.max(0, this.cave.H / MAP_SCALE - MAP_H));
      this.minimap.setVisible(true).setCrop(cx, cy, MAP_W, MAP_H).setPosition(mx - cx, my - cy);
      g.lineStyle(2, 0xffffff, 0.6);
      g.strokeRoundedRect(mx - 2, my - 2, MAP_W + 4, MAP_H + 4, 6);
      g.fillStyle(0xff7a2f);
      g.fillCircle(mx + this.px / MAP_SCALE - cx, my + this.py / MAP_SCALE - cy, 3.5);
      const gx = mx + this.cave.goal.x / MAP_SCALE - cx;
      const gy = my + (this.cave.floorY - 20) / MAP_SCALE - cy;
      if (gx >= mx && gx <= mx + MAP_W && gy >= my && gy <= my + MAP_H) {
        g.fillStyle(0xffe066);
        g.fillCircle(gx, gy, 4);
      } else {
        // Flecha hacia la meta
        const a = Math.atan2(gy - (my + MAP_H / 2), gx - (mx + MAP_W / 2));
        const ax = mx + MAP_W / 2 + Math.cos(a) * 62;
        const ay = my + MAP_H / 2 + Math.sin(a) * 62;
        g.fillStyle(0xffe066);
        g.fillTriangle(
          ax + Math.cos(a) * 8, ay + Math.sin(a) * 8,
          ax + Math.cos(a + 2.4) * 6, ay + Math.sin(a + 2.4) * 6,
          ax + Math.cos(a - 2.4) * 6, ay + Math.sin(a - 2.4) * 6,
        );
      }
      for (const p of this.pickups) {
        if (p.taken || p.kind === 'air' || (p.kind === 'relic' && this.sonarT <= 0)) continue;
        const qx = mx + p.x / MAP_SCALE - cx;
        const qy = my + p.y / MAP_SCALE - cy;
        if (qx < mx || qx > mx + MAP_W || qy < my || qy > my + MAP_H) continue;
        g.fillStyle(p.kind === 'chest' ? 0xffd23f : p.kind === 'relic' ? 0xffffff : 0x7dffb0);
        g.fillRect(qx - 1.5, qy - 1.5, 3, 3);
      }
    }

    // Botones de habilidad con su recarga
    this.abilBtns.forEach((btn, i) => {
      const ap = abilPos(i);
      btn.x = ap.x;
      btn.y = ap.y;
      btn.icon.setPosition(ap.x, ap.y).setScale(ap.r / 34);
    });
    for (const btn of this.abilBtns) {
      const show = this.phase === 'water';
      btn.icon.setVisible(show);
      const k = abilPos(0).r / 34;
      if (!show) continue;
      const cd = this.abilCd[btn.def.id];
      const full = btn.def.cd * this.abilMult();
      const active = (btn.def.id === 'dash' && this.dashT > 0) || (btn.def.id === 'sonar' && this.sonarT > 0) || (btn.def.id === 'shield' && this.shieldT > 0);
      g.fillStyle(0x000000, 0.45);
      g.fillCircle(btn.x, btn.y, 36 * k);
      g.fillStyle(active ? 0x7dffb0 : cd > 0 ? 0x2a3a4a : 0x2e86c1, 0.9);
      g.fillCircle(btn.x, btn.y, 32 * k);
      if (cd > 0) {
        g.fillStyle(0x000000, 0.55);
        g.slice(btn.x, btn.y, 32 * k, -Math.PI / 2, -Math.PI / 2 + (cd / full) * Math.PI * 2, false);
        g.fillPath();
      }
      g.lineStyle(3, cd > 0 ? 0x5a6a7a : 0xffffff, 0.8);
      g.strokeCircle(btn.x, btn.y, 34 * k);
      btn.icon.setAlpha(cd > 0 ? 0.5 : 1);
    }
    // Sonar: enemigos y minas en el minimapa
    if (this.sonarT > 0 && this.phase === 'water') {
      const mx = GAME_W - MAP_W - 16;
      const my = 96;
      const cx = clamp(this.px / MAP_SCALE - MAP_W / 2, 0, Math.max(0, this.cave.W / MAP_SCALE - MAP_W));
      const cy = clamp(this.py / MAP_SCALE - MAP_H / 2, 0, Math.max(0, this.cave.H / MAP_SCALE - MAP_H));
      const dot = (x: number, y: number, c: number, r: number) => {
        const qx = mx + x / MAP_SCALE - cx;
        const qy = my + y / MAP_SCALE - cy;
        if (qx < mx || qx > mx + MAP_W || qy < my || qy > my + MAP_H) return;
        g.fillStyle(c, 0.6 + 0.4 * Math.sin(this.time0 * 8));
        g.fillCircle(qx, qy, r);
      };
      for (const e of this.enemies) if (e.state !== 'dead') dot(e.x, e.y, 0xff4d4d, e.def.boss ? 4 : 2.5);
      for (const m of this.mines) if (m.state !== 'gone') dot(m.x, m.y, 0xff9a2a, 2.5);
      for (const p of this.pickups) if (!p.taken && p.kind === 'chest') dot(p.x, p.y, 0xffe066, 4);
    }

    // Vida del jefe
    const b0 = this.boss ?? this.miniBosses.find((m) => m.state !== 'dead' && Math.hypot(m.x - this.px, m.y - this.py) < m.def.aggro) ?? null;
    const b = b0 && b0.state === 'hide' ? null : b0;
    if (b && b.state !== 'dead' && this.phase === 'water' && Math.hypot(b.x - this.px, b.y - this.py) < Math.max(b.def.aggro, 520)) {
      this.bossText.setVisible(true).setText(`👑 ${b.def.name}`);
      const bw = GAME_W - 80;
      g.fillStyle(0x000000, 0.5);
      g.fillRoundedRect(40, GAME_H - 108, bw, 18, 9);
      g.fillStyle(0xff5a3a);
      g.fillRoundedRect(42, GAME_H - 106, Math.max(10, (bw - 4) * clamp(b.hp / b.maxHp, 0, 1)), 14, 7);
    } else {
      this.bossText.setVisible(false);
    }

    // Joystick fijo (siempre visible en el agua)
    if (this.phase === 'water') {
      const c = controls();
      const on = this.joyActive;
      g.lineStyle(3, 0xffffff, on ? 0.4 : 0.22);
      g.strokeCircle(c.joyX, c.joyY, c.joyR);
      g.fillStyle(0xffffff, on ? 0.1 : 0.05);
      g.fillCircle(c.joyX, c.joyY, c.joyR);
      g.fillStyle(0xffffff, on ? 0.34 : 0.18);
      g.fillCircle(c.joyX + (on ? this.joyX : 0) * c.joyR * 0.85, c.joyY + (on ? this.joyY : 0) * c.joyR * 0.85, c.joyR * 0.42);
    }
  }

  // ------------------------------------------------------------------- salto

  private launch(): void {
    const m = (Math.sin(this.meterT * 3.2) + 1) / 2;
    const accuracy = 1 - Math.abs(m - 0.5) * 2;
    this.launchMult = 0.65 + 0.55 * accuracy;
    this.meter.clear();
    const msg = accuracy > 0.85 ? '¡PERFECTO!' : accuracy > 0.55 ? '¡Bien!' : 'Meh...';
    const t = text(this, GAME_W / 2, GAME_H * 0.4, msg, 44, accuracy > 0.85 ? '#ffe066' : '#ffffff').setScrollFactor(0).setDepth(101);
    this.tweens.add({ targets: t, y: t.y - 60, alpha: 0, duration: 1100, onComplete: () => t.destroy() });
    this.hint.setVisible(false);
    const kind = launcherKind(this.launcherLvl);
    audio.launch(kind);
    if (accuracy > 0.85) audio.perfect();
    const power = { trampoline: 420, slingshot: 650, catapult: 780, cannon: 950 }[kind];
    this.vy = -power * (0.75 + 0.25 * this.launchMult);
    this.vx = { trampoline: 110, slingshot: 140, catapult: 190, cannon: 170 }[kind];
    this.phase = 'air';
    if (kind === 'cannon') {
      this.cameras.main.shake(200, 0.01);
      this.splash(this.px, this.py, 0x888888, 25);
    }
  }

  private enterWater(): void {
    this.phase = 'water';
    // Impulso fuerte y duradero hacia abajo: cuanto mejor el lanzador, más lejos llegas sin esfuerzo
    this.boostV = this.stats.launcher * PX_PER_M * this.launchMult;
    this.boostDir = Math.PI / 2;
    this.vx *= 0.3;
    this.vy = 0;
    this.splash(this.px, 0, 0xffffff, 44);
    audio.splash();
    audio.boost();
    this.snow.start();
    if (QUALITY === 'alta') this.bokeh.start();
    this.bubbles.explode(20, this.px, 10);
    if (this.weapon !== 'knife' && !getSettings().aimTip) {
      getSettings().aimTip = true;
      persist();
      this.time.delayedCall(800, () => this.flashHint('Toca la pantalla para disparar\nhacia ese punto', 3200));
    }
    if (this.levelIdx === 0 && !this.endless && !getSettings().tutorialDone) this.startTutorial();
    else if (this.levelIdx === 0) this.flashHint('Usa el joystick de abajo a la izquierda\npara nadar en cualquier dirección', 3000);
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

  /** Disparo hacia el punto tocado (coordenadas de mundo). */
  private queueShot(p: Phaser.Input.Pointer): void {
    const cam = this.cameras.main;
    const x = cam.scrollX + p.x / RES;
    const y = cam.scrollY + p.y / RES;
    this.pendingShot = { x, y };
    this.marks.push({ x, y, t: 0 });
  }

  private startJoy(p: Phaser.Input.Pointer): boolean {
    // Joystick fijo: solo responde en su zona y su centro no se mueve (aunque el dedo se salga, sigue mandando)
    if (!inJoyZone(p.x / RES, p.y / RES)) return false;
    const c = controls();
    this.joyActive = true;
    this.joyPtr = p;
    this.joyOx = c.joyX;
    this.joyOy = c.joyY;
    this.joyX = 0;
    this.joyY = 0;
    return true;
  }

  // ------------------------------------------------------------------ bucle

  update(_t: number, deltaMs: number): void {
    const dt = Math.min(deltaMs / 1000, 0.05);
    if (this.paused) return;
    // Pausa de impacto: congela un instante el mundo en los golpes fuertes
    if (this.hitStop > 0) {
      this.hitStop -= dt;
      this.render(0);
      return;
    }
    // Presentación del jefe: el mundo se detiene y la cámara se acerca a él
    if (this.introT > 0) {
      this.updateIntro(dt);
      this.render(dt * 0.25);
      this.drawHud();
      return;
    }
    this.time0 += dt;

    if (this.phase === 'aim') {
      this.meterT += dt;
      if (BOT.on && this.meterT > 0.6 && Math.abs((Math.sin(this.meterT * 3.2) + 1) / 2 - 0.5) < BOT.launchTol * (0.5 + Math.random())) {
        this.bot = new DiveBot();
        this.launch();
        return;
      }
      this.drawMeter();
      this.py = this.startPos.y + this.boat.y;
      this.facing = 0;
    } else if (this.phase === 'air') {
      this.vy += GRAVITY * dt;
      this.px += this.vx * dt;
      this.py += this.vy * dt;
      this.facing = Math.atan2(this.vy, this.vx);
      this.kick += dt * 3;
      this.kickAmp = 0.3;
      if (this.py >= 0) this.enterWater();
    } else if (this.phase === 'water') {
      this.updateDiver(dt);
      this.updateHazards(dt);
      this.updateWeapons(dt);
    }

    if (this.cave.endless && this.py > this.cave.H - 3200) {
      const r = this.cave.extend();
      this.populate(r.y0, r.y1);
      this.worker?.postMessage({ type: 'init', src: this.cave.rockSource() });
    }
    this.updateFish(dt);
    this.updateEnemies(dt);
    if (this.phase === 'water') this.checkBossFight();
    if (this.tutStep >= 0) this.updateTutorial(dt);
    this.updateCamera(dt);
    this.render(dt);
    this.drawHud();
  }

  private drawMeter(): void {
    const m = (Math.sin(this.meterT * 3.2) + 1) / 2;
    const x = 70;
    const y = GAME_H - 140;
    const w = GAME_W - 140;
    const g = this.meter;
    g.clear();
    g.fillStyle(0x000000, 0.4);
    g.fillRoundedRect(x - 6, y - 6, w + 12, 40, 14);
    g.fillGradientStyle(0xff4d4d, 0x2ecc71, 0xff4d4d, 0x2ecc71, 1);
    g.fillRect(x, y, w / 2, 28);
    g.fillGradientStyle(0x2ecc71, 0xff4d4d, 0x2ecc71, 0xff4d4d, 1);
    g.fillRect(x + w / 2, y, w / 2, 28);
    g.fillStyle(0xffe066);
    g.fillRect(x + w / 2 - 14, y, 28, 28);
    g.fillStyle(0xffffff);
    g.fillRoundedRect(x + m * w - 5, y - 10, 10, 48, 4);
  }

  private updateDiver(dt: number): void {
    // Entrada: joystick o teclado
    let ix = 0;
    let iy = 0;
    const p = this.joyPtr ?? this.input.activePointer;
    if (this.joyActive && p.isDown) {
      let dx = p.x / RES - this.joyOx;
      let dy = p.y / RES - this.joyOy;
      const l = Math.hypot(dx, dy);
      // Más sensibilidad = menos recorrido del dedo para ir a tope
      const R = (controls().joyR * 0.85) / getSettings().sensitivity;
      if (l > R) {
        dx = (dx / l) * R;
        dy = (dy / l) * R;
      }
      this.joyX = dx / R;
      this.joyY = dy / R;
      if (l > 6) {
        ix = this.joyX;
        iy = this.joyY;
      }
    } else {
      this.joyActive = false;
    }
    const k = this.keys;
    if (k.LEFT.isDown || k.A.isDown) ix = -1;
    if (k.RIGHT.isDown || k.D.isDown) ix = 1;
    if (k.UP.isDown || k.W.isDown) iy = -1;
    if (k.DOWN.isDown || k.S.isDown) iy = 1;
    if (BOT.on && this.bot) {
      const o = this.bot.think(this, dt);
      ix = o.ix;
      iy = o.iy;
      if (o.shoot) {
        this.pendingShot = o.shoot;
        this.marks.push({ x: o.shoot.x, y: o.shoot.y, t: 0 });
      }
      if (o.dash && this.abilCd.dash <= 0) this.useAbility('dash');
    }
    const im = Math.min(1, Math.hypot(ix, iy));
    if (im > 1e-3 && Math.hypot(ix, iy) > 1) {
      const l = Math.hypot(ix, iy);
      ix /= l;
      iy /= l;
    }

    if (im > 0.2) {
      this.lastIx = ix;
      this.lastIy = iy;
    }
    const suit = this.stats.suit * PX_PER_M;
    const tx = ix * suit;
    const ty = im > 0.01 ? iy * suit : 8; // sin tocar nada se hunde despacio
    const resp = Math.min(1, dt * 3.5);
    this.vx += (tx - this.vx) * resp;
    this.vy += (ty - this.vy) * resp;

    // El impulso del lanzador decae poco a poco
    this.boostV *= Math.exp(-dt / this.boostTau);
    if (this.boostV < 5) this.boostV = 0;
    // El impulso se puede dirigir con el joystick
    if (im > 0.2 && this.boostV > 0) {
      let da = Math.atan2(iy, ix) - this.boostDir;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      this.boostDir += clamp(da, -2.6 * dt, 2.6 * dt);
    }
    const bx = Math.cos(this.boostDir) * this.boostV;
    const by = Math.sin(this.boostDir) * this.boostV;

    // Corrientes
    let cx = 0;
    let cy = 0;
    let inWall = false;
    for (const c of this.currents) {
      if (this.px > c.x && this.px < c.x + c.w && this.py > c.y && this.py < c.y + c.h) {
        if (c.wall) inWall = true;
        // Bordes suaves
        const ex = Math.min(this.px - c.x, c.x + c.w - this.px) / 40;
        const ey = Math.min(this.py - c.y, c.y + c.h - this.py) / 30;
        const f = Math.min(1, ex, ey);
        cx += c.vx * f;
        cy += c.vy * f;
      }
    }
    // Remolinos: arrastran hacia el centro en espiral
    for (const w of this.whirls) {
      const wx = w.x - this.px;
      const wy = w.y - this.py;
      const d = Math.hypot(wx, wy);
      if (d < w.r && d > 1) {
        const f = (1 - d / w.r) * w.s;
        cx += (wx / d) * f - (wy / d) * f * 0.6;
        cy += (wy / d) * f + (wx / d) * f * 0.6;
      }
    }
    const nowIn = Math.abs(cx) + Math.abs(cy) > 20;
    if (nowIn && !this.inCurrent) audio.current();
    this.inCurrent = nowIn;
    if (cy < 0 && this.vy + by + cy < 5 && iy > 0.3 && !this.hint.visible) this.flashHint('¡La corriente te frena!\nMejora el traje o el lanzador', 1600);

    // Acelerón: un empujón muy rápido en la dirección del joystick
    let dvx = 0;
    let dvy = 0;
    if (this.dashT > 0) {
      this.dashT -= dt;
      // Dentro de una muralla de corriente el agua frena el acelerón: no sirve para saltársela
      const dashV = inWall ? 200 : 560;
      dvx = Math.cos(this.dashDir) * dashV;
      dvy = Math.sin(this.dashDir) * dashV;
      if (inWall && !this.dashHinted && !this.hint.visible) {
        this.dashHinted = true;
        this.flashHint('La corriente frena el acelerón', 1200);
      }
      if (Math.random() < 0.8) this.bubbles.explode(1, this.px - Math.cos(this.dashDir) * 20, this.py - Math.sin(this.dashDir) * 20);
    }
    // Empujón del camarón mantis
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
    const mvx = this.vx + bx + cx + dvx + kx;
    const mvy = this.vy + by + cy + dvy + ky;
    // Subpasos para no atravesar paredes finas cuando vamos muy rápido (impulso)
    const pos = { x: this.px, y: this.py };
    const steps = Math.max(1, Math.ceil((Math.hypot(mvx, mvy) * dt) / 8));
    let n: Pt | null = null;
    for (let k = 0; k < steps; k++) {
      pos.x += (mvx * dt) / steps;
      pos.y += (mvy * dt) / steps;
      n = this.cave.collide(pos, DIVER_R) ?? n;
    }
    // Estampado contra la roca por el golpe: daño extra
    if (n && this.knock && Math.hypot(kx, ky) > 300) {
      this.knock = null;
      this.hurtT = 0;
      this.hurt(5 * this.level.enemyDmg, '¡Contra la pared!', true);
      this.cameras.main.shake(320, 0.02);
      this.bubbles.explode(16, pos.x, pos.y);
      vibrate([80, 30, 80]);
    }
    pos.x = clamp(pos.x, 30, this.cave.W - 30);
    // Las rocas caídas quedan como obstáculo
    for (const b of this.boulders) {
      if (b.state !== 'rest') continue;
      const ox = pos.x - b.x;
      const oy = pos.y - b.y;
      const d = Math.hypot(ox, oy);
      const min = b.r + DIVER_R;
      if (d < min && d > 0.01) {
        pos.x = b.x + (ox / d) * min;
        pos.y = b.y + (oy / d) * min;
      }
    }
    if (n) {
      const d = this.vx * n.x + this.vy * n.y;
      if (d < 0) {
        this.vx -= d * n.x;
        this.vy -= d * n.y;
      }
      if (Math.cos(this.boostDir) * n.x + Math.sin(this.boostDir) * n.y < -0.3) this.boostV *= 0.88;
    }
    this.px = pos.x;
    this.py = Math.max(14, pos.y);

    // Orientación y pataleo
    const sp = Math.hypot(mvx, mvy);
    if (sp > 25) {
      const target = Math.atan2(mvy, mvx);
      let da = target - this.facing;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      this.facing += da * Math.min(1, dt * 7);
    }
    this.kickAmp += ((im > 0.05 ? 0.4 + im * 0.6 : 0.25) - this.kickAmp) * Math.min(1, dt * 4);
    this.kick += dt * (3 + this.kickAmp * 8);
    this.flash = Math.max(0, this.flash - dt * 2.5);
    this.slash = Math.max(0, this.slash - dt * 4);

    this.maxDepthPx = Math.max(this.maxDepthPx, this.py);
    this.oxygen -= dt;
    // Veneno de la medusa: sigue quitando oxígeno un rato
    if (this.poisonT > 0) {
      this.poisonT -= dt;
      this.oxygen -= dt * 0.8;
    }
    this.hurtT = Math.max(0, this.hurtT - dt);
    for (const a of ABILITIES) this.abilCd[a.id] = Math.max(0, this.abilCd[a.id] - dt);
    this.sonarT = Math.max(0, this.sonarT - dt);
    if (this.sonarRing >= 0) this.sonarRing = this.sonarRing + dt * 1.1 > 1 ? -1 : this.sonarRing + dt * 1.1;
    if (this.shieldT > 0) {
      this.shieldT -= dt;
      if (this.shieldT <= 0) this.popShield();
    }
    this.updateDrone(dt);
    if (this.oxygen / this.stats.oxygen < 0.25) {
      this.lowO2Beep -= dt;
      if (this.lowO2Beep <= 0) {
        audio.lowO2();
        this.lowO2Beep = 0.8;
      }
    }

    // Respiración: burbujas del casco
    this.breathT -= dt;
    const headX = this.px + Math.cos(this.facing) * 22;
    const headY = this.py + Math.sin(this.facing) * 22;
    if (this.breathT <= 0) {
      this.bubbles.explode(4, headX, headY - 6);
      this.breathT = 1.4;
    }
    if (this.boostV > 120 && Math.random() < 0.5) this.bubbles.explode(1, this.px - Math.cos(this.facing) * 30, this.py - Math.sin(this.facing) * 30);

    // Pesca
    const r = this.stats.net;
    for (const f of this.fishes) {
      if (f.caught) continue;
      if (Math.abs(f.x - this.px) < r && Math.abs(f.y - this.py) < r && Math.hypot(f.x - this.px, f.y - this.py) < r) this.catchFish(f);
    }
    // Objetos
    for (const pk of this.pickups) {
      if (pk.taken) continue;
      if (Math.hypot(pk.x - this.px, pk.y - this.py) < 38) this.takePickup(pk);
    }
    // Fumarolas y carámbanos
    if (this.hurtT <= 0) {
      for (const v of this.vents) {
        if (Math.abs(this.px - v.x) < 20 && this.py < v.y + 5 && this.py > v.y - v.h) {
          this.hurt(2, '¡Fumarola!');
          break;
        }
      }
    }
    if (this.hurtT <= 0) {
      for (const ic of this.icicles) {
        if (Math.abs(this.px - ic.x) < 12 + DIVER_R * 0.6 && this.py > ic.y - 4 && this.py < ic.y + ic.len + DIVER_R * 0.6) {
          this.hurt(2, '¡Carámbano!');
          break;
        }
      }
    }
    // Medusas
    if (this.hurtT <= 0) {
      for (const j of this.jellies) {
        if (Math.hypot(j.x - this.px, j.y + j.size * 0.4 - this.py) < j.size + 10) {
          this.hurt(3, '¡Medusa!');
          break;
        }
      }
    }

    // Oscuridad y música
    const depthF = this.py / this.cave.goalPx;
    if (this.level.darkness > 0 || this.level.bands || this.inkT > 0 || this.inkWas) {
      // La tinta del pulpo deja casi a ciegas: solo se ve un poco alrededor del buceador
      const ink = this.inkT > 0 ? Math.min(0.93, 0.55 + this.inkT * 0.2) : 0;
      this.inkWas = this.inkT > 0;
      const a = Math.max(this.level.darkness > 0 || this.level.bands ? this.darkAt(Math.max(0, this.py)) : 0, ink);
      // El haz sale de la cabeza y se alarga con la mejora de linterna
      const sc = 0.45 + (this.stats.light - 1) * 0.55;
      const hx = this.px + Math.cos(this.facing) * 20;
      const hy = this.py + Math.sin(this.facing) * 20;
      const cam = this.cameras.main;
      this.dark.clear();
      if (a > 0.01) {
        this.dark.fill(0x000000, a);
        if (ink > 0.3) {
          this.droneLight.setPosition(this.px - cam.scrollX, this.py - cam.scrollY).setScale(1.5);
          this.dark.erase(this.droneLight);
        } else {
          this.lightMask.setPosition(hx - cam.scrollX, hy - cam.scrollY).setRotation(this.facing).setScale(sc);
          this.dark.erase(this.lightMask);
        }
        if (this.drone && this.phase !== 'aim') {
          this.droneLight.setPosition(this.drone.x - cam.scrollX, this.drone.y - cam.scrollY).setScale(1.8 + this.droneLvl * 0.05);
          this.dark.erase(this.droneLight);
        }
      }
      const lt = Math.max(0, this.equip.light);
      this.beamFx.setPosition(hx, hy).setRotation(this.facing).setScale(sc).setAlpha(a * (0.12 + lt * 0.04)).setTint([0xfff0c0, 0xfff8e0, 0xf0f8ff, 0xcfe8ff][lt]);
    }
    audio.setDepth(depthF);

    const goalD = Math.hypot(this.px - this.cave.goal.x, this.py - (this.cave.floorY - 20));
    const bossAlive = this.boss !== null && this.boss.state !== 'dead';
    this.bossHintT = Math.max(0, this.bossHintT - dt);
    if (goalD < 80 && bossAlive) {
      if (this.bossHintT <= 0) {
        this.flashHint('¡Derrota al jefe\npara abrir el cofre!', 1500);
        this.bossHintT = 3;
      }
    } else if (goalD < 80) {
      if (this.arena()) this.enterArena();
      else this.finish('goal');
    }
    else if (this.oxygen <= 0) {
      this.oxygen = 0;
      this.finish('oxygen');
    }
  }

  // ------------------------------------------------------------- habilidades

  private abilMult(): number {
    return this.stats.skills ?? 1;
  }

  private useAbility(id: AbilityId): void {
    const def = ABILITIES.find((a) => a.id === id)!;
    if (!this.abilities.includes(def)) return;
    if (this.abilCd[id] > 0) {
      audio.denied();
      return;
    }
    this.abilCd[id] = def.cd * this.abilMult();
    const dur = def.dur * (1 + ((1 - this.abilMult()) * 4) / 3); // +4 % por nivel
    if (id === 'dash') {
      this.tutDash = true;
      this.dashT = def.dur;
      this.dashHinted = false;
      this.dashDir = Math.hypot(this.lastIx, this.lastIy) > 0.2 ? Math.atan2(this.lastIy, this.lastIx) : this.facing;
      this.boostV = Math.max(0, this.boostV * 0.5);
      audio.dash();
      this.cameras.main.shake(90, 0.004);
    } else if (id === 'sonar') {
      this.sonarT = dur;
      this.sonarRing = 0;
      audio.sonar();
    } else {
      this.shieldT = dur;
      audio.shield();
    }
  }

  private popShield(): void {
    this.shieldT = 0;
    audio.pop();
    this.bubbles.explode(14, this.px, this.py);
  }

  private updateDrone(dt: number): void {
    const d = this.drone;
    if (!d) return;
    // Sigue al buceador, un poco por detrás y por encima
    const tx = this.px - Math.cos(this.facing) * 46;
    const ty = this.py - 34 + Math.sin(this.time0 * 2) * 6;
    d.vx += ((tx - d.x) * 6 - d.vx * 3.2) * dt;
    d.vy += ((ty - d.y) * 6 - d.vy * 3.2) * dt;
    d.x += d.vx * dt;
    d.y += d.vy * dt;
    if (Math.hypot(d.x - this.px, d.y - this.py) > 400) {
      d.x = this.px;
      d.y = this.py - 30;
    }
    // Pesca lo que tenga cerca
    const r = droneNet(this.droneLvl);
    for (const f of this.fishes) {
      if (f.caught) continue;
      if (Math.abs(f.x - d.x) < r && Math.abs(f.y - d.y) < r && Math.hypot(f.x - d.x, f.y - d.y) < r) this.catchFish(f);
    }
    // Aturde al enemigo más cercano
    if (d.zap) {
      d.zap.t -= dt;
      if (d.zap.t <= 0) d.zap = null;
    }
    if (this.droneLvl >= 3) {
      d.zapT -= dt;
      if (d.zapT <= 0) {
        let best: Enemy | null = null;
        let bd = 230;
        for (const e of this.enemies) {
          if (e.state === 'dead' || e.state === 'hide') continue;
          const dd = Math.hypot(e.x - d.x, e.y - d.y);
          if (dd < bd && this.cave.lineOfSight(d.x, d.y, e.x, e.y)) {
            bd = dd;
            best = e;
          }
        }
        if (best) {
          d.zapT = droneZapCd(this.droneLvl);
          d.zap = { x: best.x, y: best.y, t: 0.18 };
          if (!best.def.boss) best.stun = Math.max(best.stun, 0.7);
          this.damage(best, droneZapDmg(this.droneLvl));
          audio.zap();
        } else d.zapT = 0.4;
      }
    }
  }

  // ------------------------------------------------------------- pausa

  private openPause(): void {
    if (this.paused) return;
    this.paused = true;
    this.joyActive = false;
    this.joyPtr = null;
    audio.click();
    this.tweens.pauseAll();
    this.time.paused = true;
    const tp = !!getSettings().creatorTp && !this.endless && this.phase !== 'over';
    const H = tp ? 592 : 520;
    const layer = modal(this, GAME_W - 80, H, GRAD.night, 0x60a5fa, 190);
    this.pauseLayer = layer;
    const top = (GAME_H - H) / 2;
    layer.add(label(this, GAME_W / 2, top + 60, '⏸', 40, '#ffffff', 800));
    layer.add(label(this, GAME_W / 2, top + 112, 'PAUSA', 34, '#ffffff', 900).setLetterSpacing(2));
    const lv = this.endless ? '♾️ Modo infinito' : `${OCEANS[this.level.ocean].icon} ${this.level.name}`;
    layer.add(label(this, GAME_W / 2, top + 148, lv, 15, 'rgba(255,255,255,0.75)', 800));
    const items: [string, () => void, PillOpts][] = [
      ['▶  Continuar', () => this.closePause(), { color: C.ink }],
      ...(tp ? [['🛠  Ir al fondo', () => this.creatorTeleport(), { fill: 0xfde68a, color: '#92400e' }] as [string, () => void, PillOpts]] : []),
      ['⚙️  Ajustes', () => openSettings(this, undefined, 210), { outline: 0xffffff, color: '#ffffff' }],
      ['↻  Reiniciar', () => this.quitTo('Dive'), { outline: 0xffffff, color: '#ffffff' }],
      ['🏠  Salir al menú', () => this.quitTo('Shop'), { outline: 0xffffff, color: '#ffffff' }],
    ];
    items.forEach(([txt, fn, o], i) => layer.add(pill(this, GAME_W / 2, top + 210 + i * 72, GAME_W - 140, 56, txt, fn, { size: 19, ...o })));
    layer.add(label(this, GAME_W / 2, top + H - 24, 'Salir o reiniciar pierde lo conseguido en esta inmersión', 12, 'rgba(255,255,255,0.6)', 700));
    pinToScreen(layer);
  }

  /** Creador: salta al fondo del nivel, justo encima de los guardianes, el jefe o la puerta. */
  private creatorTeleport(): void {
    const c = this.cave;
    let spot: { x: number; y: number } | null = null;
    for (let dy = 420; dy < 1400 && !spot; dy += 40) {
      for (const dx of [0, -80, 80, -160, 160, -240, 240, -320, 320]) {
        const x = c.goal.x + dx;
        const y = c.goalPx - dy;
        if (y > 80 && c.isOpen(x, y, 40)) {
          spot = { x, y };
          break;
        }
      }
    }
    if (!spot) spot = c.randomOpen(new Rng(7), c.goalPx - 900, c.goalPx - 300, 30) ?? { x: c.goal.x, y: c.goalPx - 300 };
    this.closePause();
    if (this.phase !== 'water') {
      this.meter.clear();
      this.hint.setVisible(false);
      this.px = spot.x;
      this.py = spot.y;
      this.enterWater();
    }
    this.boostV = 0;
    this.px = spot.x;
    this.py = spot.y;
    this.vx = 0;
    this.vy = 0;
    this.oxygen = this.stats.oxygen;
    this.cameras.main.setScroll(clamp(this.px - GAME_W / 2, 0, Math.max(0, c.W - GAME_W)), this.py - GAME_H * 0.45);
    this.cameras.main.flash(250, 255, 240, 180);
    audio.boost();
  }

  private closePause(): void {
    this.pauseLayer?.destroy();
    this.pauseLayer = null;
    this.tweens.resumeAll();
    this.time.paused = false;
    // Evita que el toque de "Continuar" active el joystick
    window.setTimeout(() => (this.paused = false), 80);
  }

  private quitTo(scene: 'Dive' | 'Shop'): void {
    this.tweens.resumeAll();
    this.time.paused = false;
    audio.setBoss(false);
    this.scene.start(scene, { level: this.levelIdx });
  }

  // ------------------------------------------------------------- tutorial

  private static TUT = [
    { msg: 'Usa el joystick de abajo a la izquierda\npara nadar en cualquier dirección', icon: '🕹️' },
    { msg: 'Acércate a los peces:\ntu red los atrapa sola', icon: '🐟' },
    { msg: 'Vigila el oxígeno (barra de arriba).\nLas burbujas lo recargan', icon: '🫧' },
    { msg: 'Toca 💨 para dar un acelerón\ny esquivar peligros', icon: '💨' },
    { msg: 'Baja hasta la meta del fondo.\nBusca la pieza escondida: ¡3ª estrella!', icon: '⭐' },
  ];

  private startTutorial(): void {
    this.tutStep = 0;
    this.tutT = 0;
    this.tutStartX = this.px;
    this.tutStartY = this.py;
    const c = this.add.container(GAME_W / 2, 196).setScrollFactor(0).setDepth(110);
    const bg = this.add.graphics();
    bg.fillStyle(0x04122b, 0.85);
    bg.fillRoundedRect(-230, -48, 460, 96, 20);
    bg.lineStyle(3, 0xffe066, 0.9);
    bg.strokeRoundedRect(-230, -48, 460, 96, 20);
    this.tutText = text(this, 20, 0, '', 18, '#ffffff');
    this.tutG = this.add.graphics().setScrollFactor(0).setDepth(109);
    c.add([bg, this.tutText]);
    for (const o of c.list) (o as unknown as { setScrollFactor: (v: number) => void }).setScrollFactor(0);
    this.tutBox = c;
    this.showTutStep();
  }

  private showTutStep(): void {
    const st = DiveScene.TUT[this.tutStep];
    this.tutText.setText(`${st.icon}  ${st.msg}`);
    this.tutBox!.setScale(0.6).setAlpha(0);
    this.tweens.add({ targets: this.tutBox, scale: 1, alpha: 1, duration: 300, ease: 'Back.Out' });
    this.tutT = 0;
  }

  private updateTutorial(dt: number): void {
    if (this.phase !== 'water' || !this.tutBox) return;
    this.tutT += dt;
    const g = this.tutG;
    g.clear();
    const pulse = 0.5 + 0.5 * Math.sin(this.time0 * 6);
    let done = false;
    switch (this.tutStep) {
      case 0: {
        // Dedo que se desliza
        const f = (this.tutT * 0.7) % 1;
        g.fillStyle(0xffffff, 0.7 * (1 - f));
        g.fillCircle(GAME_W / 2 - 60 + f * 120, GAME_H * 0.7 + Math.sin(f * 3) * 20, 18);
        done = Math.hypot(this.px - this.tutStartX, this.py - this.tutStartY) > 160;
        break;
      }
      case 1:
        done = this.fishCount >= 3;
        break;
      case 2:
        g.lineStyle(4, 0xffe066, pulse);
        g.strokeRoundedRect(28, 48, GAME_W - 56, 36, 14);
        done = this.tutT > 4.5;
        break;
      case 3: {
        const b = this.abilBtns.find((x) => x.def.id === 'dash');
        if (!b) {
          done = true;
          break;
        }
        g.lineStyle(5, 0xffe066, pulse);
        g.strokeCircle(b.x, b.y, 44 + pulse * 6);
        done = this.tutDash;
        break;
      }
      case 4:
        done = this.tutT > 5;
        break;
    }
    if (!done) return;
    audio.perfect();
    this.tutStep++;
    if (this.tutStep >= DiveScene.TUT.length) {
      this.tutStep = -1;
      g.clear();
      const box = this.tutBox;
      this.tweens.add({ targets: box, alpha: 0, duration: 400, onComplete: () => box.destroy() });
      this.tutBox = null;
      getSettings().tutorialDone = true;
      persist();
      this.floatText(this.px, this.py - 60, '¡Tutorial completado!', '#7dffb0', 24, 1500);
      return;
    }
    this.showTutStep();
  }

  // --------------------------------------------------------------- jefes

  private checkBossFight(): void {
    // Tema del océano por profundidad (el modo infinito cambia de océano)
    audio.setTheme(bandAt(this.level, Math.max(0, this.py))?.ocean ?? this.level.ocean);
    const bosses = [this.boss, ...this.miniBosses].filter((b): b is Enemy => !!b && b.state !== 'dead' && b.state !== 'hide');
    let near: Enemy | null = null;
    for (const b of bosses) {
      const d = Math.hypot(b.x - this.px, b.y - this.py);
      const R = Math.max(b.def.aggro, 300);
      if (d < R * 0.85 && this.cave.lineOfSight(this.px, this.py, b.x, b.y)) near = b;
      else if (d < R * 1.2 && this.introDone.has(b)) near = near ?? b;
    }
    if (near && !this.introDone.has(near)) this.startIntro(near);
    this.bossFight = !!near;
    audio.setBoss(this.bossFight);
  }

  /** Bot: al llegar a un jefe se da por superado (los jefes ya están probados a mano; aquí se mide el camino). */
  private botSkipBoss(def: EnemyDef, y: number): boolean {
    this.enemyCoins += Math.round(def.coins * this.coinAt(y));
    this.enemyCount++;
    this.finish('goal');
    if (BOT.last) BOT.last.skip = true;
    return true;
  }

  private startIntro(b: Enemy): void {
    if (BOT.on && this.botSkipBoss(b.def, b.y)) {
      b.state = 'dead';
      return;
    }
    this.introDone.add(b);
    this.introBoss = b;
    this.introT = 2.8;
    this.joyActive = false;
    audio.bossIntro();
    vibrate([60, 40, 120]);
    const title = BOSS_TITLES[b.def.kind] ?? [b.def.name.toUpperCase(), ''];
    const mini = this.miniBosses.includes(b);
    // Bandas de cine
    // Capa de pantalla que compensa el zoom de la cámara
    const layer = this.add.container(0, 0).setScrollFactor(0).setDepth(120);
    this.introLayer = layer;
    this.letterbox = [this.add.rectangle(0, -90, GAME_W, 90, 0x000000).setOrigin(0), this.add.rectangle(0, GAME_H, GAME_W, 90, 0x000000).setOrigin(0)];
    layer.add(this.letterbox);
    this.tweens.add({ targets: this.letterbox[0], y: 0, duration: 300 });
    this.tweens.add({ targets: this.letterbox[1], y: GAME_H - 90, duration: 300 });
    const name = text(this, GAME_W / 2, GAME_H * 0.72, title[0], 54, '#ffb03a').setAlpha(0).setScale(1.6);
    const sub = text(this, GAME_W / 2, GAME_H * 0.72 + 50, `${title[1]}${mini ? '\n· minijefe ·' : ''}`, 22, '#ffe8c0', false).setAlpha(0);
    layer.add([name, sub]);
    this.tweens.add({ targets: name, alpha: 1, scale: 1, delay: 450, duration: 350, ease: 'Back.Out', onStart: () => this.cameras.main.shake(300, 0.01) });
    this.tweens.add({ targets: sub, alpha: 1, delay: 800, duration: 400 });
    this.time.delayedCall(2500, () => {
      this.tweens.add({ targets: [name, sub], alpha: 0, duration: 300, onComplete: () => { name.destroy(); sub.destroy(); } });
      this.tweens.add({ targets: this.letterbox[0], y: -90, duration: 300 });
      this.tweens.add({ targets: this.letterbox[1], y: GAME_H, duration: 300, onComplete: () => { layer.destroy(); if (this.introLayer === layer) this.introLayer = null; } });
    });
  }

  private updateIntro(dt: number): void {
    this.introT -= dt;
    const b = this.introBoss!;
    const total = 2.8;
    const el = total - this.introT;
    // Acercar (0–0.6 s), mantener, y volver al buceador (últimos 0.6 s)
    const zIn = Math.min(1, el / 0.6);
    const zOut = Math.min(1, Math.max(0, this.introT) / 0.6);
    const f = Math.min(zIn, zOut);
    const ease = f * f * (3 - 2 * f);
    this.camZoom = 1 + 0.35 * ease;
    const cam = this.cameras.main;
    const vw = GAME_W / this.camZoom;
    const vh = GAME_H / this.camZoom;
    const dx = this.px - GAME_W / 2;
    const dy = this.py - GAME_H * 0.45;
    const bx = b.x - vw / 2;
    const by = b.y - vh / 2;
    cam.setZoom(RES_Z * this.camZoom);
    this.introLayer?.setScale(1 / this.camZoom);
    cam.setScroll(dx + (bx - dx) * ease, dy + (by - dy) * ease);
    b.mouth = 0.5 + 0.4 * Math.sin(el * 8);
    b.flash = el > 0.5 && el < 0.65 ? 0.3 : 0;
    if (this.introT <= 0) {
      this.camZoom = 1;
      cam.setZoom(RES_Z);
      this.introLayer?.setScale(1);
      this.introBoss = null;
    }
  }

  // ----------------------------------------------------------- guardianes

  /** Pulpo de anillos azules: suelta nubes de veneno y se vuelve invisible unos segundos. */
  private blueRingTick(e: Enemy, dt: number, dist: number): void {
    if (e.state === 'dead' || e.state === 'hide') return;
    const engaged = dist < e.def.aggro;
    e.cloudT -= dt;
    if (engaged && e.cloudT <= 0) {
      e.cloudT = e.invisT > 0 ? 2.2 : 3.6;
      this.clouds.push({ x: e.x, y: e.y, r: 10, t: 0, life: 5.5 });
      audio.current();
    }
    if (e.invisT > 0) {
      e.invisT -= dt;
      if (e.invisT <= 0) {
        // Reaparece con un destello de sus anillos
        e.flash = 1;
        e.invisCd = 8;
        audio.growl();
        this.blasts.push({ x: e.x, y: e.y, r: 70, life: 0.35, color: 0x3b82f6 });
      }
    } else if (engaged) {
      e.invisCd -= dt;
      if (e.invisCd <= 0 && e.state === 'chase') {
        e.invisT = 3;
        audio.pop();
        this.bubbles.explode(10, e.x, e.y);
      }
    }
  }

  /** Nutria marina: mantiene la distancia y lanza piedras; tras tres, baja al fondo a por más (y es vulnerable). */
  private otterAI(e: Enemy, dt: number, dx: number, dy: number, dist: number, sees: boolean): { x: number; y: number; face: boolean } {
    const def = e.def;
    const nx = dx / dist;
    const ny = dy / dist;
    e.extend = Math.max(0, e.extend - dt * 2);
    if (e.state === 'recover') {
      // Bucea hasta el suelo, recoge piedras y vuelve
      e.mouth = 0;
      if (e.t <= 0) {
        e.stones = 3;
        e.state = sees ? 'chase' : 'patrol';
        e.cloudT = 0.8;
        this.floatText(e.x, e.y - 40, '🪨🪨🪨', '#ffffff', 18, 900);
      }
      return { x: Math.sin(this.time0 * 2) * 20, y: def.chaseSpeed * 0.8, face: false };
    }
    if (!sees) {
      e.state = 'patrol';
      e.mouth = 0;
      return { x: Math.cos(e.phase * 0.2) * def.speed * 0.6, y: Math.sin(e.phase * 0.15) * 30, face: false };
    }
    if (e.state === 'windup') {
      e.mouth = Math.min(1, e.mouth + dt * 3);
      if (e.t <= 0) {
        // Lanza en parábola sin puntería perfecta: unas veces adonde estás, otras adonde vas, y con algo de desvío
        const T = Math.max(0.5, Math.min(1.2, dist / 430));
        const lead = Math.random() < 0.5 ? 0 : 0.9;
        const tx = this.px + this.vx * T * lead + (Math.random() - 0.5) * 70;
        const ty = this.py + this.vy * T * lead + (Math.random() - 0.5) * 50;
        const g = 320;
        const hx = e.x + Math.cos(e.angle) * def.len * 0.3;
        const hy = e.y - def.h * 0.4;
        this.stones.push({ x: hx, y: hy, vx: (tx - hx) / T, vy: (ty - hy) / T - 0.5 * g * T, dmg: def.damage * e.dmgMult, spin: 0 });
        audio.slash();
        e.extend = 1;
        e.mouth = 0;
        e.stones--;
        e.cloudT = 1.4;
        if (e.stones <= 0) {
          e.state = 'recover';
          e.t = 4.2;
        } else e.state = 'chase';
      }
      return { x: -nx * 30, y: -ny * 30, face: true };
    }
    e.state = 'chase';
    e.mouth = 0;
    e.cloudT -= dt;
    if (e.cloudT <= 0 && e.stones > 0 && dist < def.aggro) {
      e.state = 'windup';
      e.t = 0.45;
    }
    // Se mantiene a media distancia: huye si te acercas, se acerca si te alejas, si no, rodea
    if (dist < 200) return { x: -nx * def.chaseSpeed * 1.2, y: -ny * def.chaseSpeed * 1.2, face: true };
    if (dist > 400) return { x: nx * def.chaseSpeed * 0.8, y: ny * def.chaseSpeed * 0.8, face: true };
    return { x: -ny * def.speed, y: nx * def.speed * 0.6, face: true };
  }

  /** Camarón moteado: rápido; dispara chorros que lo impulsan hacia atrás y, con poca vida, se entierra para curarse. */
  /** Narval: gira como un taladro y embiste en línea recta; si te ensarta, te lleva hasta chocar. Clavado en el hielo, es vulnerable. */
  private narwhalAI(e: Enemy, dt: number, dx: number, dy: number, dist: number, sees: boolean): { x: number; y: number; face: boolean } {
    const def = e.def;
    const ph = e.hp > e.maxHp * 0.5 ? 1 : 2;
    e.spinA = (e.spinA ?? 0) + dt * (e.spin ?? 0) * 26;
    const dirx = Math.cos(e.angle);
    const diry = Math.sin(e.angle);
    const tip = { x: e.x + dirx * def.len * 0.95, y: e.y + diry * def.len * 0.95 };
    // Taladro en marcha
    if (e.state === 'lunge') {
      e.t -= dt;
      e.spin = 1;
      const sp = def.lungeSpeed * (ph === 2 ? 1.12 : 1);
      e.vx = e.ldx * sp;
      e.vy = e.ldy * sp;
      if (Math.random() < 0.7) this.bubbles.explode(1, e.x - dirx * def.len * 0.4, e.y - diry * def.len * 0.4);
      // Te ensarta
      if (!e.carry && this.dashT <= 0 && Math.hypot(tip.x - this.px, tip.y - this.py) < 34 + DIVER_R) {
        e.carry = true;
        if (this.hurtT <= 0) this.hurt(def.damage * e.dmgMult * 0.6, '¡Ensartado!', true);
        this.hurtT = Math.max(this.hurtT, 0.5);
        this.floatText(this.px, this.py - 60, '¡Acelerón para soltarte!', '#ffe066', 16, 1100);
      }
      if (e.carry) {
        if (this.dashT > 0) {
          e.carry = false;
          this.floatText(this.px, this.py - 40, '¡Te sueltas!', '#bff6ff', 18, 800);
        } else {
          this.px = tip.x + e.ldx * 12;
          this.py = tip.y + e.ldy * 12;
          this.vx = e.vx;
          this.vy = e.vy;
        }
      }
      // Choca contra el hielo: el colmillo se queda clavado
      const ahead = { x: e.x + e.ldx * (def.len * 0.95 + 26), y: e.y + e.ldy * (def.len * 0.95 + 26) };
      if (this.cave.sample(ahead.x, ahead.y) > -0.05) {
        e.state = 'stuck';
        e.t = ph === 2 ? 1.6 : 2.0;
        e.vx = 0;
        e.vy = 0;
        this.cameras.main.shake(320, 0.014);
        audio.hit();
        this.blasts.push({ x: ahead.x, y: ahead.y, r: 60, life: 0.4, color: 0xdff6ff });
        this.bubbles.explode(16, ahead.x, ahead.y);
        if (e.carry) {
          e.carry = false;
          this.hurtT = 0;
          this.hurt(def.damage * e.dmgMult * 1.6, '¡Empotrado!', true);
          this.knock = { vx: -e.ldx * 380, vy: -e.ldy * 380, t: 0.5 };
        }
        this.floatText(e.x, e.y - 60, '¡Atascado!', '#ffe066', 20, 900);
      } else if (e.t <= 0) {
        e.state = 'recover';
        e.t = 0.8;
        e.carry = false;
      }
      return { x: e.vx, y: e.vy, face: false };
    }
    e.carry = false;
    if (e.state === 'stuck') {
      // Colmillo clavado: forcejea sin moverse
      e.spin = Math.max(0, (e.spin ?? 0) - dt * 3);
      e.angle += Math.sin(this.time0 * 30) * 0.004;
      if (e.t <= 0) {
        e.state = 'recover';
        e.t = 0.6;
      }
      return { x: 0, y: 0, face: false };
    }
    if (e.state === 'windup') {
      // Empieza a girar cada vez más deprisa, apuntándote
      e.spin = Math.min(1, (e.spin ?? 0) + dt * 1.2);
      if (Math.random() < 0.5) this.bubbles.explode(1, tip.x, tip.y);
      if (e.t <= 0) {
        e.state = 'lunge';
        e.t = def.lungeTime;
        e.ldx = dx / dist;
        e.ldy = dy / dist;
        e.angle = Math.atan2(dy, dx);
        audio.boost();
      }
      return { x: -(dx / dist) * 30, y: -(dy / dist) * 30, face: true };
    }
    e.spin = Math.max(0, (e.spin ?? 0) - dt * 2);
    if (e.state === 'recover') {
      if (e.t <= 0) {
        e.state = 'chase';
        e.cloudT = ph === 2 ? 1.6 : 2.4;
      }
      return { x: -(dx / dist) * def.speed, y: -(dy / dist) * def.speed, face: true };
    }
    if (!sees) {
      e.state = 'patrol';
      return { x: Math.cos(e.phase * 0.2) * def.speed * 0.6, y: Math.sin(e.phase * 0.15) * 30, face: false };
    }
    e.state = 'chase';
    e.cloudT -= dt;
    if (e.cloudT <= 0 && dist < def.attackR && this.cave.lineOfSight(e.x, e.y, this.px, this.py)) {
      e.state = 'windup';
      e.t = ph === 2 ? 0.8 : 1.1;
      audio.growl();
      return { x: 0, y: 0, face: true };
    }
    // Ronda a media distancia
    const want = dist > 340 ? 1 : dist < 220 ? -1 : 0;
    const side = Math.sin(this.time0 * 0.6 + e.phase) > 0 ? 1 : -1;
    return { x: (dx / dist) * def.chaseSpeed * want - (dy / dist) * def.speed * side, y: (dy / dist) * def.chaseSpeed * want + (dx / dist) * def.speed * side, face: true };
  }

  /**
   * Medusa melena de león: deriva despacio intentando quedarse encima de ti, para que su cortina de tentáculos
   * te caiga encima. De vez en cuando contrae la campana y se impulsa; los tentáculos van detrás, arrastrados.
   */
  private lionsManeAI(e: Enemy, dt: number, _dx: number, _dy: number, _dist: number, sees: boolean): { x: number; y: number; face: boolean } {
    const def = e.def;
    const R = def.len * 0.6;
    const tents = e.tents ?? [];
    e.cloudT -= dt;
    const tx = this.px + Math.sin(this.time0 * 0.5) * 60;
    const ty = this.py - 240;
    const ax = tx - e.x;
    const ay = ty - e.y;
    const al = Math.hypot(ax, ay) || 1;
    let tvx = 0;
    let tvy = 0;
    if (e.state === 'windup') {
      // Contrae la campana...
      e.ext = Math.min(1, (e.ext ?? 0) + dt * 2.4);
      if (e.t <= 0) {
        e.state = 'lash';
        e.t = 0.7;
        e.ldx = ax / al;
        e.ldy = ay / al;
        this.bubbles.explode(10, e.x, e.y + R * 0.3);
      }
    } else if (e.state === 'lash') {
      // ...y se impulsa de golpe
      e.ext = Math.max(0, (e.ext ?? 0) - dt * 2.2);
      const sp = 260 * (e.t / 0.7) + 40;
      tvx = e.ldx * sp;
      tvy = e.ldy * sp;
      if (e.t <= 0) {
        e.state = 'chase';
        e.cloudT = e.hp > e.maxHp * 0.5 ? 3.2 : 2.2;
      }
    } else {
      e.state = sees ? 'chase' : 'patrol';
      e.ext = Math.max(0, (e.ext ?? 0) - dt * 1.5);
      const sp = def.chaseSpeed * Math.min(1, al / 140);
      tvx = (ax / al) * sp;
      tvy = (ay / al) * sp + Math.sin(this.time0 * 1.4) * 10;
      if (sees && e.cloudT <= 0 && al > 80) {
        e.state = 'windup';
        e.t = 0.5;
      }
    }
    // Tentáculos: cadenas que cuelgan del borde de la campana y se arrastran con la inercia
    for (let i = 0; i < tents.length; i++) {
      const t = tents[i];
      if (t.regrowT > 0) t.regrowT -= dt;
      else if (t.active < TENT_N) {
        t.regrowT = 0.55;
        const last = t.nodes[t.active - 1];
        t.nodes[t.active] = { x: last.x, y: last.y + 2, ox: last.x, oy: last.y + 2 };
        t.active++;
      }
      const n0 = t.nodes[0];
      n0.x = e.x + (i / (tents.length - 1) - 0.5) * R * 1.6;
      n0.y = e.y + R * 0.12;
      n0.ox = n0.x;
      n0.oy = n0.y;
      // Los tentáculos te buscan: se tienden hacia ti si estás a su alcance (y se cierran si te pegas a la campana)
      const dRoot = Math.hypot(this.px - n0.x, this.py - n0.y);
      const reach = t.seg * t.active * 1.15;
      const close = Math.hypot(this.px - e.x, this.py - e.y) < R * 2.6;
      const seek = dRoot < reach ? (e.state === 'lash' || close ? 260 : 120) : 0;
      for (let k = 1; k < t.active; k++) {
        const q = t.nodes[k];
        const vx = (q.x - q.ox) * 0.9;
        const vy = (q.y - q.oy) * 0.9;
        q.ox = q.x;
        q.oy = q.y;
        q.x += vx + Math.sin(this.time0 * 1.3 + k * 0.45 + i * 1.1) * 0.35;
        q.y += vy + 140 * dt * dt;
        if (seek > 0 && k > 2) {
          const ddx = this.px - q.x;
          const ddy = this.py - q.y;
          const dl = Math.hypot(ddx, ddy) || 1;
          const f = seek * dt * dt * 8 * (k / TENT_N);
          q.x += (ddx / dl) * f;
          q.y += (ddy / dl) * f;
        }
      }
      for (let k = 1; k < t.active; k++) {
        const a = t.nodes[k - 1];
        const q = t.nodes[k];
        const ddx = q.x - a.x;
        const ddy = q.y - a.y;
        const l = Math.hypot(ddx, ddy) || 1;
        q.x = a.x + (ddx / l) * t.seg;
        q.y = a.y + (ddy / l) * t.seg;
        if (this.cave.sample(q.x, q.y) > 0) {
          const nn = this.cave.normal(q.x, q.y);
          q.x += nn.x * 6;
          q.y += nn.y * 6;
        }
      }
      t.pts = t.nodes.slice(0, t.active);
      // Picadura: envenena
      for (let k = 2; k < t.active; k++) {
        if (Math.hypot(t.nodes[k].x - this.px, t.nodes[k].y - this.py) < 10 + DIVER_R) {
          if (this.hurtT <= 0) this.hurt(def.damage * e.dmgMult, '¡Picadura!');
          if (this.poisonT <= 0) this.floatText(this.px, this.py - 64, '¡Envenenado!', '#b6ff7a', 18, 900);
          this.poisonT = 3.5;
          break;
        }
      }
    }
    return { x: tvx, y: tvy, face: false };
  }

  /** Trozos de tentáculo cortados que caen y se desvanecen. */
  private debris: { pts: Pt[]; life: number }[] = [];
  private cutHint = false;

  /** Efecto de taladro alrededor del colmillo del narval. */
  private drawDrill(g: Phaser.GameObjects.Graphics, e: Enemy): void {
    const sp = e.spin ?? 0;
    if (sp < 0.05) return;
    const a = e.angle;
    const ux = Math.cos(a);
    const uy = Math.sin(a);
    const nx = -uy;
    const ny = ux;
    const L = e.def.len;
    const x0 = e.x + ux * L * 0.4;
    const y0 = e.y + uy * L * 0.4;
    const len = L * 0.75;
    const turn = e.spinA ?? 0;
    for (let s = 0; s < 3; s++) {
      g.lineStyle(3, s === 0 ? 0xffffff : 0xbff4ff, 0.75 * sp);
      g.beginPath();
      for (let k = 0; k <= 18; k++) {
        const t = k / 18;
        const r = (1 - t) * 26 * sp + 3;
        const w = Math.sin(t * Math.PI * 5 - turn + (s * Math.PI * 2) / 3);
        const x = x0 + ux * len * t + nx * r * w;
        const y = y0 + uy * len * t + ny * r * w;
        if (k === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.strokePath();
    }
    // Remolino de agua en la punta
    g.lineStyle(2, 0xffffff, 0.35 * sp);
    g.strokeCircle(x0 + ux * len, y0 + uy * len, 8 + Math.sin(turn) * 3);
  }

  /** Trozos de tentáculo cortados, cayendo. */
  private drawDebris(g: Phaser.GameObjects.Graphics, dt: number): void {
    for (const d of this.debris) {
      d.life -= dt;
      for (const q of d.pts) {
        q.y += 30 * dt;
        q.x += Math.sin(this.time0 * 2 + q.y * 0.02) * 6 * dt;
      }
      g.lineStyle(2, 0xffc890, Math.max(0, d.life / 2.2) * 0.8);
      for (let k = 1; k < d.pts.length; k++) g.lineBetween(d.pts[k - 1].x, d.pts[k - 1].y, d.pts[k].x, d.pts[k].y);
    }
    this.debris = this.debris.filter((d) => d.life > 0);
  }

  private cutTentacle(e: Enemy, t: Tentacle, k: number): void {
    // El trozo cortado se suelta y cae
    this.debris.push({ pts: t.nodes.slice(k, t.active).map((q) => ({ x: q.x, y: q.y })), life: 2.2 });
    t.active = k;
    t.regrowT = 3.5;
    const p = t.nodes[k];
    this.bubbles.explode(6, p.x, p.y);
    // La medusa se encoge un poco por el corte
    e.ext = Math.max(e.ext ?? 0, 0.5);
    if (!this.cutHint) {
      this.cutHint = true;
      this.floatText(p.x, p.y - 20, 'Los disparos cortan sus tentáculos', '#ffd8a8', 15, 1600);
    }
  }

  /** ¿Un disparo choca con un tentáculo? Lo corta por ahí. */
  private tentacleCut(x: number, y: number): boolean {
    for (const e of this.enemies) {
      if (e.state === 'dead' || !e.tents) continue;
      for (const t of e.tents) {
        for (let k = 2; k < t.active; k++) {
          if (Math.hypot(t.nodes[k].x - x, t.nodes[k].y - y) < 14) {
            this.cutTentacle(e, t, k);
            return true;
          }
        }
      }
    }
    return false;
  }

  private prawnAI(e: Enemy, dt: number, dx: number, dy: number, dist: number, sees: boolean): { x: number; y: number; face: boolean } {
    const def = e.def;
    const nx = dx / dist;
    const ny = dy / dist;
    // Enterrado: se cura poco a poco (un 15 % como mucho)
    if (e.healT > 0) {
      e.healT -= dt;
      e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.05 * dt);
      if (Math.random() < 0.5) this.bubbles.explode(1, e.x + (Math.random() - 0.5) * 40, e.y + 10);
      if (e.healT <= 0) {
        e.state = 'chase';
        this.blasts.push({ x: e.x, y: e.y, r: 50, life: 0.3, color: 0xe8d8b0 });
      }
      return { x: 0, y: 0, face: false };
    }
    // Con poca vida intenta enterrarse en la arena (dos veces como mucho)
    if (e.state === 'recover') {
      const below = this.cave.sample(e.x, e.y + def.h) > 0;
      if (below) {
        e.healT = 3;
        this.floatText(e.x, e.y - 40, '¡Se entierra!', '#ffe0b0', 18, 900);
      }
      return { x: -nx * 40, y: def.chaseSpeed, face: false };
    }
    if (e.hp < e.maxHp * 0.3 && e.stones > 0) {
      e.stones--;
      e.state = 'recover';
      e.t = 4;
      return { x: 0, y: def.chaseSpeed, face: false };
    }
    if (!sees) {
      e.state = 'patrol';
      return { x: Math.cos(e.phase * 0.2) * def.speed * 0.5, y: Math.sin(e.phase * 0.15) * 30, face: false };
    }
    if (e.state === 'windup') {
      e.mouth = Math.min(1, e.mouth + dt * 4);
      if (e.t <= 0) {
        // Chorro de agua hacia el buceador, y el propio chorro lo lanza hacia atrás
        const hx = e.x + Math.cos(e.angle) * def.len * 0.4;
        const hy = e.y + Math.sin(e.angle) * def.len * 0.4;
        this.jets.push({ x: hx, y: hy, vx: nx * 560, vy: ny * 560, life: 0.8, dmg: def.damage * e.dmgMult });
        e.vx = -nx * 520;
        e.vy = -ny * 520;
        e.mouth = 0;
        e.extend = 1; // coletazo: el abdomen se cierra en C
        e.state = 'chase';
        e.cloudT = 1.3 + Math.random() * 0.6;
        audio.pop();
        this.bubbles.explode(8, hx, hy);
      }
      return { x: -nx * 20, y: -ny * 20, face: true };
    }
    e.state = 'chase';
    e.mouth = 0;
    e.cloudT -= dt;
    if (e.cloudT <= 0 && dist < 380) {
      e.state = 'windup';
      e.t = 0.32;
    }
    // Rápido y escurridizo: se acerca, rodea y vuelve a alejarse
    if (dist > 320) return { x: nx * def.chaseSpeed, y: ny * def.chaseSpeed, face: true };
    if (dist < 150) return { x: -nx * def.chaseSpeed, y: -ny * def.chaseSpeed, face: true };
    const side = Math.sin(this.time0 * 0.9 + e.phase) > 0 ? 1 : -1;
    return { x: -ny * def.speed * side, y: nx * def.speed * side, face: true };
  }

  /** Pulpo del kelp: tentáculo de largo alcance (ver biteReach) y nubes de tinta que ciegan. */
  private inkOctoTick(e: Enemy, dt: number, dist: number): void {
    if (e.state === 'dead') return;
    e.cloudT -= dt;
    if (e.cloudT <= 0 && dist < e.def.aggro) {
      e.cloudT = 7;
      this.inks.push({ x: e.x, y: e.y, r: 20, t: 0, life: 6 });
      // Chorro de huida
      const l = Math.hypot(e.x - this.px, e.y - this.py) || 1;
      e.vx = ((e.x - this.px) / l) * 320;
      e.vy = ((e.y - this.py) / l) * 320;
      e.state = 'recover';
      e.t = 1;
      audio.pop();
      this.bubbles.explode(12, e.x, e.y);
    }
  }

  /** Camarón mantis: un golpe con muchísimo empuje. Si te estampa contra la roca, duele más. */
  private mantisPunch(e: Enemy, dx: number, dy: number, dist: number): void {
    e.extend = 1;
    e.state = 'recover';
    e.t = 1.1;
    audio.bite();
    const nx = dx / dist;
    const ny = dy / dist;
    const fx = e.x + Math.cos(e.angle) * e.def.len * 0.5;
    const fy = e.y + Math.sin(e.angle) * e.def.len * 0.5;
    // Onda de choque (cavitación)
    this.blasts.push({ x: fx, y: fy, r: 60, life: 0.3, color: 0xe0f7ff });
    this.bubbles.explode(14, fx, fy);
    if (dist < e.def.attackR + 30 && this.dashT <= 0) {
      if (this.shieldT > 0) {
        this.hurt(0, '', false); // el escudo se lo come
      } else {
        this.hurt(e.def.damage * e.dmgMult, '¡Puñetazo!', true);
        this.knock = { vx: nx * 980, vy: ny * 980, t: 0.6 };
        this.boostV = 0;
        this.cameras.main.shake(260, 0.016);
        vibrate([60, 20, 40]);
      }
    } else this.cameras.main.shake(120, 0.005);
  }

  private updateHazards(dt: number): void {
    // Nubes de veneno: crecen, flotan un poco y desaparecen
    for (const c of this.clouds) {
      c.t += dt;
      c.r = Math.min(78, c.r + dt * 90);
      c.y -= 6 * dt;
      if (c.t < c.life - 0.6 && this.hurtT <= 0 && Math.hypot(c.x - this.px, c.y - this.py) < c.r * 0.85) this.hurt(1.5, '¡Veneno!');
    }
    this.clouds = this.clouds.filter((c) => c.t < c.life);
    // Piedras de la nutria: caen en parábola y se rompen contra la roca
    for (const st of this.stones) {
      st.vy += 320 * dt;
      st.x += st.vx * dt;
      st.y += st.vy * dt;
      st.spin += dt * 8;
      if (this.hurtT <= 0 && Math.hypot(st.x - this.px, st.y - this.py) < 12 + DIVER_R) {
        this.hurt(st.dmg, '¡Pedrada!', true);
        this.knock = { vx: st.vx * 0.5, vy: st.vy * 0.5, t: 0.3 };
        st.dmg = -1;
      } else if (this.cave.sample(st.x, st.y) > 0 || st.y > this.cave.H) {
        this.bubbles.explode(5, st.x, st.y);
        st.dmg = -1;
      }
    }
    this.stones = this.stones.filter((st) => st.dmg >= 0);
    // Chorros del camarón moteado: empujan con fuerza
    for (const j of this.jets) {
      j.life -= dt;
      j.x += j.vx * dt;
      j.y += j.vy * dt;
      if (this.hurtT <= 0 && Math.hypot(j.x - this.px, j.y - this.py) < 16 + DIVER_R) {
        this.hurt(j.dmg, '¡Chorro!', false);
        this.knock = { vx: j.vx * 0.9, vy: j.vy * 0.9, t: 0.4 };
        j.life = 0;
      } else if (this.cave.sample(j.x, j.y) > 0) j.life = 0;
    }
    this.jets = this.jets.filter((j) => j.life > 0);
    // Tinta: si te metes dentro, te quedas casi a ciegas unos segundos
    this.inkT = Math.max(0, this.inkT - dt);
    for (const c of this.inks) {
      c.t += dt;
      c.r = Math.min(150, c.r + dt * 160);
      if (c.t < c.life - 0.8 && Math.hypot(c.x - this.px, c.y - this.py) < c.r * 0.85) this.inkT = Math.max(this.inkT, 2.6);
    }
    this.inks = this.inks.filter((c) => c.t < c.life);
    for (const m of this.mines) {
      if (m.state === 'gone') continue;
      const d = Math.hypot(m.x - this.px, m.y - this.py);
      if (m.state === 'idle' && d < 85) {
        m.state = 'armed';
        m.t = 0.9;
        audio.lowO2();
      } else if (m.state === 'armed') {
        const before = Math.floor(m.t * 5);
        m.t -= dt;
        if (Math.floor(m.t * 5) !== before && m.t > 0) audio.lowO2();
        if (m.t <= 0) this.detonate(m);
      }
    }
    for (const b of this.boulders) {
      if (b.state === 'wait') {
        if (Math.abs(this.px - b.x) < 90 && this.py > b.y && this.py - b.y < 420) {
          b.state = 'warn';
          b.t = 0.75;
          audio.current();
        }
      } else if (b.state === 'warn') {
        b.t -= dt;
        if (b.t <= 0) b.state = 'fall';
      } else if (b.state === 'fall') {
        b.vy = Math.min(900, b.vy + 950 * dt);
        b.y += b.vy * dt;
        if (this.hurtT <= 0 && Math.hypot(b.x - this.px, b.y - this.py) < b.r + DIVER_R) this.hurt(4, '¡Derrumbe!', true);
        for (const e of this.enemies) if (e.state !== 'dead' && Math.hypot(b.x - e.x, b.y - e.y) < b.r + e.def.r) this.damage(e, 3);
        if (this.cave.sample(b.x, b.y + b.r * 0.8) > 0 || b.y > this.cave.H - 50) {
          b.state = 'rest';
          this.cameras.main.shake(140, 0.006);
          this.bubbles.explode(10, b.x, b.y + b.r);
        }
      }
    }
  }

  private detonate(m: Mine): void {
    if (m.state === 'gone') return;
    m.state = 'gone';
    m.m.visible = false;
    this.explode(m.x, m.y, 130, 4, 0xff8a2a);
    this.cameras.main.shake(300, 0.014);
    if (Math.hypot(m.x - this.px, m.y - this.py) < 400) vibrate(90);
    if (this.hurtT <= 0 && Math.hypot(m.x - this.px, m.y - this.py) < 130) this.hurt(6, '¡Mina!', true);
  }

  private hurt(raw: number, label: string, bite = false): void {
    // Durante el acelerón se esquiva; el escudo absorbe un golpe
    if (this.dashT > 0) return;
    if (this.shieldT > 0) {
      this.shieldT = 0;
      this.hurtT = 0.8;
      this.popShield();
      this.floatText(this.px, this.py - 46, '¡Bloqueado!', '#9fe8ff', 22, 700);
      return;
    }
    this.tookHit = true;
    vibrate(bite ? [40, 30, 70] : 35);
    if (bite) this.hitStop = Math.max(this.hitStop, 0.08);
    // La armadura reduce el daño
    const seconds = Math.round(raw * this.stats.armor * 10) / 10;
    this.oxygen -= seconds;
    if (this.bot) this.bot.stats.hurtBy[label] = (this.bot.stats.hurtBy[label] ?? 0) + seconds;
    this.hurtT = 1.2;
    this.flash = 1;
    if (bite) audio.bite();
    else audio.hurt();
    this.cameras.main.shake(bite ? 260 : 160, bite ? 0.012 : 0.006);
    this.bubbles.explode(12, this.px, this.py);
    this.floatText(this.px, this.py - 46, `${label}\n-${seconds} s O₂`, '#ff8ad8', 20);
  }

  private markSeen(key: string): void {
    if (this.seenNow.has(key)) return;
    this.seenNow.add(key);
    getMeta().seen.push(key);
    this.newSeen++;
  }

  private floatText(x: number, y: number, msg: string, color: string, size: number, dur = 1000): void {
    const t = text(this, x, y, msg, size, color).setDepth(95);
    this.tweens.add({ targets: t, y: y - 50, alpha: 0, duration: dur, onComplete: () => t.destroy() });
  }

  private catchFish(f: Fish): void {
    f.caught = true;
    const m3 = this.fish3d.get(f);
    if (m3) {
      m3.dispose();
      this.fish3d.delete(f);
    }
    const value = Math.round(f.def.value * this.coinAt(f.y));
    this.fishCount++;
    this.fishCoins += value;
    const meta = getMeta();
    meta.fishTotal++;
    this.markSeen(`f:${f.def.name}`);
    if (f.def === GOLD_FISH) audio.gold();
    else audio.catchFish(f.def.value);
    this.bubbles.explode(3, f.x, f.y);
    this.floatText(f.x, f.y - 10, `+${value}`, '#ffe066', f.def === GOLD_FISH ? 26 : 18, 700);
  }

  private takePickup(pk: Pickup): void {
    if (pk.kind === 'chest') {
      pk.taken = true;
      this.chestCoins += pk.value;
      audio.chest();
      vibrate([20, 40, 20, 40, 60]);
      const p = this.add.particles(pk.x, pk.y, 'coin', {
        speed: { min: 100, max: 260 }, angle: { min: 220, max: 320 }, gravityY: 300, scale: { start: 0.9, end: 0.3 }, lifespan: 900, emitting: false,
      });
      p.setDepth(95);
      p.explode(18);
      this.time.delayedCall(1000, () => p.destroy());
      this.floatText(pk.x, pk.y - 40, `¡Tesoro!\n+${pk.value}`, '#ffe066', 24, 1400);
      return;
    }
    pk.taken = true;
    if (pk.kind === 'relic' && pk.relic) {
      const info = relicInfo(pk.relic);
      const had = getMeta().items.includes(pk.relic);
      this.relicsFound.push(pk.relic);
      vibrate([30, 30, 30, 30, 80]);
      audio.gold();
      this.cameras.main.flash(200, 255, 250, 220);
      this.floatText(pk.x, pk.y - 50, `${info.col.icon} ${info.name}${had ? '\n(ya la tenías)' : '\n¡Nueva pieza!'}`, '#fff3b0', 22, 1800);
      return;
    }
    if (pk.kind === 'weapon') {
      // Munición del arma equipada (hasta el doble del cargador)
      const def = WEAPONS[this.equipped];
      const gained = Math.max(1, Math.ceil(this.wMag * 0.5));
      this.ammo = Math.min(this.wMag * 2, this.ammo + gained);
      this.weapon = this.equipped;
      audio.pickup();
      this.floatText(this.px, this.py - 50, `${def.icon} +${gained} munición\n×${this.ammo}`, '#7dffb0', 20, 1400);
    } else {
      this.oxygen = Math.min(this.stats.oxygen, this.oxygen + 6);
      audio.air();
      this.floatText(this.px, this.py - 50, '+6 s O₂', '#9ff0ff', 20);
    }
  }

  // ------------------------------------------------------------------- peces

  private updateFish(dt: number): void {
    const cam = this.cameras.main;
    const top = cam.scrollY - 400;
    const bottom = cam.scrollY + GAME_H + 400;
    for (const f of this.fishes) {
      if (f.caught || f.y < top || f.y > bottom) continue;
      let speed = f.speed;
      if (f.leader && !f.leader.caught) {
        // Banco: sigue al líder manteniendo su sitio
        const tx = f.leader.x + f.ox;
        const ty = f.leader.y + f.oy;
        f.target = Math.atan2(ty - f.y, tx - f.x);
        speed = Math.min(f.speed * 1.4, Math.hypot(tx - f.x, ty - f.y) * 2 + f.speed * 0.6);
      } else {
        f.turnT -= dt;
        if (f.turnT <= 0) {
          f.turnT = this.rng.range(2, 5);
          const base = Math.cos(f.angle) >= 0 ? 0 : Math.PI;
          f.target = base + this.rng.range(-0.45, 0.45) + (this.rng.chance(0.15) ? Math.PI : 0);
        }
        if (Math.abs(f.y - f.homeY) > 120) f.target = Math.atan2(f.homeY - f.y, Math.cos(f.angle) * 80);
      }
      // Los peces dorados huyen del buceador
      const dd = Math.hypot(f.x - this.px, f.y - this.py);
      if (f.def === GOLD_FISH && dd < 170 && this.phase === 'water') {
        f.target = Math.atan2(f.y - this.py, f.x - this.px);
        speed = f.speed * 1.7;
      }
      // Esquivar las paredes mirando hacia delante
      const ahx = f.x + Math.cos(f.angle) * 34;
      const ahy = f.y + Math.sin(f.angle) * 34;
      if (this.cave.sample(ahx, ahy) > -0.25) {
        const n = this.cave.normal(ahx, ahy);
        f.target = Math.atan2(n.y + Math.sin(f.angle) * 0.3, n.x + Math.cos(f.angle) * 0.3);
      }
      let da = f.target - f.angle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      f.angle += da * Math.min(1, dt * 3);
      const pos = { x: f.x + Math.cos(f.angle) * speed * dt, y: f.y + Math.sin(f.angle) * speed * dt };
      this.cave.collide(pos, 6);
      f.x = pos.x;
      f.y = pos.y;
      f.phase += dt * (5 + speed / 14);
    }
    for (const j of this.jellies) {
      j.t += dt;
      j.y = j.baseY + Math.sin(j.t * 0.7) * 26;
      j.x += Math.sin(j.t * 0.3) * 6 * dt;
    }
  }

  // ---------------------------------------------------------------- enemigos

  private updateEnemies(dt: number): void {
    const cam = this.cameras.main;
    const top = cam.scrollY - 700;
    const bottom = cam.scrollY + GAME_H + 700;
    const active = this.phase === 'water';
    for (const e of this.enemies) {
      if (e.y < top || e.y > bottom) continue;
      e.t -= dt;
      e.flash = Math.max(0, e.flash - dt * 4);
      if (e.state === 'dead') {
        e.y -= 30 * dt;
        e.angle += dt * 0.5;
        e.mouth = 0.3;
        continue;
      }
      // Congelado: no se mueve ni ataca
      if (e.freeze > 0) {
        e.freeze -= dt;
        continue;
      }
      if (e.def.move === 'anchored') {
        this.updateEel(e, dt, active);
        continue;
      }
      const def = e.def;
      const dx = this.px - e.x;
      const dy = this.py - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      // Camuflado: quieto y casi invisible hasta que el buceador se acerca; entonces ataca
      if (e.state === 'hide') {
        e.phase += dt * 0.6;
        // El pez roca se descubre cuando llegas a la meta y el cofre no se abre
        const atGoal = def.kind === 'rockfish' && Math.hypot(this.px - this.cave.goal.x, this.py - (this.cave.floorY - 20)) < 170;
        if (active && (dist < def.aggro || atGoal)) {
          if (def.kind === 'rockfish' && !this.introDone.has(e)) {
            e.revealed = true;
            e.state = 'chase';
            // La roca se sacude y suelta polvo y piedrecitas
            this.blasts.push({ x: e.x, y: e.y, r: 110, life: 0.6, color: this.level.biome.rockLight });
            this.bubbles.explode(20, e.x, e.y);
            this.cameras.main.shake(700, 0.01);
            this.flashHint('El cofre no se abre…', 1400);
            this.startIntro(e);
            continue;
          }
          e.revealed = true;
          e.state = 'windup';
          e.t = 0.3;
          e.flash = 0.7;
          audio.growl();
          this.floatText(e.x, e.y - 40, '¡!', '#ff6b6b', 30, 600);
        }
        continue;
      }
      // Tras atacar, si te alejas, vuelve a camuflarse
      if (def.ambush && !def.boss && e.state === 'patrol' && dist > def.aggro * 2.5) {
        e.state = 'hide';
        e.revealed = false;
        continue;
      }
      if (def.kind === 'blueRing' && active) this.blueRingTick(e, dt, dist);
      if (def.kind === 'inkOcto' && active) this.inkOctoTick(e, dt, dist);
      if (def.style === 'mantis') e.extend = Math.max(0, e.extend - dt * 2.5);
      const sees = active && dist < def.aggro && (def.boss || this.cave.lineOfSight(e.x, e.y, this.px, this.py));
      let tvx = 0;
      let tvy = 0;
      let faceDiver = false;
      const stunned = e.stun > 0;
      if (stunned) {
        e.stun -= dt;
        e.mouth = 0.2;
      } else if (def.kind === 'narwhalBoss') {
        const v = this.narwhalAI(e, dt, dx, dy, dist, sees);
        tvx = v.x;
        tvy = v.y;
        faceDiver = v.face;
      } else if (def.kind === 'lionsMane') {
        const v = this.lionsManeAI(e, dt, dx, dy, dist, sees);
        tvx = v.x;
        tvy = v.y;
      } else if (def.kind === 'spotPrawn') {
        const v = this.prawnAI(e, dt, dx, dy, dist, sees);
        tvx = v.x;
        tvy = v.y;
        faceDiver = v.face;
      } else if (def.style === 'otter') {
        const v = this.otterAI(e, dt, dx, dy, dist, sees);
        tvx = v.x;
        tvy = v.y;
        faceDiver = v.face;
      } else if (def.attack === 'spikes') {
        // Pez león: se acerca despacio; sus espinas hacen daño al tocarlo
        if (sees) {
          tvx = (dx / dist) * def.chaseSpeed;
          tvy = (dy / dist) * def.chaseSpeed;
        } else {
          tvx = Math.cos(e.phase * 0.1) * def.speed;
          tvy = Math.sin(e.phase * 0.13) * def.speed * 0.5;
        }
        if (active && this.hurtT <= 0 && dist < def.r + DIVER_R) this.hurt(def.damage * e.dmgMult, `¡${def.name}!`);
      } else {
        switch (e.state) {
          case 'patrol': {
            if (Math.hypot(e.tx - e.x, e.ty - e.y) < 30 || e.t <= 0) {
              if (def.move === 'crawl') {
                e.tx = e.homeX + this.rng.range(-220, 220);
                e.ty = e.y;
              } else {
                const p = this.cave.randomOpen(this.rng, e.homeY - 220, e.homeY + 220, def.r);
                if (p && Math.abs(p.x - e.homeX) < 500) {
                  e.tx = p.x;
                  e.ty = p.y;
                }
              }
              e.t = this.rng.range(3, 6);
            }
            const l = Math.hypot(e.tx - e.x, e.ty - e.y) || 1;
            tvx = ((e.tx - e.x) / l) * def.speed;
            tvy = ((e.ty - e.y) / l) * def.speed;
            e.mouth = Math.max(0, e.mouth - dt * 2);
            if (sees) {
              e.state = 'chase';
              e.lostT = 0;
              // Caza en grupo: avisa a todo el banco
              if (e.group >= 0) for (const o of this.enemies) if (o.group === e.group && o.state === 'patrol') { o.state = 'chase'; o.lostT = 0; }
            }
            break;
          }
          case 'chase': {
            tvx = (dx / dist) * def.chaseSpeed;
            tvy = (dy / dist) * def.chaseSpeed;
            e.mouth = 0.15 + 0.1 * Math.sin(this.time0 * 6);
            if (!sees) e.lostT += dt;
            else e.lostT = 0;
            if (e.lostT > 2.5 || !active) e.state = 'patrol';
            if (dist < def.attackR && sees && this.hurtT <= 0) {
              e.state = 'windup';
              e.t = def.style === 'mantis' ? 0.5 : def.attack === 'charge' ? 0.5 : def.attack === 'zap' ? 0.7 : def.boss ? 0.55 : 0.38;
              audio.growl();
            }
            break;
          }
          case 'windup': {
            tvx = -(dx / dist) * 40;
            tvy = -(dy / dist) * 40;
            faceDiver = true;
            e.mouth = Math.min(def.attack === 'zap' ? 1 : 0.6, e.mouth + dt * 2);
            if (e.t <= 0) {
              if (def.style === 'mantis') {
                this.mantisPunch(e, dx, dy, dist);
              } else if (def.attack === 'zap') {
                // Descarga eléctrica alrededor de la raya
                audio.zap();
                this.blasts.push({ x: e.x, y: e.y, r: def.attackR * 1.15, life: 0.35, color: 0x9ff7ff });
                if (dist < def.attackR * 1.15 && this.hurtT <= 0) this.hurt(def.damage * e.dmgMult, '¡Descarga!');
                e.state = 'recover';
                e.t = 1.4;
              } else {
                e.state = 'lunge';
                e.t = def.lungeTime;
                e.ldx = dx / dist;
                e.ldy = dy / dist;
              }
            }
            break;
          }
          case 'lunge': {
            const sp = def.style === 'plesio' || def.attack === 'grab' ? def.lungeSpeed * 0.5 : def.lungeSpeed;
            tvx = e.ldx * sp;
            tvy = def.move === 'crawl' ? -60 : e.ldy * sp;
            e.vx = tvx;
            e.vy = tvy;
            e.mouth = 1;
            if (def.style === 'plesio' || def.attack === 'grab') e.extend = Math.min(1, e.extend + dt * 4);
            const reach = this.biteReach(e);
            const mx = e.x + Math.cos(e.angle) * reach;
            const my = e.y + Math.sin(e.angle) * reach;
            if (Math.hypot(mx - this.px, my - this.py) < 26 + DIVER_R + (def.boss ? 14 : 0) && this.hurtT <= 0) {
              this.hurt(def.damage * e.dmgMult, `¡${def.name}!`, true);
              e.mouth = 0;
              e.state = 'recover';
              e.t = 1.3;
            } else if (e.t <= 0) {
              e.state = 'recover';
              e.t = 0.9;
            }
            break;
          }
          case 'recover': {
            tvx = -(dx / dist) * def.speed * 1.3;
            tvy = -(dy / dist) * def.speed * 1.3;
            e.mouth = Math.max(0, e.mouth - dt * 3);
            e.extend = Math.max(0, e.extend - dt * 1.5);
            if (e.t <= 0) e.state = sees ? 'chase' : 'patrol';
            break;
          }
          default:
            break;
        }
      }

      if (def.move === 'crawl') {
        // Caminan por el suelo: solo se mueven en horizontal y les afecta la gravedad
        tvy = 0;
        if (e.state !== 'lunge') e.vy += 420 * dt;
      }
      if (e.state !== 'lunge' && def.move !== 'crawl') {
        const ang = Math.atan2(tvy, tvx);
        const ahx = e.x + Math.cos(ang) * (def.len * 0.5);
        const ahy = e.y + Math.sin(ang) * (def.len * 0.5);
        if (this.cave.sample(ahx, ahy) > -0.2) {
          const n = this.cave.normal(ahx, ahy);
          const sp = Math.hypot(tvx, tvy);
          tvx = tvx * 0.4 + n.x * sp * 0.8;
          tvy = tvy * 0.4 + n.y * sp * 0.8;
          if (e.state === 'patrol') e.t = 0;
        }
      }
      if (e.state !== 'lunge') {
        const resp = Math.min(1, dt * (stunned ? 1 : 2.5));
        e.vx += (tvx - e.vx) * resp;
        if (def.move !== 'crawl') e.vy += (tvy - e.vy) * resp;
      }
      // Velocidad limitada y movimiento por subpasos: así nunca atraviesa una pared
      const vmax = e.state === 'lunge' ? def.lungeSpeed * 1.1 : Math.max(def.chaseSpeed, def.speed) * 1.6 + 120;
      const vl = Math.hypot(e.vx, e.vy);
      if (vl > vmax) {
        e.vx *= vmax / vl;
        e.vy *= vmax / vl;
      }
      const pos = { x: e.x, y: e.y };
      const steps = Math.max(1, Math.ceil((Math.hypot(e.vx, e.vy) * dt) / Math.max(6, def.r * 0.4)));
      let hit: Pt | null = null;
      for (let k = 0; k < steps; k++) {
        pos.x += (e.vx * dt) / steps;
        pos.y += (e.vy * dt) / steps;
        hit = this.cave.collide(pos, def.r * 0.75) ?? hit;
      }
      // Dentro del mapa siempre
      pos.x = clamp(pos.x, 40, this.cave.W - 40);
      pos.y = clamp(pos.y, 40, this.cave.floorY - def.r * 0.5);
      if (this.cave.sample(pos.x, pos.y) > 0.3) {
        pos.x = e.x;
        pos.y = e.y;
        e.vx *= -0.3;
        e.vy *= -0.3;
      }
      if (hit) {
        if (e.state === 'lunge' && def.move !== 'crawl') {
          e.state = 'recover';
          e.t = 0.8;
        }
        if (def.move === 'crawl' && hit.y < -0.5) e.vy = Math.min(0, e.vy);
      }
      e.x = pos.x;
      e.y = Math.max(40, pos.y);
      const sp = Math.hypot(e.vx, e.vy);
      let target = faceDiver ? Math.atan2(dy, dx) : sp > 10 ? Math.atan2(e.vy, e.vx) : e.angle;
      if (def.move === 'crawl') target = (faceDiver ? dx : e.vx) >= 0 ? 0 : Math.PI;
      if (stunned) target = e.angle + Math.sin(this.time0 * 20) * 0.3;
      let da = target - e.angle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      e.angle += da * Math.min(1, dt * (e.state === 'lunge' ? 10 : 4));
      e.phase += dt * (3 + sp / 35);
    }
    this.enemies = this.enemies.filter((e) => !(e.state === 'dead' && e.t < -2.5));
  }

  /** Distancia desde el centro hasta la boca (o los tentáculos) al atacar. */
  private biteReach(e: Enemy): number {
    const d = e.def;
    if (d.style === 'plesio') return d.len * (0.72 + e.extend * 0.35);
    if (d.kind === 'inkOcto') return d.len * (0.45 + e.extend * 2.3); // alcance como antes de agrandarlo
    if (d.attack === 'grab') return d.len * (0.45 + e.extend * 0.9);
    if (d.style === 'crab' || d.style === 'isopod') return d.len * 0.55;
    return d.len * 0.45;
  }

  private updateEel(e: Enemy, dt: number, active: boolean): void {
    const out = { x: e.ax + e.anx * e.reach, y: e.ay + e.any * e.reach };
    const dx = this.px - out.x;
    const dy = this.py - out.y;
    const dist = Math.hypot(dx, dy);
    if (e.state === 'hide') {
      e.reach += (18 - e.reach) * Math.min(1, dt * 3);
      e.angle = Math.atan2(e.any, e.anx) + Math.sin(this.time0 * 1.5 + e.homeX) * 0.2;
      e.mouth = 0.2 + 0.2 * Math.sin(this.time0 * 2 + e.homeY);
      if (active && e.t <= 0 && dist < e.def.aggro && this.hurtT <= 0 && this.cave.lineOfSight(out.x, out.y, this.px, this.py)) {
        e.state = 'lunge';
        e.t = e.def.lungeTime;
        e.ldx = dx / dist;
        e.ldy = dy / dist;
        audio.growl();
      }
    } else if (e.state === 'lunge') {
      e.reach = Math.min(e.def.len * 0.9, e.reach + dt * e.def.lungeSpeed);
      const ta = Math.atan2(e.ldy * 0.6 + e.any * 0.4, e.ldx * 0.6 + e.anx * 0.4);
      e.angle = ta;
      e.mouth = 1;
      const hx = e.ax + Math.cos(ta) * e.reach;
      const hy = e.ay + Math.sin(ta) * e.reach;
      if (Math.hypot(hx - this.px, hy - this.py) < 22 + DIVER_R && this.hurtT <= 0) {
        this.hurt(e.def.damage * e.dmgMult, '¡Morena!', true);
        e.state = 'recover';
        e.t = 0.9;
      } else if (e.t <= 0) {
        e.state = 'recover';
        e.t = 0.9;
      }
    } else if (e.state === 'recover') {
      e.reach = Math.max(18, e.reach - dt * 160);
      e.mouth = Math.max(0, e.mouth - dt * 2);
      if (e.t <= 0) {
        e.state = 'hide';
        e.t = 1.2;
      }
    }
    // Posición del cuerpo: la cabeza sale de la grieta, la cola queda dentro de la roca
    const hx = e.ax + Math.cos(e.angle) * e.reach;
    const hy = e.ay + Math.sin(e.angle) * e.reach;
    e.x = hx - Math.cos(e.angle) * e.def.len * 0.5;
    e.y = hy - Math.sin(e.angle) * e.def.len * 0.5;
    e.phase += dt * 4;
  }

  private headOf(e: Enemy): Pt {
    if (e.def.move === 'anchored') return { x: e.x + Math.cos(e.angle) * e.def.len * 0.4, y: e.y + Math.sin(e.angle) * e.def.len * 0.4 };
    return { x: e.x, y: e.y };
  }

  // ------------------------------------------------------------------- armas

  private findTarget(range: number): Enemy | null {
    let best: Enemy | null = null;
    let bd = range;
    for (const e of this.enemies) {
      if (e.state === 'dead') continue;
      if (e.def.move === 'anchored' && e.reach < 40) continue;
      if (e.invisT > 0 || !e.revealed) continue;
      const h = this.headOf(e);
      const d = Math.hypot(h.x - this.px, h.y - this.py) - e.def.r * 0.5;
      if (d < bd && this.cave.lineOfSight(this.px, this.py, h.x, h.y)) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  private updateWeapons(dt: number): void {
    this.weaponCd = Math.max(0, this.weaponCd - dt);
    this.aimHold = Math.max(0, this.aimHold - dt);
    for (const m of this.marks) m.t += dt;
    this.marks = this.marks.filter((m) => m.t < 0.45);
    const def = WEAPONS[this.weapon];
    if (this.aimHold <= 0) this.aim = this.facing;
    // El cuchillo siempre está disponible para defenderse de cerca (automático)
    const knifeTarget = this.findTarget(WEAPONS.knife.range);
    if (this.weaponCd <= 0 && knifeTarget && !this.pendingShot) {
      const h = this.headOf(knifeTarget);
      if (Math.hypot(h.x - this.px, h.y - this.py) < WEAPONS.knife.range + knifeTarget.def.r) {
        this.slash = 1;
        this.weaponCd = WEAPONS.knife.cooldown;
        this.aim = Math.atan2(h.y - this.py, h.x - this.px);
        this.aimHold = 0.3;
        audio.slash();
        this.damage(knifeTarget, 1);
        return;
      }
    }
    // Las armas a distancia disparan solo donde toca el jugador
    const shot = this.pendingShot;
    if (!shot || this.weaponCd > 0) return;
    this.pendingShot = null;
    if (this.weapon === 'knife') return;
    if (this.ammo <= 0) {
      audio.denied();
      this.floatText(this.px, this.py - 40, 'Sin munición', '#ffb0b0', 16, 700);
      return;
    }
    // Pequeña ayuda de puntería (~12°) solo hacia enemigos visibles
    let ang0 = Math.atan2(shot.y - this.py, shot.x - this.px);
    let target: Enemy | null = null;
    let bestDa = 0.21;
    for (const e of this.enemies) {
      if (e.state === 'dead' || e.invisT > 0 || !e.revealed || (e.def.move === 'anchored' && e.reach < 40)) continue;
      const h = this.headOf(e);
      const d = Math.hypot(h.x - this.px, h.y - this.py);
      if (d > def.range + 60) continue;
      let da = Math.atan2(h.y - this.py, h.x - this.px) - ang0;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      if (Math.abs(da) < bestDa && this.cave.lineOfSight(this.px, this.py, h.x, h.y)) {
        bestDa = Math.abs(da);
        target = e;
      }
    }
    if (target) {
      const th = this.headOf(target);
      ang0 = Math.atan2(th.y - this.py, th.x - this.px);
    }
    this.aim = ang0;
    this.aimHold = 0.6;
    const h = target ? this.headOf(target) : { x: this.px + Math.cos(ang0) * def.range, y: this.py + Math.sin(ang0) * def.range };
    // El disparo sale de la boca del arma, con retroceso, fogonazo y burbujas
    this.diver3d.fire();
    const mz = this.diver3d.muzzle();
    const gx = mz.x;
    const gy = mz.y;
    const ang = Math.atan2(h.y - gy, h.x - gx);
    this.blasts.push({ x: gx, y: gy, r: this.weapon === 'torpedo' ? 34 : 20, life: 0.18, color: def.color });
    this.bubbles.explode(this.weapon === 'torpedo' ? 10 : 5, gx, gy);
    if (this.weapon === 'torpedo') this.cameras.main.shake(90, 0.004);
    const shoot = (a: number, kind: WeaponKind) =>
      this.shots.push({
        kind, x: gx, y: gy, vx: Math.cos(a) * def.speed, vy: Math.sin(a) * def.speed, life: (def.range / def.speed) * (kind === 'torpedo' ? 1.8 : 1),
        stuck: 0, dmg: this.wDmg, hit: new Set(), target: kind === 'torpedo' ? target : null,
      });
    if (this.weapon === 'trident' && !target) {
      // Sin nadie en la mira: el rayo se pierde en el agua
      this.bolts.push({ pts: this.jagged({ x: gx, y: gy }, h), life: 0.2 });
      audio.zap();
    } else if (this.weapon === 'trident' && target) {
      // Rayo en cadena
      const hit: Enemy[] = [target];
      let last = target;
      for (let k = 0; k < 2; k++) {
        let nb: Enemy | null = null;
        let nd = 170;
        for (const e of this.enemies) {
          if (e.state === 'dead' || hit.includes(e)) continue;
          const d = Math.hypot(e.x - last.x, e.y - last.y);
          if (d < nd) {
            nd = d;
            nb = e;
          }
        }
        if (!nb) break;
        hit.push(nb);
        last = nb;
      }
      let from: Pt = { x: gx, y: gy };
      for (const e of hit) {
        const to = this.headOf(e);
        this.bolts.push({ pts: this.jagged(from, to), life: 0.25 });
        from = to;
        this.damage(e, this.wDmg);
        e.stun = Math.max(e.stun, 0.5);
      }
      audio.zap();
      this.cameras.main.flash(80, 120, 220, 255);
    } else if (this.weapon === 'triple') {
      for (const s of [-0.16, 0, 0.16]) shoot(ang + s, 'triple');
      audio.shoot();
      vibrate(12);
    } else {
      shoot(ang, this.weapon);
      if (this.weapon === 'bubble') audio.air();
      else audio.shoot();
      vibrate(12);
    }
    this.ammo--;
    this.weaponCd = this.wCd;
    if (this.ammo <= 0) {
      this.weapon = 'knife';
      this.floatText(this.px, this.py - 50, 'Sin munición', '#ffffff', 18);
    }
  }

  private jagged(a: Pt, b: Pt): Pt[] {
    const pts: Pt[] = [a];
    const n = 7;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l = Math.hypot(dx, dy) || 1;
    for (let k = 1; k < n; k++) {
      const t = k / n;
      const off = (Math.random() - 0.5) * 26;
      pts.push({ x: a.x + dx * t - (dy / l) * off, y: a.y + dy * t + (dx / l) * off });
    }
    pts.push(b);
    return pts;
  }

  private damage(e: Enemy, dmg: number): void {
    if (e.state === 'dead') return;
    if (e.def.style === 'otter' && e.state === 'recover') dmg *= 1.5;
    if (e.def.kind === 'narwhalBoss' && e.state === 'stuck') dmg *= 2; // con el colmillo clavado en el hielo
    if (e.def.kind === 'spotPrawn' && e.healT > 0) {
      // Pillado mientras se entierra: sale disparado sin terminar de curarse
      e.healT = 0;
      e.state = 'chase';
      this.floatText(e.x, e.y - 40, '¡Pillado!', '#ffe066', 18, 700);
    } // buscando piedras en el fondo: vulnerable
    if (e.def.kind === 'inkOcto' && e.hp - dmg > 0 && Math.floor((e.hp - dmg) / (e.maxHp / 3)) < Math.floor(e.hp / (e.maxHp / 3))) e.cloudT = 0; // suelta tinta al perder un tercio de vida
    if (dmg >= 1.5 || e.def.boss) this.hitStop = Math.max(this.hitStop, e.def.boss ? 0.05 : 0.04);
    e.revealed = true;
    if (e.group >= 0) for (const o of this.enemies) if (o.group === e.group && o.state === 'patrol') o.state = 'chase';
    e.hp -= dmg;
    e.flash = 1;
    const h = this.headOf(e);
    if (e.hp > 0) {
      audio.hit();
      if (!e.def.boss && e.def.move !== 'anchored' && e.state !== 'windup') {
        e.state = 'recover';
        e.t = 0.6;
        const l = Math.hypot(e.x - this.px, e.y - this.py) || 1;
        e.vx = ((e.x - this.px) / l) * 260;
        e.vy = ((e.y - this.py) / l) * 260;
      } else if (e.def.move === 'anchored') {
        e.state = 'recover';
        e.t = 0.6;
      }
      if (!e.def.boss) this.floatText(h.x, h.y - 30, '♥'.repeat(Math.max(0, Math.ceil(e.hp))), '#ff6b6b', 18, 700);
      return;
    }
    e.state = 'dead';
    e.t = 0;
    e.freeze = 0;
    e.stun = 0;
    audio.kill();
    this.hitStop = Math.max(this.hitStop, e.def.boss ? 0.3 : 0.07);
    vibrate(e.def.boss ? [80, 40, 160] : 25);
    const meta = getMeta();
    meta.killTotal++;
    meta.kills[e.def.kind] = (meta.kills[e.def.kind] ?? 0) + 1;
    this.markSeen(`e:${e.def.kind}`);
    if (e.def.boss && !meta.bosses.includes(e.def.kind)) meta.bosses.push(e.def.kind);
    const coins = Math.round(e.def.coins * this.coinAt(e.y));
    this.enemyCount++;
    this.enemyCoins += coins;
    this.bubbles.explode(e.def.boss ? 40 : 16, h.x, h.y);
    this.floatText(h.x, h.y - 30, `${e.def.boss ? '👑 ' : ''}¡Derrotado!\n+${coins}`, '#7dffb0', e.def.boss ? 30 : 22, 1500);
    if (e.def.boss) {
      this.cameras.main.flash(400, 255, 240, 160);
      this.cameras.main.shake(500, 0.012);
      audio.goal();
      this.flashHint('¡El cofre está abierto!', 2000);
    }
  }

  private explode(x: number, y: number, r: number, dmg: number, color: number): void {
    this.blasts.push({ x, y, r, life: 0.45, color });
    audio.bite();
    this.cameras.main.shake(220, 0.01);
    this.bubbles.explode(18, x, y);
    for (const e of this.enemies) {
      if (e.state === 'dead') continue;
      const h = this.headOf(e);
      if (Math.hypot(h.x - x, h.y - y) < r + e.def.r) this.damage(e, dmg);
    }
  }

  private updateShots(dt: number): void {
    for (const s of this.shots) {
      if (s.stuck > 0) {
        s.stuck -= dt;
        if (s.stuck <= 0) s.life = 0;
        continue;
      }
      s.life -= dt;
      // El torpedo persigue a su objetivo
      if (s.kind === 'torpedo' && s.target && s.target.state !== 'dead') {
        const h = this.headOf(s.target);
        const want = Math.atan2(h.y - s.y, h.x - s.x);
        let cur = Math.atan2(s.vy, s.vx);
        let da = want - cur;
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        cur += clamp(da, -3.5 * dt, 3.5 * dt);
        const sp = Math.min(760, Math.hypot(s.vx, s.vy) + 500 * dt);
        s.vx = Math.cos(cur) * sp;
        s.vy = Math.sin(cur) * sp;
        if (Math.random() < 0.6) this.bubbles.explode(1, s.x - s.vx * 0.03, s.y - s.vy * 0.03);
      }
      if (s.kind === 'bubble') {
        s.vx *= 1 - dt * 0.8;
        s.vy = s.vy * (1 - dt * 0.8) - 30 * dt;
      }
      // Subpasos: a alta velocidad no atraviesa paredes ni enemigos
      const steps = Math.max(1, Math.ceil((Math.hypot(s.vx, s.vy) * dt) / 12));
      for (let st = 0; st < steps && s.life > 0 && s.stuck <= 0; st++) {
        s.x += (s.vx * dt) / steps;
        s.y += (s.vy * dt) / steps;
        const hitMine = this.mines.find((m) => m.state !== 'gone' && Math.hypot(m.x - s.x, m.y - s.y) < 24);
        if (hitMine) {
          getMeta().minesShot++;
          this.detonate(hitMine);
          s.life = 0;
          break;
        }
        if (this.cave.sample(s.x, s.y) > 0) {
          if (s.kind === 'torpedo') {
            this.explode(s.x, s.y, 90, 2, 0xff8a2a);
            s.life = 0;
          } else if (s.kind === 'bubble' || s.kind === 'ice') {
            s.life = 0;
            this.bubbles.explode(4, s.x, s.y);
          } else {
            s.stuck = 0.8; // se clava en la roca
          }
          break;
        }
        if (this.tentacleCut(s.x, s.y)) {
          s.life = 0;
          break;
        }
        for (const e of this.enemies) {
          if (e.state === 'dead' || s.hit.has(e)) continue;
          const h = this.headOf(e);
          const r = e.def.move === 'anchored' ? 20 : e.def.r + 8;
          if (Math.hypot(s.x - h.x, s.y - h.y) < r || (e.def.move !== 'anchored' && this.alongBody(e, s.x, s.y))) {
            s.hit.add(e);
            if (s.kind === 'torpedo') {
              this.damage(e, s.dmg);
              this.explode(s.x, s.y, 90, 2, 0xff8a2a);
              s.life = 0;
            } else {
              this.damage(e, s.dmg);
              if (s.kind === 'bubble') {
                e.stun = Math.max(e.stun, 0.8);
                const l = Math.hypot(s.vx, s.vy) || 1;
                // Empuje según el tamaño: a los jefes apenas los mueve
                const push = e.def.boss ? 40 : 320 / Math.max(1, e.def.r / 24);
                e.vx += (s.vx / l) * push;
                e.vy += (s.vy / l) * push;
                this.bubbles.explode(6, s.x, s.y);
              } else if (s.kind === 'ice') {
                e.freeze = Math.max(e.freeze, 2.2);
                this.blasts.push({ x: s.x, y: s.y, r: 40, life: 0.3, color: 0xbff4ff });
              }
              // La ballesta atraviesa y sigue
              if (s.kind !== 'crossbow') s.life = 0;
            }
            if (s.life <= 0) break;
          }
        }
      }
    }
    this.shots = this.shots.filter((s) => s.life > 0 || s.stuck > 0);
    for (const b of this.bolts) b.life -= dt;
    this.bolts = this.bolts.filter((b) => b.life > 0);
    for (const b of this.blasts) b.life -= dt;
    this.blasts = this.blasts.filter((b) => b.life > 0);
  }

  /** ¿El punto toca el cuerpo alargado del enemigo? */
  private alongBody(e: Enemy, x: number, y: number): boolean {
    const ca = Math.cos(e.angle);
    const sa = Math.sin(e.angle);
    const lx = (x - e.x) * ca + (y - e.y) * sa;
    const ly = -(x - e.x) * sa + (y - e.y) * ca;
    return Math.abs(lx) < e.def.len * 0.45 && Math.abs(ly) < e.def.h * 0.5;
  }

  // ------------------------------------------------------------------ cámara

  private updateCamera(dt: number): void {
    const cam = this.cameras.main;
    if (this.phase === 'aim') return;
    const look = this.phase === 'water' ? 0.25 : 0.1;
    const tvx = this.phase === 'water' ? this.vx + Math.cos(this.boostDir) * this.boostV : 0;
    const tvy = this.phase === 'water' ? this.vy + Math.sin(this.boostDir) * this.boostV : this.vy;
    const tx = this.px - GAME_W / 2 + clamp(tvx * look, -120, 120);
    const ty = this.py - GAME_H * 0.45 + clamp(tvy * look, -160, 200);
    const k = Math.min(1, dt * 5);
    let sx = cam.scrollX + (tx - cam.scrollX) * k;
    let sy = cam.scrollY + (ty - cam.scrollY) * k;
    sx = clamp(sx, 0, Math.max(0, this.cave.W - GAME_W));
    sy = clamp(sy, -1400, this.cave.H - GAME_H);
    cam.setScroll(sx, sy);
  }

  // ------------------------------------------------------------------ dibujo

  private glow(x: number, y: number, r: number, col: number, a: number): void {
    const g = this.glowG;
    // Dos anillos bastan y cuestan la mitad que cuatro
    g.fillStyle(col, a * 0.3);
    g.fillCircle(x, y, r);
    g.fillStyle(col, a * 0.45);
    g.fillCircle(x, y, r * 0.5);
  }

  private render(dt: number): void {
    const cam = this.cameras.main;
    const top = cam.scrollY;
    const bottom = top + GAME_H;
    const left = cam.scrollX;
    const right = left + GAME_W;
    const vis = (x: number, y: number, m: number) => x > left - m && x < right + m && y > top - m && y < bottom + m;
    const t = this.time0;
    const dark = this.darkAt(Math.max(0, this.py));

    this.updateTiles(left, top);
    this.glowG.clear();
    this.world3d.syncCamera(left, top, this.camZoom);
    this.world3dBack.syncCamera(left, top, this.camZoom);
    {
      // Luz del entorno: se apaga con la oscuridad; la lámpara del casco ilumina alrededor
      const w = this.world3d;
      w.hemi.intensity = 0.8 * (1 - dark * 0.8);
      w.sun.intensity = 0.95 * (1 - dark * 0.9);
      w.lamp.position.set(this.px + Math.cos(this.facing) * 60, -this.py - Math.sin(this.facing) * 60, 80);
      w.lamp.intensity = dark > 0.1 ? 2.6 * dark : 0;
      w.lamp.distance = 300 * (0.45 + (this.stats.light - 1) * 0.55) + 120;
      w.lamp.decay = 0;
      // Los modelos se tiñen con el agua de alrededor y reciben su luz en los bordes
      const bm = bandAt(this.level, Math.max(0, this.py))?.biome ?? this.level.biome;
      w.setWater(this.waterAt(Math.max(0, this.py)), mix(bm.surface, 0xffffff, 0.45 - dark * 0.3));
      const wb = this.world3dBack;
      wb.hemi.intensity = w.hemi.intensity;
      wb.sun.intensity = w.sun.intensity;
      wb.hemi.color.copy(w.hemi.color);
      wb.hemi.groundColor.copy(w.hemi.groundColor);
      (wb.scene.fog as THREE.Fog).color.copy((w.scene.fog as THREE.Fog).color);
    }
    this.renderBackground(left, top, t);

    // Olas
    if (top < 80) {
      const g = this.waves;
      g.clear();
      const pts: Phaser.Geom.Point[] = [];
      for (let x = Math.floor(left / 12) * 12 - 12; x <= right + 12; x += 12) {
        pts.push(new Phaser.Geom.Point(x, Math.sin(x * 0.03 + t * 2.2) * 5 + Math.sin(x * 0.07 - t * 1.3) * 2));
      }
      g.fillStyle(this.level.biome.surface);
      g.fillPoints([...pts, new Phaser.Geom.Point(right + 12, 40), new Phaser.Geom.Point(left - 12, 40)], true);
      g.lineStyle(3, 0xffffff, 0.75);
      g.strokePoints(pts);
    }

    // Decoración que se mece
    this.decorG.clear();
    this.cave.drawDynamic(this.decorG, top, bottom, t);

    // Corrientes: líneas que fluyen
    const cg = this.currentG;
    cg.clear();
    for (const c of this.currents) {
      if (c.x + c.w < left || c.x > right || c.y + c.h < top || c.y > bottom) continue;
      const up = Math.abs(c.vx) < 1;
      const col = c.vy > 0 ? 0xb4ffcf : up ? 0x8ff0ff : 0xd8ffb4;
      cg.fillStyle(col, 0.06);
      cg.fillRoundedRect(c.x, c.y, c.w, c.h, 30);
      for (let k = 0; k < 18; k++) {
        const fx = ((k * 97.3) % 1) * 0 + ((k * 53) % 100) / 100;
        const fy = ((k * 37) % 100) / 100;
        const len = 18 + (k % 4) * 6;
        cg.lineStyle(2, 0xffffff, 0.22);
        if (up) {
          const speed = c.vy;
          const yy = c.y + ((((fy * c.h + speed * t * 1.2) % c.h) + c.h) % c.h);
          const xx = c.x + 12 + fx * (c.w - 24);
          cg.lineBetween(xx, yy, xx, yy - Math.sign(speed) * len);
        } else {
          const xx = c.x + ((((fx * c.w + c.vx * t * 1.2) % c.w) + c.w) % c.w);
          const yy = c.y + 10 + fy * (c.h - 20);
          cg.lineBetween(xx, yy, xx - Math.sign(c.vx) * len, yy);
        }
      }
    }

    // Fumarolas: columnas de burbujas calientes
    for (const v of this.vents) {
      if (!vis(v.x, v.y - v.h / 2, v.h)) continue;
      for (let k = 0; k < 10; k++) {
        const f = ((t * 0.9 + k / 10 + v.phase) % 1);
        const yy = v.y - f * v.h;
        const xx = v.x + Math.sin(t * 3 + k * 1.7) * 6 * f;
        cg.lineStyle(1.5, 0xffd2a0, 0.7 * (1 - f));
        cg.strokeCircle(xx, yy, 2 + f * 5);
      }
      cg.fillStyle(0xff8a3a, 0.08);
      cg.fillRect(v.x - 18, v.y - v.h, 36, v.h);
      this.glow(v.x, v.y - 6, 40, 0xff6a1a, 0.45 + Math.sin(t * 5 + v.phase) * 0.1);
    }
    // Tinta del pulpo: nubes muy oscuras
    for (const c of this.inks) {
      if (!vis(c.x, c.y, c.r + 20)) continue;
      const fade = Math.min(1, (c.life - c.t) / 0.8) * Math.min(1, c.t / 0.25);
      for (let k = 0; k < 7; k++) {
        const a = k * 0.9 + c.t * 0.4;
        cg.fillStyle(k % 2 ? 0x0b0614 : 0x1e1033, 0.5 * fade);
        cg.fillCircle(c.x + Math.cos(a) * c.r * 0.45, c.y + Math.sin(a) * c.r * 0.35, c.r * 0.55);
      }
    }
    // Chorros del camarón
    for (const j of this.jets) {
      const a = Math.atan2(j.vy, j.vx);
      for (let k = 0; k < 5; k++) {
        cg.fillStyle(0xe8f8ff, 0.7 - k * 0.12);
        cg.fillCircle(j.x - Math.cos(a) * k * 9, j.y - Math.sin(a) * k * 9, 6 - k);
      }
    }
    // Piedras de la nutria
    for (const st of this.stones) {
      cg.fillStyle(0x6b7078);
      cg.fillCircle(st.x, st.y, 9);
      cg.fillStyle(0xa4aab2);
      cg.fillCircle(st.x - 3 + Math.cos(st.spin) * 1.5, st.y - 3 + Math.sin(st.spin) * 1.5, 3.5);
    }
    // Nubes de veneno del pulpo de anillos azules
    for (const c of this.clouds) {
      if (!vis(c.x, c.y, c.r + 20)) continue;
      const fade = Math.min(1, (c.life - c.t) / 0.6) * Math.min(1, c.t / 0.3);
      for (let k = 0; k < 6; k++) {
        const a = k * 1.05 + c.t * 0.6;
        cg.fillStyle(k % 2 ? 0x7c3aed : 0x22c55e, 0.16 * fade);
        cg.fillCircle(c.x + Math.cos(a) * c.r * 0.4, c.y + Math.sin(a) * c.r * 0.3, c.r * 0.6);
      }
      cg.fillStyle(0xa855f7, 0.12 * fade);
      cg.fillCircle(c.x, c.y, c.r * 0.5);
      cg.lineStyle(1.5, 0xd8b4fe, 0.35 * fade);
      for (let k = 0; k < 4; k++) {
        const f = (c.t * 0.8 + k / 4) % 1;
        cg.strokeCircle(c.x + Math.sin(k * 2 + c.t) * c.r * 0.5, c.y + c.r * 0.4 - f * c.r, 2 + f * 3);
      }
    }
    // Remolinos
    for (const w of this.whirls) {
      if (!vis(w.x, w.y, w.r)) continue;
      for (let arm = 0; arm < 3; arm++) {
        cg.lineStyle(3, 0xdffcff, 0.42);
        cg.beginPath();
        for (let k = 0; k <= 18; k++) {
          const f = k / 18;
          const a = -t * 3 - w.phase - arm * 2.09 - f * 5;
          const rr = w.r * (1 - f * 0.9);
          if (k === 0) cg.moveTo(w.x + Math.cos(a) * rr, w.y + Math.sin(a) * rr * 0.7);
          else cg.lineTo(w.x + Math.cos(a) * rr, w.y + Math.sin(a) * rr * 0.7);
        }
        cg.strokePath();
      }
      cg.fillStyle(0x0a2a4a, 0.22);
      cg.fillEllipse(w.x, w.y, w.r * 0.5, w.r * 0.35);
      // Burbujas atrapadas girando
      for (let k = 0; k < 8; k++) {
        const f = (t * 0.35 + k / 8) % 1;
        const a = -t * 3.5 - k * 2.4 - f * 4;
        const rr = w.r * (1 - f) * 0.95;
        cg.lineStyle(1.5, 0xffffff, 0.5 * (1 - f));
        cg.strokeCircle(w.x + Math.cos(a) * rr, w.y + Math.sin(a) * rr * 0.7, 2 + 2 * (1 - f));
      }
    }
    // Minas con su cadena
    for (const m of this.mines) {
      const v = m.state !== 'gone' && vis(m.x, m.y, 80);
      m.m.visible = v;
      if (!v) continue;
      const bob = Math.sin(t * 1.5 + m.x) * 4;
      m.m.position.set(m.x, -(m.y + bob), 0);
      m.m.rotation.set(t * 0.3, t * 0.5, 0);
      const blink = m.state === 'armed' && Math.floor(t * 12) % 2 === 0;
      m.mat.emissive.setRGB(blink ? 0.9 : 0, blink ? 0.1 : 0, blink ? 0.1 : 0);
      if (m.ay > m.y + 20) {
        cg.lineStyle(2, 0x2a2e34, 0.9);
        for (let yy = m.y + 18 + bob; yy < m.ay; yy += 8) cg.strokeCircle(m.x + Math.sin(yy * 0.05) * 2, yy, 2.5);
      }
      if (blink) this.glow(m.x, m.y + bob, 60, 0xff3030, 0.5);
    }
    // Rocas del derrumbe
    for (const b of this.boulders) {
      const v = vis(b.x, b.y, 60);
      b.m.visible = v;
      if (!v) continue;
      const shake = b.state === 'warn' ? Math.sin(t * 50) * 2 : 0;
      b.m.position.set(b.x + shake, -b.y, 0);
      if (b.state === 'fall') b.m.rotation.z += dt * 2;
      if (b.state === 'warn' || b.state === 'wait') {
        // Polvo cayendo: aviso (y una pista sutil antes de activarse)
        const n = b.state === 'warn' ? 6 : 1;
        for (let k = 0; k < n; k++) {
          const f = (t * (b.state === 'warn' ? 1.8 : 0.4) + k / n) % 1;
          cg.fillStyle(0xd8cbb5, (b.state === 'warn' ? 0.6 : 0.3) * (1 - f));
          cg.fillCircle(b.x + Math.sin(k * 7) * b.r * 0.6, b.y + f * 70, 2);
        }
      }
    }

    // Carámbanos afilados
    for (const ic of this.icicles) {
      if (!vis(ic.x, ic.y, 60)) continue;
      cg.fillGradientStyle(0xffffff, 0xbfe8ff, 0x6ab0e0, 0x6ab0e0, 0.95);
      cg.fillTriangle(ic.x - 9, ic.y - 3, ic.x + 9, ic.y - 3, ic.x, ic.y + ic.len);
      cg.fillStyle(0xffffff, 0.8);
      cg.fillTriangle(ic.x - 4, ic.y - 3, ic.x, ic.y - 3, ic.x - 0.5, ic.y + ic.len * 0.8);
    }

    // Objetos
    const pg = this.pickupG;
    pg.clear();
    for (const p of this.pickups) {
      if (!vis(p.x, p.y, 60)) continue;
      p.t += dt;
      if (p.kind === 'chest') {
        drawChest(pg, p.x, p.y, p.taken ? 1 : 0, t);
        if (!p.taken) this.glow(p.x, p.y, 50, 0xffd23f, 0.25 + dark * 0.3);
      } else if (!p.taken) {
        if (p.kind === 'relic' && p.relic) {
          this.drawRelic(pg, p.x, p.y + Math.sin(p.t * 1.6) * 4, p.relic, p.t);
          this.glow(p.x, p.y, 44, 0xfff3b0, 0.3 + dark * 0.35 + Math.sin(p.t * 3) * 0.08);
        } else if (p.kind === 'weapon') {
          drawCrate(pg, p.x, p.y, p.weapon, p.t);
          this.glow(p.x, p.y, 46, 0xffe066, 0.25 + dark * 0.3);
        } else {
          drawAirBubble(pg, p.x, p.y + Math.sin(p.t * 2) * 5, p.t);
          this.glow(p.x, p.y, 38, 0x9ff0ff, 0.2 + dark * 0.3);
        }
      }
    }

    // Peces y medusas
    const fg = this.fishG;
    fg.clear();
    for (const f of this.fishes) {
      const m3 = this.fish3d.get(f);
      if (f.caught || !vis(f.x, f.y, 60)) {
        if (m3) (m3 instanceof Creature3D ? m3.mesh : m3.obj).visible = false;
        continue;
      }
      if (f.def.pattern === 'squid') {
        let c = m3 as Model3D | undefined;
        if (!c) {
          c = makeFishSquid(f.def);
          this.world3d.scene.add(c.obj);
          this.fish3d.set(f, c);
        }
        c.obj.visible = true;
        c.update({ x: f.x, y: f.y, angle: f.angle, phase: f.phase, mouth: 0, flash: 0, freeze: 0, extend: 0, dead: false }, dt);
      } else {
        let c = m3 as Creature3D | undefined;
        if (!c) {
          c = new Creature3D(fishGeometry(f.def), f.def.len, 0.12, f.def.h);
          this.world3d.scene.add(c.mesh);
          this.fish3d.set(f, c);
          c.update(f.x, f.y, f.angle, f.phase, 0, 0, 0, 0);
        }
        c.mesh.visible = true;
        c.update(f.x, f.y, f.angle, f.phase, 0, 0, 0, dt);
      }
      if (f.def.glow) this.glow(f.x + Math.cos(f.angle) * f.def.len * 0.4, f.y + Math.sin(f.angle) * f.def.len * 0.4, f.def === GOLD_FISH ? 30 : 18, f.def.glow, 0.25 + dark * 0.4);
    }
    for (const j of this.jellies) {
      let jm = this.jelly3d.get(j);
      if (!vis(j.x, j.y, 60)) {
        if (jm) jm.obj.visible = false;
        continue;
      }
      if (!jm) {
        jm = new JellyModel(j.size, j.color, this.level.darkness > 0.3 || !!this.level.bands);
        this.world3d.scene.add(jm.obj);
        this.jelly3d.set(j, jm);
      }
      jm.obj.visible = true;
      jm.update({ x: j.x, y: j.y, angle: 0, phase: j.t, mouth: 0, flash: 0, freeze: 0, extend: 0, dead: false });
      if (dark > 0.3) this.glow(j.x, j.y, j.size * 2, j.color, dark * 0.35);
    }

    // Rocas señuelo junto al pez roca
    for (const d of this.rockDecoys) {
      if (!d.obj) {
        d.obj = makeRockDecoy(ENEMIES.rockfish.len, ENEMIES.rockfish.h, this.level.biome, d.seed);
        d.obj.rotation.y = d.seed % 2 ? Math.PI * 0.85 : Math.PI * 1.1;
        this.world3d.scene.add(d.obj);
      }
      d.obj.position.set(d.x, -d.y, 0);
      d.obj.visible = vis(d.x, d.y, 200);
    }

    // Enemigos
    const eg = this.enemyG;
    eg.clear();
    this.eelG.clear();
    this.drawDebris(eg, dt);
    for (const [e, c] of this.enemy3d) {
      if (!this.enemies.includes(e)) {
        c.dispose();
        this.enemy3d.delete(e);
      } else if (!vis(e.x, e.y, 200)) c.obj.visible = false;
    }
    for (const e of this.enemies) {
      if (!vis(e.x, e.y, 200)) continue;
      if (e.revealed && e.state !== 'dead' && vis(e.x, e.y, 0)) this.markSeen(`e:${e.def.kind}`);
      const shake = e.state === 'windup' ? Math.sin(t * 60) * 2 : 0;
      if (e.def.kind === 'rockfish') e.extend = e.revealed ? Math.min(1, e.extend + (1 / 60) * 0.9) : 0;
      const buried = e.def.kind === 'spotPrawn' && e.healT > 0 ? e.def.h * 0.9 : 0;
      const pose = { x: e.x + shake, y: e.y + buried, angle: e.angle, phase: e.freeze > 0 ? e.phase : e.phase, mouth: e.mouth, flash: e.flash, extend: e.def.kind === 'narwhalBoss' ? (e.spinA ?? 0) : e.def.kind === 'lionsMane' ? (e.ext ?? 0) : e.extend, dead: e.state === 'dead' };
      let c = this.enemy3d.get(e);
      if (!c) {
        const m = makeEnemyModel(e.def, this.level.biome);
        if (m) {
          c = m;
          if (e.elite) m.obj.scale.multiplyScalar(1.3);
          (e.def.move === 'anchored' ? this.world3dBack : this.world3d).scene.add(m.obj);
          this.enemy3d.set(e, m);
          m.update({ ...pose, freeze: 0 }, 0);
        }
      }
      if (c) {
        c.obj.visible = true;
        c.update({ ...pose, freeze: e.freeze }, dt);
        if (e.def.ambush) setModelAlpha(c, e.revealed || e.def.kind === 'rockfish' ? 1 : this.sonarT > 0 ? 0.55 : 0.16);
        if (e.elite && e.state !== 'dead') {
          this.glow(e.x, e.y, e.def.r * 2.6, 0xffd23f, 0.35 + 0.12 * Math.sin(t * 4));
          this.glow(e.x, e.y, e.def.r * 1.4, 0xfff3b0, 0.25);
        }
        if (e.def.kind === 'spotPrawn') setModelAlpha(c, e.healT > 0 ? 0.55 : 1);
        if (e.def.kind === 'narwhalBoss' && e.state !== 'dead') this.drawDrill(eg, e);
        if (e.tents) {
          const lm = c as unknown as { setClusters?: (cl: Pt[][]) => void };
          lm.setClusters?.(e.tents.map((t) => t.nodes.map((q, k) => (k < t.active ? q : t.nodes[t.active - 1]))));
        }
        if (e.def.kind === 'inkOcto' && e.extend > 0.05 && e.state !== 'dead') {
          // Tentáculo largo que se estira hacia el buceador
          const reach = this.biteReach(e);
          const ex = e.x + Math.cos(e.angle) * reach;
          const ey = e.y + Math.sin(e.angle) * reach;
          const n = Math.max(16, Math.round(reach / 9));
          for (let k = 0; k < n; k++) {
            const f = k / n;
            const wob = Math.sin(f * 6 + this.time0 * 8) * 6 * (1 - f);
            const x = e.x + (ex - e.x) * f - Math.sin(e.angle) * wob;
            const y = e.y + (ey - e.y) * f + Math.cos(e.angle) * wob;
            this.fxLate.push({ x, y, r: 10 - f * 6, c: k % 4 === 0 ? 0xf0b090 : 0xb5532a });
          }
        }
        if (e.def.kind === 'blueRing') {
          const inv = e.invisT > 0 && e.state !== 'dead';
          setModelAlpha(c, inv ? (this.sonarT > 0 ? 0.45 : 0.06) : 1);
          // Anillos azules que se encienden (más fuerte cuando va a atacar)
          if (!inv && e.state !== 'dead') {
            const hot = e.state === 'windup' || e.state === 'lunge' ? 1 : 0.45 + 0.25 * Math.sin(this.time0 * 5);
            for (let k = 0; k < 7; k++) {
              const a = (k / 7) * Math.PI * 2 + this.time0 * 0.3;
              const rx = e.x + Math.cos(a) * e.def.len * 0.24;
              const ry = e.y - e.def.h * 0.1 + Math.sin(a) * e.def.h * 0.22;
              this.glow(rx, ry, 7, 0x1d4ed8, hot);
              this.glow(rx, ry, 3, 0x3b82f6, hot);
            }
          }
        }
      } else drawEnemy(e.def.move === 'anchored' ? this.eelG : eg, e.def, pose);
      if (e.freeze > 0) {
        // Bloque de hielo alrededor
        const r = Math.max(e.def.len, e.def.h) * 0.55;
        eg.fillStyle(0xcff4ff, 0.45);
        eg.fillEllipse(e.x, e.y, r * 2, r * 1.3);
        eg.lineStyle(2, 0xffffff, 0.8);
        eg.strokeEllipse(e.x, e.y, r * 2, r * 1.3);
        this.glow(e.x, e.y, r, 0xbff4ff, 0.3);
      }
      if (e.stun > 0 && e.state !== 'dead') {
        for (let k = 0; k < 3; k++) {
          const a = t * 6 + (k * Math.PI * 2) / 3;
          eg.fillStyle(0xffe066);
          eg.fillCircle(e.x + Math.cos(a) * 18, e.y - e.def.h * 0.7 + Math.sin(a) * 6, 3);
        }
      }
      if (e.def.boss && e.state !== 'dead') this.glow(e.x, e.y, e.def.len * 0.6, 0xff4030, 0.08 + Math.sin(t * 3) * 0.04);
      if (e.def.style === 'ray' && e.state === 'windup') this.glow(e.x, e.y, e.def.attackR, 0x9ff7ff, 0.25);
      if (e.def.style === 'angler') {
        const ca = Math.cos(e.angle);
        const sa = Math.sin(e.angle);
        this.glow(e.x + ca * e.def.len * 0.65 + sa * (ca < 0 ? -1 : 1) * e.def.h * 0.9, e.y + sa * e.def.len * 0.65 - Math.abs(ca) * e.def.h * 0.9, 36, 0xfff6a0, 0.5);
      }
      if (e.state === 'windup' && e.def.move !== 'anchored') this.glow(e.x, e.y, 30, 0xff3030, 0.15);
    }

    // Buceador
    const dg = this.diverG;
    dg.clear();
    this.diver3d.update({
      x: this.px, y: this.py, angle: this.facing, kick: this.kick, kickAmp: this.kickAmp, weapon: this.weapon, ammo: this.ammo,
      aim: this.aim, slash: this.slash, flash: this.flash, boost: clamp(this.boostV / 300, 0, 1), dt,
    });
    // Lámpara del casco en la oscuridad
    if (dark > 0.2) {
      const lx = this.px + Math.cos(this.facing) * 24;
      const ly = this.py + Math.sin(this.facing) * 24;
      this.glow(lx, ly, 26, 0xfff0c0, 0.35 + dark * 0.3);
    }
    // Red de pesca: un círculo sutil
    if (this.phase === 'water') this.drawNet(dg, t);
    // Escudo de burbujas
    if (this.shieldT > 0) {
      const blink = this.shieldT < 1 && Math.floor(t * 10) % 2 === 0;
      const rr = 34 + Math.sin(t * 6) * 2;
      dg.fillStyle(0x9fe8ff, blink ? 0.05 : 0.14);
      dg.fillCircle(this.px, this.py, rr);
      dg.lineStyle(2.5, 0xdffcff, blink ? 0.3 : 0.75);
      dg.strokeCircle(this.px, this.py, rr);
      dg.fillStyle(0xffffff, 0.6);
      dg.fillEllipse(this.px - rr * 0.4, this.py - rr * 0.5, 10, 6);
    }
    // Onda del sonar
    if (this.sonarRing >= 0) {
      const rr = this.sonarRing * 620;
      dg.lineStyle(4, 0x7dffb0, 0.6 * (1 - this.sonarRing));
      dg.strokeCircle(this.px, this.py, rr);
      dg.lineStyle(2, 0x7dffb0, 0.3 * (1 - this.sonarRing));
      dg.strokeCircle(this.px, this.py, rr * 0.8);
    }
    // Dron compañero
    const dr = this.drone;
    if (dr) {
      const show = this.phase !== 'aim';
      dr.obj.visible = show;
      if (!show) {
        dr.x = this.px;
        dr.y = this.py - 40;
      }
      dr.obj.position.set(dr.x, -dr.y, 6);
      const face = Math.cos(this.facing) >= 0 ? 0 : Math.PI;
      dr.obj.rotation.set(0, face, clamp(dr.vy * -0.002, -0.4, 0.4) * (face ? -1 : 1));
      dr.prop.rotation.x += dt * 40;
      if (dr.top) dr.top.rotation.y += dt * 30;
      if (dr.ring) dr.ring.rotation.set(Math.sin(t) * 0.6 + 1.2, t * 2, 0);
      this.glow(dr.x + Math.cos(face) * 16, dr.y, 14, 0xfff0a0, 0.2 + dark * 0.4);
      if (dr.zap) {
        dg.lineStyle(3, 0x9ff0ff, 0.9);
        dg.beginPath();
        dg.moveTo(dr.x, dr.y);
        for (let k = 1; k <= 5; k++) {
          const f = k / 5;
          dg.lineTo(dr.x + (dr.zap.x - dr.x) * f + (k < 5 ? (Math.random() - 0.5) * 16 : 0), dr.y + (dr.zap.y - dr.y) * f + (k < 5 ? (Math.random() - 0.5) * 16 : 0));
        }
        dg.strokePath();
      }
    }

    // Efectos: arpones y rayos
    this.updateShots(dt);
    const fx = this.fxG;
    fx.clear();
    // Punto de mira donde se ha tocado
    for (const m of this.marks) {
      const f = m.t / 0.45;
      fx.lineStyle(2.5, 0xffffff, 0.9 * (1 - f));
      fx.strokeCircle(m.x, m.y, 10 + f * 14);
      fx.lineBetween(m.x - 6, m.y, m.x + 6, m.y);
      fx.lineBetween(m.x, m.y - 6, m.x, m.y + 6);
    }
    // Tentáculos largos (por encima de los modelos)
    for (const p of this.fxLate) {
      fx.fillStyle(p.c, 1);
      fx.fillCircle(p.x, p.y, p.r);
    }
    this.fxLate = [];
    for (const s of this.shots) {
      const l = Math.hypot(s.vx, s.vy) || 1;
      const ux = s.vx / l;
      const uy = s.vy / l;
      if (s.kind === 'bubble') {
        fx.fillStyle(0x9ff0ff, 0.3);
        fx.fillCircle(s.x, s.y, 9);
        fx.lineStyle(2, 0xe8fdff, 0.9);
        fx.strokeCircle(s.x, s.y, 9);
        fx.fillStyle(0xffffff, 0.9);
        fx.fillCircle(s.x - 3, s.y - 3, 2);
      } else if (s.kind === 'ice') {
        fx.fillStyle(0xdff8ff);
        fx.fillTriangle(s.x + ux * 12, s.y + uy * 12, s.x - uy * 6, s.y + ux * 6, s.x + uy * 6, s.y - ux * 6);
        fx.fillTriangle(s.x - ux * 10, s.y - uy * 10, s.x - uy * 6, s.y + ux * 6, s.x + uy * 6, s.y - ux * 6);
        this.glow(s.x, s.y, 16, 0xbff4ff, 0.5);
      } else if (s.kind === 'torpedo') {
        fx.lineStyle(9, 0x4a5a3a);
        fx.lineBetween(s.x - ux * 18, s.y - uy * 18, s.x + ux * 4, s.y + uy * 4);
        fx.fillStyle(0xff7a2f);
        fx.fillCircle(s.x + ux * 6, s.y + uy * 6, 5);
        this.glow(s.x - ux * 22, s.y - uy * 22, 14, 0xffb04a, 0.6);
      } else {
        const bolt = s.kind === 'crossbow';
        fx.lineStyle(bolt ? 3 : 2.5, bolt ? 0xffd27a : 0x8e6b3e);
        fx.lineBetween(s.x - ux * 26, s.y - uy * 26, s.x, s.y);
        fx.fillStyle(0xe8eef4);
        fx.fillTriangle(s.x + ux * 9, s.y + uy * 9, s.x - uy * 4, s.y + ux * 4, s.x + uy * 4, s.y - ux * 4);
        if (bolt) this.glow(s.x, s.y, 12, 0xffd27a, 0.35);
      }
    }
    for (const b of this.blasts) {
      const k = 1 - b.life / 0.45;
      fx.lineStyle(5 * (1 - k) + 1, b.color, Math.min(1, b.life * 3));
      fx.strokeCircle(b.x, b.y, b.r * (0.4 + k * 0.6));
      this.glow(b.x, b.y, b.r, b.color, b.life * 1.2);
    }
    for (const b of this.bolts) {
      fx.lineStyle(4, 0x9ff7ff, b.life * 3);
      fx.strokePoints(b.pts);
      fx.lineStyle(1.5, 0xffffff, b.life * 4);
      fx.strokePoints(b.pts);
      for (const p of b.pts) this.glow(p.x, p.y, 20, 0x9ff7ff, b.life * 1.5);
    }
    // Estela de velocidad del impulso
    if (this.phase === 'water' && this.boostV > 150) {
      const a = clamp(this.boostV / 600, 0, 0.6);
      const ux = Math.cos(this.boostDir);
      const uy = Math.sin(this.boostDir);
      for (let k = 0; k < 5; k++) {
        const o = (k - 2) * 7;
        const sx = this.px - ux * (30 + (k % 2) * 8) - uy * o;
        const sy = this.py - uy * (30 + (k % 2) * 8) + ux * o;
        const l = 40 + this.boostV * 0.08;
        fx.lineStyle(2, 0xffffff, a);
        fx.lineBetween(sx, sy, sx - ux * l, sy - uy * l);
      }
    }

    // Nieve marina en la vista actual
    this.snow.setPosition(left, top);
    this.bokeh.setPosition(left, top);

  }

  private waterAt(y: number): number {
    const lv = this.level;
    if (!lv.bands) return mix(lv.biome.surface, lv.biome.deep, clamp(y / this.cave.goalPx, 0, 1));
    // Modo infinito: color de la franja, fundido suave con la siguiente
    const span = ENDLESS_BAND_PX;
    const k = clamp(Math.floor(y / span), 0, lv.bands.length - 1);
    const f = clamp((y - k * span) / span, 0, 1);
    const base = (i: number, t: number) => {
      const b = lv.bands![clamp(i, 0, lv.bands!.length - 1)].biome;
      return mix(mix(b.surface, b.deep, 0.25 + t * 0.6), 0x000000, clamp(y / (lv.goalM * PX_PER_M), 0, 1) * 0.35);
    };
    const c = base(k, f);
    return f > 0.85 ? mix(c, base(k + 1, 0), (f - 0.85) / 0.15) : c;
  }

  /** Oscuridad en una profundidad. */
  private darkAt(y: number): number {
    const b = bandAt(this.level, y);
    if (b) return b.darkness * clamp((y - b.fromM * PX_PER_M) / 600 + 0.6, 0, 1);
    return this.level.darkness * clamp((y / this.cave.goalPx) * 1.6, 0, 1);
  }

  /** Multiplicador de monedas en una profundidad. */
  private coinAt(y: number): number {
    return bandAt(this.level, y)?.coinMult ?? this.level.coinMult;
  }

  /** Degradado del agua, siluetas lejanas, cáusticas y rayos de luz. */
  private renderBackground(left: number, top: number, t: number): void {
    // Modo infinito: al cambiar de franja cambian las siluetas del fondo y la luz 3D
    if (this.level.bands) {
      const b = bandAt(this.level, Math.max(0, top + GAME_H / 2))!;
      if (b.biome.decor + b.biome.name !== this.curDecor) {
        this.curDecor = b.biome.decor + b.biome.name;
        this.farLayer.setTexture(`bg-far-${b.biome.decor}`);
        this.midLayer.setTexture(`bg-mid-${b.biome.decor}`);
        this.world3d.hemi.color.set(mix(b.biome.surface, 0xffffff, 0.55));
        this.world3d.hemi.groundColor.set(mix(b.biome.deep, 0x000000, 0.3));
      }
    }
    const cTop = this.waterAt(Math.max(0, top));
    const cBot = this.waterAt(Math.max(0, top + GAME_H));
    const g = this.bgG;
    g.clear();
    g.fillGradientStyle(cTop, cTop, cBot, cBot, 1);
    g.fillRect(0, 0, GAME_W, GAME_H);
    const sTop = Math.max(0, -top);
    const h = GAME_H - sTop;
    const mid = this.waterAt(Math.max(0, top + GAME_H / 2));
    for (const [layer, par, f] of [[this.farLayer, 0.2, 0.25], [this.midLayer, 0.45, 0.5]] as [Phaser.GameObjects.TileSprite, number, number][]) {
      layer.setVisible(h > 0);
      if (h <= 0) continue;
      layer.setPosition(0, sTop);
      layer.setSize(GAME_W, h);
      layer.tilePositionX = left * par;
      layer.tilePositionY = (top + sTop) * par;
      layer.setTint(mix(mid, (bandAt(this.level, Math.max(0, top + GAME_H / 2))?.biome ?? this.level.biome).rockDark, f));
    }
    // Cáusticas: la luz ondulante que entra desde la superficie
    const ca = clamp(1 - Math.max(0, top) / 1500, 0, 1) * (1 - this.level.darkness * 0.8);
    for (const [c, sp, a, on] of [[this.caustics, 1, 0.16, QUALITY !== 'baja'], [this.caustics2, -0.7, 0.1, QUALITY === 'alta']] as [Phaser.GameObjects.TileSprite, number, number, boolean][]) {
      c.setVisible(on && ca > 0.02 && h > 0);
      if (!c.visible) continue;
      c.setPosition(0, sTop);
      c.setSize(GAME_W, h);
      c.tilePositionX = left * 0.8 + t * 14 * sp;
      c.tilePositionY = (top + sTop) * 0.8 + t * 9;
      c.setAlpha(a * ca);
    }
    // Rayos de luz que se mecen
    const ra = clamp(1 - Math.max(0, top) / 900, 0, 1) * (1 - this.level.darkness * 0.7);
    this.rays.forEach((r, k) => {
      r.setVisible(ra > 0.02);
      if (!r.visible) return;
      const x = left + ((k * 97 + 40) % GAME_W) + Math.sin(t * 0.3 + k) * 30;
      r.setPosition(x, 0).setRotation(0.25 + Math.sin(t * 0.2 + k * 1.3) * 0.08).setScale(0.6 + (k % 3) * 0.35, 1.4);
      r.setAlpha(ra * (0.18 + 0.1 * Math.sin(t * 0.9 + k * 2)));
    });
  }

  /**
   * La roca se pinta (con luz por píxel) en baldosas de imagen que se reutilizan.
   * El cálculo se hace en un Web Worker para no congelar el juego; se piden por adelantado.
   */
  private updateTiles(left: number, top: number): void {
    const TW = GAME_W;
    const TH = TILE_H;
    const maxTx = Math.ceil(this.cave.W / TW) - 1;
    const maxTy = Math.ceil(this.cave.H / TH) - 1;
    const tx0 = clamp(Math.floor(left / TW), 0, maxTx);
    const tx1 = clamp(Math.floor((left + GAME_W - 1) / TW), 0, maxTx);
    const ty0 = clamp(Math.floor((top - 300) / TH), 0, maxTy);
    const ty1 = clamp(Math.floor((top + GAME_H + 600) / TH), 0, maxTy);
    const now = this.time0;
    const MAX_TILES = 14;
    // Si el worker no contesta en un rato (bloqueado, sin cargar...), se deja de usar
    if (this.worker && this.pendingTiles.size > 0 && performance.now() - this.workerSeen > 2500) this.dropWorker();
    let syncBudget = this.tiles.size === 0 ? 8 : 1;
    // Primero las visibles, luego las de alrededor
    const order: [number, number][] = [];
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) order.push([tx, ty]);
    const midY = top + GAME_H / 2;
    order.sort((a, b) => Math.abs((a[1] + 0.5) * TH - midY) - Math.abs((b[1] + 0.5) * TH - midY));
    for (const [tx, ty] of order) {
      const key = `${tx},${ty}`;
      const tile = this.tiles.get(key);
      if (tile) {
        tile.used = now;
        continue;
      }
      if (this.worker ? this.pendingTiles.size >= 3 : syncBudget <= 0) continue;
      let slot: { img: Phaser.GameObjects.Image; key: string } | null = null;
      if (this.tiles.size >= MAX_TILES) {
        // Reutiliza la baldosa que lleva más tiempo sin usarse
        let oldK = '';
        let oldT = Infinity;
        for (const [k, v] of this.tiles) if (v.used < oldT && v.ready) { oldT = v.used; oldK = k; }
        if (!oldK) continue;
        slot = this.tiles.get(oldK)!;
        this.tiles.delete(oldK);
      }
      if (!slot) {
        const tk = `roca-${this.levelIdx}-${this.tileKeys.length}-${Date.now()}`;
        this.textures.createCanvas(tk, TW * RES, TH * RES);
        this.tileKeys.push(tk);
        slot = { img: this.add.image(0, 0, tk).setOrigin(0).setScale(1 / RES).setDepth(1), key: tk };
      }
      slot.img.setVisible(false);
      const entry = { img: slot.img, key: slot.key, used: now, ready: false, tile: key };
      this.tiles.set(key, entry);
      const x0 = tx * TW;
      const y0 = ty * TH;
      const sc = this.rockScale;
      if (this.worker) {
        const id = ++this.tileReq;
        if (this.pendingTiles.size === 0) this.workerSeen = performance.now();
        this.pendingTiles.set(id, entry);
        this.worker.postMessage({ type: 'tile', id, x0, y0, w: TW / sc, h: TH / sc, scale: sc });
      } else {
        syncBudget--;
        this.cave.paintRock(this.rockBuf, x0, y0, sc);
        this.finishTile(entry, this.rockBuf);
      }
    }
  }

  /** Sin worker: las baldosas que esperaba se vuelven a pedir y se pintan en el hilo principal. */
  private dropWorker(): void {
    if (!this.worker) return;
    this.worker.terminate();
    this.worker = null;
    for (const e of this.pendingTiles.values()) {
      if (this.tiles.get(e.tile) === e) this.tiles.delete(e.tile);
      e.img.setVisible(false);
    }
    this.pendingTiles.clear();
  }

  private onTileReady(msg: { id: number; buf: Uint8ClampedArray }): void {
    this.workerSeen = performance.now();
    const entry = this.pendingTiles.get(msg.id);
    this.pendingTiles.delete(msg.id);
    if (!entry || this.tiles.get(entry.tile) !== entry) return; // se reutilizó mientras tanto
    const sc = this.rockScale;
    this.finishTile(entry, new ImageData(msg.buf, GAME_W / sc, TILE_H / sc));
  }

  private finishTile(entry: { img: Phaser.GameObjects.Image; key: string; ready: boolean; tile: string }, img: ImageData): void {
    if (!this.sys.isActive() && !this.sys.isVisible()) return;
    const [tx, ty] = entry.tile.split(',').map(Number);
    const x0 = tx * GAME_W;
    const y0 = ty * TILE_H;
    const tex = this.textures.get(entry.key) as Phaser.Textures.CanvasTexture;
    const ctx = tex.getContext();
    ctx.clearRect(0, 0, GAME_W * RES, TILE_H * RES);
    this.rockCanvas.getContext('2d')!.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.rockCanvas, 0, 0, GAME_W * RES, TILE_H * RES);
    ctx.save();
    ctx.scale(RES, RES);
    ctx.translate(-x0, -y0);
    this.cave.paintDecor(ctx, x0, y0, GAME_W, TILE_H);
    ctx.restore();
    tex.refresh();
    entry.img.setPosition(x0, y0).setVisible(true);
    entry.ready = true;
  }

  private flashHint(msg: string, ms: number): void {
    this.hint.setText(msg).setY(GAME_H - 170).setVisible(true).setAlpha(1);
    this.tweens.killTweensOf(this.hint);
    this.tweens.add({ targets: this.hint, alpha: 0, delay: ms, duration: 400, onComplete: () => this.hint.setVisible(false) });
  }

  // ----------------------------------------------------------------- final

  private finish(reason: 'oxygen' | 'goal'): void {
    if (this.phase === 'over') return;
    if (BOT.on) BOT.last = { ...(this.bot?.stats ?? {}), arena: false, reason, o2Left: this.oxygen, bossAlive: !!this.boss && this.boss.state !== 'dead' };
    this.phase = 'over';
    audio.setBoss(false);
    this.joyActive = false;
    const depth = Math.min(this.level.goalM, Math.floor(this.maxDepthPx / PX_PER_M));
    const reachedGoal = reason === 'goal';
    const result: DiveResult = {
      level: this.levelIdx,
      depth: reachedGoal ? this.level.goalM : depth,
      fish: this.fishCount,
      fishCoins: this.fishCoins,
      enemies: this.enemyCount,
      enemyCoins: this.enemyCoins,
      chestCoins: this.chestCoins,
      depthCoins: Math.round((depth / 2) * this.coinAt(this.maxDepthPx)),
      endless: this.endless,
      goalCoins: reachedGoal ? this.level.reward : 0,
      reachedGoal,
      reason,
      relics: this.relicsFound,
      noHit: !this.tookHit,
      newSeen: this.newSeen,
    };
    // Perder contra un jefe tras dañarlo también cuenta: se cobra parte de su recompensa
    const b = this.boss;
    if (!reachedGoal && b && b.state !== 'dead' && b.hp < b.maxHp) {
      const frac = Math.max(0, b.hp / b.maxHp);
      result.bossInfo = { name: bossShortName(b.def.kind, b.def.name), frac, coins: Math.round(b.def.coins * this.coinAt(b.y) * (1 - frac) * 0.4) };
    }
    const msg = reachedGoal ? '¡META ALCANZADA!' : '¡Sin oxígeno!';
    const t = text(this, GAME_W / 2, GAME_H * 0.42, msg, 44, reachedGoal ? '#ffe066' : '#ff8a8a').setScrollFactor(0).setDepth(101);
    t.setScale(0.3);
    this.tweens.add({ targets: t, scale: 1, duration: 400, ease: 'Back.Out' });
    if (reachedGoal) {
      audio.goal();
      this.cameras.main.flash(300, 255, 230, 120);
      const p = this.add.particles(this.px, this.py, 'coin', {
        speed: { min: 150, max: 380 }, angle: { min: 200, max: 340 }, gravityY: 500, scale: { start: 1, end: 0.4 }, lifespan: 1400, emitting: false,
      });
      p.setDepth(95);
      p.explode(40);
    } else {
      audio.outOfAir();
      this.tweens.add({ targets: this, py: this.py - 120, duration: 1400 });
    }
    this.time.delayedCall(1800, () => this.scene.start('Result', result));
  }
}

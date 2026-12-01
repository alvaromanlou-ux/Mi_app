import Phaser from 'phaser';
import { Biome, LevelDef, PX_PER_M, bandAt } from './config';
import { Noise2D, Rng, clamp, smoothstep } from './rng';
import { paintDecorItem } from './decor';
import { RockSource, paintRock } from './rockPaint';

export interface Pt {
  x: number;
  y: number;
}

export interface Anchor extends Pt {
  nx: number; // normal hacia el agua
  ny: number;
}

export interface DynDecor {
  kind: 'kelp' | 'grass' | 'anemone' | 'tube';
  x: number;
  y: number;
  nx: number;
  ny: number;
  h: number;
  color: number;
  phase: number;
}

export type DecorKind =
  | 'starfish' | 'shell' | 'pebbles' | 'coral' | 'brain' | 'fan' | 'urchinRock'
  | 'icicle' | 'iceCrystal' | 'snowMound' | 'chimney' | 'stalactite' | 'crystal' | 'mushroom' | 'glassSponge';

export interface StaticDecor {
  kind: DecorKind;
  x: number;
  y: number;
  nx: number;
  ny: number;
  seed: number;
}

interface Seg {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  r: number;
}

const C = 16; // tamaño de celda de la rejilla, px
const OPEN_TOP = 150; // agua libre bajo la superficie

/**
 * Mapa de cueva generado a partir de un campo de densidad: > 0 es roca, < 0 es agua.
 * Siempre igual para el mismo nivel (semilla fija).
 */
export class Cave {
  readonly W: number;
  H: number;
  readonly cols: number;
  rows: number;
  data: Float32Array;
  goalPx: number;
  floorY: number;
  /** Modo infinito: la cueva se genera por tramos a medida que se baja. */
  readonly endless: boolean;
  /** Cámaras de los minijefes (cada 1000 m en el modo infinito). */
  bossSpots: Pt[] = [];
  private noiseGen: Noise2D | null = null;
  private section = 0;
  goal: Pt = { x: 0, y: 0 };
  path: Pt[] = [];
  tips: Pt[] = []; // final de los callejones sin salida
  chambers: (Pt & { r: number })[] = [];
  cracks: Seg[] = [];
  anchors: Anchor[] = [];
  dyn: DynDecor[] = [];
  decor: StaticDecor[] = [];
  readonly boatX: number;

  constructor(private level: LevelDef) {
    this.W = level.worldW;
    this.endless = !!level.bands;
    this.cols = Math.ceil(this.W / C) + 1;
    this.boatX = this.W / 2;
    if (this.endless) {
      this.goalPx = 1e9;
      this.floorY = Infinity;
      this.H = 0;
      this.rows = 0;
      this.data = new Float32Array(0);
      this.goal = { x: -1e4, y: 1e9 };
      this.extend();
      this.extend();
      return;
    }
    this.goalPx = level.goalM * PX_PER_M;
    this.floorY = this.goalPx + 60;
    this.H = this.goalPx + 420;
    this.rows = Math.ceil(this.H / C) + 1;
    this.data = new Float32Array(this.cols * this.rows);
    this.generate();
    this.computeAnchors();
    this.planDecor();
  }

  /**
   * Modo infinito: añade 1000 m más de cueva por debajo, continuando el camino.
   * Devuelve el rango vertical nuevo (px) para poblarlo.
   */
  extend(): { y0: number; y1: number } {
    const lv = this.level;
    const cv = lv.cave;
    const SECTION = 1000 * PX_PER_M;
    const y0 = this.section * SECTION;
    const y1 = y0 + SECTION;
    const rng = new Rng(`cueva-inf-${this.section}`);
    if (!this.noiseGen) this.noiseGen = new Noise2D('ruido-infinito');
    const noise = this.noiseGen;
    const W = this.W;
    // Ampliar la rejilla
    const oldRows = this.rows;
    const newH = y1 + 400;
    const rows = Math.ceil(newH / C) + 1;
    const data = new Float32Array(this.cols * rows);
    data.set(this.data.subarray(0, Math.max(0, oldRows - 1) * this.cols));
    const jStart = Math.max(0, oldRows - 1);
    for (let j = jStart; j < rows; j++) {
      const y = j * C;
      const fadeTop = smoothstep(OPEN_TOP, OPEN_TOP + 320, y);
      for (let i = 0; i < this.cols; i++) {
        const x = i * C;
        let d = noise.fbm(x / cv.noiseScale, y / cv.noiseScale, 4) * 1.5 + noise.noise(x / 55, y / 55) * 0.18 - cv.openness;
        const edge = Math.min(x, W - x);
        d += Math.max(0, 1 - edge / 260) * 0.9;
        d = d * fadeTop - (1 - fadeTop) * 1.2;
        if (y < OPEN_TOP) d = Math.min(d, -(OPEN_TOP - y) / 40 - 0.5);
        d = Math.max(d, (36 - edge) / 30);
        data[j * this.cols + i] = d;
      }
    }
    this.data = data;
    this.rows = rows;
    this.H = newH;

    const segs: Seg[] = [];
    const seg = (ax: number, ay: number, bx: number, by: number, r: number) => segs.push({ ax, ay, bx, by, r });
    const firstPath = this.path.length;
    let px: number;
    let py: number;
    if (this.section === 0) {
      const shaftPx = cv.shaftM * PX_PER_M;
      px = this.boatX;
      py = shaftPx;
      seg(px, 0, px, py, Math.max(cv.pathR.max, 140));
      this.path = [{ x: px, y: 0 }, { x: px, y: py }];
    } else {
      const last = this.path[this.path.length - 1];
      px = last.x;
      py = last.y;
    }
    while (py < y1) {
      const ny = py + rng.range(220, 340);
      const nx = clamp(px + rng.range(-cv.wiggle, cv.wiggle), 170, W - 170);
      seg(px, py, nx, ny, rng.range(cv.pathR.min, cv.pathR.max));
      px = nx;
      py = ny;
      this.path.push({ x: px, y: py });
    }
    const local = this.path.slice(Math.max(1, firstPath - 1));
    // Cámara del minijefe al final de cada tramo (cada 1000 m)
    if (this.section > 0 || y1 >= SECTION) {
      const bp = local.reduce((a, b) => (Math.abs(b.y - (y1 - 300)) < Math.abs(a.y - (y1 - 300)) ? b : a));
      seg(bp.x - 140, bp.y, bp.x + 140, bp.y, 240);
      this.bossSpots.push({ x: clamp(bp.x, 300, W - 300), y: bp.y });
      this.chambers.push({ x: bp.x, y: bp.y, r: 240 });
    }
    for (let k = 0; k < 4 && local.length > 3; k++) {
      const p = local[rng.int(1, local.length - 2)];
      const r = rng.range(170, 250);
      seg(p.x, p.y, p.x + rng.range(-60, 60), p.y + rng.range(-40, 40), r);
      this.chambers.push({ x: p.x, y: p.y, r });
    }
    for (let k = 0; k < 8 && local.length > 3; k++) {
      const a = rng.int(0, local.length - 2);
      const p0 = local[a];
      const p1 = local[a + 1];
      const t = rng.range(0.2, 0.8);
      let bx = p0.x + (p1.x - p0.x) * t;
      let by = p0.y + (p1.y - p0.y) * t;
      if (by < 600) continue;
      const side = bx < W / 2 ? 1 : -1;
      let ang = side > 0 ? rng.range(-0.5, 0.8) : Math.PI - rng.range(-0.5, 0.8);
      const r = rng.range(52, 80);
      for (let st = 0; st < 2; st++) {
        const len = rng.range(160, 300);
        const ex = clamp(bx + Math.cos(ang) * len, 110, W - 110);
        const ey = clamp(by + Math.sin(ang) * len, OPEN_TOP + 200, y1 + 200);
        seg(bx, by, ex, ey, r * (1 - st * 0.15));
        bx = ex;
        by = ey;
        ang += rng.range(-0.7, 0.7);
      }
      seg(bx, by, bx, by, r * 1.35);
      this.tips.push({ x: bx, y: by });
    }
    for (let k = 0; k < 5 && local.length > 4; k++) {
      const a = rng.int(0, local.length - 3);
      const p0 = local[a];
      const p2 = local[a + 2];
      const ax = p0.x + rng.range(-40, 40);
      const ay = p0.y + rng.range(20, 60);
      const bx = p2.x + rng.range(-40, 40);
      const by = p2.y - rng.range(20, 60);
      const mx = (ax + bx) / 2 + rng.range(-80, 80);
      const my = (ay + by) / 2;
      seg(ax, ay, mx, my, 22);
      seg(mx, my, bx, by, 22);
      this.cracks.push({ ax, ay, bx, by, r: 22 });
    }
    for (const sg of segs) this.carve(sg);
    // Bordes y decoración de la parte nueva
    const nA = this.anchors.length;
    this.computeAnchors(Math.max(0, Math.floor(y0 / C) - 2), rows - 1);
    this.planDecor(nA);
    this.section++;
    return { y0: this.section === 1 ? 0 : y0, y1 };
  }

  // ------------------------------------------------------------- generación

  private generate(): void {
    const lv = this.level;
    const cv = lv.cave;
    const rng = new Rng(`cueva-${lv.index}`);
    const noise = new Noise2D(`ruido-${lv.index}`);
    const W = this.W;

    // 1. Roca base con ruido fractal
    for (let j = 0; j < this.rows; j++) {
      const y = j * C;
      const fadeTop = smoothstep(OPEN_TOP, OPEN_TOP + 320, y);
      for (let i = 0; i < this.cols; i++) {
        const x = i * C;
        let d = noise.fbm(x / cv.noiseScale, y / cv.noiseScale, 4) * 1.5 + noise.noise(x / 55, y / 55) * 0.18 - cv.openness;
        // Paredes más gruesas hacia los bordes del mundo
        const edge = Math.min(x, W - x);
        d += Math.max(0, 1 - edge / 260) * 0.9;
        d = d * fadeTop - (1 - fadeTop) * 1.2;
        if (y < OPEN_TOP) d = Math.min(d, -(OPEN_TOP - y) / 40 - 0.5);
        // Bordes del mundo siempre sólidos
        d = Math.max(d, (36 - edge) / 30);
        // Fondo marino
        d = Math.max(d, (y - this.floorY) / 30);
        this.data[j * this.cols + i] = d;
      }
    }

    const segs: Seg[] = [];
    const seg = (ax: number, ay: number, bx: number, by: number, r: number) => segs.push({ ax, ay, bx, by, r });

    // 2. Pozo de entrada: vertical y ancho, para aprovechar el impulso del lanzador
    const shaftPx = cv.shaftM * PX_PER_M;
    const shaftR = Math.max(cv.pathR.max, 140);
    let px = this.boatX;
    let py = shaftPx;
    seg(px, 0, px, py, shaftR);
    this.path = [{ x: px, y: 0 }, { x: px, y: py }];

    // 3. Camino principal en zigzag hasta la meta
    while (py < this.goalPx - 200) {
      const ny = Math.min(this.goalPx - 120, py + rng.range(220, 340));
      const nx = clamp(px + rng.range(-cv.wiggle, cv.wiggle), 170, W - 170);
      seg(px, py, nx, ny, rng.range(cv.pathR.min, cv.pathR.max));
      px = nx;
      py = ny;
      this.path.push({ x: px, y: py });
    }
    this.goal = { x: clamp(px, 260, W - 260), y: this.goalPx };
    seg(px, py, this.goal.x, this.goal.y - 40, cv.pathR.max);
    this.path.push({ x: this.goal.x, y: this.goal.y });
    // Cámara final amplia con la meta
    seg(this.goal.x - 120, this.goal.y - 60, this.goal.x + 120, this.goal.y - 60, 200);

    // 4. Cámaras amplias a lo largo del camino
    for (let k = 0; k < cv.chambers && this.path.length > 3; k++) {
      const p = this.path[rng.int(2, this.path.length - 2)];
      const r = rng.range(170, 250);
      seg(p.x, p.y, p.x + rng.range(-60, 60), p.y + rng.range(-40, 40), r);
      this.chambers.push({ x: p.x, y: p.y, r });
    }

    // 5. Callejones sin salida (con recompensa al final)
    for (let k = 0; k < cv.branches && this.path.length > 3; k++) {
      const a = rng.int(1, this.path.length - 2);
      const p0 = this.path[a];
      const p1 = this.path[a + 1];
      const t = rng.range(0.2, 0.8);
      let bx = p0.x + (p1.x - p0.x) * t;
      let by = p0.y + (p1.y - p0.y) * t;
      if (by < shaftPx * 0.6) continue;
      const side = bx < W / 2 ? 1 : -1;
      let ang = side > 0 ? rng.range(-0.5, 0.8) : Math.PI - rng.range(-0.5, 0.8);
      const r = rng.range(52, 80);
      for (let s = 0; s < 2; s++) {
        const len = rng.range(160, 300);
        const ex = clamp(bx + Math.cos(ang) * len, 110, W - 110);
        const ey = clamp(by + Math.sin(ang) * len, OPEN_TOP + 200, this.goalPx - 120);
        seg(bx, by, ex, ey, r * (1 - s * 0.15));
        bx = ex;
        by = ey;
        ang += rng.range(-0.7, 0.7);
      }
      seg(bx, by, bx, by, r * 1.35);
      this.tips.push({ x: bx, y: by });
    }

    // 6. Grietas estrechas: atajos por los que solo cabe el buceador
    for (let k = 0; k < cv.cracks && this.path.length > 4; k++) {
      const a = rng.int(1, this.path.length - 3);
      const p0 = this.path[a];
      const p2 = this.path[a + 2];
      const ax = p0.x + rng.range(-40, 40);
      const ay = p0.y + rng.range(20, 60);
      const bx = p2.x + rng.range(-40, 40);
      const by = p2.y - rng.range(20, 60);
      // Un pequeño quiebro en el medio para que parezca una grieta natural
      const mx = (ax + bx) / 2 + rng.range(-80, 80);
      const my = (ay + by) / 2;
      seg(ax, ay, mx, my, 22);
      seg(mx, my, bx, by, 22);
      this.cracks.push({ ax, ay, bx, by, r: 22 });
    }

    // Aplicar los túneles al campo de densidad
    for (const s of segs) this.carve(s);
  }

  private carve(s: Seg): void {
    const pad = s.r + 60;
    const i0 = Math.max(0, Math.floor((Math.min(s.ax, s.bx) - pad) / C));
    const i1 = Math.min(this.cols - 1, Math.ceil((Math.max(s.ax, s.bx) + pad) / C));
    const j0 = Math.max(0, Math.floor((Math.min(s.ay, s.by) - pad) / C));
    const j1 = Math.min(this.rows - 1, Math.ceil((Math.max(s.ay, s.by) + pad) / C));
    const dx = s.bx - s.ax;
    const dy = s.by - s.ay;
    const len2 = dx * dx + dy * dy;
    for (let j = j0; j <= j1; j++) {
      const y = j * C;
      for (let i = i0; i <= i1; i++) {
        const x = i * C;
        let t = len2 > 0 ? ((x - s.ax) * dx + (y - s.ay) * dy) / len2 : 0;
        t = clamp(t, 0, 1);
        const d = Math.hypot(x - (s.ax + dx * t), y - (s.ay + dy * t));
        const idx = j * this.cols + i;
        const v = (d - s.r) / 40;
        // Respeta los bordes del mundo y el fondo
        const edge = Math.min(x, this.W - x);
        const hard = Math.max((36 - edge) / 30, (y - this.floorY) / 30);
        this.data[idx] = Math.max(Math.min(this.data[idx], v), hard);
      }
    }
  }

  // --------------------------------------------------------------- consultas

  sample(x: number, y: number): number {
    if (x < 0 || x > this.W) return 2;
    if (y < 0) return -2;
    if (y >= this.H) return 2;
    const gx = x / C;
    const gy = y / C;
    const i = Math.floor(gx);
    const j = Math.floor(gy);
    const fx = gx - i;
    const fy = gy - j;
    const c = this.cols;
    const i1 = Math.min(i + 1, c - 1);
    const j1 = Math.min(j + 1, this.rows - 1);
    const a = this.data[j * c + i];
    const b = this.data[j * c + i1];
    const d = this.data[j1 * c + i];
    const e = this.data[j1 * c + i1];
    return a + (b - a) * fx + (d - a) * fy + (a - b - d + e) * fx * fy;
  }

  /** Normal hacia el agua (opuesta al gradiente de densidad). */
  normal(x: number, y: number): Pt {
    const h = 6;
    const gx = this.sample(x + h, y) - this.sample(x - h, y);
    const gy = this.sample(x, y + h) - this.sample(x, y - h);
    const l = Math.hypot(gx, gy);
    if (l < 1e-5) return { x: 0, y: -1 };
    return { x: -gx / l, y: -gy / l };
  }

  isOpen(x: number, y: number, clearance: number): boolean {
    if (this.sample(x, y) > -0.05) return false;
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      if (this.sample(x + Math.cos(a) * clearance, y + Math.sin(a) * clearance) > 0) return false;
    }
    return true;
  }

  lineOfSight(ax: number, ay: number, bx: number, by: number): boolean {
    const d = Math.hypot(bx - ax, by - ay);
    const n = Math.ceil(d / 14);
    for (let k = 1; k < n; k++) {
      const t = k / n;
      if (this.sample(ax + (bx - ax) * t, ay + (by - ay) * t) > 0.02) return false;
    }
    return true;
  }

  /** Empuja un círculo fuera de la roca. Devuelve la normal si hubo contacto. */
  collide(p: Pt, r: number): Pt | null {
    let hit: Pt | null = null;
    for (let it = 0; it < 14; it++) {
      let inside = this.sample(p.x, p.y) > 0;
      if (!inside) {
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          if (this.sample(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r) > 0) {
            inside = true;
            break;
          }
        }
      }
      if (!inside) break;
      // Normal promediada en el borde del círculo
      let nx = 0;
      let ny = 0;
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        const v = this.sample(p.x + Math.cos(a) * r, p.y + Math.sin(a) * r);
        if (v > 0) {
          nx -= Math.cos(a) * (v + 0.1);
          ny -= Math.sin(a) * (v + 0.1);
        }
      }
      let l = Math.hypot(nx, ny);
      if (l < 1e-5) {
        const n = this.normal(p.x, p.y);
        nx = n.x;
        ny = n.y;
        l = 1;
      }
      nx /= l;
      ny /= l;
      p.x += nx * 2.2;
      p.y += ny * 2.2;
      hit = { x: nx, y: ny };
    }
    return hit;
  }

  randomOpen(rng: Rng, y0: number, y1: number, clearance: number, tries = 40): Pt | null {
    for (let k = 0; k < tries; k++) {
      const x = rng.range(50, this.W - 50);
      const y = rng.range(Math.max(30, y0), Math.min(this.goalPx, y1));
      if (this.isOpen(x, y, clearance)) return { x, y };
    }
    return null;
  }

  /** Un punto de pared con agua libre delante (para morenas). */
  wallSpot(rng: Rng, y0: number, y1: number): Anchor | null {
    const cands = this.anchors.filter((a) => a.y > y0 && a.y < y1 && Math.abs(a.nx) > 0.5);
    for (let k = 0; k < 20 && cands.length; k++) {
      const a = rng.pick(cands);
      if (this.isOpen(a.x + a.nx * 90, a.y + a.ny * 90, 30)) return a;
    }
    return null;
  }

  // ----------------------------------------------------------------- dibujo

  /** Bioma en una profundidad (en el modo infinito cambia por franjas). */
  biomeAt(y: number): Biome {
    return bandAt(this.level, y)?.biome ?? this.level.biome;
  }

  /** Busca los bordes de la roca: sirven para decorar y colocar morenas, carámbanos, fumarolas... */
  private computeAnchors(jFrom = 0, jTo = this.rows - 1): void {
    const cols = this.cols;
    for (let j = jFrom; j < jTo; j++) {
      const y = j * C;
      if (y < OPEN_TOP + 80 || y > this.floorY + 10) continue;
      for (let i = 0; i < cols - 1; i++) {
        const a = this.data[j * cols + i];
        const b = this.data[j * cols + i + 1];
        const c = this.data[(j + 1) * cols + i + 1];
        const d = this.data[(j + 1) * cols + i];
        const pos = (a > 0 ? 1 : 0) + (b > 0 ? 1 : 0) + (c > 0 ? 1 : 0) + (d > 0 ? 1 : 0);
        if (pos === 0 || pos === 4) continue;
        // Punto aproximado del borde dentro de la celda
        const x = i * C;
        const pts: number[] = [];
        const edges: [number, number, number, number, number, number][] = [
          [x, y, a, x + C, y, b],
          [x + C, y, b, x + C, y + C, c],
          [x + C, y + C, c, x, y + C, d],
          [x, y + C, d, x, y, a],
        ];
        for (const [ax, ay, av, bx, by, bv] of edges) {
          if ((av > 0) !== (bv > 0)) {
            const t = av / (av - bv);
            pts.push(ax + (bx - ax) * t, ay + (by - ay) * t);
          }
        }
        if (pts.length < 4) continue;
        const mx = (pts[0] + pts[2]) / 2;
        const my = (pts[1] + pts[3]) / 2;
        const n = this.normal(mx, my);
        this.anchors.push({ x: mx, y: my, nx: n.x, ny: n.y });
      }
    }
  }

  /** Decide qué decoración va en cada borde (siempre igual para el mismo nivel). */
  private planDecor(from = 0): void {
    const rng = new Rng(`deco-${this.level.index}-${from}`);
    for (let ai = from; ai < this.anchors.length; ai++) {
      const a = this.anchors[ai];
      const decor = this.biomeAt(a.y).decor;
      const floor = a.ny < -0.55;
      const ceil = a.ny > 0.55;
      if (!rng.chance(floor ? 0.3 : 0.1)) continue;
      const seed = rng.int(0, 1e9);
      const add = (kind: DecorKind) => this.decor.push({ kind, x: a.x, y: a.y, nx: a.nx, ny: a.ny, seed });
      const dyn = (kind: DynDecor['kind'], h: number, color: number) =>
        this.dyn.push({ kind, x: a.x, y: a.y, nx: a.nx, ny: a.ny, h, color, phase: rng.range(0, 6) });
      if (decor === 'sand') {
        if (floor && rng.chance(0.45)) dyn('grass', rng.range(18, 34), 0x4fbf6a);
        else if (floor && rng.chance(0.4)) add('starfish');
        else if (floor) add(rng.chance(0.5) ? 'shell' : 'pebbles');
      } else if (decor === 'reef') {
        if (floor && rng.chance(0.35)) add('coral');
        else if (floor && rng.chance(0.35)) add(rng.chance(0.5) ? 'brain' : 'fan');
        else if (floor || rng.chance(0.3)) dyn('anemone', rng.range(12, 22), rng.pick([0xff7ab0, 0x7affd0, 0xffd27a]));
      } else if (decor === 'kelp') {
        if (floor && rng.chance(0.55)) dyn('kelp', rng.range(100, 240), rng.pick([0x3f9e4f, 0x5bb04a, 0x6a9a2a]));
        else if (floor && rng.chance(0.4)) add('urchinRock');
        else if (floor) dyn('grass', rng.range(16, 30), 0x5bb04a);
      } else if (decor === 'sponge') {
        // Arrecife de esponjas de cristal: jarrones translúcidos en el suelo y alguno en las paredes
        if (floor && rng.chance(0.6)) add('glassSponge');
        else if (!ceil && rng.chance(0.3)) add('glassSponge');
        else if (floor) add('pebbles');
      } else if (decor === 'ice') {
        if (ceil && rng.chance(0.7)) add('icicle');
        else if (floor && rng.chance(0.5)) add('iceCrystal');
        else if (floor) add('snowMound');
      } else if (decor === 'volcano') {
        if (floor && rng.chance(0.35)) add('chimney');
        else if (floor && rng.chance(0.4)) dyn('tube', rng.range(14, 28), 0xff5a3a);
        else if (ceil && rng.chance(0.4)) add('stalactite');
        else add('pebbles');
      } else {
        if (floor && rng.chance(0.4)) add('crystal');
        else if (floor && rng.chance(0.35)) add('mushroom');
        else if (ceil && rng.chance(0.5)) add('stalactite');
        else dyn('tube', rng.range(14, 30), 0x7affd0);
      }
    }
  }

  /**
   * Pinta un trozo de cueva con iluminación por píxel: bisel en los bordes,
   * oclusión en el interior, textura, capa superior (arena, musgo, nieve) y sombra sobre el agua.
   * `buf` es un ImageData de w×h en resolución de mundo (1 px = 1 px de mundo).
   */
  /** Datos para pintar la roca (también se envían al worker). */
  rockSource(): RockSource {
    if (this.level.bands) bandAt(this.level, this.H + 1000);
    const bands = this.level.bands;
    return {
      data: this.data,
      cols: this.cols,
      rows: this.rows,
      W: this.W,
      bandPx: bands ? bands[0].toM * PX_PER_M - bands[0].fromM * PX_PER_M : 0,
      biomes: bands ? bands.map((b) => b.biome) : [this.level.biome],
    };
  }

  paintRock(buf: ImageData, x0: number, y0: number, scale = 1): void {
    paintRock(this.rockSource(), buf.data, buf.width, buf.height, x0, y0, scale);
  }

  /** Dibuja la decoración fija que cae dentro del rectángulo (en coordenadas de mundo). */
  paintDecor(ctx: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number): void {
    for (const d of this.decor) {
      if (d.x < x0 - 60 || d.x > x0 + w + 60 || d.y < y0 - 60 || d.y > y0 + h + 60) continue;
      paintDecorItem(ctx, d, this.biomeAt(d.y));
    }
  }

  /** Dibuja la decoración que se mece (algas, anémonas...) visible en pantalla. */
  drawDynamic(g: Phaser.GameObjects.Graphics, top: number, bottom: number, t: number): void {
    for (const d of this.dyn) {
      if (d.y < top - 240 || d.y > bottom + 40) continue;
      if (d.kind === 'kelp') {
        const n = 10;
        let x = d.x;
        let y = d.y;
        const pts: number[] = [x, y];
        for (let k = 1; k <= n; k++) {
          const sway = Math.sin(t * 1.3 + d.phase + k * 0.45) * (k / n) * 2.4;
          x += sway;
          y -= d.h / n;
          pts.push(x, y);
        }
        for (let k = 0; k < n; k++) {
          const w = 7 * (1 - k / n) + 2;
          g.lineStyle(w, d.color, 0.95);
          g.lineBetween(pts[k * 2], pts[k * 2 + 1], pts[k * 2 + 2], pts[k * 2 + 3]);
          if (k % 2 === 1) {
            // hojas
            const lx = pts[k * 2];
            const ly = pts[k * 2 + 1];
            const s = (k % 4 === 1 ? 1 : -1) * (1 + Math.sin(t * 2 + d.phase + k) * 0.2);
            g.fillStyle(d.color, 0.85);
            g.fillEllipse(lx + s * 9, ly - 3, 16, 6);
          }
        }
      } else if (d.kind === 'grass') {
        for (let k = -1; k <= 1; k++) {
          const sway = Math.sin(t * 1.8 + d.phase + k) * 4;
          g.lineStyle(2.5, d.color, 0.9);
          const bx = d.x + k * 4;
          g.beginPath();
          g.moveTo(bx, d.y);
          g.lineTo(bx + sway * 0.4 + d.nx * d.h * 0.5, d.y + d.ny * d.h * 0.5);
          g.lineTo(bx + sway + d.nx * d.h, d.y + d.ny * d.h);
          g.strokePath();
        }
      } else if (d.kind === 'anemone') {
        const base = Math.atan2(d.ny, d.nx);
        for (let k = 0; k < 7; k++) {
          const a = base + (k - 3) * 0.22 + Math.sin(t * 2 + d.phase + k) * 0.12;
          const ex = d.x + Math.cos(a) * d.h;
          const ey = d.y + Math.sin(a) * d.h;
          g.lineStyle(3, d.color, 0.9);
          g.lineBetween(d.x, d.y, ex, ey);
          g.fillStyle(0xffffff, 0.8);
          g.fillCircle(ex, ey, 2);
        }
      } else {
        // gusanos de tubo
        for (let k = 0; k < 3; k++) {
          const bx = d.x + (k - 1) * 6;
          const h = d.h * (0.7 + k * 0.15);
          const ex = bx + d.nx * h;
          const ey = d.y + d.ny * h;
          g.lineStyle(4, 0xe8e2d0, 0.9);
          g.lineBetween(bx, d.y, ex, ey);
          const open = 3 + Math.sin(t * 3 + d.phase + k) * 1.5;
          g.fillStyle(d.color);
          g.fillCircle(ex, ey, open);
        }
      }
    }
  }

  /** Imagen pequeña del mapa completo para el minimapa (1 px = SCALE px de mundo). */
  minimapCanvas(scene: Phaser.Scene, key: string, scale: number): void {
    const w = Math.ceil(this.W / scale);
    const h = Math.ceil(this.H / scale);
    if (scene.textures.exists(key)) scene.textures.remove(key);
    const tex = scene.textures.createCanvas(key, w, h)!;
    const ctx = tex.getContext();
    const img = ctx.createImageData(w, h);
    const rock = Phaser.Display.Color.IntegerToColor(this.level.biome.rockLight);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const v = this.sample(x * scale, y * scale);
        const o = (y * w + x) * 4;
        if (v > 0) {
          img.data[o] = rock.red;
          img.data[o + 1] = rock.green;
          img.data[o + 2] = rock.blue;
          img.data[o + 3] = 230;
        } else {
          img.data[o] = 10;
          img.data[o + 1] = 40;
          img.data[o + 2] = 70;
          img.data[o + 3] = 150;
        }
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.refresh();
  }
}

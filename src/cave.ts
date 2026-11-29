import Phaser from 'phaser';
import { Biome, LevelDef, PX_PER_M, bandAt } from './config';
import { Noise2D, Rng, clamp, smoothstep } from './rng';
import { paintDecorItem } from './decor';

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
  | 'icicle' | 'iceCrystal' | 'snowMound' | 'chimney' | 'stalactite' | 'crystal' | 'mushroom';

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
  readonly H: number;
  readonly cols: number;
  readonly rows: number;
  readonly data: Float32Array;
  readonly goalPx: number;
  readonly floorY: number;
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
    this.goalPx = level.goalM * PX_PER_M;
    this.floorY = this.goalPx + 60;
    this.H = this.goalPx + 420;
    this.cols = Math.ceil(this.W / C) + 1;
    this.rows = Math.ceil(this.H / C) + 1;
    this.data = new Float32Array(this.cols * this.rows);
    this.boatX = this.W / 2;
    this.generate();
    this.computeAnchors();
    this.planDecor();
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
  private computeAnchors(): void {
    const cols = this.cols;
    for (let j = 0; j < this.rows - 1; j++) {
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
  private planDecor(): void {
    const rng = new Rng(`deco-${this.level.index}`);
    for (const a of this.anchors) {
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
  paintRock(buf: ImageData, x0: number, y0: number): void {
    const w = buf.width;
    const h = buf.height;
    const out = buf.data;
    let bm = this.biomeAt(y0);
    let dr = 0, dg = 0, db = 0, mr = 0, mg = 0, mb = 0, lr = 0, lg = 0, lb = 0, tr = 0, tg = 0, tb = 0, gr = 0, gg = 0, gb = 0;
    let glow = false;
    const setBiome = (b: Biome) => {
      bm = b;
      [dr, dg, db] = [(b.rockDark >> 16) & 255, (b.rockDark >> 8) & 255, b.rockDark & 255];
      [mr, mg, mb] = [(b.rock >> 16) & 255, (b.rock >> 8) & 255, b.rock & 255];
      [lr, lg, lb] = [(b.rockLight >> 16) & 255, (b.rockLight >> 8) & 255, b.rockLight & 255];
      [tr, tg, tb] = [(b.top >> 16) & 255, (b.top >> 8) & 255, b.top & 255];
      const gc = b.glowCracks || 0;
      [gr, gg, gb] = [(gc >> 16) & 255, (gc >> 8) & 255, gc & 255];
      glow = gc !== 0;
    };
    setBiome(bm);
    const tex = Cave.texture();
    const cols = this.cols;
    const data = this.data;
    const inv = 1 / C;
    // Luz desde arriba a la izquierda
    const Lx = -0.35;
    const Ly = -0.75;
    const Lz = 0.56;
    const sampleAt = (x: number, y: number): number => {
      if (x < 0 || x > this.W) return 2;
      if (y < 0) return -2;
      const gx = x * inv;
      const gy = y * inv;
      const i = gx | 0;
      const j = gy | 0;
      if (j >= this.rows - 1) return 2;
      const fx = gx - i;
      const fy = gy - j;
      const i1 = i + 1 < cols ? i + 1 : i;
      const k = j * cols;
      const a = data[k + i];
      const b = data[k + i1];
      const c = data[k + cols + i];
      const d = data[k + cols + i1];
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
    let o = 0;
    for (let py = 0; py < h; py++) {
      const y = y0 + py;
      if (this.level.bands) {
        const b = this.biomeAt(y);
        if (b !== bm) setBiome(b);
      }
      for (let px = 0; px < w; px++, o += 4) {
        const x = x0 + px;
        const t1 = tex[((y & 255) << 8) | (x & 255)];
        // Textura grande muestreada con interpolación (si no, se ven bloques)
        const qx = x * 0.25;
        const qy = y * 0.25;
        const ix = qx | 0;
        const iy = qy | 0;
        const fx = qx - ix;
        const fy = qy - iy;
        const r0 = (iy & 255) << 8;
        const r1 = ((iy + 1) & 255) << 8;
        const c0 = ix & 255;
        const c1 = (ix + 1) & 255;
        const q00 = tex[r0 | c0];
        const q10 = tex[r0 | c1];
        const t2 = q00 + (q10 - q00) * fx + (tex[r1 | c0] - q00 + (tex[r1 | c1] - tex[r1 | c0] - q10 + q00) * fx) * fy;
        // Densidad con un poco de rugosidad en el borde
        const d = sampleAt(x, y) + (t1 - 0.5) * 0.05 + (t2 - 0.5) * 0.06;
        if (d < 0) {
          // Agua: halo alrededor de la roca + sombra proyectada bajo los salientes (luz desde arriba)
          let a = 0;
          if (d > -0.35) {
            const s = 1 + d / 0.35;
            a = s * s * 60;
          }
          const above = sampleAt(x, y - 22);
          if (above > -0.15) {
            const sh = Math.min(1, (above + 0.15) * 2.5) * 95;
            if (sh > a) a = sh;
          }
          if (a < 2) {
            out[o + 3] = 0;
            continue;
          }
          out[o] = dr * 0.25;
          out[o + 1] = dg * 0.25;
          out[o + 2] = db * 0.25;
          out[o + 3] = a;
          continue;
        }
        const gx = sampleAt(x + 3, y) - sampleAt(x - 3, y);
        const gy = sampleAt(x, y + 3) - sampleAt(x, y - 3);
        // Bisel: cerca del borde la superficie está inclinada, dentro es plana
        const bevel = d < 0.7 ? 1 - d / 0.7 : 0;
        const k = 9 * bevel * bevel;
        let nx = -gx * k;
        let ny = -gy * k;
        let nz = 1;
        const nl = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz);
        nx *= nl;
        ny *= nl;
        nz *= nl;
        let diff = nx * Lx + ny * Ly + nz * Lz;
        if (diff < 0) diff = 0;
        // Oclusión: más oscuro hacia el interior
        const ao = 1 - 0.45 * (d > 1.6 ? 1 : d / 1.6);
        let s = (0.25 + diff * 1.05) * ao * (0.82 + t1 * 0.22 + t2 * 0.18);
        if (s > 1.35) s = 1.35;
        let r: number;
        let g: number;
        let b: number;
        if (s < 0.6) {
          const u = s / 0.6;
          r = dr * (1 - u) + mr * u;
          g = dg * (1 - u) + mg * u;
          b = db * (1 - u) + mb * u;
        } else {
          const u = (s - 0.6) / 0.75;
          r = mr * (1 - u) + lr * u;
          g = mg * (1 - u) + lg * u;
          b = mb * (1 - u) + lb * u;
        }
        // Brillo especular en los bordes que miran a la luz
        if (bevel > 0.25 && diff > 0.78) {
          const sp = Math.pow((diff - 0.78) / 0.22, 3) * 0.55 * bevel;
          r += (255 - r) * sp;
          g += (255 - g) * sp;
          b += (255 - b) * sp;
        }
        // Capa superior en las caras que miran hacia arriba
        if (bm.topAmount > 0 && ny < -0.15 && d < 0.45) {
          let c = (-ny - 0.15) * 2.2 * (1 - d / 0.45) * bm.topAmount;
          c += (t1 - 0.5) * 0.5;
          if (c > 0) {
            if (c > 1) c = 1;
            const sh = 0.75 + diff * 0.45;
            r = r * (1 - c) + tr * sh * c;
            g = g * (1 - c) + tg * sh * c;
            b = b * (1 - c) + tb * sh * c;
          }
        }
        // Vetas brillantes (lava, cristales)
        if (glow && d > 0.22) {
          const ridge = 1 - Math.abs(t2 * 2 - 1);
          if (ridge > 0.86) {
            let v = (ridge - 0.86) / 0.14;
            v = v * v * (3 - 2 * v) * 0.75 * Math.min(1, (d - 0.22) * 4);
            r = r * (1 - v) + gr * v;
            g = g * (1 - v) + gg * v;
            b = b * (1 - v) + gb * v;
          }
        }
        out[o] = r > 255 ? 255 : r;
        out[o + 1] = g > 255 ? 255 : g;
        out[o + 2] = b > 255 ? 255 : b;
        const a = d * 26 + 0.5;
        out[o + 3] = a >= 1 ? 255 : a * 255;
      }
    }
  }

  private static tex: Float32Array | null = null;

  /** Textura de ruido 256×256 que se repite sin costuras. */
  static texture(): Float32Array {
    if (Cave.tex) return Cave.tex;
    const t = new Float32Array(256 * 256);
    const n = new Noise2D('textura-roca');
    for (let y = 0; y < 256; y++) {
      for (let x = 0; x < 256; x++) {
        // Ruido periódico: mezcla de las cuatro esquinas del toro
        const fx = x / 256;
        const fy = y / 256;
        const s = (ax: number, ay: number) => n.fbm(ax / 28, ay / 28, 3);
        const v =
          s(x, y) * (1 - fx) * (1 - fy) + s(x - 256, y) * fx * (1 - fy) + s(x, y - 256) * (1 - fx) * fy + s(x - 256, y - 256) * fx * fy;
        t[y * 256 + x] = Math.min(1, Math.max(0, v * 0.9 + 0.5));
      }
    }
    Cave.tex = t;
    return t;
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

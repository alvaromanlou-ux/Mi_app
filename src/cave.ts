import Phaser from 'phaser';
import { Biome, LevelDef, PX_PER_M } from './config';
import { Noise2D, Rng, clamp, smoothstep } from './rng';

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

  /** Construye el dibujo estático de una franja horizontal de la cueva. */
  buildChunk(scene: Phaser.Scene, y0: number, y1: number, rng: Rng): Phaser.GameObjects.Graphics {
    const g = scene.make.graphics({ x: 0, y: 0 }, false);
    const bm = this.level.biome;
    const j0 = Math.max(0, Math.floor(y0 / C));
    const j1 = Math.min(this.rows - 2, Math.ceil(y1 / C));

    this.fillLayer(g, j0, j1, 0, bm.rock);
    this.fillLayer(g, j0, j1, 0.45, bm.rockDark);
    this.rimAndAnchors(g, j0, j1, bm);

    // Textura: manchas dentro de la roca
    for (let j = j0; j < j1; j++) {
      for (let i = 0; i < this.cols - 1; i++) {
        const v = this.data[j * this.cols + i];
        if (v > 0.15 && rng.chance(0.06)) {
          const x = i * C + rng.range(0, C);
          const y = j * C + rng.range(0, C);
          g.fillStyle(rng.chance(0.5) ? bm.rockDark : bm.rockLight, 0.35);
          g.fillCircle(x, y, rng.range(1.5, 4.5));
        }
      }
    }
    this.staticDecor(g, y0, y1, rng);
    return g;
  }

  private corner(i: number, j: number): number {
    return this.data[j * this.cols + i];
  }

  private fillLayer(g: Phaser.GameObjects.Graphics, j0: number, j1: number, iso: number, color: number): void {
    g.fillStyle(color);
    const cols = this.cols;
    for (let j = j0; j < j1; j++) {
      let run = -1;
      const y = j * C;
      for (let i = 0; i < cols - 1; i++) {
        const a = this.corner(i, j) - iso;
        const b = this.corner(i + 1, j) - iso;
        const c = this.corner(i + 1, j + 1) - iso;
        const d = this.corner(i, j + 1) - iso;
        const full = a > 0 && b > 0 && c > 0 && d > 0;
        if (full) {
          if (run < 0) run = i;
          continue;
        }
        if (run >= 0) {
          g.fillRect(run * C - 0.5, y - 0.5, (i - run) * C + 1, C + 1);
          run = -1;
        }
        if (a <= 0 && b <= 0 && c <= 0 && d <= 0) continue;
        // Celda de borde: polígono por marching squares
        const x = i * C;
        const pts: number[] = [];
        const corners: [number, number, number][] = [
          [x, y, a],
          [x + C, y, b],
          [x + C, y + C, c],
          [x, y + C, d],
        ];
        for (let k = 0; k < 4; k++) {
          const [cx, cy, cv] = corners[k];
          const [nx, ny, nv] = corners[(k + 1) % 4];
          if (cv > 0) pts.push(cx, cy);
          if ((cv > 0) !== (nv > 0)) {
            const t = cv / (cv - nv);
            pts.push(cx + (nx - cx) * t, cy + (ny - cy) * t);
          }
        }
        for (let k = 2; k < pts.length / 2; k++) {
          g.fillTriangle(pts[0], pts[1], pts[k * 2 - 2], pts[k * 2 - 1], pts[k * 2], pts[k * 2 + 1]);
        }
      }
      if (run >= 0) g.fillRect(run * C - 0.5, y - 0.5, (cols - 1 - run) * C + 1, C + 1);
    }
  }

  private rimAndAnchors(g: Phaser.GameObjects.Graphics, j0: number, j1: number, bm: Biome): void {
    for (let j = j0; j < j1; j++) {
      const y = j * C;
      for (let i = 0; i < this.cols - 1; i++) {
        const x = i * C;
        const a = this.corner(i, j);
        const b = this.corner(i + 1, j);
        const c = this.corner(i + 1, j + 1);
        const d = this.corner(i, j + 1);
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
        for (let k = 0; k + 3 < pts.length; k += 4) {
          const mx = (pts[k] + pts[k + 2]) / 2;
          const my = (pts[k + 1] + pts[k + 3]) / 2;
          const n = this.normal(mx, my);
          // Luz desde arriba: los suelos brillan, los techos quedan en sombra
          if (n.y < -0.35) g.lineStyle(4, bm.rockLight, 0.95);
          else if (n.y > 0.35) g.lineStyle(3, bm.rockDark, 0.9);
          else g.lineStyle(3, Phaser.Display.Color.Interpolate.ColorWithColor(
            Phaser.Display.Color.IntegerToColor(bm.rock), Phaser.Display.Color.IntegerToColor(bm.rockLight), 2, 1).color, 0.8);
          g.lineBetween(pts[k], pts[k + 1], pts[k + 2], pts[k + 3]);
          if (my > OPEN_TOP + 100 && my < this.floorY + 10) this.anchors.push({ x: mx, y: my, nx: n.x, ny: n.y });
        }
      }
    }
  }

  private staticDecor(g: Phaser.GameObjects.Graphics, y0: number, y1: number, rng: Rng): void {
    const decor = this.level.biome.decor;
    const list = this.anchors.filter((a) => a.y >= y0 && a.y < y1);
    for (const a of list) {
      const floor = a.ny < -0.55;
      const ceil = a.ny > 0.55;
      if (!rng.chance(floor ? 0.32 : 0.12)) continue;
      const ax = a.x;
      const ay = a.y;
      if (decor === 'sand') {
        if (floor && rng.chance(0.5)) this.dyn.push({ kind: 'grass', x: ax, y: ay, nx: a.nx, ny: a.ny, h: rng.range(18, 34), color: 0x4fbf6a, phase: rng.range(0, 6) });
        else if (floor && rng.chance(0.4)) this.starfish(g, ax, ay - 3, rng);
        else if (floor) this.shell(g, ax, ay - 2, rng);
      } else if (decor === 'reef') {
        if (floor && rng.chance(0.4)) this.coralBranch(g, ax, ay, a, rng.pick([0xff6fa8, 0xffc94d, 0xb57bff, 0xff8a5c]), rng);
        else if (floor && rng.chance(0.4)) this.brainCoral(g, ax, ay, rng);
        else if (floor || rng.chance(0.3)) this.dyn.push({ kind: 'anemone', x: ax, y: ay, nx: a.nx, ny: a.ny, h: rng.range(12, 22), color: rng.pick([0xff7ab0, 0x7affd0, 0xffd27a]), phase: rng.range(0, 6) });
      } else if (decor === 'kelp') {
        if (floor && rng.chance(0.6)) this.dyn.push({ kind: 'kelp', x: ax, y: ay, nx: 0, ny: -1, h: rng.range(90, 220), color: rng.pick([0x3f9e4f, 0x5bb04a, 0x2f8a46]), phase: rng.range(0, 6) });
        else if (floor) this.dyn.push({ kind: 'grass', x: ax, y: ay, nx: a.nx, ny: a.ny, h: rng.range(16, 30), color: 0x5bb04a, phase: rng.range(0, 6) });
      } else if (decor === 'cave') {
        if (ceil && rng.chance(0.6)) this.stalactite(g, ax, ay, rng, 1);
        else if (floor && rng.chance(0.5)) this.stalactite(g, ax, ay, rng, -1);
        else if (floor) this.crystal(g, ax, ay, a, 0x7fd8ff, rng);
      } else if (decor === 'deep') {
        if (floor && rng.chance(0.5)) this.sponge(g, ax, ay, rng);
        else if (floor || rng.chance(0.4)) this.dyn.push({ kind: 'tube', x: ax, y: ay, nx: a.nx, ny: a.ny, h: rng.range(14, 28), color: 0xff5a6a, phase: rng.range(0, 6) });
      } else {
        if (floor && rng.chance(0.5)) this.crystal(g, ax, ay, a, rng.pick([0xb57bff, 0x5ce1ff]), rng);
        else if (ceil && rng.chance(0.5)) this.stalactite(g, ax, ay, rng, 1);
        else this.dyn.push({ kind: 'tube', x: ax, y: ay, nx: a.nx, ny: a.ny, h: rng.range(14, 30), color: 0x7affd0, phase: rng.range(0, 6) });
      }
    }
  }

  private starfish(g: Phaser.GameObjects.Graphics, x: number, y: number, rng: Rng): void {
    const col = rng.pick([0xff7a4a, 0xffb23f, 0xe85a8a]);
    const r = rng.range(6, 9);
    const rot = rng.range(0, 6);
    const pts: Phaser.Geom.Point[] = [];
    for (let k = 0; k < 10; k++) {
      const rr = k % 2 ? r * 0.42 : r;
      const a = rot + (k / 10) * Math.PI * 2;
      pts.push(new Phaser.Geom.Point(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.6));
    }
    g.fillStyle(col);
    g.fillPoints(pts, true);
  }

  private shell(g: Phaser.GameObjects.Graphics, x: number, y: number, rng: Rng): void {
    const r = rng.range(4, 7);
    g.fillStyle(0xf5e1c8);
    g.slice(x, y, r, Math.PI, 0, false);
    g.fillPath();
    g.lineStyle(1, 0xc9a07a);
    for (let k = 1; k < 4; k++) g.lineBetween(x, y, x + Math.cos(Math.PI + (k * Math.PI) / 4) * r, y + Math.sin(Math.PI + (k * Math.PI) / 4) * r);
  }

  private coralBranch(g: Phaser.GameObjects.Graphics, x: number, y: number, a: Anchor, col: number, rng: Rng): void {
    const base = Math.atan2(a.ny, a.nx);
    const branch = (bx: number, by: number, ang: number, len: number, w: number, depth: number) => {
      const ex = bx + Math.cos(ang) * len;
      const ey = by + Math.sin(ang) * len;
      g.lineStyle(w, col);
      g.lineBetween(bx, by, ex, ey);
      g.fillStyle(col);
      g.fillCircle(ex, ey, w * 0.55);
      if (depth > 0) {
        branch(ex, ey, ang - rng.range(0.3, 0.7), len * 0.72, w * 0.72, depth - 1);
        branch(ex, ey, ang + rng.range(0.3, 0.7), len * 0.72, w * 0.72, depth - 1);
      }
    };
    branch(x, y, base + rng.range(-0.2, 0.2), rng.range(12, 20), 6, 2);
  }

  private brainCoral(g: Phaser.GameObjects.Graphics, x: number, y: number, rng: Rng): void {
    const r = rng.range(9, 15);
    const col = rng.pick([0xe0a35c, 0xc77bd6, 0x8fd16a]);
    g.fillStyle(col);
    g.slice(x, y + 2, r, Math.PI, 0, false);
    g.fillPath();
    g.lineStyle(1.5, 0x000000, 0.2);
    for (let k = 1; k < 4; k++) {
      g.beginPath();
      g.arc(x, y + 2, (r * k) / 4, Math.PI, 0, false);
      g.strokePath();
    }
  }

  private stalactite(g: Phaser.GameObjects.Graphics, x: number, y: number, rng: Rng, dir: number): void {
    const h = rng.range(14, 34);
    const w = rng.range(5, 10);
    const bm = this.level.biome;
    g.fillStyle(bm.rock);
    g.fillTriangle(x - w, y, x + w, y, x + rng.range(-2, 2), y + dir * h);
    g.fillStyle(bm.rockLight, 0.5);
    g.fillTriangle(x - w * 0.5, y, x, y, x, y + dir * h * 0.8);
  }

  private crystal(g: Phaser.GameObjects.Graphics, x: number, y: number, a: Anchor, col: number, rng: Rng): void {
    const base = Math.atan2(a.ny, a.nx);
    for (let k = 0; k < 3; k++) {
      const ang = base + rng.range(-0.6, 0.6);
      const len = rng.range(10, 22);
      const w = rng.range(3, 5);
      const px = -Math.sin(ang) * w;
      const py = Math.cos(ang) * w;
      const tx = x + Math.cos(ang) * len;
      const ty = y + Math.sin(ang) * len;
      g.fillStyle(col, 0.85);
      g.fillTriangle(x + px, y + py, x - px, y - py, tx, ty);
      g.fillStyle(0xffffff, 0.5);
      g.fillTriangle(x, y, x - px, y - py, tx, ty);
    }
  }

  private sponge(g: Phaser.GameObjects.Graphics, x: number, y: number, rng: Rng): void {
    const col = rng.pick([0xe0a040, 0xc05a3a, 0x9a6ad0]);
    for (let k = 0; k < 3; k++) {
      const h = rng.range(10, 24);
      const ox = (k - 1) * 7 + rng.range(-2, 2);
      g.fillStyle(col);
      g.fillRoundedRect(x + ox - 3.5, y - h, 7, h + 2, 3);
      g.fillStyle(0x000000, 0.35);
      g.fillEllipse(x + ox, y - h + 2, 4, 2.5);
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

// Pintado de la roca con luz por píxel. Módulo puro (sin Phaser) para poder usarlo en un Web Worker.
import { Noise2D } from './rng';

export interface RockBiome {
  rock: number;
  rockLight: number;
  rockDark: number;
  top: number;
  topAmount: number;
  glowCracks: number;
}

export interface RockSource {
  data: Float32Array;
  cols: number;
  rows: number;
  W: number;
  bandPx: number; // > 0: el bioma cambia por franjas de esta altura
  biomes: RockBiome[];
}

const C = 16;

let texCache: Float32Array | null = null;

/** Textura de ruido 256×256 que se repite sin costuras. */
export function rockTexture(): Float32Array {
  if (texCache) return texCache;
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
  texCache = t;
  return t;
}


export function paintRock(src: RockSource, out: Uint8ClampedArray, w: number, h: number, x0: number, y0: number, scale = 1): void {
  const biomeAt = (y: number): RockBiome => (src.bandPx > 0 ? src.biomes[Math.max(0, Math.min(src.biomes.length - 1, Math.floor(y / src.bandPx)))] : src.biomes[0]);
  let bm = biomeAt(y0);
  let dr = 0, dg = 0, db = 0, mr = 0, mg = 0, mb = 0, lr = 0, lg = 0, lb = 0, tr = 0, tg = 0, tb = 0, gr = 0, gg = 0, gb = 0;
  let glow = false;
  const setBiome = (b: RockBiome) => {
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
  const tex = rockTexture();
  const cols = src.cols;
  const data = src.data;
  const inv = 1 / C;
  // Luz desde arriba a la izquierda
  const Lx = -0.35;
  const Ly = -0.75;
  const Lz = 0.56;
  const sampleAt = (x: number, y: number): number => {
    if (x < 0 || x > src.W) return 2;
    if (y < 0) return -2;
    const gx = x * inv;
    const gy = y * inv;
    const i = gx | 0;
    const j = gy | 0;
    if (j >= src.rows - 1) return 2;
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
    const y = Math.floor(y0 + py * scale);
    if (src.bandPx > 0) {
      const b = biomeAt(y);
      if (b !== bm) setBiome(b);
    }
    for (let px = 0; px < w; px++, o += 4) {
      const x = Math.floor(x0 + px * scale);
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
      const a = (d * 26) / scale + 0.5;
      out[o + 3] = a >= 1 ? 255 : a * 255;
    }
  }
}


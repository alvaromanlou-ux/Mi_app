// Dibujo procedural animado: cada criatura se dibuja en cada fotograma a partir de
// una "columna vertebral" que ondula, así el cuerpo se dobla de verdad al nadar.
import Phaser from 'phaser';
import { EnemyDef, FishDef, WeaponKind } from './config';

type G = Phaser.GameObjects.Graphics;

export interface P {
  x: number;
  y: number;
}

const darken = (c: number, f: number) => {
  const r = ((c >> 16) & 255) * f;
  const g = ((c >> 8) & 255) * f;
  const b = (c & 255) * f;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
};

const lighten = (c: number, f: number) => {
  const r = (c >> 16) & 255;
  const g = (c >> 8) & 255;
  const b = c & 255;
  return (Math.round(r + (255 - r) * f) << 16) | (Math.round(g + (255 - g) * f) << 8) | Math.round(b + (255 - b) * f);
};

export const mix = (a: number, b: number, t: number) => {
  const r = ((a >> 16) & 255) * (1 - t) + ((b >> 16) & 255) * t;
  const g = ((a >> 8) & 255) * (1 - t) + ((b >> 8) & 255) * t;
  const bl = (a & 255) * (1 - t) + (b & 255) * t;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
};

export interface BodyFrame {
  N: number;
  spine: P[];
  nrm: P[];
  w: number[];
  ca: number;
  sa: number;
  flip: number;
  /** Punto del cuerpo: u = 0 cabeza, 1 cola; side = -1 lomo, +1 vientre (en fracciones del ancho). */
  at: (u: number, side: number) => P;
  nAt: (u: number) => P;
}

export type Profile = (u: number) => number;

export const fishProfile: Profile = (u) =>
  u < 0.3 ? 0.45 + 0.55 * Math.sin(((u / 0.3) * Math.PI) / 2) : Math.cos((((u - 0.3) / 0.7) * Math.PI) / 2) * 0.86 + 0.14;
export const sharkProfile: Profile = (u) =>
  u < 0.22 ? 0.3 + 0.7 * Math.pow(u / 0.22, 0.6) : Math.cos((((u - 0.22) / 0.78) * Math.PI) / 2) * 0.86 + 0.12;
const anglerProfile: Profile = (u) => (u < 0.35 ? 0.75 + 0.25 * Math.sin((u / 0.35) * (Math.PI / 2)) : Math.cos((((u - 0.35) / 0.65) * Math.PI) / 2) * 0.85 + 0.15);
const squidProfile: Profile = (u) => (u < 0.55 ? 0.25 + 0.75 * Math.sin(((u / 0.55) * Math.PI) / 2) : 1 - (u - 0.55) * 0.9);
const eelProfile: Profile = (u) => (u < 0.1 ? 0.6 + 4 * u : 1 - u * 0.7);
const pufferProfile: Profile = (u) => Math.sqrt(Math.max(0, 1 - Math.pow((u - 0.45) / 0.55, 2))) * 0.95 + 0.05;

export interface BodyOpts {
  x: number;
  y: number;
  angle: number;
  len: number;
  h: number;
  phase: number;
  amp: number;
  top: number;
  belly: number;
  profile?: Profile;
  N?: number;
  outline?: boolean;
  flash?: number;
  bellyFrom?: number;
  noFill?: boolean;
}

/** Dibuja un cuerpo ondulante y devuelve su geometría para añadir aletas, ojos, etc. */
export function body(g: G, o: BodyOpts): BodyFrame {
  const N = o.N ?? 12;
  const ca = Math.cos(o.angle);
  const sa = Math.sin(o.angle);
  const flip = ca < 0 ? -1 : 1;
  const px = -sa * flip;
  const py = ca * flip;
  const prof = o.profile ?? fishProfile;
  const spine: P[] = [];
  for (let k = 0; k <= N; k++) {
    const u = k / N;
    const s = o.len * (0.5 - u);
    const lat = o.amp * o.len * Math.pow(u, 1.7) * Math.sin(o.phase - u * 3.4);
    spine.push({ x: o.x + ca * s + px * lat, y: o.y + sa * s + py * lat });
  }
  const nrm: P[] = [];
  const w: number[] = [];
  for (let k = 0; k <= N; k++) {
    const a = spine[Math.max(0, k - 1)];
    const b = spine[Math.min(N, k + 1)];
    const tx = a.x - b.x;
    const ty = a.y - b.y;
    const l = Math.hypot(tx, ty) || 1;
    nrm.push({ x: (-ty / l) * flip, y: (tx / l) * flip });
    w.push((o.h / 2) * prof(k / N));
  }
  const at = (u: number, side: number): P => {
    const f = Math.min(N - 0.001, Math.max(0, u * N));
    const k = Math.floor(f);
    const t = f - k;
    const sx = spine[k].x + (spine[k + 1].x - spine[k].x) * t;
    const sy = spine[k].y + (spine[k + 1].y - spine[k].y) * t;
    const nx = nrm[k].x + (nrm[k + 1].x - nrm[k].x) * t;
    const ny = nrm[k].y + (nrm[k + 1].y - nrm[k].y) * t;
    const ww = w[k] + (w[k + 1] - w[k]) * t;
    return { x: sx + nx * ww * side, y: sy + ny * ww * side };
  };
  const nAt = (u: number): P => nrm[Math.round(Math.min(1, Math.max(0, u)) * N)];

  const frame = { N, spine, nrm, w, ca, sa, flip, at, nAt };
  if (o.noFill) return frame;
  // Sombreado por bandas con degradado en los vértices: lomo oscuro, flanco iluminado,
  // vientre claro y sombra inferior. Da sensación de volumen.
  const SIDES = [-1, -0.55, -0.05, 0.45, 1];
  const cols = [darken(o.top, 0.62), lighten(o.top, 0.16), mix(o.top, o.belly, 0.45), o.belly, darken(o.belly, 0.7)];
  const rows: P[][] = SIDES.map((sd) => {
    const r: P[] = [];
    for (let k = 0; k <= N; k++) r.push({ x: spine[k].x + nrm[k].x * w[k] * sd, y: spine[k].y + nrm[k].y * w[k] * sd });
    return r;
  });
  for (let b = 0; b < SIDES.length - 1; b++) {
    const A = rows[b];
    const Bv = rows[b + 1];
    const ca = cols[b];
    const cb = cols[b + 1];
    for (let k = 0; k < N; k++) {
      g.fillGradientStyle(ca, ca, cb, cb, 1);
      g.fillTriangle(A[k].x, A[k].y, A[k + 1].x, A[k + 1].y, Bv[k + 1].x, Bv[k + 1].y);
      g.fillGradientStyle(ca, cb, cb, cb, 1);
      g.fillTriangle(A[k].x, A[k].y, Bv[k + 1].x, Bv[k + 1].y, Bv[k].x, Bv[k].y);
    }
  }
  const top = rows[0];
  const bot = rows[SIDES.length - 1];
  // Brillo especular en el lomo
  g.lineStyle(Math.max(1, o.h * 0.07), 0xffffff, 0.22);
  g.beginPath();
  for (let k = 1; k < N - 2; k++) {
    const p = { x: spine[k].x - nrm[k].x * w[k] * 0.5, y: spine[k].y - nrm[k].y * w[k] * 0.5 };
    if (k === 1) g.moveTo(p.x, p.y);
    else g.lineTo(p.x, p.y);
  }
  g.strokePath();
  // Contraluz: borde superior iluminado por la luz que viene de arriba
  g.lineStyle(Math.max(1, o.h * 0.045), lighten(o.top, 0.6), 0.5);
  g.beginPath();
  for (let k = 0; k < N - 1; k++) {
    const p = { x: spine[k].x - nrm[k].x * w[k] * 0.9, y: spine[k].y - nrm[k].y * w[k] * 0.9 };
    if (k === 0) g.moveTo(p.x, p.y);
    else g.lineTo(p.x, p.y);
  }
  g.strokePath();
  // Escamas o textura de piel en los animales grandes
  if (o.len > 70) {
    g.fillStyle(darken(o.top, 0.72), 0.35);
    for (let k = 2; k < N - 2; k++) {
      for (const sd of [-0.65, -0.3]) {
        const q = { x: spine[k].x + nrm[k].x * w[k] * (sd + ((k % 2) * 0.12)), y: spine[k].y + nrm[k].y * w[k] * (sd + ((k % 2) * 0.12)) };
        g.fillCircle(q.x, q.y, Math.max(0.8, o.h * 0.028));
      }
    }
  }
  if (o.flash && o.flash > 0) {
    g.fillStyle(0xffffff, o.flash * 0.85);
    for (let k = 0; k < N; k++) {
      g.fillTriangle(top[k].x, top[k].y, top[k + 1].x, top[k + 1].y, bot[k + 1].x, bot[k + 1].y);
      g.fillTriangle(top[k].x, top[k].y, bot[k + 1].x, bot[k + 1].y, bot[k].x, bot[k].y);
    }
  }
  if (o.outline !== false) {
    g.lineStyle(Math.max(0.8, o.h * 0.035), darken(o.top, 0.4), 0.55);
    g.beginPath();
    g.moveTo(top[0].x, top[0].y);
    for (let k = 1; k <= N; k++) g.lineTo(top[k].x, top[k].y);
    for (let k = N; k >= 0; k--) g.lineTo(bot[k].x, bot[k].y);
    g.closePath();
    g.strokePath();
  }
  return frame;
}

function tailFin(g: G, f: BodyFrame, size: number, col: number, shark = false): void {
  const T = f.spine[f.N];
  const A = f.spine[f.N - 1];
  const dx = T.x - A.x;
  const dy = T.y - A.y;
  const l = Math.hypot(dx, dy) || 1;
  const bx = dx / l;
  const by = dy / l;
  const n = f.nrm[f.N];
  const up = shark ? 1.25 : 0.9;
  const dn = shark ? 0.7 : 0.9;
  const c0 = darken(col, 0.8);
  const c1 = lighten(col, 0.2);
  g.fillGradientStyle(c0, c1, c0, c0, 1);
  g.fillTriangle(T.x, T.y, T.x + bx * size - n.x * size * up, T.y + by * size - n.y * size * up, T.x + bx * size * 0.5, T.y + by * size * 0.5);
  g.fillGradientStyle(c0, darken(col, 0.65), c0, c0, 1);
  g.fillTriangle(T.x, T.y, T.x + bx * size + n.x * size * dn, T.y + by * size + n.y * size * dn, T.x + bx * size * 0.5, T.y + by * size * 0.5);
  g.fillStyle(0x000000, 0.12);
  g.fillTriangle(T.x, T.y, T.x + bx * size * 0.5, T.y + by * size * 0.5, T.x + bx * size + n.x * size * dn, T.y + by * size + n.y * size * dn);
  if (size > 8) {
    g.lineStyle(Math.max(0.6, size * 0.035), darken(col, 0.5), 0.4);
    for (let k = -2; k <= 2; k++) {
      const f = k / 2;
      const ex = T.x + bx * size * (0.85 - Math.abs(f) * 0.1) + n.x * size * f * (f < 0 ? up : dn) * 0.85;
      const ey = T.y + by * size * (0.85 - Math.abs(f) * 0.1) + n.y * size * f * (f < 0 ? up : dn) * 0.85;
      g.lineBetween(T.x, T.y, ex, ey);
    }
  }
}

function fin(g: G, base1: P, base2: P, tip: P, col: number, alpha = 1): void {
  g.fillGradientStyle(darken(col, 0.8), darken(col, 0.8), lighten(col, 0.3), lighten(col, 0.3), alpha * 0.92);
  g.fillTriangle(base1.x, base1.y, base2.x, base2.y, tip.x, tip.y);
  // Radios de la aleta
  const len = Math.hypot(tip.x - base1.x, tip.y - base1.y);
  if (len > 9) {
    g.lineStyle(Math.max(0.6, len * 0.03), darken(col, 0.55), 0.45 * alpha);
    for (let k = 1; k <= 3; k++) {
      const t = k / 4;
      const bx = base1.x + (base2.x - base1.x) * t;
      const by = base1.y + (base2.y - base1.y) * t;
      g.lineBetween(bx, by, bx + (tip.x - bx) * 0.85, by + (tip.y - by) * 0.85);
    }
    g.lineStyle(Math.max(0.6, len * 0.025), lighten(col, 0.6), 0.5 * alpha);
    g.lineBetween(base1.x, base1.y, tip.x, tip.y);
  }
}

function dorsal(g: G, f: BodyFrame, u0: number, u1: number, height: number, col: number, sweep = 0.4): void {
  const a = f.at(u0, -0.9);
  const b = f.at(u1, -0.9);
  const n = f.nAt((u0 + u1) / 2);
  const back = { x: b.x - a.x, y: b.y - a.y };
  const tip = { x: a.x + back.x * (0.5 + sweep) - n.x * height, y: a.y + back.y * (0.5 + sweep) - n.y * height };
  fin(g, a, b, tip, col);
}

function pectoral(g: G, f: BodyFrame, u: number, len: number, col: number, flap: number): void {
  const a = f.at(u, 0.4);
  const b = f.at(u + 0.08, 0.4);
  const n = f.nAt(u);
  const back = { x: f.spine[f.N].x - f.spine[0].x, y: f.spine[f.N].y - f.spine[0].y };
  const bl = Math.hypot(back.x, back.y) || 1;
  const tip = {
    x: a.x + (back.x / bl) * len * 0.8 + n.x * len * (0.6 + flap * 0.4),
    y: a.y + (back.y / bl) * len * 0.8 + n.y * len * (0.6 + flap * 0.4),
  };
  fin(g, a, b, tip, col, 0.9);
}

function eye(g: G, f: BodyFrame, u: number, r: number, white = true, pupil = 0x101820): void {
  const p = f.at(u, -0.3);
  g.fillStyle(0x000000, 0.35);
  g.fillCircle(p.x, p.y, r * 1.3);
  if (white) {
    g.fillStyle(0xffffff);
    g.fillCircle(p.x, p.y, r);
  }
  g.fillStyle(pupil);
  g.fillCircle(p.x + f.ca * r * 0.25, p.y + f.sa * r * 0.25, r * (white ? 0.55 : 1));
  g.fillStyle(0xffffff, 0.9);
  g.fillCircle(p.x - r * 0.15, p.y - r * 0.25, Math.max(0.6, r * 0.22));
}

function band(g: G, f: BodyFrame, u0: number, u1: number, col: number, alpha = 1): void {
  const a = f.at(u0, -1);
  const b = f.at(u1, -1);
  const c = f.at(u1, 1);
  const d = f.at(u0, 1);
  g.fillStyle(col, alpha);
  g.fillTriangle(a.x, a.y, b.x, b.y, c.x, c.y);
  g.fillTriangle(a.x, a.y, c.x, c.y, d.x, d.y);
}

// ------------------------------------------------------------------- peces

export function drawFish(g: G, def: FishDef, x: number, y: number, angle: number, phase: number, scale = 1): void {
  const len = def.len * scale;
  const h = def.h * scale;
  const pat = def.pattern;
  if (pat === 'squid') {
    drawSquid(g, def, x, y, angle, phase, scale);
    return;
  }
  const prof = pat === 'puffer' ? pufferProfile : pat === 'angler' ? anglerProfile : fishProfile;
  // Aleta caudal detrás del cuerpo
  const pre = body(g, { x, y, angle, len, h, phase, amp: 0.12, top: def.top, belly: def.belly, profile: prof, N: 8, noFill: true });
  tailFin(g, pre, h * 0.75, pat === 'tang' ? def.fin : darken(def.top, 0.85));
  const f = body(g, { x, y, angle, len, h, phase, amp: 0.12, top: def.top, belly: def.belly, profile: prof, N: 8 });
  dorsal(g, f, 0.25, 0.6, h * 0.45, darken(def.top, 0.85));
  if (pat === 'stripes') {
    band(g, f, 0.2, 0.29, 0xffffff);
    band(g, f, 0.52, 0.6, 0xffffff);
  } else if (pat === 'tang') {
    band(g, f, 0.35, 0.75, 0x0d2a6e, 0.5);
  } else if (pat === 'line') {
    g.lineStyle(1.2, darken(def.top, 0.6), 0.8);
    const a = f.at(0.15, -0.1);
    const b = f.at(0.85, -0.1);
    g.lineBetween(a.x, a.y, b.x, b.y);
  } else if (pat === 'parrot') {
    const tip = f.at(0, 0);
    g.fillStyle(0xf5f0d0);
    g.fillCircle(tip.x, tip.y, h * 0.16);
    band(g, f, 0.6, 0.7, 0xffd27a, 0.6);
  } else if (pat === 'puffer') {
    g.fillStyle(darken(def.top, 0.6));
    for (let k = 0; k < 6; k++) {
      const p = f.at(0.2 + k * 0.1, -0.5 + (k % 2) * 0.4);
      g.fillCircle(p.x, p.y, 1.6 * scale);
    }
    for (let k = 0; k < 8; k++) {
      const u = 0.12 + k * 0.1;
      const p = f.at(u, k % 2 ? 1.12 : -1.12);
      g.fillStyle(darken(def.top, 0.7));
      g.fillCircle(p.x, p.y, 1.3 * scale);
    }
  } else if (pat === 'lantern') {
    g.fillStyle(0x9ff7ff);
    for (let k = 0; k < 4; k++) {
      const p = f.at(0.25 + k * 0.13, 0.45);
      g.fillCircle(p.x, p.y, 1.4 * scale);
    }
  } else if (pat === 'angler') {
    const head = f.at(0.12, -0.9);
    const lure = { x: head.x + f.ca * len * 0.45 - f.nAt(0.1).x * h * 0.5, y: head.y + f.sa * len * 0.45 - f.nAt(0.1).y * h * 0.5 };
    g.lineStyle(1.5, def.belly);
    g.lineBetween(head.x, head.y, lure.x, lure.y);
    g.fillStyle(0xfff6a0);
    g.fillCircle(lure.x, lure.y, 3 * scale);
    const m = f.at(0.02, 0.3);
    g.fillStyle(0xffffff);
    for (let k = 0; k < 3; k++) g.fillCircle(m.x - f.ca * k * 3, m.y - f.sa * k * 3, 1.2);
  } else if (pat === 'gold') {
    const s = 0.5 + 0.5 * Math.sin(phase * 2);
    const p = f.at(0.4, -0.4);
    g.fillStyle(0xffffff, s);
    g.fillCircle(p.x, p.y, 2 * scale);
  }
  if (pat === 'butterfly') {
    band(g, f, 0.12, 0.2, 0x222222, 0.85);
    const sp = f.at(0.68, -0.35);
    g.fillStyle(0x111111);
    g.fillCircle(sp.x, sp.y, h * 0.12);
  } else if (pat === 'spots') {
    g.fillStyle(darken(def.top, 0.55), 0.8);
    for (let k = 0; k < 7; k++) {
      const q = f.at(0.2 + k * 0.09, -0.6 + (k % 3) * 0.45);
      g.fillCircle(q.x, q.y, 1.5 * scale);
    }
  } else if (pat === 'hatchet') {
    g.fillStyle(0xbfe8ff);
    for (let k = 0; k < 5; k++) {
      const q = f.at(0.25 + k * 0.1, 0.75);
      g.fillCircle(q.x, q.y, 1.4 * scale);
    }
  }
  pectoral(g, f, 0.28, h * 0.5, def.fin, Math.sin(phase * 1.6));
  eye(g, f, 0.12, Math.max(2, h * 0.14));
}

function drawSquid(g: G, def: FishDef, x: number, y: number, angle: number, phase: number, scale: number): void {
  const len = def.len * scale;
  const h = def.h * scale;
  const f = body(g, { x, y, angle, len, h, phase: phase * 0.5, amp: 0.05, top: def.top, belly: def.belly, profile: squidProfile, N: 8 });
  // Tentáculos que salen por detrás y ondulan
  const T = f.spine[f.N];
  const bx = -f.ca;
  const by = -f.sa;
  for (let k = -2; k <= 2; k++) {
    g.lineStyle(2.4 * scale, def.fin, 0.95);
    g.beginPath();
    g.moveTo(T.x + f.nAt(1).x * k * 2.5, T.y + f.nAt(1).y * k * 2.5);
    for (let s = 1; s <= 5; s++) {
      const d = s * 6 * scale * (k === -2 || k === 2 ? 1.4 : 1);
      const wob = Math.sin(phase * 2 + s * 0.9 + k) * 3 * scale;
      g.lineTo(T.x + bx * d + f.nAt(1).x * (k * 3 + wob), T.y + by * d + f.nAt(1).y * (k * 3 + wob));
    }
    g.strokePath();
  }
  // Aletas del manto
  const a = f.at(0.02, -0.5);
  const b = f.at(0.2, -0.9);
  fin(g, a, b, f.at(0.05, -2.2), def.fin);
  eye(g, f, 0.6, 3 * scale);
}

// --------------------------------------------------------------- enemigos

export interface EnemyPose {
  x: number;
  y: number;
  angle: number;
  phase: number;
  mouth: number; // 0 cerrada, 1 abierta
  flash: number;
  extend?: number; // cuello (plesiosaurio)
  dead?: boolean;
}

function jaws(g: G, f: BodyFrame, mouth: number, len: number, h: number, teeth: number, big = false): void {
  const tip = f.at(0.01, 0.15);
  const corner = f.at(big ? 0.28 : 0.17, big ? 0.35 : 0.5);
  if (mouth <= 0.05) {
    g.lineStyle(Math.max(1.2, h * 0.05), 0x000000, 0.5);
    g.lineBetween(tip.x, tip.y, corner.x, corner.y);
    return;
  }
  const n = f.nAt(0.05);
  const open = mouth * h * (big ? 1.1 : 0.75);
  const low = { x: tip.x + n.x * open - f.ca * len * 0.03, y: tip.y + n.y * open - f.sa * len * 0.03 };
  g.fillStyle(0x4a0d18);
  g.fillTriangle(tip.x, tip.y, corner.x, corner.y, low.x, low.y);
  g.fillStyle(0xb02a3a, 0.6);
  g.fillTriangle(corner.x, corner.y, (tip.x + low.x) / 2, (tip.y + low.y) / 2, (corner.x * 2 + tip.x) / 3, (corner.y * 2 + tip.y) / 3);
  // Dientes
  g.fillStyle(0xffffff);
  for (let k = 0; k < teeth; k++) {
    const t = (k + 0.5) / teeth;
    const ux = tip.x + (corner.x - tip.x) * t;
    const uy = tip.y + (corner.y - tip.y) * t;
    const lx = low.x + (corner.x - low.x) * t;
    const ly = low.y + (corner.y - low.y) * t;
    const s = Math.max(1.5, h * 0.06);
    g.fillTriangle(ux - f.ca * s, uy - f.sa * s, ux + f.ca * s, uy + f.sa * s, ux + n.x * s * 2, uy + n.y * s * 2);
    g.fillTriangle(lx - f.ca * s, ly - f.sa * s, lx + f.ca * s, ly + f.sa * s, lx - n.x * s * 2, ly - n.y * s * 2);
  }
}

export function drawEnemy(g: G, def: EnemyDef, p: EnemyPose): void {
  switch (def.style) {
    case 'plesio': return drawPlesio(g, def, p);
    case 'eel': return drawEel(g, def, p);
    case 'ray': return drawRay(g, def, p);
    case 'crab': return drawCrab(g, def, p);
    case 'octopus': return drawOctopus(g, def, p);
    case 'isopod': return drawIsopod(g, def, p);
    case 'squid': return drawBigSquid(g, def, p);
    case 'lionfish': return drawLionfish(g, def, p);
    case 'serpent': return drawSerpent(g, def, p);
    case 'jelly': return drawBigJelly(g, def, p);
    case 'bear': return drawBear(g, def, p);
    default: return drawSharkLike(g, def, p);
  }
}

/** Medusa grande (bestiario): campana y una melena de tentáculos. */
function drawBigJelly(g: G, def: EnemyDef, p: EnemyPose): void {
  const w = def.len * 0.5;
  for (let k = 0; k < 9; k++) {
    const x = p.x - w * 0.7 + (k / 8) * w * 1.4;
    g.lineStyle(2.5, def.top, 0.8);
    g.beginPath();
    g.moveTo(x, p.y);
    for (let j = 1; j <= 8; j++) g.lineTo(x + Math.sin(j * 0.9 + k) * 6, p.y + j * def.h * 0.12);
    g.strokePath();
  }
  g.fillStyle(def.belly, 0.9);
  g.slice(p.x, p.y, w, Math.PI, 0, false);
  g.fillPath();
  g.fillStyle(def.top, 0.9);
  g.fillEllipse(p.x, p.y - w * 0.35, w * 1.1, w * 0.5);
}

/** Oso polar (bestiario), de perfil nadando. */
function drawBear(g: G, def: EnemyDef, p: EnemyPose): void {
  const L = def.len * 0.5;
  const H = def.h * 0.5;
  g.fillStyle(0xd8d4c4);
  g.fillEllipse(p.x - L * 0.3, p.y + H * 0.45, L * 0.35, H * 0.5);
  g.fillEllipse(p.x + L * 0.2, p.y + H * 0.45, L * 0.35, H * 0.5);
  g.fillStyle(def.top);
  g.fillEllipse(p.x, p.y, L * 1.6, H * 1.1);
  g.fillEllipse(p.x + L * 0.85, p.y - H * 0.25, L * 0.6, H * 0.7);
  g.fillEllipse(p.x + L * 1.15, p.y - H * 0.15, L * 0.35, H * 0.4);
  g.fillCircle(p.x + L * 0.7, p.y - H * 0.6, H * 0.15);
  g.fillStyle(0x1a1a1a);
  g.fillCircle(p.x + L * 1.3, p.y - H * 0.18, H * 0.09);
  g.fillCircle(p.x + L * 0.95, p.y - H * 0.35, H * 0.06);
}

const sealProfile: Profile = (u) => (u < 0.18 ? 0.55 + 0.45 * Math.sin((u / 0.18) * (Math.PI / 2)) : Math.cos((((u - 0.18) / 0.82) * Math.PI) / 2) * 0.8 + 0.2);
const whaleProfile: Profile = (u) => (u < 0.25 ? 0.7 + 0.3 * Math.sin((u / 0.25) * (Math.PI / 2)) : Math.cos((((u - 0.25) / 0.75) * Math.PI) / 2) * 0.82 + 0.1);
const slimProfile: Profile = (u) => (u < 0.15 ? 0.35 + 0.65 * (u / 0.15) : 1 - (u - 0.15) * 0.85);

/** Tiburones, barracuda, foca, orca, narval, rape: cuerpo ondulante con variantes. */
function drawSharkLike(g: G, def: EnemyDef, p: EnemyPose): void {
  const st = def.style;
  const amp = p.dead ? 0.02 : st === 'angler' ? 0.06 : st === 'seal' ? 0.07 : 0.09;
  const prof = st === 'angler' ? anglerProfile : st === 'seal' ? sealProfile : st === 'orca' || st === 'narwhal' ? whaleProfile : st === 'fish' ? slimProfile : sharkProfile;
  const opts = { x: p.x, y: p.y, angle: p.angle, len: def.len, h: def.h, phase: p.phase, amp, top: def.top, belly: def.belly, profile: prof, N: 14, flash: p.flash };
  const pre = body(g, { ...opts, noFill: true });
  // Aletas de detrás
  if (st === 'seal') {
    // Aletas traseras de foca
    const T = pre.spine[pre.N];
    const n = pre.nrm[pre.N];
    const fl = Math.sin(p.phase) * 0.5;
    fin(g, T, { x: T.x - pre.ca * def.h * 0.9 - n.x * def.h * (0.5 + fl), y: T.y - pre.sa * def.h * 0.9 - n.y * def.h * (0.5 + fl) }, { x: T.x - pre.ca * def.h * 0.6, y: T.y - pre.sa * def.h * 0.6 }, def.fin);
    fin(g, T, { x: T.x - pre.ca * def.h * 0.9 + n.x * def.h * (0.5 - fl), y: T.y - pre.sa * def.h * 0.9 + n.y * def.h * (0.5 - fl) }, { x: T.x - pre.ca * def.h * 0.6, y: T.y - pre.sa * def.h * 0.6 }, def.fin);
  } else if (st === 'orca' || st === 'narwhal') {
    tailFin(g, pre, def.h * 0.75, def.fin, false);
  } else {
    tailFin(g, pre, def.h * (st === 'angler' ? 0.6 : st === 'fish' ? 0.9 : 0.95), def.fin, st === 'shark');
  }
  if (st === 'shark' || st === 'orca') {
    const pa = pre.at(0.3, 0.5);
    const pb = pre.at(0.42, 0.6);
    const n = pre.nAt(0.35);
    fin(g, pa, pb, { x: pa.x - pre.ca * def.len * 0.18 + n.x * def.h * 0.85, y: pa.y - pre.sa * def.len * 0.18 + n.y * def.h * 0.85 }, darken(def.fin, 0.85));
  }
  const f = body(g, opts);

  if (st === 'orca') {
    // Mancha blanca del ojo y silla gris
    const e1 = f.at(0.1, -0.35);
    const e2 = f.at(0.2, -0.3);
    g.fillStyle(0xf5f7fa);
    g.fillEllipse((e1.x + e2.x) / 2, (e1.y + e2.y) / 2, def.len * 0.11, def.h * 0.22);
    band(g, f, 0.45, 0.6, 0x9aa4b0, 0.35);
    dorsal(g, f, 0.36, 0.5, def.h * 1.3, def.top, 0.1);
  } else if (st === 'narwhal') {
    g.fillStyle(def.accent ?? 0x50585f, 0.5);
    for (let k = 0; k < 9; k++) {
      const q = f.at(0.15 + k * 0.08, -0.6 + (k % 3) * 0.3);
      g.fillCircle(q.x, q.y, def.h * 0.06);
    }
    // Colmillo en espiral
    const tip = f.at(0.0, -0.1);
    const L = def.len * 0.55;
    const ex = tip.x + f.ca * L;
    const ey = tip.y + f.sa * L;
    g.lineStyle(4, 0xf0ead8);
    g.lineBetween(tip.x, tip.y, ex, ey);
    g.lineStyle(1.2, 0xb0a890);
    for (let k = 1; k < 10; k++) {
      const t = k / 10;
      const cx = tip.x + (ex - tip.x) * t;
      const cy = tip.y + (ey - tip.y) * t;
      const n = f.nAt(0);
      g.lineBetween(cx - n.x * 2 - f.ca * 2, cy - n.y * 2 - f.sa * 2, cx + n.x * 2 + f.ca * 2, cy + n.y * 2 + f.sa * 2);
    }
  } else if (st === 'seal') {
    g.fillStyle(def.accent ?? 0x40444a, 0.55);
    for (let k = 0; k < 12; k++) {
      const q = f.at(0.2 + (k % 6) * 0.11, k < 6 ? -0.5 : -0.1);
      g.fillCircle(q.x, q.y, def.h * 0.07);
    }
    // Aleta delantera
    const a = f.at(0.25, 0.6);
    const n = f.nAt(0.25);
    const fl = Math.sin(p.phase * 1.3) * 0.5;
    fin(g, a, f.at(0.33, 0.6), { x: a.x - f.ca * def.h * 0.5 + n.x * def.h * (0.8 + fl), y: a.y - f.sa * def.h * 0.5 + n.y * def.h * (0.8 + fl) }, def.fin);
    // Bigotes
    const m = f.at(0.03, 0.1);
    g.lineStyle(1, 0xffffff, 0.6);
    for (let k = -1; k <= 1; k++) g.lineBetween(m.x, m.y, m.x + f.ca * 10 + k * 3, m.y + f.sa * 10 + 6 + k * 3);
  } else if (st === 'fish') {
    // Barracuda: barras oscuras
    for (let k = 0; k < 6; k++) band(g, f, 0.25 + k * 0.1, 0.28 + k * 0.1, def.accent ?? 0x3a4a56, 0.45);
    dorsal(g, f, 0.4, 0.5, def.h * 0.6, def.fin);
  } else if (def.sword) {
    dorsal(g, f, 0.14, 0.55, def.h * 1.5, def.fin, 0.1);
    const tip = f.at(0, 0);
    g.lineStyle(3.5, darken(def.top, 0.8));
    g.lineBetween(tip.x, tip.y, tip.x + f.ca * def.len * 0.38, tip.y + f.sa * def.len * 0.38);
    for (let k = 0; k < 3; k++) band(g, f, 0.3 + k * 0.12, 0.34 + k * 0.12, 0x6fa0e0, 0.4);
  } else if (st === 'angler') {
    dorsal(g, f, 0.4, 0.7, def.h * 0.3, def.fin);
    const head = f.at(0.15, -0.95);
    const n = f.nAt(0.1);
    const sway = Math.sin(p.phase * 0.7) * 6;
    const lure = { x: head.x + f.ca * def.len * 0.55 - n.x * (def.h * 0.55 + sway), y: head.y + f.sa * def.len * 0.55 - n.y * (def.h * 0.55 + sway) };
    g.lineStyle(2.5, def.belly);
    g.beginPath();
    g.moveTo(head.x, head.y);
    g.lineTo((head.x + lure.x) / 2 - n.x * 10, (head.y + lure.y) / 2 - n.y * 10);
    g.lineTo(lure.x, lure.y);
    g.strokePath();
    g.fillStyle(0xfff6a0);
    g.fillCircle(lure.x, lure.y, 5);
    g.fillStyle(0xffffff);
    g.fillCircle(lure.x, lure.y, 2.5);
  } else {
    dorsal(g, f, 0.32, 0.48, def.h * 0.95, def.fin, 0.35);
    if (def.accent && def.kind === 'tiger') {
      // Rayas del tiburón tigre
      for (let k = 0; k < 8; k++) {
        const a1 = f.at(0.28 + k * 0.07, -0.95);
        const a2 = f.at(0.3 + k * 0.07, -0.2);
        g.lineStyle(def.h * 0.07, def.accent, 0.5);
        g.lineBetween(a1.x, a1.y, a2.x, a2.y);
      }
    }
    g.lineStyle(1.5, 0x000000, 0.25);
    for (let k = 0; k < 3; k++) {
      const a = f.at(0.2 + k * 0.025, -0.4);
      const b = f.at(0.21 + k * 0.025, 0.35);
      g.lineBetween(a.x, a.y, b.x, b.y);
    }
  }
  if (st !== 'narwhal') {
    if (def.goblin && p.mouth > 0.1) {
      // El tiburón duende proyecta la mandíbula hacia delante
      const tip = f.at(0, 0.3);
      const out = def.len * 0.12 * p.mouth;
      const n = f.nAt(0.05);
      const jx = tip.x + f.ca * out + n.x * def.h * 0.3;
      const jy = tip.y + f.sa * out + n.y * def.h * 0.3;
      g.fillStyle(0x7a1a2a);
      g.fillTriangle(tip.x, tip.y, jx, jy, f.at(0.12, 0.6).x, f.at(0.12, 0.6).y);
      g.fillStyle(0xffffff);
      for (let k = 0; k < 4; k++) {
        const t = k / 4;
        const x = tip.x + (jx - tip.x) * t;
        const y = tip.y + (jy - tip.y) * t;
        g.fillTriangle(x, y, x + f.ca * 3, y + f.sa * 3, x - n.x * 5, y - n.y * 5);
      }
      // Hocico alargado
      const s0 = f.at(0, -0.4);
      g.fillStyle(def.top);
      g.fillTriangle(s0.x, s0.y, f.at(0.05, -0.8).x, f.at(0.05, -0.8).y, s0.x + f.ca * def.len * 0.12, s0.y + f.sa * def.len * 0.12);
    } else {
      jaws(g, f, p.mouth, def.len, def.h, st === 'angler' ? 6 : def.boss ? 7 : 4, st === 'angler');
    }
  }
  if (def.hammer) {
    const c = f.at(0.03, 0);
    const n = f.nAt(0.03);
    const hw = def.h * 0.95;
    g.lineStyle(9, def.top);
    g.lineBetween(c.x - n.x * hw, c.y - n.y * hw, c.x + n.x * hw * 0.7, c.y + n.y * hw * 0.7);
    g.fillStyle(0x000000);
    g.fillCircle(c.x - n.x * hw, c.y - n.y * hw, 2.5);
    g.fillCircle(c.x + n.x * hw * 0.7, c.y + n.y * hw * 0.7, 2.5);
  } else {
    eye(g, f, st === 'seal' ? 0.07 : 0.09, st === 'angler' ? 4 : Math.max(2.4, def.h * 0.06), st === 'angler' || st === 'seal', p.dead ? 0x666666 : 0x050505);
  }
}

function drawLionfish(g: G, def: EnemyDef, p: EnemyPose): void {
  const pre = body(g, { x: p.x, y: p.y, angle: p.angle, len: def.len, h: def.h, phase: p.phase, amp: 0.06, top: def.top, belly: def.belly, N: 8, noFill: true });
  // Espinas venenosas en abanico, que se abren y cierran
  const spread = 0.8 + Math.sin(p.phase * 0.5) * 0.2;
  for (let k = 0; k < 9; k++) {
    const u = 0.15 + k * 0.07;
    const base = pre.at(u, -0.9);
    const n = pre.nAt(u);
    const L = def.h * (1.2 + Math.sin(k * 1.7) * 0.3) * spread;
    const tipx = base.x - n.x * L - pre.ca * L * 0.3;
    const tipy = base.y - n.y * L - pre.sa * L * 0.3;
    g.lineStyle(1.6, k % 2 ? def.accent ?? 0x8a1a10 : def.fin, 0.95);
    g.lineBetween(base.x, base.y, tipx, tipy);
  }
  for (let k = 0; k < 7; k++) {
    const base = pre.at(0.3, 0.4);
    const a = Math.atan2(pre.nAt(0.3).y, pre.nAt(0.3).x) + (k - 3) * 0.28 * spread + Math.PI * 0.15 * (pre.flip);
    const L = def.h * 1.3 * spread;
    g.lineStyle(2, k % 2 ? def.fin : def.top, 0.8);
    g.lineBetween(base.x, base.y, base.x + Math.cos(a) * L - pre.ca * L * 0.4, base.y + Math.sin(a) * L - pre.sa * L * 0.4);
  }
  tailFin(g, pre, def.h * 0.6, def.fin);
  const f = body(g, { x: p.x, y: p.y, angle: p.angle, len: def.len, h: def.h, phase: p.phase, amp: 0.06, top: def.top, belly: def.belly, N: 8, flash: p.flash });
  for (let k = 0; k < 6; k++) band(g, f, 0.12 + k * 0.13, 0.17 + k * 0.13, 0xfff0e0, 0.85);
  eye(g, f, 0.12, 2.6);
}

function drawRay(g: G, def: EnemyDef, p: EnemyPose): void {
  const ca = Math.cos(p.angle);
  const sa = Math.sin(p.angle);
  const flip = ca < 0 ? -1 : 1;
  const nx = -sa * flip;
  const ny = ca * flip;
  const flap = Math.sin(p.phase * 0.8);
  const L = def.len;
  const W = def.h;
  const P = (f: number, s: number) => ({ x: p.x + ca * f * L + nx * s * W, y: p.y + sa * f * L + ny * s * W });
  const nose = P(0.5, 0);
  const tail = P(-0.45, 0);
  const wingUp = P(-0.05, -0.55 - flap * 0.25);
  const wingDn = P(-0.05, 0.55 - flap * 0.25);
  // Cola con aguijón
  g.lineStyle(3, def.fin);
  g.beginPath();
  g.moveTo(tail.x, tail.y);
  for (let k = 1; k <= 6; k++) {
    const q = P(-0.45 - k * 0.12, Math.sin(p.phase + k) * 0.05 * k);
    g.lineTo(q.x, q.y);
  }
  g.strokePath();
  const light = lighten(def.top, 0.25);
  const dark = darken(def.top, 0.6);
  g.fillGradientStyle(light, light, dark, dark, 1);
  g.fillTriangle(nose.x, nose.y, wingUp.x, wingUp.y, tail.x, tail.y);
  g.fillGradientStyle(def.top, def.belly, darken(def.belly, 0.75), darken(def.belly, 0.75), 1);
  g.fillTriangle(nose.x, nose.y, wingDn.x, wingDn.y, tail.x, tail.y);
  if (p.flash > 0) {
    g.fillStyle(0xffffff, p.flash);
    g.fillTriangle(nose.x, nose.y, wingUp.x, wingUp.y, tail.x, tail.y);
    g.fillTriangle(nose.x, nose.y, wingDn.x, wingDn.y, tail.x, tail.y);
  }
  // Manchas eléctricas
  const glowing = p.mouth > 0.3;
  g.fillStyle(glowing ? 0xdfffff : def.accent ?? 0x9ff7ff, glowing ? 1 : 0.6);
  for (const [f, s] of [[0.15, -0.15], [0.0, -0.25], [0.15, 0.15], [0, 0.25]]) {
    const q = P(f, s - flap * 0.1);
    g.fillCircle(q.x, q.y, 3);
  }
  const e = P(0.3, -0.08);
  g.fillStyle(0x101010);
  g.fillCircle(e.x, e.y, 2.2);
}

function drawCrab(g: G, def: EnemyDef, p: EnemyPose): void {
  const flip = Math.cos(p.angle) < 0 ? -1 : 1;
  const x = p.x;
  const y = p.y;
  const w = def.len;
  const h = def.h;
  const walk = p.phase * 1.5;
  // Patas
  for (let side = -1; side <= 1; side += 2) {
    for (let k = 0; k < 3; k++) {
      const bx = x + side * w * (0.18 + k * 0.1);
      const by = y + h * 0.1;
      const lift = Math.sin(walk + k * 1.3 + (side > 0 ? 0 : Math.PI)) * 4;
      const kx = bx + side * w * 0.22;
      const ky = by - h * 0.15 - lift;
      const fx = kx + side * w * 0.12;
      const fy = by + h * 0.55;
      g.lineStyle(4, darken(def.top, 0.85));
      g.lineBetween(bx, by, kx, ky);
      g.lineStyle(3, darken(def.top, 0.75));
      g.lineBetween(kx, ky, fx, fy);
    }
  }
  // Pinzas
  const open = 0.25 + p.mouth * 0.6;
  for (let side = -1; side <= 1; side += 2) {
    const front = side === flip;
    const bx = x + side * w * 0.38;
    const by = y - h * 0.15;
    const cx = bx + side * w * (front ? 0.35 : 0.22);
    const cy = by - h * (front ? 0.45 + p.mouth * 0.3 : 0.4);
    g.lineStyle(6, def.top);
    g.lineBetween(bx, by, cx, cy);
    const s = front ? 1.25 : 1;
    g.fillGradientStyle(lighten(def.top, 0.25), lighten(def.top, 0.25), darken(def.top, 0.7), darken(def.top, 0.7), 1);
    g.fillTriangle(cx, cy, cx + side * 16 * s, cy - 10 * s * open, cx + side * 4, cy + 6);
    g.fillTriangle(cx, cy, cx + side * 15 * s, cy + 4 * s * open, cx + side * 4, cy + 7);
  }
  // Caparazón
  const top = lighten(def.top, 0.2);
  g.fillGradientStyle(top, top, darken(def.top, 0.65), darken(def.top, 0.65), 1);
  g.fillEllipse(x, y, w * 0.85, h * 0.75);
  g.fillStyle(lighten(def.top, 0.45), 0.6);
  g.fillEllipse(x - w * 0.1, y - h * 0.15, w * 0.4, h * 0.2);
  if (p.flash > 0) {
    g.fillStyle(0xffffff, p.flash);
    g.fillEllipse(x, y, w * 0.85, h * 0.75);
  }
  // Ojos con pedúnculo
  for (let side = -1; side <= 1; side += 2) {
    const ex = x + side * 7 + flip * 6;
    g.lineStyle(2, def.top);
    g.lineBetween(ex, y - h * 0.3, ex, y - h * 0.55);
    g.fillStyle(0xffffff);
    g.fillCircle(ex, y - h * 0.58, 3.5);
    g.fillStyle(0x000000);
    g.fillCircle(ex + flip, y - h * 0.58, 1.8);
  }
}

function tentacle(g: G, x: number, y: number, ang: number, len: number, w: number, phase: number, col: number, curl = 1): void {
  const n = 9;
  let px = x;
  let py = y;
  let a = ang;
  for (let k = 0; k < n; k++) {
    const t = k / n;
    a += Math.sin(phase + k * 0.7) * 0.18 * curl;
    const seg = len / n;
    const nx = px + Math.cos(a) * seg;
    const ny = py + Math.sin(a) * seg;
    g.lineStyle(Math.max(1, w * (1 - t * 0.85)), k % 2 ? col : darken(col, 0.88));
    g.lineBetween(px, py, nx, ny);
    if (k % 2 === 0 && w > 4) {
      g.fillStyle(lighten(col, 0.5), 0.8);
      g.fillCircle((px + nx) / 2, (py + ny) / 2, Math.max(0.8, w * 0.18 * (1 - t)));
    }
    px = nx;
    py = ny;
  }
}

function drawOctopus(g: G, def: EnemyDef, p: EnemyPose): void {
  const ca = Math.cos(p.angle);
  const sa = Math.sin(p.angle);
  const pulse = Math.sin(p.phase * 0.6);
  const reach = 1 + (p.extend ?? 0) * 1.4;
  // El manto va detrás (dirección contraria al movimiento) y los brazos hacia delante al atacar
  const back = { x: p.x - ca * def.len * 0.25, y: p.y - sa * def.len * 0.25 };
  const armBase = { x: p.x + ca * def.len * 0.1, y: p.y + sa * def.len * 0.1 };
  const grab = (p.extend ?? 0) > 0.05;
  for (let k = 0; k < 8; k++) {
    const spreadA = (k - 3.5) * (grab ? 0.12 : 0.22);
    const dir = grab ? p.angle + spreadA : p.angle + Math.PI + spreadA * 1.6;
    tentacle(g, armBase.x, armBase.y, dir, def.len * (0.9 + (k % 3) * 0.15) * (grab ? reach : 1), def.h * 0.16, p.phase * 1.4 + k, k % 2 ? def.top : darken(def.top, 0.9), grab ? 0.4 : 1);
  }
  // Manto
  const mw = def.len * (0.7 - pulse * 0.08);
  const mh = def.h * (0.85 + pulse * 0.1);
  const light = lighten(def.top, 0.3);
  g.fillGradientStyle(light, light, darken(def.top, 0.6), darken(def.top, 0.6), 1);
  g.fillEllipse(back.x, back.y, mw, mh);
  g.fillStyle(lighten(def.top, 0.5), 0.35);
  g.fillEllipse(back.x - mw * 0.15, back.y - mh * 0.25, mw * 0.4, mh * 0.25);
  if (p.flash > 0) {
    g.fillStyle(0xffffff, p.flash);
    g.fillEllipse(back.x, back.y, mw, mh);
  }
  // Ojos
  const ex = p.x + ca * def.len * 0.02;
  const ey = p.y + sa * def.len * 0.02 - def.h * 0.12;
  g.fillStyle(0xffe066);
  g.fillCircle(ex, ey, def.h * 0.1);
  g.fillStyle(0x101010);
  g.fillRect(ex - def.h * 0.07, ey - def.h * 0.02, def.h * 0.14, def.h * 0.04);
}

function drawBigSquid(g: G, def: EnemyDef, p: EnemyPose): void {
  const ca = Math.cos(p.angle);
  const sa = Math.sin(p.angle);
  const ext = p.extend ?? 0;
  const head = { x: p.x + ca * def.len * 0.18, y: p.y + sa * def.len * 0.18 };
  // Brazos hacia delante y dos tentáculos largos que se disparan al atacar
  for (let k = 0; k < 8; k++) {
    tentacle(g, head.x, head.y, p.angle + (k - 3.5) * 0.12, def.len * 0.35, def.h * 0.13, p.phase * 1.6 + k, def.top, 0.6);
  }
  for (let s = -1; s <= 1; s += 2) {
    const L = def.len * (0.45 + ext * 0.9);
    tentacle(g, head.x, head.y, p.angle + s * 0.08, L, def.h * 0.09, p.phase + s, darken(def.top, 0.85), 0.3 + (1 - ext) * 0.5);
  }
  const f = body(g, { x: p.x - ca * def.len * 0.15, y: p.y - sa * def.len * 0.15, angle: p.angle + Math.PI, len: def.len * 0.7, h: def.h, phase: p.phase * 0.4, amp: 0.03, top: def.top, belly: def.belly, profile: squidProfile, N: 10, flash: p.flash });
  // Aletas del manto (en la punta trasera)
  const a = f.at(0.02, -0.5);
  const b = f.at(0.22, -0.95);
  fin(g, a, b, f.at(0.06, -2.1), def.fin);
  const a2 = f.at(0.02, 0.5);
  const b2 = f.at(0.22, 0.95);
  fin(g, a2, b2, f.at(0.06, 2.1), def.fin);
  // Ojo grande
  const e = { x: head.x - ca * def.len * 0.06, y: head.y - sa * def.len * 0.06 - def.h * 0.12 };
  g.fillStyle(0xfff2b0);
  g.fillCircle(e.x, e.y, def.h * 0.15);
  g.fillStyle(0x101010);
  g.fillCircle(e.x + ca * 2, e.y, def.h * 0.09);
  g.fillStyle(0xffffff, 0.8);
  g.fillCircle(e.x - 2, e.y - 2, def.h * 0.04);
}

function drawIsopod(g: G, def: EnemyDef, p: EnemyPose): void {
  const flip = Math.cos(p.angle) < 0 ? -1 : 1;
  const x = p.x;
  const y = p.y;
  const L = def.len;
  const H = def.h;
  // Patitas
  for (let k = 0; k < 7; k++) {
    const lx = x + (k - 3) * L * 0.12;
    const sw = Math.sin(p.phase * 2 + k * 0.9) * 4;
    g.lineStyle(2.5, darken(def.top, 0.7));
    g.lineBetween(lx, y + H * 0.2, lx + sw, y + H * 0.55);
  }
  // Placas de la armadura
  for (let k = 0; k < 8; k++) {
    const t = k / 7;
    const px = x + flip * (0.42 - t * 0.84) * L;
    const ph = H * (0.75 + Math.sin(t * Math.PI) * 0.3);
    const pw = L * 0.15;
    const light = lighten(def.top, 0.35);
    g.fillGradientStyle(light, light, darken(def.top, 0.55), darken(def.top, 0.55), 1);
    g.fillEllipse(px, y, pw, ph);
    g.lineStyle(1.2, darken(def.top, 0.5), 0.8);
    g.strokeEllipse(px, y, pw, ph);
  }
  if (p.flash > 0) {
    g.fillStyle(0xffffff, p.flash);
    g.fillEllipse(x, y, L, H);
  }
  // Cabeza y antenas
  const hx = x + flip * L * 0.48;
  g.lineStyle(1.6, def.fin);
  g.lineBetween(hx, y - 3, hx + flip * 22, y - 14 + Math.sin(p.phase) * 3);
  g.lineBetween(hx, y + 2, hx + flip * 20, y + 10 + Math.sin(p.phase + 1) * 3);
  g.fillStyle(0x202020);
  g.fillCircle(hx + flip * 2, y - 5, 3);
  if (p.mouth > 0.3) {
    g.fillStyle(0x6a1a1a);
    g.fillTriangle(hx, y + 2, hx + flip * 8, y + 6, hx, y + 10);
  }
}

function drawSerpent(g: G, def: EnemyDef, p: EnemyPose): void {
  const f = body(g, { x: p.x, y: p.y, angle: p.angle, len: def.len, h: def.h, phase: p.phase, amp: 0.13, top: def.top, belly: def.belly, profile: eelProfile, N: 18, flash: p.flash, bellyFrom: 0.25 });
  // Cresta de espinas a lo largo del lomo
  for (let k = 0; k < 16; k++) {
    const u = 0.08 + k * 0.055;
    const a = f.at(u, -0.95);
    const b = f.at(u + 0.035, -0.95);
    const n = f.nAt(u);
    const hgt = def.h * (0.7 - u * 0.4) * (0.85 + Math.sin(p.phase + k) * 0.15);
    fin(g, a, b, { x: a.x - n.x * hgt - f.ca * hgt * 0.4, y: a.y - n.y * hgt - f.sa * hgt * 0.4 }, def.fin, 0.95);
  }
  // Escamas brillantes
  g.fillStyle(lighten(def.top, 0.3), 0.4);
  for (let k = 0; k < 14; k++) {
    const q = f.at(0.1 + k * 0.06, -0.35);
    g.fillCircle(q.x, q.y, def.h * 0.08);
  }
  jaws(g, f, p.mouth, def.len * 0.6, def.h * 1.6, 5);
  eye(g, f, 0.04, Math.max(2.5, def.h * 0.11), true, 0xd02a00);
}

function drawEel(g: G, def: EnemyDef, p: EnemyPose): void {
  const f = body(g, { x: p.x, y: p.y, angle: p.angle, len: def.len, h: def.h, phase: p.phase, amp: 0.1, top: def.top, belly: def.belly, profile: eelProfile, N: 14, flash: p.flash, bellyFrom: 0.3 });
  // Manchas
  g.fillStyle(0xd8e070, 0.6);
  for (let k = 0; k < 10; k++) {
    const q = f.at(0.12 + k * 0.08, k % 2 ? -0.4 : 0.1);
    g.fillCircle(q.x, q.y, 2);
  }
  // Aleta dorsal continua
  g.lineStyle(3, def.fin, 0.9);
  g.beginPath();
  for (let k = 0; k <= 10; k++) {
    const q = f.at(0.1 + k * 0.09, -1.15);
    if (k === 0) g.moveTo(q.x, q.y);
    else g.lineTo(q.x, q.y);
  }
  g.strokePath();
  jaws(g, f, p.mouth, def.len, def.h * 1.3, 3);
  eye(g, f, 0.06, 2.4, true);
}

function drawPlesio(g: G, def: EnemyDef, p: EnemyPose): void {
  const ext = p.extend ?? 0;
  const ca = Math.cos(p.angle);
  const flip = ca < 0 ? -1 : 1;
  const row = Math.sin(p.phase * 0.6);
  const bodyLen = def.len * 0.6;
  // Aletas traseras (detrás del cuerpo)
  const pre = body(g, { x: p.x, y: p.y, angle: p.angle, len: bodyLen, h: def.h, phase: p.phase * 0.4, amp: 0.04, top: def.top, belly: def.belly, profile: fishProfile, N: 10, noFill: true });
  const flipper = (u: number, size: number, ph: number) => {
    const a = pre.at(u, 0.6);
    const n = pre.nAt(u);
    const sw = Math.sin(p.phase * 0.6 + ph) * 0.9;
    const dirx = -pre.ca * Math.cos(sw) + n.x * (0.8 + Math.sin(sw) * 0.6);
    const diry = -pre.sa * Math.cos(sw) + n.y * (0.8 + Math.sin(sw) * 0.6);
    const l = Math.hypot(dirx, diry) || 1;
    const tip = { x: a.x + (dirx / l) * size, y: a.y + (diry / l) * size };
    const side = { x: -diry / l * size * 0.25, y: dirx / l * size * 0.25 };
    g.fillStyle(def.fin);
    g.fillTriangle(a.x + side.x, a.y + side.y, a.x - side.x, a.y - side.y, tip.x, tip.y);
  };
  flipper(0.7, def.h * 0.9, 1.2);
  flipper(0.3, def.h * 1.1, 0);
  const f = body(g, { x: p.x, y: p.y, angle: p.angle, len: bodyLen, h: def.h, phase: p.phase * 0.4, amp: 0.04, top: def.top, belly: def.belly, profile: fishProfile, N: 10, flash: p.flash });
  tailFin(g, f, def.h * 0.4, def.fin);
  // Manchas
  g.fillStyle(darken(def.top, 0.75));
  for (let k = 0; k < 5; k++) {
    const q = f.at(0.25 + k * 0.1, -0.4 + (k % 2) * 0.3);
    g.fillCircle(q.x, q.y, 4);
  }
  // Cuello largo que se estira para morder
  const shoulder = f.at(0.04, -0.2);
  const neckLen = def.len * (0.42 + ext * 0.35);
  const segs = 10;
  const pts: P[] = [shoulder];
  const n0 = f.nAt(0);
  for (let k = 1; k <= segs; k++) {
    const t = k / segs;
    const curl = (1 - ext) * Math.sin(t * Math.PI) * 0.6 + Math.sin(p.phase * 0.5 + t * 3) * 0.08 * (1 - ext);
    const fx = ca * neckLen * t;
    const fy = Math.sin(p.angle) * neckLen * t;
    pts.push({ x: shoulder.x + fx - n0.x * curl * neckLen * 0.5, y: shoulder.y + fy - n0.y * curl * neckLen * 0.5 });
  }
  for (let k = 0; k < segs; k++) {
    const w = def.h * (0.5 - (k / segs) * 0.28);
    g.lineStyle(w, def.top);
    g.lineBetween(pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y);
    g.fillStyle(def.top);
    g.fillCircle(pts[k + 1].x, pts[k + 1].y, w / 2);
  }
  if (p.flash > 0) {
    g.lineStyle(def.h * 0.35, 0xffffff, p.flash);
    for (let k = 0; k < segs; k++) g.lineBetween(pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y);
  }
  // Cabeza
  const hp = pts[segs];
  const hd = Math.atan2(pts[segs].y - pts[segs - 2].y, pts[segs].x - pts[segs - 2].x);
  const head = body(g, { x: hp.x + Math.cos(hd) * 12, y: hp.y + Math.sin(hd) * 12, angle: hd, len: 40, h: 20, phase: 0, amp: 0, top: def.top, belly: def.belly, profile: sharkProfile, N: 6, flash: p.flash });
  jaws(g, head, p.mouth, 40, 20, 4);
  eye(g, head, 0.25, 2.8, true, 0x3a1a00);
  void flip;
  void row;
}

// ---------------------------------------------------------------- medusas

export function drawJelly(g: G, x: number, y: number, t: number, size: number, col: number, alpha = 0.8): void {
  const pulse = Math.sin(t * 3);
  const rx = size * (1 + pulse * 0.12);
  const ry = size * 0.82 * (1 - pulse * 0.12);
  // Tentáculos
  for (let k = 0; k < 6; k++) {
    const bx = x - rx * 0.75 + (k / 5) * rx * 1.5;
    g.lineStyle(k % 2 ? 1.5 : 2.5, col, 0.6);
    g.beginPath();
    g.moveTo(bx, y);
    for (let s = 1; s <= 7; s++) {
      const yy = y + s * size * 0.32;
      g.lineTo(bx + Math.sin(t * 2.2 + s * 0.7 + k) * 3.5 * (s / 7) * (size / 18), yy);
    }
    g.strokePath();
  }
  // Campana
  const pts: P[] = [];
  for (let k = 0; k <= 16; k++) {
    const a = Math.PI + (k / 16) * Math.PI;
    pts.push({ x: x + Math.cos(a) * rx, y: y + Math.sin(a) * ry });
  }
  for (let k = 8; k >= 0; k--) {
    const xx = x - rx + (k / 8) * rx * 2;
    pts.push({ x: xx, y: y + (k % 2 ? 4 : 1) * (size / 18) });
  }
  g.fillStyle(col, alpha);
  g.fillPoints(pts, true);
  g.fillStyle(0xffffff, 0.28);
  g.fillEllipse(x - rx * 0.3, y - ry * 0.55, rx * 0.6, ry * 0.35);
  g.lineStyle(1.5, 0xffffff, 0.4);
  g.strokePoints(pts.slice(0, 17));
}

// ---------------------------------------------------------------- buceador

export interface DiverPose {
  x: number;
  y: number;
  angle: number; // hacia donde mira la cabeza
  kick: number; // fase del pataleo
  kickAmp: number; // 0..1
  weapon: WeaponKind;
  ammo: number;
  aim: number; // ángulo absoluto del arma
  slash: number; // 0..1 animación de cuchillada
  flash: number;
  suit: number;
  boost: number; // 0..1, postura en flecha
}

/** Segmento redondeado con sombreado: cara de arriba iluminada, de abajo en sombra. */
function limb(g: G, a: P, b: P, w: number, col: number): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  let nx = -dy / l;
  let ny = dx / l;
  if (ny > 0) {
    nx = -nx;
    ny = -ny;
  }
  const h = w / 2;
  const lt = lighten(col, 0.3);
  const dk = darken(col, 0.62);
  const a1 = { x: a.x + nx * h, y: a.y + ny * h };
  const b1 = { x: b.x + nx * h, y: b.y + ny * h };
  const a2 = { x: a.x - nx * h, y: a.y - ny * h };
  const b2 = { x: b.x - nx * h, y: b.y - ny * h };
  g.fillGradientStyle(lt, lt, col, col, 1);
  g.fillTriangle(a1.x, a1.y, b1.x, b1.y, b.x, b.y);
  g.fillGradientStyle(lt, col, col, col, 1);
  g.fillTriangle(a1.x, a1.y, b.x, b.y, a.x, a.y);
  g.fillGradientStyle(col, col, dk, dk, 1);
  g.fillTriangle(a.x, a.y, b.x, b.y, b2.x, b2.y);
  g.fillGradientStyle(col, dk, dk, dk, 1);
  g.fillTriangle(a.x, a.y, b2.x, b2.y, a2.x, a2.y);
  g.fillStyle(col);
  g.fillCircle(a.x, a.y, h * 0.92);
  g.fillCircle(b.x, b.y, h * 0.92);
  g.fillStyle(lt, 0.55);
  g.fillCircle(a.x + nx * h * 0.35, a.y + ny * h * 0.35, h * 0.45);
}

export function drawDiver(g: G, p: DiverPose): void {
  const ca = Math.cos(p.angle);
  const sa = Math.sin(p.angle);
  const flip = ca < 0 ? -1 : 1;
  const dx = -sa * flip;
  const dy = ca * flip;
  const W = (lx: number, ly: number): P => ({ x: p.x + ca * lx + dx * ly, y: p.y + sa * lx + dy * ly });
  const dir = (a: number): P => ({ x: Math.cos(a), y: Math.sin(a) });
  const suit = p.suit;
  const suitDark = darken(suit, 0.72);
  const finCol = 0xffc531;

  let aimRel = Math.atan2(Math.sin(p.aim - p.angle) * flip, Math.cos(p.aim - p.angle));
  aimRel = Math.max(-1.3, Math.min(1.3, aimRel));
  if (p.boost > 0.3) aimRel = 0;

  const leg = (ph: number, col: number, fc: number) => {
    const hipL = { x: -11, y: 2 };
    const amp = p.kickAmp * (1 - p.boost * 0.8);
    const thigh = Math.PI + 0.12 + Math.sin(p.kick + ph) * 0.38 * amp;
    const kneeL = { x: hipL.x + Math.cos(thigh) * 13, y: hipL.y + Math.sin(thigh) * 13 };
    const shin = thigh + 0.15 + Math.sin(p.kick + ph - 1.1) * 0.5 * amp;
    const footL = { x: kneeL.x + Math.cos(shin) * 13, y: kneeL.y + Math.sin(shin) * 13 };
    const finA = shin + Math.sin(p.kick + ph - 1.9) * 0.55 * amp;
    limb(g, W(hipL.x, hipL.y), W(kneeL.x, kneeL.y), 8.5, col);
    limb(g, W(kneeL.x, kneeL.y), W(footL.x, footL.y), 7, col);
    const kp = W(kneeL.x, kneeL.y);
    g.fillStyle(0x2a2a2a, 0.85);
    g.fillCircle(kp.x, kp.y, 3.6);
    const fd = dir(finA);
    const s1 = W(footL.x - fd.y * 6, footL.y + fd.x * 6);
    const s2 = W(footL.x + fd.y * 6, footL.y - fd.x * 6);
    const t1 = W(footL.x + fd.x * 24 - fd.y * 8.5, footL.y + fd.y * 24 + fd.x * 8.5);
    const t2 = W(footL.x + fd.x * 24 + fd.y * 8.5, footL.y + fd.y * 24 - fd.x * 8.5);
    const lt = lighten(fc, 0.25);
    const dk = darken(fc, 0.7);
    g.fillGradientStyle(dk, dk, lt, lt, 1);
    g.fillTriangle(s1.x, s1.y, s2.x, s2.y, t1.x, t1.y);
    g.fillGradientStyle(dk, lt, lt, lt, 1);
    g.fillTriangle(s2.x, s2.y, t2.x, t2.y, t1.x, t1.y);
    g.lineStyle(1, darken(fc, 0.55), 0.7);
    const m = W(footL.x + fd.x * 23, footL.y + fd.y * 23);
    const f0 = W(footL.x, footL.y);
    g.lineBetween(f0.x, f0.y, m.x, m.y);
  };

  leg(Math.PI, suitDark, darken(finCol, 0.8));
  const shoulderL = { x: 11, y: -1 };
  const handL = { x: 11 + Math.cos(aimRel) * 17, y: -1 + Math.sin(aimRel) * 17 };
  const hand = W(handL.x, handL.y);
  limb(g, W(10, 2), W(14, 7), 6, suitDark);
  limb(g, W(14, 7), W(handL.x - 2, handL.y + 3), 5, suitDark);

  // Botella de oxígeno
  limb(g, W(-14, -9), W(8, -9), 11, 0xc8d2dc);
  g.fillStyle(0x3a3a3a);
  const valve = W(10, -9);
  g.fillCircle(valve.x, valve.y, 3.2);
  const hose1 = W(10, -9);
  const hose2 = W(19, 6);
  g.lineStyle(2, 0x222222);
  g.lineBetween(hose1.x, hose1.y, hose2.x, hose2.y);

  // Torso y cinturón
  limb(g, W(-12, 0), W(10, 0), 17, suit);
  // Franja clara del traje y bandas de la botella
  g.lineStyle(2.2, lighten(suit, 0.55), 0.9);
  const st1 = W(-11, 3.5);
  const st2 = W(9, 3.5);
  g.lineBetween(st1.x, st1.y, st2.x, st2.y);
  g.lineStyle(1.5, 0x5a6470, 0.9);
  for (const bx of [-9, 3]) {
    const a1 = W(bx, -14);
    const a2 = W(bx, -4);
    g.lineBetween(a1.x, a1.y, a2.x, a2.y);
  }
  const b1 = W(-6, -8.5);
  const b2 = W(-6, 8.5);
  g.lineStyle(3, 0x1e1e1e);
  g.lineBetween(b1.x, b1.y, b2.x, b2.y);
  const buckle = W(-6, 4);
  g.fillStyle(0xffd23f);
  g.fillCircle(buckle.x, buckle.y, 2);
  leg(0, suit, finCol);

  // Casco
  const head = W(22, -1);
  g.fillStyle(0xb08a10);
  g.fillCircle(head.x, head.y, 10.5);
  g.fillGradientStyle(0xfff0a0, 0xfff0a0, 0xd09a10, 0xd09a10, 1);
  g.fillCircle(head.x, head.y, 9.5);
  const visor = W(25, 0.5);
  g.fillStyle(0x1a6a90);
  g.fillCircle(visor.x, visor.y, 6.2);
  g.fillGradientStyle(0xbff4ff, 0xbff4ff, 0x2a8fc0, 0x2a8fc0, 1);
  g.fillCircle(visor.x, visor.y, 5);
  const hl = W(26, -2.2);
  g.fillStyle(0xffffff, 0.9);
  g.fillCircle(hl.x, hl.y, 1.9);
  const lamp = W(21, -10);
  g.fillStyle(0x333333);
  g.fillCircle(lamp.x, lamp.y, 2.6);
  g.fillStyle(0xfffbd0);
  g.fillCircle(lamp.x + ca * flip * 0 + ca * 1.2, lamp.y + sa * 1.2, 1.5);

  drawWeapon(g, hand, p.angle + flip * aimRel, p.weapon, p.ammo, p.slash, flip);
  limb(g, W(shoulderL.x, shoulderL.y), W(15, 4), 6.5, suit);
  limb(g, W(15, 4), hand, 5.5, suit);
  g.fillStyle(0x2a2a2a);
  g.fillCircle(hand.x, hand.y, 3.6);

  if (p.flash > 0) {
    g.fillStyle(0xff3030, p.flash * 0.5);
    g.fillCircle(p.x, p.y, 26);
  }
}

export function drawWeapon(g: G, hand: P, ang: number, kind: WeaponKind, ammo: number, slash: number, flip: number): void {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const L = (a: number, b: number): P => ({ x: hand.x + c * a - s * b * flip, y: hand.y + s * a + c * b * flip });
  const line = (a: P, b: P, w: number, col: number, alpha = 1) => {
    g.lineStyle(w, col, alpha);
    g.lineBetween(a.x, a.y, b.x, b.y);
  };
  const barrel = (len: number, w: number, col: number) => {
    limb(g, L(-8, 0), L(len, 0), w, col);
  };
  switch (kind) {
    case 'knife': {
      const sw = slash > 0 ? Math.sin(slash * Math.PI) * 1.4 : 0;
      const ca2 = Math.cos(ang - sw * flip);
      const sa2 = Math.sin(ang - sw * flip);
      const K = (a: number, b: number): P => ({ x: hand.x + ca2 * a - sa2 * b * flip, y: hand.y + sa2 * a + ca2 * b * flip });
      line(K(-4, 0), K(4, 0), 4.5, 0x3a2a1a);
      const k1 = K(4, -2.8);
      const k2 = K(4, 2.8);
      const tip = K(18, 0);
      g.fillGradientStyle(0xffffff, 0xffffff, 0x8a96a4, 0x8a96a4, 1);
      g.fillTriangle(k1.x, k1.y, tip.x, tip.y, k2.x, k2.y);
      if (slash > 0) {
        g.lineStyle(4, 0xffffff, 0.55 * (1 - slash));
        g.beginPath();
        g.arc(hand.x, hand.y, 28, ang - 1.2, ang + 0.6, false);
        g.strokePath();
      }
      return;
    }
    case 'trident': {
      line(L(-10, 0), L(26, 0), 3.5, 0x8e6b3e);
      line(L(24, -6), L(24, 6), 3, 0xffd23f);
      for (const o of [-6, 0, 6]) {
        line(L(24, o), L(35, o), 2.5, 0xffd23f);
        const t = L(37, o);
        g.fillStyle(0x9ff7ff);
        g.fillCircle(t.x, t.y, ammo > 0 ? 2.6 : 1.2);
      }
      return;
    }
    case 'crossbow': {
      line(L(-6, 2), L(-6, 8), 4, 0x3a2a1a);
      barrel(24, 5, 0x6a4a2a);
      // Arco y cuerda
      const tip1 = L(20, -13);
      const tip2 = L(20, 13);
      const mid = L(24, 0);
      g.lineStyle(3.5, 0x8a5a2a);
      g.beginPath();
      g.moveTo(tip1.x, tip1.y);
      g.lineTo(mid.x, mid.y);
      g.lineTo(tip2.x, tip2.y);
      g.strokePath();
      const nock = L(ammo > 0 ? 6 : 14, 0);
      g.lineStyle(1, 0xf0f0f0, 0.9);
      g.lineBetween(tip1.x, tip1.y, nock.x, nock.y);
      g.lineBetween(tip2.x, tip2.y, nock.x, nock.y);
      if (ammo > 0) {
        line(L(6, 0), L(34, 0), 2, 0xffd27a);
        const t = L(38, 0);
        const a = L(33, -3);
        const b = L(33, 3);
        g.fillStyle(0xe8eef4);
        g.fillTriangle(a.x, a.y, b.x, b.y, t.x, t.y);
      }
      return;
    }
    case 'bubble': {
      line(L(-6, 2), L(-6, 8), 4, 0x2a2a2a);
      const tank = L(4, -4);
      g.fillGradientStyle(0xdffcff, 0xdffcff, 0x2a9fc0, 0x2a9fc0, 0.95);
      g.fillCircle(tank.x, tank.y, 7);
      g.fillStyle(0xffffff, 0.8);
      g.fillCircle(tank.x - 2, tank.y - 2, 2);
      barrel(22, 6, 0x3ab0d0);
      const m = L(24, 0);
      g.fillStyle(0xffd23f);
      g.fillCircle(m.x, m.y, 3.5);
      return;
    }
    case 'ice': {
      line(L(-6, 2), L(-6, 8), 4, 0x2a2a2a);
      barrel(26, 8, 0xdcefff);
      for (let k = 0; k < 3; k++) {
        const r = L(6 + k * 7, 0);
        g.lineStyle(1.5, 0x5ab0e0);
        g.strokeCircle(r.x, r.y, 4.5);
      }
      const t = L(29, 0);
      g.fillStyle(0xbff4ff);
      g.fillCircle(t.x, t.y, ammo > 0 ? 4 : 2);
      return;
    }
    case 'torpedo': {
      line(L(-6, 3), L(-6, 9), 4, 0x2a2a2a);
      barrel(26, 11, 0x4a5a3a);
      if (ammo > 0) {
        const t = L(30, 0);
        g.fillGradientStyle(0xffb07a, 0xffb07a, 0xc03a10, 0xc03a10, 1);
        g.fillCircle(t.x, t.y, 5);
      }
      const sight = L(10, -7);
      g.fillStyle(0x222222);
      g.fillRect(sight.x - 2, sight.y - 2, 4, 4);
      return;
    }
    default: {
      // Fusiles de arpones
      line(L(-6, 2), L(-6, 8), 4, 0x222222);
      barrel(26, kind === 'triple' ? 8 : 6, 0x2c3e50);
      if (ammo > 0) {
        const tips = kind === 'triple' ? [-3, 0, 3] : [0];
        for (const o of tips) {
          line(L(20, o), L(36, o), 1.8, 0xcfd8e0);
          const a = L(36, o - 2.5);
          const b = L(36, o + 2.5);
          const t = L(42, o);
          g.fillStyle(0xe8eef4);
          g.fillTriangle(a.x, a.y, b.x, b.y, t.x, t.y);
        }
      }
    }
  }
}

// ---------------------------------------------------------------- objetos

export function drawChest(g: G, x: number, y: number, open: number, t: number): void {
  g.fillStyle(0x000000, 0.25);
  g.fillEllipse(x, y + 17, 50, 10);
  g.fillStyle(0x5e3713);
  g.fillRoundedRect(x - 22, y - 6, 44, 24, 4);
  g.fillStyle(0x7a4a1e);
  g.fillRoundedRect(x - 20, y - 4, 40, 20, 3);
  if (open > 0) {
    g.fillStyle(0xffe066, 0.9);
    g.fillEllipse(x, y - 6, 34, 10);
    for (let k = 0; k < 5; k++) {
      g.fillStyle(0xffd23f);
      g.fillCircle(x - 12 + k * 6, y - 8 - Math.sin(t * 4 + k) * 2, 3);
    }
    g.fillStyle(0x5e3713);
    g.fillRoundedRect(x - 22, y - 26, 44, 8, 3);
  } else {
    g.fillStyle(0x6a3f18);
    g.fillRoundedRect(x - 22, y - 16, 44, 12, { tl: 10, tr: 10, bl: 2, br: 2 });
  }
  g.fillStyle(0xffd23f);
  g.fillRect(x - 22, y - 5, 44, 3);
  g.fillRect(x - 3, y - 7, 6, 8);
}

export function drawCrate(g: G, x: number, y: number, kind: WeaponKind, t: number): void {
  const bob = Math.sin(t * 2) * 4;
  y += bob;
  g.fillStyle(0xffe066, 0.18 + Math.sin(t * 4) * 0.06);
  g.fillCircle(x, y, 30);
  g.lineStyle(2.5, 0xffe066, 0.9);
  g.strokeCircle(x, y, 26);
  drawWeapon(g, { x: x - 16, y }, -0.35, kind, 1, 0, 1);
}

export function drawAirBubble(g: G, x: number, y: number, t: number): void {
  const r = 17 + Math.sin(t * 3) * 1.5;
  g.fillStyle(0x9ff0ff, 0.22);
  g.fillCircle(x, y, r);
  g.lineStyle(2.5, 0xe8fdff, 0.9);
  g.strokeCircle(x, y, r);
  g.fillStyle(0xffffff, 0.8);
  g.fillEllipse(x - r * 0.35, y - r * 0.4, r * 0.55, r * 0.3);
  g.fillStyle(0xffffff, 0.9);
  g.fillCircle(x + r * 0.3, y + r * 0.3, 2);
}

/** Barco con su lanzador (B = centro del barco). `h` = altura del trampolín. */
export function drawBoat(g: G, B: number, launcherLvl: number, h: number, by = 0): void {
  const P = (x: number, y: number) => ({ x: B + x, y: by + y });
  g.fillStyle(0x000000, 0.15);
  g.fillEllipse(B, by + 14, 220, 16);
  g.fillStyle(0x8c2318);
  g.fillPoints([P(-114, -52), P(114, -52), P(84, 14), P(-84, 14)], true);
  g.fillStyle(0xc0392b);
  g.fillPoints([P(-110, -50), P(110, -50), P(88, -4), P(-88, -4)], true);
  g.fillStyle(0xe74c3c);
  g.fillPoints([P(-108, -50), P(108, -50), P(100, -36), P(-100, -36)], true);
  g.fillStyle(0xffffff);
  g.fillRect(B - 106, by - 52, 212, 6);
  g.fillStyle(0xf5f5f5);
  for (let i = 0; i < 4; i++) g.fillCircle(B - 60 + i * 38, by - 24, 5);
  g.fillStyle(0xf4f1e8);
  g.fillRoundedRect(B - 82, by - 100, 74, 50, 7);
  g.fillStyle(0x2f6fa8);
  g.fillRoundedRect(B - 88, by - 108, 86, 10, 4);
  g.fillStyle(0x7fd3ff);
  g.fillRoundedRect(B - 72, by - 90, 24, 17, 3);
  g.fillRoundedRect(B - 42, by - 90, 24, 17, 3);
  g.lineStyle(3, 0x666666);
  g.lineBetween(B - 46, by - 108, B - 46, by - 156);
  g.fillStyle(0xffd23f);
  g.fillTriangle(B - 46, by - 156, B - 46, by - 136, B - 16, by - 146);
  drawLauncher(g, B, launcherLvl, h, by);
}

export function drawLauncher(g: G, B: number, launcherLvl: number, h: number, by = 0): void {
  const P = (x: number, y: number) => ({ x: B + x, y: by + y });
  const lvl = launcherLvl;
  const kind = lvl < 10 ? 'trampoline' : lvl < 20 ? 'slingshot' : lvl < 30 ? 'catapult' : 'cannon';
  if (kind === 'trampoline') {
    g.fillStyle(0x8e6b3e);
    g.fillRect(B + 20, by - 50 - h + 14, 9, h - 10);
    g.fillRect(B + 60, by - 50 - h + 14, 9, h - 10);
    for (let y = -50; y > -50 - h + 20; y -= 28) g.fillRect(B + 20, by + y - 4, 49, 4);
    g.fillStyle(0x3fa7ff);
    g.fillRoundedRect(B + 18, by - h, 124, 10, 3);
    g.fillStyle(0xffffff, 0.45);
    g.fillRect(B + 20, by - h, 120, 3);
  } else if (kind === 'slingshot') {
    g.lineStyle(10, 0x6d4c2a);
    g.lineBetween(B + 40, by - 50, B + 40, by - 90);
    g.lineBetween(B + 40, by - 90, B + 10, by - 142);
    g.lineBetween(B + 40, by - 90, B + 70, by - 142);
    g.lineStyle(4, 0xff4d6d);
    g.lineBetween(B + 10, by - 142, B + 40, by - 116);
    g.lineBetween(B + 70, by - 142, B + 40, by - 116);
  } else if (kind === 'catapult') {
    g.fillStyle(0x6d4c2a);
    g.fillTriangle(B - 10, by - 50, B + 30, by - 50, B + 10, by - 92);
    g.lineStyle(10, 0x8e6b3e);
    g.lineBetween(B + 10, by - 90, B - 40, by - 112);
    g.fillStyle(0x8e6b3e);
    g.fillCircle(B - 40, by - 112, 14);
  } else {
    g.fillStyle(0x2c3e50);
    g.fillCircle(B + 30, by - 60, 22);
    g.fillStyle(0x34495e);
    g.fillPoints([P(20, -70), P(90, -130), P(106, -112), P(40, -52)], true);
    g.fillStyle(0xffd23f);
    g.fillCircle(B + 30, by - 60, 6);
  }
}

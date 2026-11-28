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
  const top: P[] = [];
  const bot: P[] = [];
  for (let k = 0; k <= N; k++) {
    top.push({ x: spine[k].x - nrm[k].x * w[k], y: spine[k].y - nrm[k].y * w[k] });
    bot.push({ x: spine[k].x + nrm[k].x * w[k], y: spine[k].y + nrm[k].y * w[k] });
  }
  g.fillStyle(o.top);
  for (let k = 0; k < N; k++) {
    g.fillTriangle(top[k].x, top[k].y, top[k + 1].x, top[k + 1].y, bot[k + 1].x, bot[k + 1].y);
    g.fillTriangle(top[k].x, top[k].y, bot[k + 1].x, bot[k + 1].y, bot[k].x, bot[k].y);
  }
  // Vientre más claro
  const bf = o.bellyFrom ?? 0.1;
  g.fillStyle(o.belly);
  for (let k = 0; k < N - 1; k++) {
    const a1 = { x: spine[k].x + nrm[k].x * w[k] * bf, y: spine[k].y + nrm[k].y * w[k] * bf };
    const a2 = { x: spine[k + 1].x + nrm[k + 1].x * w[k + 1] * bf, y: spine[k + 1].y + nrm[k + 1].y * w[k + 1] * bf };
    const b1 = { x: spine[k].x + nrm[k].x * w[k] * 0.9, y: spine[k].y + nrm[k].y * w[k] * 0.9 };
    const b2 = { x: spine[k + 1].x + nrm[k + 1].x * w[k + 1] * 0.9, y: spine[k + 1].y + nrm[k + 1].y * w[k + 1] * 0.9 };
    g.fillTriangle(a1.x, a1.y, a2.x, a2.y, b2.x, b2.y);
    g.fillTriangle(a1.x, a1.y, b2.x, b2.y, b1.x, b1.y);
  }
  // Brillo en el lomo
  g.lineStyle(Math.max(1, o.h * 0.08), 0xffffff, 0.18);
  g.beginPath();
  for (let k = 1; k < N - 2; k++) {
    const p = { x: spine[k].x - nrm[k].x * w[k] * 0.55, y: spine[k].y - nrm[k].y * w[k] * 0.55 };
    if (k === 1) g.moveTo(p.x, p.y);
    else g.lineTo(p.x, p.y);
  }
  g.strokePath();
  if (o.flash && o.flash > 0) {
    g.fillStyle(0xffffff, o.flash);
    for (let k = 0; k < N; k++) {
      g.fillTriangle(top[k].x, top[k].y, top[k + 1].x, top[k + 1].y, bot[k + 1].x, bot[k + 1].y);
      g.fillTriangle(top[k].x, top[k].y, bot[k + 1].x, bot[k + 1].y, bot[k].x, bot[k].y);
    }
  }
  if (o.outline !== false) {
    g.lineStyle(Math.max(1, o.h * 0.05), darken(o.top, 0.55), 0.9);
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
  g.fillStyle(col);
  g.fillTriangle(T.x, T.y, T.x + bx * size - n.x * size * up, T.y + by * size - n.y * size * up, T.x + bx * size * 0.5, T.y + by * size * 0.5);
  g.fillTriangle(T.x, T.y, T.x + bx * size + n.x * size * dn, T.y + by * size + n.y * size * dn, T.x + bx * size * 0.5, T.y + by * size * 0.5);
  g.fillStyle(0x000000, 0.12);
  g.fillTriangle(T.x, T.y, T.x + bx * size * 0.5, T.y + by * size * 0.5, T.x + bx * size + n.x * size * dn, T.y + by * size + n.y * size * dn);
}

function fin(g: G, base1: P, base2: P, tip: P, col: number, alpha = 1): void {
  g.fillStyle(col, alpha);
  g.fillTriangle(base1.x, base1.y, base2.x, base2.y, tip.x, tip.y);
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
  if (def.kind === 'plesio') {
    drawPlesio(g, def, p);
    return;
  }
  if (def.kind === 'eel') {
    drawEel(g, def, p);
    return;
  }
  const amp = p.dead ? 0.02 : def.kind === 'angler' ? 0.06 : 0.09;
  const prof = def.kind === 'angler' ? anglerProfile : sharkProfile;
  const opts = { x: p.x, y: p.y, angle: p.angle, len: def.len, h: def.h, phase: p.phase, amp, top: def.top, belly: def.belly, profile: prof, N: 12, flash: p.flash, bellyFrom: 0.05 };
  // Aletas que van detrás del cuerpo
  const pre = body(g, { ...opts, noFill: true });
  tailFin(g, pre, def.h * (def.kind === 'angler' ? 0.6 : 0.95), def.fin, def.kind !== 'angler');
  if (def.kind !== 'angler') {
    const pa = pre.at(0.3, 0.5);
    const pb = pre.at(0.42, 0.6);
    const n = pre.nAt(0.35);
    fin(g, pa, pb, { x: pa.x - pre.ca * def.len * 0.18 + n.x * def.h * 0.85, y: pa.y - pre.sa * def.len * 0.18 + n.y * def.h * 0.85 }, darken(def.fin, 0.85));
  }
  const f = body(g, opts);
  if (def.kind === 'swordfish') {
    dorsal(g, f, 0.14, 0.55, def.h * 1.5, def.fin, 0.1);
    const tip = f.at(0, 0);
    g.lineStyle(3.5, darken(def.top, 0.8));
    g.lineBetween(tip.x, tip.y, tip.x + f.ca * def.len * 0.38, tip.y + f.sa * def.len * 0.38);
    g.fillStyle(0x6fa0e0, 0.6);
    for (let k = 0; k < 3; k++) band(g, f, 0.3 + k * 0.12, 0.34 + k * 0.12, 0x6fa0e0, 0.45);
  } else if (def.kind === 'angler') {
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
    // Branquias
    g.lineStyle(1.5, 0x000000, 0.28);
    for (let k = 0; k < 3; k++) {
      const a = f.at(0.2 + k * 0.025, -0.4);
      const b = f.at(0.21 + k * 0.025, 0.35);
      g.lineBetween(a.x, a.y, b.x, b.y);
    }
  }
  jaws(g, f, p.mouth, def.len, def.h, def.kind === 'angler' ? 6 : 4, def.kind === 'angler');
  if (def.kind === 'hammer') {
    const c = f.at(0.03, 0);
    const n = f.nAt(0.03);
    const hw = def.h * 0.95;
    g.lineStyle(9, def.top);
    g.lineBetween(c.x - n.x * hw, c.y - n.y * hw, c.x + n.x * hw * 0.7, c.y + n.y * hw * 0.7);
    g.fillStyle(0x000000);
    g.fillCircle(c.x - n.x * hw, c.y - n.y * hw, 2.5);
    g.fillCircle(c.x + n.x * hw * 0.7, c.y + n.y * hw * 0.7, 2.5);
  } else {
    eye(g, f, 0.09, def.kind === 'angler' ? 4 : 2.6, def.kind === 'angler', p.dead ? 0x666666 : 0x050505);
  }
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

export function drawDiver(g: G, p: DiverPose): void {
  const ca = Math.cos(p.angle);
  const sa = Math.sin(p.angle);
  const flip = ca < 0 ? -1 : 1;
  const dx = -sa * flip;
  const dy = ca * flip;
  const W = (lx: number, ly: number): P => ({ x: p.x + ca * lx + dx * ly, y: p.y + sa * lx + dy * ly });
  const dir = (a: number): P => ({ x: Math.cos(a), y: Math.sin(a) });
  const cap = (a: P, b: P, w: number, col: number) => {
    g.lineStyle(w, col);
    g.lineBetween(a.x, a.y, b.x, b.y);
    g.fillStyle(col);
    g.fillCircle(a.x, a.y, w / 2);
    g.fillCircle(b.x, b.y, w / 2);
  };
  const suit = p.suit;
  const suitDark = darken(suit, 0.7);
  const skinFin = 0xffc531;

  // Ángulo local del arma respecto al cuerpo
  let aimRel = Math.atan2(Math.sin(p.aim - p.angle) * flip, Math.cos(p.aim - p.angle));
  aimRel = Math.max(-1.3, Math.min(1.3, aimRel));
  if (p.boost > 0.3) aimRel = 0;

  const leg = (ph: number, col: number, finCol: number) => {
    const hip = W(-11, 2);
    const amp = p.kickAmp * (1 - p.boost * 0.8);
    const thigh = Math.PI + 0.12 + Math.sin(p.kick + ph) * 0.38 * amp;
    const kneeL = { x: -11 + Math.cos(thigh) * 13, y: 2 + Math.sin(thigh) * 13 };
    const shin = thigh + 0.15 + Math.sin(p.kick + ph - 1.1) * 0.5 * amp;
    const footL = { x: kneeL.x + Math.cos(shin) * 13, y: kneeL.y + Math.sin(shin) * 13 };
    const finA = shin + Math.sin(p.kick + ph - 1.9) * 0.55 * amp;
    const knee = W(kneeL.x, kneeL.y);
    const foot = W(footL.x, footL.y);
    cap(hip, knee, 8, col);
    cap(knee, foot, 7, col);
    // Aleta
    const fd = dir(finA);
    const tip = W(footL.x + fd.x * 22, footL.y + fd.y * 22);
    const s1 = W(footL.x - fd.y * 6, footL.y + fd.x * 6);
    const s2 = W(footL.x + fd.y * 6, footL.y - fd.x * 6);
    const t1 = W(footL.x + fd.x * 22 - fd.y * 8, footL.y + fd.y * 22 + fd.x * 8);
    const t2 = W(footL.x + fd.x * 22 + fd.y * 8, footL.y + fd.y * 22 - fd.x * 8);
    g.fillStyle(finCol);
    g.fillTriangle(s1.x, s1.y, s2.x, s2.y, t1.x, t1.y);
    g.fillTriangle(s2.x, s2.y, t2.x, t2.y, t1.x, t1.y);
    g.fillStyle(0x000000, 0.15);
    g.fillTriangle(foot.x, foot.y, tip.x, tip.y, t1.x, t1.y);
  };

  // Pierna y brazo del fondo (más oscuros)
  leg(Math.PI, suitDark, darken(skinFin, 0.75));
  const shoulder = W(11, -1);
  const handL = { x: 11 + Math.cos(aimRel) * 17, y: -1 + Math.sin(aimRel) * 17 };
  const hand = W(handL.x, handL.y);
  const elbowB = W(14, 6);
  cap(W(10, 2), elbowB, 6, suitDark);
  cap(elbowB, W(handL.x - 2, handL.y + 3), 5, suitDark);

  // Botella de oxígeno en la espalda
  cap(W(-13, -9), W(8, -9), 10, 0xb8c4d0);
  cap(W(-11, -11), W(6, -11), 3, 0xe8eef4);
  g.fillStyle(0x444444);
  const valve = W(10, -9);
  g.fillCircle(valve.x, valve.y, 3);

  // Torso
  cap(W(-12, 0), W(10, 0), 17, suit);
  cap(W(-9, -4), W(8, -4), 4, lighten(suit, 0.35));
  g.lineStyle(2.5, 0x222222);
  const b1 = W(-6, -8);
  const b2 = W(-6, 8);
  g.lineBetween(b1.x, b1.y, b2.x, b2.y);
  // Pierna delantera
  leg(0, suit, skinFin);

  // Casco
  const head = W(22, -1);
  g.fillStyle(0xe0b020);
  g.fillCircle(head.x, head.y, 10);
  g.fillStyle(0xffd23f);
  g.fillCircle(head.x, head.y, 9);
  const visor = W(25, 0.5);
  g.fillStyle(0x2a8fc0);
  g.fillCircle(visor.x, visor.y, 6);
  g.fillStyle(0x7fe3ff);
  g.fillCircle(visor.x, visor.y, 4.8);
  const hl = W(26, -2);
  g.fillStyle(0xffffff, 0.85);
  g.fillCircle(hl.x, hl.y, 1.8);
  // Regulador
  const reg = W(20, 7);
  g.fillStyle(0x333333);
  g.fillCircle(reg.x, reg.y, 3);

  // Arma
  drawWeapon(g, hand, p.angle + flip * aimRel, p.weapon, p.ammo, p.slash, flip);
  // Brazo delantero
  const elbow = W(15, 4);
  cap(shoulder, elbow, 6, suit);
  cap(elbow, hand, 5.5, suit);
  g.fillStyle(0x333333);
  g.fillCircle(hand.x, hand.y, 3.5);

  if (p.flash > 0) {
    g.fillStyle(0xff3030, p.flash * 0.6);
    g.fillCircle(p.x, p.y, 26);
  }
}

function drawWeapon(g: G, hand: P, ang: number, kind: WeaponKind, ammo: number, slash: number, flip: number): void {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  const L = (a: number, b: number): P => ({ x: hand.x + c * a - s * b * flip, y: hand.y + s * a + c * b * flip });
  const line = (a: P, b: P, w: number, col: number) => {
    g.lineStyle(w, col);
    g.lineBetween(a.x, a.y, b.x, b.y);
  };
  if (kind === 'knife') {
    const sw = slash > 0 ? Math.sin(slash * Math.PI) * 1.4 : 0;
    const ca2 = Math.cos(ang - sw * flip);
    const sa2 = Math.sin(ang - sw * flip);
    const K = (a: number, b: number): P => ({ x: hand.x + ca2 * a - sa2 * b * flip, y: hand.y + sa2 * a + ca2 * b * flip });
    line(K(-4, 0), K(4, 0), 4, 0x3a2a1a);
    const b1 = K(4, -2.5);
    const b2 = K(4, 2.5);
    const tip = K(17, 0);
    g.fillStyle(0xdfe7ee);
    g.fillTriangle(b1.x, b1.y, b2.x, b2.y, tip.x, tip.y);
    g.fillStyle(0xffffff, 0.7);
    g.fillTriangle(b1.x, b1.y, K(4, 0).x, K(4, 0).y, tip.x, tip.y);
    if (slash > 0) {
      g.lineStyle(3, 0xffffff, 0.6 * (1 - slash));
      g.beginPath();
      g.arc(hand.x, hand.y, 26, ang - 1.2, ang + 0.6, false);
      g.strokePath();
    }
    return;
  }
  if (kind === 'trident') {
    line(L(-10, 0), L(26, 0), 3.5, 0x8e6b3e);
    line(L(24, -6), L(24, 6), 3, 0xffd23f);
    for (const o of [-6, 0, 6]) {
      line(L(24, o), L(34, o), 2.5, 0xffd23f);
      const t = L(36, o);
      g.fillStyle(0x9ff7ff);
      g.fillCircle(t.x, t.y, ammo > 0 ? 2.5 : 1.2);
    }
    return;
  }
  // Fusiles de arpones
  line(L(-6, 2), L(-6, 8), 4, 0x222222);
  line(L(-8, 0), L(26, 0), kind === 'triple' ? 7 : 5, 0x2c3e50);
  line(L(-8, -1.5), L(24, -1.5), 1.5, 0x5d7a96);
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

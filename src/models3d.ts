// Modelos 3D estilizados generados por código (sin archivos): peces, tiburones y el buceador.
// Estilo "dibujo animado": sombreado por tonos, colores vivos, formas simples.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { EnemyDef, FishDef, WeaponKind } from './config';
import { addRim, toonGradient } from './three3d';

type V3 = [number, number, number];

const col = (c: number) => new THREE.Color(c);
const lerpC = (a: THREE.Color, b: THREE.Color, t: number) => a.clone().lerp(b, t);

// ------------------------------------------------------------- materiales

export interface SwimUniforms {
  uPhase: { value: number };
  uAmp: { value: number };
  uLen: { value: number };
  uHead: { value: number };
  uMouth: { value: number };
  uJawU: { value: number };
  uJawY: { value: number };
}

/** Material con ondulación lateral (como nadan los peces de verdad) y mandíbula móvil, hechos en la GPU. */
export function swimMaterial(len: number, amp: number, jawU = 0.18, jawY = 0): THREE.MeshToonMaterial & { userData: { u: SwimUniforms } } {
  const u: SwimUniforms = {
    uPhase: { value: 0 },
    uAmp: { value: amp },
    uLen: { value: len },
    uHead: { value: len / 2 },
    uMouth: { value: 0 },
    uJawU: { value: jawU },
    uJawY: { value: jawY },
  };
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient(), side: THREE.DoubleSide }) as THREE.MeshToonMaterial & {
    userData: { u: SwimUniforms };
  };
  m.userData.u = u;
  addRim(m, (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uPhase; uniform float uAmp; uniform float uLen; uniform float uHead;
uniform float uMouth; uniform float uJawU; uniform float uJawY;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float su = clamp((uHead - transformed.x) / uLen, 0.0, 1.0);
// Mandíbula inferior: gira hacia abajo alrededor de la bisagra
if (uMouth > 0.001 && su < uJawU && transformed.y < uJawY) {
  float hx = uHead - uJawU * uLen;
  float a = -uMouth * 0.55;
  vec2 p = transformed.xy - vec2(hx, uJawY);
  transformed.xy = vec2(p.x * cos(a) - p.y * sin(a), p.x * sin(a) + p.y * cos(a)) + vec2(hx, uJawY);
}
float sw = uAmp * uLen * pow(su, 1.7) * sin(uPhase - su * 3.4);
transformed.z += sw;`,
      );
  }, 'swim-rim-v2');
  return m;
}

// ------------------------------------------------------------- geometría

type Profile = (u: number) => number;
export const fishP: Profile = (u) => (u < 0.3 ? 0.45 + 0.55 * Math.sin(((u / 0.3) * Math.PI) / 2) : Math.cos((((u - 0.3) / 0.7) * Math.PI) / 2) * 0.86 + 0.1);
export const sharkP: Profile = (u) => (u < 0.22 ? 0.25 + 0.75 * Math.pow(u / 0.22, 0.6) : Math.cos((((u - 0.22) / 0.78) * Math.PI) / 2) * 0.86 + 0.09);
export const whaleP: Profile = (u) => (u < 0.25 ? 0.6 + 0.4 * Math.sin((u / 0.25) * (Math.PI / 2)) : Math.cos((((u - 0.25) / 0.75) * Math.PI) / 2) * 0.82 + 0.1);
export const sealP: Profile = (u) => (u < 0.16 ? 0.5 + 0.5 * Math.sin((u / 0.16) * (Math.PI / 2)) : Math.cos((((u - 0.16) / 0.84) * Math.PI) / 2) * 0.8 + 0.14);
export const slimP: Profile = (u) => (u < 0.15 ? 0.35 + 0.65 * (u / 0.15) : 1 - (u - 0.15) * 0.85);
export const eelP: Profile = (u) => (u < 0.08 ? 0.6 + 5 * u : 1 - u * 0.75);
export const roundP: Profile = (u) => Math.sqrt(Math.max(0, 1 - Math.pow((u - 0.45) / 0.55, 2))) * 0.95 + 0.06;

export interface BodySpec {
  shark?: boolean;
  len: number;
  h: number;
  width: number; // ancho relativo al alto
  profile: Profile;
  color: (u: number, yn: number, zn: number) => THREE.Color; // u: 0 cabeza → 1 cola; yn: -1 vientre → 1 lomo
}

/** Cuerpo de sección elíptica a lo largo del eje X (cabeza en +X). */
export function bodyGeometry(s: BodySpec, rings = 18, sides = 14): THREE.BufferGeometry {
  const pos: number[] = [];
  const colr: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const u = r / rings;
    const x = s.len * (0.5 - u);
    const hh = (s.h / 2) * s.profile(u);
    const hw = hh * s.width;
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const yn = Math.sin(a);
      const zn = Math.cos(a);
      if (s.shark) {
        // Lomo algo más estrecho (cresta) y vientre más plano
        const yy = yn < 0 ? yn * 0.82 : yn;
        const zz = zn * (1 - 0.18 * Math.max(0, yn)) * (yn < 0 ? 1.06 : 1);
        pos.push(x, yy * hh, zz * hw);
      } else pos.push(x, yn * hh, zn * hw);
      const c = s.color(u, yn, zn);
      colr.push(c.r, c.g, c.b);
    }
  }
  // Tapas en la cabeza y la cola
  const tipH = pos.length / 3;
  pos.push(s.len / 2 + s.h * 0.06, 0, 0);
  const ch = s.color(0, 0, 0);
  colr.push(ch.r, ch.g, ch.b);
  const tipT = pos.length / 3;
  pos.push(-s.len / 2 - 1, 0, 0);
  const ct = s.color(1, 0, 0);
  colr.push(ct.r, ct.g, ct.b);
  for (let r = 0; r < rings; r++) {
    for (let k = 0; k < sides; k++) {
      const a = r * sides + k;
      const b = r * sides + ((k + 1) % sides);
      const c = (r + 1) * sides + k;
      const d = (r + 1) * sides + ((k + 1) % sides);
      idx.push(a, c, b, b, c, d);
    }
  }
  for (let k = 0; k < sides; k++) {
    idx.push(tipH, k, (k + 1) % sides);
    const base = rings * sides;
    idx.push(tipT, base + ((k + 1) % sides), base + k);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

/** Aleta: triángulo con algo de grosor, color degradado de la base a la punta. */
export function finGeometry(a: V3, b: V3, tip: V3, c0: number, c1: number, thick = 0.6): THREE.BufferGeometry {
  const pos: number[] = [];
  const colr: number[] = [];
  const ca = col(c0);
  const cb = col(c1);
  const push = (p: V3, c: THREE.Color, dz: number) => {
    pos.push(p[0], p[1], p[2] + dz);
    colr.push(c.r, c.g, c.b);
  };
  for (const dz of [thick, -thick]) {
    push(a, ca, dz);
    push(b, ca, dz);
    push(tip, cb, dz);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * Aleta con forma: contorno 2D suavizado, extruido con grosor y bisel, color degradado de la base a la punta.
 * `pts` en el plano XY local; `place` la coloca (rotación/traslación).
 */
export function shapeFin(pts: [number, number][], thick: number, c0: number, c1: number, place: (g: THREE.BufferGeometry) => void): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0][0], pts[0][1]);
  shape.splineThru(pts.slice(1).map(([x, y]) => new THREE.Vector2(x, y)));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: true, bevelThickness: thick * 0.45, bevelSize: thick * 0.45, bevelSegments: 1, curveSegments: 6 });
  g.translate(0, 0, -thick / 2);
  g.deleteAttribute('uv');
  // Color según la distancia a la base (primer y último punto)
  const bx = (pts[0][0] + pts[pts.length - 1][0]) / 2;
  const by = (pts[0][1] + pts[pts.length - 1][1]) / 2;
  let maxD = 1;
  for (const [x, y] of pts) maxD = Math.max(maxD, Math.hypot(x - bx, y - by));
  const pos = g.attributes.position;
  const ca = col(c0);
  const cb = col(c1);
  const arr = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.min(1, Math.hypot(pos.getX(i) - bx, pos.getY(i) - by) / maxD);
    const c = lerpC(ca, cb, t * t);
    arr.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  place(g);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

export function sphereGeo(r: number, c: number, at: V3, detail = 1, sx = 1, sy = 1, sz = 1): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, detail);
  g.deleteAttribute('uv');
  g.scale(sx, sy, sz);
  g.translate(at[0], at[1], at[2]);
  const n = g.attributes.position.count;
  const cc = col(c);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([cc.r, cc.g, cc.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g.index ? g.toNonIndexed() : g;
}

export function cylGeo(r0: number, r1: number, len: number, c: number, at: V3, rotZ = Math.PI / 2, seg = 8): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, len, seg);
  g.deleteAttribute('uv');
  g.rotateZ(rotZ);
  g.translate(at[0], at[1], at[2]);
  const n = g.attributes.position.count;
  const cc = col(c);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) arr.set([cc.r, cc.g, cc.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g.toNonIndexed();
}

export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const clean = parts.map((p) => {
    const g = p.index ? p.toNonIndexed() : p;
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'color' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    return g;
  });
  return mergeGeometries(clean, false)!;
}

/** Ojos a ambos lados de la cabeza. */
export function eyes(x: number, y: number, z: number, r: number, white = true, pupil = 0x101418): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const s of [1, -1]) {
    if (white) out.push(sphereGeo(r, 0xffffff, [x, y, s * z], 1));
    out.push(sphereGeo(r * (white ? 0.6 : 1), pupil, [x + r * 0.2, y, s * (z + r * 0.45)], 1));
    out.push(sphereGeo(r * 0.22, 0xffffff, [x + r * 0.35, y + r * 0.3, s * (z + r * 0.8)], 0));
  }
  return out;
}

/**
 * Boca de verdad: cavidad oscura dentro de la cabeza y dientes en arco (forma de U) a lo largo
 * de la mandíbula. Quedan escondidos dentro del cuerpo y solo se ven al abrir la boca.
 * La mandíbula se separa a la altura JAW_Y (fracción del alto) y gira en el shader.
 */
export const JAW_Y = -0.1;
export function mouthParts(len: number, h: number, hwAt: (x: number) => number, n: number, jawU: number, big = false): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const xTip = len / 2 - len * 0.035;
  const depth = len * jawU * 0.85;
  const cx = xTip - depth * 0.5;
  out.push(sphereGeo(1, 0x4a0a16, [cx, h * JAW_Y, 0], 1, depth * 0.55, h * (big ? 0.2 : 0.11), hwAt(cx) * 0.62));
  const s = Math.max(1.1, h * (big ? 0.07 : 0.045));
  for (let k = 0; k < n; k++) {
    const th = -Math.PI / 2 + (Math.PI * (k + 0.5)) / n;
    const x = xTip - depth * (1 - Math.cos(th)) * 0.9;
    const z = Math.sin(th) * hwAt(x) * 0.72;
    // Superior: de JAW_Y+0.05 hacia abajo (sin cruzar la línea de la mandíbula)
    const up = new THREE.ConeGeometry(s, h * 0.045 + s, 4);
    up.rotateX(Math.PI);
    up.translate(x, h * (JAW_Y + 0.005) + (h * 0.045 + s) / 2, z);
    // Inferior: por debajo de la línea, hacia arriba (gira con la mandíbula)
    const lo = new THREE.ConeGeometry(s * 0.9, h * 0.04 + s, 4);
    lo.translate(x, h * (JAW_Y - 0.008) - (h * 0.04 + s) / 2, z);
    for (const g of [up, lo]) {
      g.deleteAttribute('uv');
      const c = new Float32Array(g.attributes.position.count * 3).fill(1);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
      out.push(g.toNonIndexed());
    }
  }
  return out;
}

// ------------------------------------------------------------------ peces

const geoCache = new Map<string, THREE.BufferGeometry>();

function fishColor(def: FishDef): BodySpec['color'] {
  const top = col(def.top);
  const belly = col(def.belly);
  const dark = top.clone().multiplyScalar(0.6);
  const white = col(0xffffff);
  const black = col(0x1a1a1a);
  return (u, yn) => {
    const t = THREE.MathUtils.smoothstep(yn, -0.55, 0.45);
    let c = lerpC(belly, top, t);
    if (yn > 0.75) c = lerpC(c, dark, (yn - 0.75) * 2.5);
    switch (def.pattern) {
      case 'stripes':
        if ((u > 0.18 && u < 0.27) || (u > 0.5 && u < 0.58)) c = white.clone();
        break;
      case 'tang':
        if (u > 0.35 && u < 0.75 && yn > -0.2) c = lerpC(c, col(0x0d2a6e), 0.55);
        break;
      case 'butterfly':
        if (u > 0.1 && u < 0.18) c = black.clone();
        break;
      case 'line':
        if (Math.abs(yn) < 0.12 && u > 0.12) c = lerpC(c, dark, 0.6);
        break;
      case 'spots':
      case 'puffer':
        if (Math.sin(u * 41) * Math.sin(yn * 13) > 0.75) c = lerpC(c, dark, 0.7);
        break;
      case 'parrot':
        if (u > 0.62 && u < 0.7) c = lerpC(c, col(0xffd27a), 0.6);
        break;
      case 'lantern':
      case 'hatchet':
        if (yn < -0.3 && Math.sin(u * 40) > 0.6) c = col(def.glow ?? 0x9ff7ff);
        break;
      case 'gold':
        c = lerpC(c, col(0xfff3a0), Math.max(0, Math.sin(u * 20 + yn * 6)) * 0.35);
        break;
      default:
        break;
    }
    return c;
  };
}

export function fishGeometry(def: FishDef): THREE.BufferGeometry {
  const key = `fish-${def.name}-${def.pattern}`;
  const hit = geoCache.get(key);
  if (hit) return hit;
  const L = def.len;
  const H = def.h;
  const prof = def.pattern === 'puffer' ? roundP : fishP;
  const W = def.pattern === 'puffer' ? 0.85 : def.pattern === 'butterfly' || def.pattern === 'hatchet' ? 0.38 : 0.5;
  const parts: THREE.BufferGeometry[] = [bodyGeometry({ len: L, h: H, width: W, profile: prof, color: fishColor(def) }, 14, 12)];
  const fin = def.fin;
  const finTip = new THREE.Color(fin).lerp(col(0xffffff), 0.35).getHex();
  const tx = -L / 2;
  const ts = H * 0.75;
  const ft = Math.max(0.5, H * 0.05);
  // Cola ahorquillada
  parts.push(shapeFin([[2, H * 0.1], [-ts * 0.6, H * 0.45], [-ts, H * 0.62], [-ts * 0.6, 0], [-ts, -H * 0.62], [-ts * 0.6, -H * 0.45], [2, -H * 0.1]], ft, fin, finTip, (g) => g.translate(tx, 0, 0)));
  // Dorsal y anal
  parts.push(shapeFin([[0, 0], [-L * 0.08, H * 0.32], [-L * 0.2, H * 0.36], [-L * 0.32, H * 0.12], [-L * 0.32, 0]], ft, fin, finTip, (g) => g.translate(L * 0.15, H * 0.36, 0)));
  parts.push(finGeometry([-L * 0.05, -H * 0.38, 0], [-L * 0.25, -H * 0.3, 0], [-L * 0.2, -H * 0.6, 0], fin, finTip));
  // Pectorales hacia fuera
  for (const s of [1, -1]) parts.push(finGeometry([L * 0.18, -H * 0.1, s * H * W * 0.45], [L * 0.1, -H * 0.15, s * H * W * 0.45], [L * 0.02, -H * 0.3, s * H * W * 0.95], fin, finTip, 0.3));
  parts.push(...eyes(L * 0.32, H * 0.1, H * W * 0.32, Math.max(1.6, H * 0.13)));
  if (def.pattern === 'angler') {
    parts.push(cylGeo(0.6, 0.6, L * 0.5, def.belly, [L * 0.35, H * 0.62, 0], -0.6, 5));
    parts.push(sphereGeo(2.6, 0xfff6a0, [L * 0.55, H * 0.85, 0], 1));
  }
  const g = merge(parts);
  geoCache.set(key, g);
  return g;
}

// --------------------------------------------------------------- enemigos

export function enemyHas3D(def: EnemyDef): boolean {
  return ['shark', 'fish', 'orca', 'seal', 'narwhal', 'serpent'].includes(def.style);
}

export function enemyGeometry(def: EnemyDef): THREE.BufferGeometry {
  const key = `enemy-${def.kind}`;
  const hit = geoCache.get(key);
  if (hit) return hit;
  const L = def.len;
  const H = def.h;
  const st = def.style;
  const prof = st === 'orca' || st === 'narwhal' ? whaleP : st === 'seal' ? sealP : st === 'fish' ? slimP : st === 'serpent' ? eelP : sharkP;
  const W = st === 'serpent' ? 0.8 : st === 'seal' ? 0.8 : st === 'orca' || st === 'narwhal' ? 0.75 : 0.62;
  const top = col(def.top);
  const belly = col(def.belly);
  const dark = top.clone().multiplyScalar(0.62);
  const accent = col(def.accent ?? 0x333333);
  const sharky = st === 'shark' || st === 'fish';
  const color: BodySpec['color'] = (u, yn, zn) => {
    // Contrasombreado: en los tiburones la línea entre lomo y vientre es nítida
    const t = sharky ? THREE.MathUtils.smoothstep(yn + Math.sin(u * 9) * 0.04, -0.28, -0.12) : THREE.MathUtils.smoothstep(yn, -0.5, 0.35);
    let c = lerpC(belly, top, t);
    if (yn > 0.6) c = lerpC(c, dark, Math.min(1, (yn - 0.6) * 1.6));
    // Branquias
    if (st === 'shark' && u > 0.19 && u < 0.29 && Math.abs(zn) > 0.45 && yn > -0.35 && yn < 0.45 && Math.sin(u * 110) > 0.55) c = lerpC(c, dark.clone().multiplyScalar(0.5), 0.75);
    // Hocico algo más oscuro
    if (u < 0.05 && yn > -0.1) c = lerpC(c, dark, 0.3);
    if (st === 'orca') {
      c = yn < -0.25 && u > 0.05 && u < 0.7 ? col(0xf5f7fa) : top.clone();
      // Mancha blanca detrás del ojo
      if (u > 0.1 && u < 0.2 && yn > 0.05 && yn < 0.45 && Math.abs(zn) > 0.6) c = col(0xf5f7fa);
      if (u > 0.45 && u < 0.58 && yn > 0.85) c = col(0x8a94a0);
    }
    if (def.kind === 'tiger' && yn > -0.1 && Math.sin(u * 40) > 0.55 && u > 0.2) c = lerpC(c, accent, 0.6);
    if (st === 'fish' && yn > -0.2 && Math.sin(u * 34) > 0.7 && u > 0.2) c = lerpC(c, accent, 0.55);
    if ((st === 'seal' || st === 'narwhal') && yn > -0.3 && Math.sin(u * 37) * Math.sin(yn * 11 + zn * 5) > 0.55) c = lerpC(c, accent, 0.6);
    if (st === 'serpent' && yn > 0 && Math.sin(u * 60) > 0.3) c = lerpC(c, top.clone().multiplyScalar(1.3), 0.4);
    return c;
  };
  const parts: THREE.BufferGeometry[] = [bodyGeometry({ shark: sharky || st === 'orca', len: L, h: H, width: W, profile: prof, color }, st === 'serpent' ? 30 : 26, 16)];
  const fin = def.fin;
  const finTip = new THREE.Color(fin).lerp(col(0xffffff), 0.25).getHex();
  const tx = -L / 2;
  const hw = H * W * 0.5;
  const fthick = Math.max(1.2, H * 0.045);
  if (st === 'orca' || st === 'narwhal' || st === 'seal') {
    // Aleta caudal horizontal (cetáceos y focas): forma de media luna, se ve en 3D al girar
    for (const sgn of [1, -1]) {
      parts.push(shapeFin([[0, 0], [-H * 0.25, H * 0.35], [-H * 0.55, H * 0.7], [-H * 0.45, H * 0.3], [-H * 0.15, 0.01]], fthick, fin, finTip, (g) => {
        g.rotateX((sgn * Math.PI) / 2);
        g.translate(tx + 4, 0, 0);
      }));
    }
  } else if (st !== 'serpent') {
    // Cola en media luna (lóbulo superior más largo en los tiburones)
    const up = st === 'shark' ? 1.15 : 0.85;
    const dn = st === 'shark' ? 0.6 : 0.85;
    parts.push(shapeFin([
      [4, H * 0.08], [-H * 0.35, H * 0.45 * up], [-H * 0.75, H * 0.95 * up], [-H * 0.62, H * 0.55 * up], [-H * 0.28, 0],
      [-H * 0.5, -H * 0.5 * dn], [-H * 0.55, -H * 0.72 * dn], [-H * 0.22, -H * 0.3 * dn], [4, -H * 0.08],
    ], fthick, fin, finTip, (g) => g.translate(tx, 0, 0)));
  }
  if (st === 'shark' || st === 'orca' || st === 'fish') {
    // Dorsal en forma de hoz
    const dh = st === 'orca' ? H * 1.25 : def.sword ? H * 1.4 : st === 'fish' ? H * 0.6 : H * 0.95;
    const dw = def.sword ? L * 0.4 : L * 0.2;
    const x0 = def.sword ? L * 0.3 : L * 0.12;
    const curve = st === 'orca' ? 0.15 : 0.45;
    parts.push(shapeFin([[0, 0], [-dw * 0.25, dh * 0.55], [-dw * (0.35 + curve), dh], [-dw * (0.42 + curve * 0.6), dh * 0.92], [-dw * 0.6, dh * 0.35], [-dw * 0.75, 0]], fthick, fin, finTip,
      (g) => g.translate(x0, H * 0.36, 0)));
    if (st === 'shark') {
      // Segunda dorsal y anal, pequeñas
      parts.push(shapeFin([[0, 0], [-L * 0.03, H * 0.25], [-L * 0.06, H * 0.22], [-L * 0.07, 0]], fthick * 0.8, fin, finTip, (g) => g.translate(-L * 0.28, H * 0.18, 0)));
      parts.push(shapeFin([[0, 0], [-L * 0.03, -H * 0.22], [-L * 0.06, -H * 0.2], [-L * 0.07, 0]], fthick * 0.8, fin, finTip, (g) => g.translate(-L * 0.25, -H * 0.15, 0)));
    }
  }
  if (st === 'shark' || st === 'orca' || st === 'fish' || st === 'seal' || st === 'narwhal') {
    // Pectorales curvas que salen hacia los lados y hacia abajo
    const pl = (st === 'seal' ? 0.9 : st === 'fish' ? 0.55 : 0.95) * H;
    for (const sgn of [1, -1]) {
      parts.push(shapeFin([[0, 0], [-pl * 0.25, -pl * 0.55], [-pl * 0.55, -pl * 1.0], [-pl * 0.62, -pl * 0.85], [-pl * 0.45, -pl * 0.25], [-pl * 0.42, 0]], fthick, fin, finTip, (g) => {
        g.rotateX(sgn * 0.95);
        g.translate(L * 0.2, -H * 0.2, sgn * hw * 0.75);
      }));
    }
  }
  if (st === 'serpent') {
    for (let k = 0; k < 16; k++) {
      const x = L * (0.42 - k * 0.055);
      const hh = H * (0.75 - k * 0.025);
      parts.push(finGeometry([x, H * 0.35, 0], [x - L * 0.035, H * 0.33, 0], [x - L * 0.05, H * 0.35 + hh, 0], fin, 0xffd23f, 0.6));
    }
  }
  if (def.hammer) parts.push(sphereGeo(H * 0.5, def.top, [L / 2 - 4, H * 0.02, 0], 1, 0.35, 0.22, 2.2));
  if (def.sword) parts.push(cylGeo(H * 0.08, 0.6, L * 0.4, darkHex(def.top), [L / 2 + L * 0.19, 0, 0], -Math.PI / 2, 6));
  if (st === 'narwhal') parts.push(cylGeo(H * 0.08, 0.8, L * 0.55, 0xf0ead8, [L / 2 + L * 0.27, H * 0.05, 0], -Math.PI / 2, 6));
  if (def.goblin) parts.push(sphereGeo(H * 0.35, def.top, [L / 2 + H * 0.15, H * 0.12, 0], 1, 1.6, 0.4, 0.5));
  const eyeR = Math.max(2, H * 0.07);
  parts.push(...eyes(L * 0.38, H * 0.08, hw * 0.75, eyeR, st === 'seal', 0x050505));
  if (st !== 'narwhal') parts.push(...mouthParts(L, H, (x) => (H / 2) * prof(clamp01((L / 2 - x) / L)) * W, def.boss ? 12 : 8, 0.17));
  const g = merge(parts);
  geoCache.set(key, g);
  return g;
}

function darkHex(c: number): number {
  return new THREE.Color(c).multiplyScalar(0.7).getHex();
}

// --------------------------------------------------------------- criatura

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _f = new THREE.Vector3();
const _u = new THREE.Vector3();
const _z = new THREE.Vector3();

/**
 * Orientación 3D a partir del rumbo 2D: al girar de izquierda a derecha el cuerpo rota de verdad
 * (pasa de frente a la cámara), y al nadar en vertical se inclina mostrando el lomo.
 */
export function orient(obj: THREE.Object3D, angle2d: number, dt: number, opts: { tiltBack?: number; belly?: boolean; rate?: number } = {}): void {
  const a = -angle2d; // en 3D la Y va hacia arriba
  _f.set(Math.cos(a), Math.sin(a), 0);
  const vert = Math.abs(_f.y);
  const tilt = (opts.tiltBack ?? 0.5) * vert;
  _u.set(0, 1 - tilt, tilt);
  if (_f.x < 0) _u.z = -_u.z;
  if (opts.belly) _u.multiplyScalar(-1);
  _u.addScaledVector(_f, -_u.dot(_f)).normalize();
  _z.crossVectors(_f, _u).normalize();
  _m.makeBasis(_f, _u, _z);
  _q.setFromRotationMatrix(_m);
  if (dt <= 0) obj.quaternion.copy(_q);
  else obj.quaternion.slerp(_q, Math.min(1, dt * (opts.rate ?? 7)));
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export class Creature3D {
  readonly mesh: THREE.Mesh;
  readonly mat: ReturnType<typeof swimMaterial>;
  constructor(geo: THREE.BufferGeometry, len: number, amp: number, h = 0, jawU = 0.18) {
    this.mat = swimMaterial(len, amp, jawU, h * JAW_Y);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;
  }
  update(x: number, y: number, angle: number, phase: number, mouth: number, flash: number, freeze: number, dt: number, dead = false): void {
    this.mesh.position.set(x, -y, 0);
    orient(this.mesh, angle, dt, { belly: dead, rate: dead ? 2 : 7 });
    const u = this.mat.userData.u;
    u.uPhase.value = phase;
    u.uMouth.value = mouth;
    const e = this.mat.emissive;
    if (flash > 0) e.setRGB(flash, flash, flash);
    else if (freeze > 0) e.setRGB(0.25, 0.45, 0.6);
    else e.setRGB(0, 0, 0);
  }
  dispose(): void {
    this.mesh.removeFromParent();
    this.mat.dispose();
  }
}

// ----------------------------------------------------------------- buceador

export function toon(c: number): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ color: c, gradientMap: toonGradient() });
  addRim(m);
  return m;
}

function capsule(r: number, len: number, mat: THREE.Material, alongX = true): THREE.Mesh {
  const g = new THREE.CapsuleGeometry(r, len, 4, 10);
  if (alongX) g.rotateZ(Math.PI / 2);
  return new THREE.Mesh(g, mat);
}

/** Etapa (cada 10 niveles) de cada mejora: cambia el equipo que se ve en el buceador. */
export interface Equip {
  suit: number; // 0..6
  oxygen: number; // 0..6
  light: number; // -1 = sin linterna, 0..3
  armor: number; // 0..3
  skills: number; // 0..1
}

export const NO_EQUIP: Equip = { suit: 0, oxygen: 0, light: -1, armor: 0, skills: 0 };

interface Limb {
  root: THREE.Group;
  mid: THREE.Group;
  end: THREE.Group;
}

/** Buceador articulado: cadera, rodillas, aletas, hombros, codos y arma en la mano. */
export class Diver3D {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private legs: Limb[] = [];
  private arms: Limb[] = [];
  private fins: THREE.Group[] = [];
  private weapons = new Map<WeaponKind, THREE.Group>();
  private ammoParts = new Map<WeaponKind, THREE.Object3D[]>();
  private recoil = 0;
  private reload = 0;
  private current: WeaponKind = 'knife';
  /** Distancia de la mano a la boca de cada arma. */
  private static MUZZLE: Record<WeaponKind, number> = { knife: 18, speargun: 42, triple: 40, crossbow: 38, bubble: 26, ice: 30, trident: 40, torpedo: 33 };

  /** Animación de disparo: retroceso y recarga del proyectil. */
  fire(): void {
    this.recoil = 1;
    this.reload = 1;
  }

  /** Posición (en coordenadas 2D del juego) de la boca del arma. */
  muzzle(): { x: number; y: number } {
    const g = this.weapons.get(this.current)!;
    this.root.updateMatrixWorld(true);
    const v = new THREE.Vector3(Diver3D.MUZZLE[this.current], 0, 0);
    g.localToWorld(v);
    return { x: v.x, y: -v.y };
  }
  private mats: THREE.MeshToonMaterial[] = [];
  private glowMats: THREE.MeshToonMaterial[] = [];
  private thrusters: THREE.MeshToonMaterial[] = [];
  private domeBubbles: THREE.Mesh[] = [];
  private tAnim = 0;
  private suitMat: THREE.MeshToonMaterial;

  constructor(suit: number, helmetColor = 0xffd23f, finColor = 0xffc531, eq: Equip = NO_EQUIP) {
    const m = (c: number) => {
      const x = toon(c);
      this.mats.push(x);
      return x;
    };
    this.suitMat = m(suit);
    const suitDark = m(new THREE.Color(suit).multiplyScalar(0.75).getHex());
    const black = m(0x24282e);
    const tank = m(0xc8d2dc);
    const yellow = m(finColor);
    const helmet = m(helmetColor);
    const visor = new THREE.MeshToonMaterial({ color: 0x7fe3ff, gradientMap: toonGradient(), emissive: 0x0a3a50 });
    this.mats.push(visor);
    const stripe = m(new THREE.Color(suit).lerp(new THREE.Color(0xffffff), 0.6).getHex());

    this.root.add(this.body);
    // Torso
    const torso = capsule(8.5, 15, this.suitMat);
    this.body.add(torso);
    for (const s of [1, -1]) {
      const st = new THREE.Mesh(new THREE.BoxGeometry(20, 2, 1), stripe);
      st.position.set(0, -2, s * 8.3);
      this.body.add(st);
    }
    const belt = new THREE.Mesh(new THREE.CylinderGeometry(8.9, 8.9, 3, 14), black);
    belt.rotation.z = Math.PI / 2;
    belt.position.x = -6;
    this.body.add(belt);
    // Oxígeno: de una botella pequeña a branquias artificiales o una cúpula de cristal
    const o2 = eq.oxygen;
    if (o2 <= 4) {
      const carbon = o2 >= 4;
      const tankMat = carbon ? m(0x22252b) : tank;
      const band = m(0xd33a2a);
      const n = o2 >= 4 ? 3 : o2 >= 2 ? 2 : 1;
      const r = o2 === 0 ? 4.4 : o2 === 1 ? 5.6 : o2 === 3 ? 0 : 4.6;
      if (o2 === 3) {
        // Rebreather: mochila con dos tubos hasta el casco
        const pack = new THREE.Mesh(new THREE.BoxGeometry(18, 7, 13), m(0x2f5d50));
        pack.position.set(-1, 10.5, 0);
        this.body.add(pack);
        const can = capsule(2.6, 8, m(0xd8b030), false);
        can.position.set(-4, 15, 0);
        can.rotation.z = Math.PI / 2;
        this.body.add(can);
        for (const z of [4.5, -4.5]) {
          const hose = new THREE.Mesh(new THREE.TorusGeometry(9, 1.1, 6, 12, Math.PI * 0.9), black);
          hose.position.set(14, 6, z);
          hose.rotation.z = -0.2;
          this.body.add(hose);
        }
      } else {
        const zs = n === 1 ? [0] : n === 2 ? [-4.6, 4.6] : [-7, 0, 7];
        for (const z of zs) {
          const tk = capsule(r, o2 === 0 ? 12 : 16, tankMat);
          tk.position.set(-1, n === 3 && z === 0 ? 13 : 10, z);
          this.body.add(tk);
          if (carbon) {
            const b = new THREE.Mesh(new THREE.CylinderGeometry(r + 0.3, r + 0.3, 2, 10), band);
            b.rotation.z = Math.PI / 2;
            b.position.set(3, tk.position.y, z);
            this.body.add(b);
          }
          const valve = new THREE.Mesh(new THREE.SphereGeometry(2.2, 8, 6), black);
          valve.position.set(o2 === 0 ? 8 : 10, tk.position.y, z);
          this.body.add(valve);
        }
      }
    } else {
      // Branquias / pulmones: sin botella, solo un filtro pequeño
      const filt = new THREE.Mesh(new THREE.BoxGeometry(10, 4, 8), m(0x3a4a5a));
      filt.position.set(0, 9.5, 0);
      this.body.add(filt);
    }
    // Cabeza
    const head = new THREE.Group();
    head.position.set(21, 1, 0);
    this.body.add(head);
    head.add(new THREE.Mesh(new THREE.SphereGeometry(9.5, 16, 12), helmet));
    const vz = new THREE.Mesh(new THREE.SphereGeometry(6.4, 14, 10), visor);
    vz.position.set(4.6, -0.5, 0);
    vz.scale.set(0.6, 1, 1.15);
    head.add(vz);
    // Linterna: foco de casco, doble o foco abisal al hombro
    const lens = new THREE.MeshToonMaterial({ color: 0xfff6c0, gradientMap: toonGradient(), emissive: 0xfff0a0, emissiveIntensity: 0.9 });
    this.mats.push(lens);
    if (eq.light >= 1 && eq.light <= 2) {
      for (const z of eq.light === 2 ? [-3.5, 3.5] : [0]) {
        const lamp = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.6, 6, 10), black);
        lamp.rotation.z = Math.PI / 2;
        lamp.position.set(3, 9.6, z);
        head.add(lamp);
        const ln = new THREE.Mesh(new THREE.CircleGeometry(2.1, 10), lens);
        ln.rotation.y = Math.PI / 2;
        ln.position.set(6.1, 9.6, z);
        head.add(ln);
      }
    } else if (eq.light === 0) {
      const lampM = new THREE.Mesh(new THREE.BoxGeometry(5, 3, 4), black);
      lampM.position.set(2, 9.5, 0);
      head.add(lampM);
    }
    // Hidrodinámico: cresta en el casco
    if (eq.suit >= 2) {
      const sh = new THREE.Shape();
      sh.moveTo(-6, 0);
      sh.quadraticCurveTo(-2, 9, 6, 2);
      sh.lineTo(6, 0);
      sh.closePath();
      const crest = new THREE.Mesh(new THREE.ExtrudeGeometry(sh, { depth: 1.4, bevelEnabled: false }), eq.suit >= 6 ? m(0xffd23f) : stripe);
      crest.position.set(-3, 8.5, -0.7);
      head.add(crest);
    }
    // Branquias artificiales: ranuras brillantes a los lados del casco
    const glowMat = new THREE.MeshToonMaterial({ color: 0x5ff0ff, gradientMap: toonGradient(), emissive: 0x30d0ff, emissiveIntensity: 1 });
    this.mats.push(glowMat);
    this.glowMats.push(glowMat);
    if (eq.oxygen === 5) {
      for (const z of [9.2, -9.2])
        for (let k = 0; k < 3; k++) {
          const slit = new THREE.Mesh(new THREE.BoxGeometry(1.2, 5, 0.8), glowMat);
          slit.position.set(-3 - k * 2.6, -1, z * 0.95);
          head.add(slit);
        }
    }
    // Pulmones de ballena: gran cúpula de cristal con burbujas dentro
    if (eq.oxygen >= 6) {
      const dome = new THREE.Mesh(
        new THREE.SphereGeometry(14, 18, 14),
        new THREE.MeshToonMaterial({ color: 0xbff4ff, gradientMap: toonGradient(), transparent: true, opacity: 0.32, depthWrite: false }),
      );
      head.add(dome);
      for (let k = 0; k < 5; k++) {
        const b = new THREE.Mesh(new THREE.SphereGeometry(1 + (k % 2), 6, 5), glowMat);
        b.position.set(-6 + k * 2.5, 6 + (k % 3), (k % 2 ? 1 : -1) * 6);
        head.add(b);
        this.domeBubbles.push(b);
      }
    }
    // Armadura de titanio: rejilla en el visor
    if (eq.armor >= 3) {
      const metal = m(0xb8c4d0);
      for (const yy of [-2.5, 1.5]) {
        const bar = new THREE.Mesh(new THREE.BoxGeometry(1.2, 1.2, 12), metal);
        bar.position.set(9.6, yy, 0);
        head.add(bar);
      }
    }
    const reg = new THREE.Mesh(new THREE.SphereGeometry(2.8, 8, 6), black);
    reg.position.set(2, -8, 0);
    head.add(reg);

    // Traje de competición: rayas en la espalda
    if (eq.suit >= 1) {
      const accent = m(eq.suit >= 6 ? 0xffd23f : 0xffffff);
      for (const z of [3, -3]) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(24, 1.4, 1.6), accent);
        st.position.set(-1, 8.2, z);
        this.body.add(st);
      }
    }
    // Traje de fibra: líneas que brillan
    if (eq.suit >= 3) {
      for (const z of [8.6, -8.6]) {
        const ln = new THREE.Mesh(new THREE.BoxGeometry(22, 0.9, 0.6), glowMat);
        ln.position.set(-1, 2.5, z);
        this.body.add(ln);
      }
    }
    // Titanio: hombreras metálicas
    if (eq.suit >= 4) {
      const metal = m(eq.suit >= 6 ? 0xffd23f : 0xb8c4d0);
      for (const z of [9, -9]) {
        const pad = new THREE.Mesh(new THREE.SphereGeometry(5, 10, 8), metal);
        pad.scale.set(1.2, 0.8, 0.7);
        pad.position.set(10, 2, z);
        this.body.add(pad);
      }
    }
    // Propulsado: dos propulsores con tobera encendida
    if (eq.suit >= 5) {
      const metal = m(0x5a6470);
      const flame = new THREE.MeshToonMaterial({ color: 0xffa040, gradientMap: toonGradient(), emissive: 0xff7a20, emissiveIntensity: 1 });
      this.mats.push(flame);
      this.thrusters.push(flame);
      for (const z of [7.5, -7.5]) {
        const jet = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 3.4, 12, 10), metal);
        jet.rotation.z = Math.PI / 2;
        jet.position.set(-6, 7, z);
        this.body.add(jet);
        const noz = new THREE.Mesh(new THREE.ConeGeometry(2.6, 6, 10), flame);
        noz.rotation.z = Math.PI / 2;
        noz.position.set(-14.5, 7, z);
        this.body.add(noz);
      }
    }
    // Armadura: chaleco de cuero, placas de coral o coraza de titanio
    if (eq.armor >= 1) {
      const col = [0x8a5a34, 0xff8a6a, 0xc8d2dc][eq.armor - 1];
      const am = m(col);
      if (eq.armor === 1) {
        const vest = capsule(9.3, 8, am);
        vest.position.set(1, -0.5, 0);
        this.body.add(vest);
      } else {
        const n = eq.armor === 2 ? 4 : 5;
        for (let k = 0; k < n; k++) {
          const plate = new THREE.Mesh(new THREE.SphereGeometry(eq.armor === 3 ? 5.5 : 4.6, 10, 8), am);
          plate.scale.set(1.1, 0.55, 1.25);
          plate.position.set(8 - k * 5, -7.6, 0);
          this.body.add(plate);
        }
        if (eq.armor === 3) {
          const shell = capsule(9.4, 6, am);
          shell.position.set(3, 0, 0);
          shell.scale.set(1, 1, 1);
          this.body.add(shell);
        }
      }
    }
    // Piernas
    for (const s of [1, -1]) {
      const root = new THREE.Group();
      root.position.set(-12, -1, s * 4.5);
      const thigh = capsule(4, 9, s > 0 ? this.suitMat : suitDark);
      thigh.position.x = -6.5;
      root.add(thigh);
      const mid = new THREE.Group();
      mid.position.x = -13;
      root.add(mid);
      const knee = new THREE.Mesh(new THREE.SphereGeometry(3.6, 8, 6), black);
      mid.add(knee);
      const shin = capsule(3.4, 9, s > 0 ? this.suitMat : suitDark);
      shin.position.x = -6.5;
      mid.add(shin);
      const end = new THREE.Group();
      end.position.x = -13;
      mid.add(end);
      // Aleta: forma plana y ancha
      const shape = new THREE.Shape();
      shape.moveTo(0, -3);
      shape.lineTo(-24, -8.5);
      shape.quadraticCurveTo(-27, 0, -24, 8.5);
      shape.lineTo(0, 3);
      shape.closePath();
      const fg = new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: false });
      fg.translate(0, 0, -0.6);
      fg.rotateX(Math.PI / 2);
      const fin = new THREE.Mesh(fg, yellow);
      end.add(fin);
      this.fins.push(end);
      this.body.add(root);
      this.legs.push({ root, mid, end });
    }
    // Habilidades (experto): brazaletes que brillan
    const glowMatSk = new THREE.MeshToonMaterial({ color: 0xc88aff, gradientMap: toonGradient(), emissive: 0x9a4aff, emissiveIntensity: 1 });
    this.mats.push(glowMatSk);
    this.glowMats.push(glowMatSk);
    // Brazos
    for (const s of [1, -1]) {
      const root = new THREE.Group();
      root.position.set(11, -1, s * 8);
      const up = capsule(3, 7, s > 0 ? this.suitMat : suitDark);
      up.position.x = 5;
      root.add(up);
      const mid = new THREE.Group();
      mid.position.x = 10;
      root.add(mid);
      const fore = capsule(2.7, 7, s > 0 ? this.suitMat : suitDark);
      fore.position.x = 5;
      mid.add(fore);
      const end = new THREE.Group();
      end.position.x = 10;
      mid.add(end);
      end.add(new THREE.Mesh(new THREE.SphereGeometry(3.4, 8, 6), black));
      this.body.add(root);
      this.arms.push({ root, mid, end });
      if (eq.skills >= 1) {
        const br = new THREE.Mesh(new THREE.TorusGeometry(3.3, 1.1, 6, 12), glowMatSk);
        br.rotation.y = Math.PI / 2;
        br.position.x = 7;
        mid.add(br);
      }
    }
    this.buildWeapons(this.arms[0].end);
    this.root.traverse((o) => {
      o.frustumCulled = false;
    });
    this.baseEmissive = this.mats.map((m) => m.emissive.clone());
  }

  private baseEmissive: THREE.Color[] = [];

  private buildWeapons(hand: THREE.Group): void {
    const dark = toon(0x2c3e50);
    const steel = toon(0xdfe7ee);
    const wood = toon(0x8a5a2a);
    const gold = toon(0xffd23f);
    const cyan = new THREE.MeshToonMaterial({ color: 0x9ff7ff, gradientMap: toonGradient(), emissive: 0x2a6a80 });
    const ice = toon(0xdcefff);
    const red = toon(0xff6a2a);
    const olive = toon(0x4a5a3a);
    this.mats.push(dark, steel, wood, gold, cyan, ice, red, olive);
    const bar = (len: number, r: number, mat: THREE.Material, x: number, y = 0, z = 0) => {
      const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
      m.rotation.z = Math.PI / 2;
      m.position.set(x, y, z);
      return m;
    };
    const tip = (x: number, y: number, z: number, mat: THREE.Material, r = 2.4) => {
      const m = new THREE.Mesh(new THREE.ConeGeometry(r, 7, 6), mat);
      m.rotation.z = -Math.PI / 2;
      m.position.set(x, y, z);
      return m;
    };
    const mk = (kind: WeaponKind, parts: THREE.Object3D[], ammo: THREE.Object3D[] = []) => {
      const g = new THREE.Group();
      parts.forEach((p) => g.add(p));
      ammo.forEach((p) => g.add(p));
      g.visible = false;
      hand.add(g);
      this.weapons.set(kind, g);
      this.ammoParts.set(kind, ammo);
    };
    const blade = new THREE.Mesh(new THREE.ConeGeometry(2.2, 15, 4), steel);
    blade.rotation.z = -Math.PI / 2;
    blade.position.x = 10;
    blade.scale.set(1, 1, 0.3);
    mk('knife', [bar(7, 1.6, wood, 0), blade]);
    mk('speargun', [bar(30, 2.6, dark, 10)], [bar(16, 0.7, steel, 30), tip(40, 0, 0, steel)]);
    mk('triple', [bar(30, 3.8, dark, 10)], [-3, 0, 3].flatMap((z) => [bar(14, 0.6, steel, 30, 0, z), tip(39, 0, z, steel, 1.8)]));
    const bow = new THREE.Mesh(new THREE.TorusGeometry(13, 1.4, 6, 12, Math.PI), wood);
    bow.rotation.set(Math.PI / 2, 0, -Math.PI / 2);
    bow.position.x = 22;
    mk('crossbow', [bar(26, 2.4, wood, 8), bow], [bar(28, 0.8, gold, 20), tip(36, 0, 0, steel, 2)]);
    const bub = new THREE.Mesh(new THREE.SphereGeometry(6, 10, 8), cyan);
    bub.position.set(3, 5, 0);
    mk('bubble', [bar(22, 3, toon(0x3ab0d0), 10), bub]);
    mk('ice', [bar(28, 4.2, ice, 11), tip(27, 0, 0, cyan, 3.6)]);
    const prongs = [-6, 0, 6].map((z) => bar(11, 1.1, gold, 32, 0, z));
    mk('trident', [bar(40, 1.6, wood, 10), bar(13, 1.2, gold, 26.5, 0, 0), ...prongs, ...[-6, 0, 6].map((z) => tip(39, 0, z, cyan, 1.6))]);
    const torp = new THREE.Mesh(new THREE.SphereGeometry(4.6, 10, 8), red);
    torp.position.x = 28;
    mk('torpedo', [bar(28, 5.5, olive, 11)], [torp]);
  }

  setSuit(c: number): void {
    this.suitMat.color.set(c);
  }

  /**
   * Postura: ángulo 2D del cuerpo, pataleo, arma y apuntado (ángulo 2D absoluto).
   * La orientación se suaviza para que los giros sean fluidos.
   */
  update(p: { x: number; y: number; angle: number; kick: number; kickAmp: number; weapon: WeaponKind; ammo: number; aim: number; slash: number; flash: number; boost: number; dt: number; upright?: boolean }): void {
    this.root.position.set(p.x, -p.y, 0);
    if (p.upright) this.root.rotation.set(0, 0, Math.PI / 2);
    else orient(this.root, p.angle, p.dt, { tiltBack: 0.85, rate: 6 });
    // Brillos y propulsores del equipo
    this.tAnim += p.dt;
    for (const g of this.glowMats) g.emissiveIntensity = 0.7 + 0.3 * Math.sin(this.tAnim * 4);
    for (const f of this.thrusters) f.emissiveIntensity = 0.6 + Math.random() * 0.4 + p.kickAmp * 0.6 + p.boost;
    this.domeBubbles.forEach((b, i) => {
      b.position.y = 2 + ((this.tAnim * 4 + i * 2.3) % 10);
    });
    const amp = p.kickAmp * (1 - p.boost * 0.8);
    this.legs.forEach((lg, i) => {
      const ph = i === 0 ? 0 : Math.PI;
      lg.root.rotation.z = 0.1 + Math.sin(p.kick + ph) * 0.42 * amp;
      lg.mid.rotation.z = -0.12 + Math.sin(p.kick + ph - 1.1) * 0.5 * amp;
      lg.end.rotation.z = Math.sin(p.kick + ph - 1.9) * 0.55 * amp;
    });
    // Brazos apuntando: dirección del arma en el espacio local del buceador
    const aimV = new THREE.Vector3(Math.cos(-p.aim), Math.sin(-p.aim), 0).applyQuaternion(this.root.quaternion.clone().invert());
    let yaw = Math.atan2(aimV.y, aimV.x);
    yaw = THREE.MathUtils.clamp(yaw, -1.2, 1.2);
    if (p.boost > 0.3) yaw = 0;
    const slash = p.slash > 0 ? Math.sin(p.slash * Math.PI) * 1.3 : 0;
    this.arms.forEach((a, i) => {
      a.root.rotation.set(0, i === 0 ? 0 : 0.15, yaw + (i === 0 ? slash : -0.2));
      a.mid.rotation.z = i === 0 ? -0.15 : 0.4;
    });
    for (const [k, g] of this.weapons) g.visible = k === p.weapon;
    this.current = p.weapon;
    // Retroceso: el arma da un golpe hacia atrás y el brazo sube un poco
    this.recoil = Math.max(0, this.recoil - p.dt * 7);
    this.reload = Math.max(0, this.reload - p.dt * 2.6);
    const g = this.weapons.get(p.weapon)!;
    const kick = Math.sin(Math.min(1, this.recoil) * Math.PI * 0.5);
    g.position.x = -kick * 6;
    this.arms[0].root.rotation.z += kick * 0.35;
    this.arms[0].mid.rotation.z -= kick * 0.25;
    // El proyectil desaparece del arma y vuelve a cargarse deslizándose
    const parts = this.ammoParts.get(p.weapon) ?? [];
    const loaded = p.ammo > 0 && this.reload < 0.55;
    const slide = this.reload > 0 ? Math.max(0, (0.55 - this.reload) / 0.55) : 1;
    for (const m of parts) {
      m.visible = loaded;
      m.scale.x = loaded ? 0.4 + slide * 0.6 : 1;
    }
    this.mats.forEach((m, i) => {
      const b = this.baseEmissive[i];
      m.emissive.setRGB(b.r + p.flash * 0.8, b.g + p.flash * 0.1, b.b + p.flash * 0.1);
    });
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    });
    this.mats.forEach((m) => m.dispose());
  }
}

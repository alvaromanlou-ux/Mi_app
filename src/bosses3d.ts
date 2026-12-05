// Modelos propios de los jefes del Mar de Cristal: camarón moteado, pez roca y cangrejo de caja.
import * as THREE from 'three';
import type { EnemyDef } from './config';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Model3D, Pose3D, Tubes, disposeObj, paint, setFx, vcMat } from './creatures3d';

const col = (c: number) => new THREE.Color(c);
const rnd = (seed: number) => {
  let s = seed * 9301 + 49297;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
};

/** Malla con colores por vértice y sombreado de dibujo animado. */
function vmesh(g: THREE.BufferGeometry, mats: THREE.MeshToonMaterial[], fn: (x: number, y: number, z: number) => THREE.Color, flat = false): THREE.Mesh {
  g.deleteAttribute('uv');
  let geo = g;
  if (flat) {
    geo = g.index ? g.toNonIndexed() : g;
    geo.computeVertexNormals();
  }
  paint(geo, fn);
  const m = vcMat();
  mats.push(m);
  const mesh = new THREE.Mesh(geo, m);
  mesh.frustumCulled = false;
  return mesh;
}
const solid = (c: number) => () => col(c);

/** Malla que conserva los colores por vértice que ya trae la geometría. */
function vkeep(g: THREE.BufferGeometry, mats: THREE.MeshToonMaterial[]): THREE.Mesh {
  const m = vcMat();
  mats.push(m);
  const mesh = new THREE.Mesh(g, m);
  mesh.frustumCulled = false;
  return mesh;
}

// ============================================================ camarón moteado

/**
 * Camarón moteado (Pandalus platyceros): cuerpo curvado con el abdomen arqueado, rostro largo y dentado,
 * antenas larguísimas hacia atrás, patas finas con bandas blancas y las motas blancas del 1.er y 5.º segmento.
 * mouth: se estira antes del chorro. extend: coletazo (el abdomen se cierra en C, como al huir).
 */
export class SpotPrawnModel implements Model3D {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private segs: THREE.Group[] = [];
  private pleo: THREE.Mesh[] = [];
  private legs: THREE.Group[] = [];
  private ant: Tubes;
  private mats: THREE.MeshToonMaterial[] = [];
  private face = 0;
  private tilt = 0;
  private L: number;
  private H: number;
  private static BEND = [-0.12, 0.04, 0.22, 0.34, 0.36, 0.3];

  constructor(def: EnemyDef) {
    const L = (this.L = def.len * 1.25);
    const H = (this.H = def.h * 1.25);
    const RED = col(0xb8442e);
    const PINK = col(0xee8a6c);
    const PALE = col(0xf6d6c4);
    const shell = (top: THREE.Color, side: THREE.Color, belly: THREE.Color, r: number) => (_x: number, y: number) =>
      y > r * 0.35 ? top.clone() : y > -r * 0.3 ? side.clone().lerp(top, (y + r * 0.3) / (r * 0.65) * 0.6) : belly.clone();
    this.obj.add(this.body);

    // Caparazón: alargado, un poco más alto por detrás, con bandas blancas oblicuas
    const cg = new THREE.SphereGeometry(1, 18, 12);
    cg.scale(L * 0.21, H * 0.5, H * 0.46);
    const car = vmesh(cg, this.mats, (x, y) => {
      const base = shell(RED, PINK, PALE, H * 0.5)(x, y);
      const band = Math.sin((x + y * 0.8) / (L * 0.035));
      return band > 0.86 && y > -H * 0.2 ? col(0xfff4ea) : base;
    });
    car.position.set(L * 0.17, H * 0.04, 0);
    this.body.add(car);
    // Rostro largo, curvado hacia arriba, con dientes
    const rost = new THREE.Group();
    rost.position.set(L * 0.36, H * 0.24, 0);
    rost.rotation.z = 0.28;
    const rg = new THREE.ConeGeometry(H * 0.09, L * 0.34, 5);
    rg.rotateZ(-Math.PI / 2);
    rg.translate(L * 0.17, 0, 0);
    rost.add(vmesh(rg, this.mats, solid(0xa83a28)));
    for (let k = 0; k < 6; k++) {
      const tg = new THREE.ConeGeometry(H * 0.035, H * 0.12, 4);
      tg.rotateZ(-0.5);
      tg.translate(L * (0.03 + k * 0.045), H * 0.06, 0);
      rost.add(vmesh(tg, this.mats, solid(0xfff0e0)));
    }
    this.body.add(rost);
    // Ojos negros con pedúnculo corto
    for (const s of [1, -1]) {
      const st = vmesh(new THREE.CylinderGeometry(H * 0.06, H * 0.08, H * 0.22, 6), this.mats, solid(0xd06a50));
      st.rotation.z = -1.0;
      st.position.set(L * 0.36, H * 0.18, s * H * 0.24);
      this.body.add(st);
      const ey = vmesh(new THREE.SphereGeometry(H * 0.15, 10, 8), this.mats, solid(0x141016));
      ey.position.set(L * 0.42, H * 0.24, s * H * 0.3);
      this.body.add(ey);
    }
    // Escamas antenales y maxilípedos
    for (const s of [1, -1]) {
      const sc = vmesh(new THREE.SphereGeometry(1, 8, 6), this.mats, solid(0xf2a080));
      sc.scale.set(L * 0.09, H * 0.05, H * 0.12);
      sc.position.set(L * 0.44, H * 0.02, s * H * 0.2);
      sc.rotation.z = 0.15;
      this.body.add(sc);
      const mx = vmesh(new THREE.CylinderGeometry(H * 0.025, H * 0.035, L * 0.24, 4), this.mats, (_x, y) => (Math.sin(y * 0.5) > 0.6 ? col(0xffffff) : col(0xd0563c)));
      mx.rotation.z = -1.2;
      mx.position.set(L * 0.42, -H * 0.2, s * H * 0.14);
      this.body.add(mx);
    }
    // Antenas: dos látigos larguísimos que se curvan hacia atrás por encima del cuerpo
    const antMat = vcMat();
    this.mats.push(antMat);
    this.ant = new Tubes(2, 18, 4, (t) => Math.max(0.35, 1.3 * (1 - t)), (t) => (Math.floor(t * 18) % 3 === 0 ? col(0xffe8dc) : col(0xc8503a)), antMat);
    this.body.add(this.ant.mesh);
    // Patas marchadoras: cinco pares finos con bandas blancas
    for (let k = 0; k < 5; k++) {
      for (const s of [1, -1]) {
        const lg = new THREE.Group();
        lg.position.set(L * (0.3 - k * 0.06), -H * 0.32, s * H * 0.2);
        const up = vmesh(new THREE.CylinderGeometry(H * 0.03, H * 0.04, H * 0.62, 4), this.mats, (_x, y) => (Math.abs(y) < H * 0.06 ? col(0xffffff) : col(0xcc4c36)));
        up.position.set(H * 0.1, -H * 0.28, 0);
        up.rotation.z = 0.35;
        lg.add(up);
        const lo = vmesh(new THREE.CylinderGeometry(H * 0.02, H * 0.03, H * 0.6, 4), this.mats, (_x, y) => (Math.abs(y + H * 0.1) < H * 0.05 ? col(0xffffff) : col(0xd85a40)));
        lo.position.set(H * 0.05, -H * 0.82, 0);
        lo.rotation.z = -0.35;
        lg.add(lo);
        this.body.add(lg);
        this.legs.push(lg);
      }
    }
    // Abdomen: seis segmentos encadenados que se arquean (el lomo curvo típico de un camarón)
    const segL = [0.12, 0.11, 0.105, 0.1, 0.09, 0.11];
    const segR = [0.47, 0.45, 0.42, 0.37, 0.31, 0.24];
    let parent: THREE.Object3D = this.body;
    let px = -L * 0.02;
    segL.forEach((sl, k) => {
      const piv = new THREE.Group();
      piv.position.set(px, k === 0 ? H * 0.05 : 0, 0);
      parent.add(piv);
      const l = L * sl;
      const r = H * segR[k];
      const g = new THREE.SphereGeometry(1, 14, 10);
      g.scale(l * 0.68, r, r * 0.92);
      const m = vmesh(g, this.mats, shell(RED, PINK, PALE, r));
      m.position.x = -l * 0.5;
      piv.add(m);
      // Motas blancas del primer y quinto segmento, la seña del camarón moteado
      if (k === 0 || k === 4) {
        for (const s of [1, -1]) {
          const sp = vmesh(new THREE.SphereGeometry(r * 0.24, 8, 6), this.mats, solid(0xffffff));
          sp.scale.set(1, 1, 0.5);
          sp.position.set(-l * 0.5, r * 0.15, s * r * 0.86);
          piv.add(sp);
        }
      }
      // Pleópodos (patas nadadoras) bajo el abdomen
      if (k < 5) {
        const pg = new THREE.SphereGeometry(1, 6, 4);
        pg.scale(l * 0.18, H * 0.18, H * 0.05);
        pg.translate(0, -H * 0.16, 0);
        const p = vmesh(pg, this.mats, solid(0xf0a084));
        p.position.set(-l * 0.5, -r * 0.82, 0);
        piv.add(p);
        this.pleo.push(p);
      }
      this.segs.push(piv);
      parent = piv;
      px = -l;
    });
    // Abanico de la cola: telson y urópodos
    const tail = new THREE.Group();
    tail.position.x = px;
    parent.add(tail);
    const tg = new THREE.ConeGeometry(H * 0.1, L * 0.16, 4);
    tg.rotateZ(Math.PI / 2);
    tg.translate(-L * 0.08, 0, 0);
    tg.scale(1, 1, 0.5);
    tail.add(vmesh(tg, this.mats, solid(0xc0462e)));
    for (const [ay, az] of [[0.35, 0.5], [0.2, -0.5], [-0.2, 0.55], [-0.35, -0.55]] as [number, number][]) {
      const ug = new THREE.SphereGeometry(1, 10, 6);
      ug.scale(L * 0.085, H * 0.06, H * 0.2);
      ug.translate(-L * 0.08, 0, 0);
      const u = vmesh(ug, this.mats, (x) => (x < -L * 0.13 ? col(0x8a2a1c) : col(0xe8805c)));
      u.rotation.set(az, 0, ay);
      tail.add(u);
    }
    this.obj.traverse((o) => (o.frustumCulled = false));
  }

  update(p: Pose3D, dt: number): void {
    const L = this.L;
    const H = this.H;
    this.obj.position.set(p.x, -p.y, 0);
    const right = Math.cos(p.angle) >= 0;
    this.face += ((right ? 0 : Math.PI) - this.face) * Math.min(1, dt * 7);
    const vy = Math.sin(p.angle);
    this.tilt += (THREE.MathUtils.clamp(-vy, -0.5, 0.5) - this.tilt) * Math.min(1, dt * 5);
    this.obj.rotation.set(p.dead ? Math.PI : 0, -this.face + 0.32 * Math.cos(this.face), this.tilt);
    // Abdomen: arqueado; se estira antes del chorro y se cierra en C con el coletazo
    const curl = p.extend;
    const stretch = p.mouth;
    this.segs.forEach((s, k) => {
      const wob = Math.sin(p.phase * 1.6 - k * 0.6) * 0.04;
      s.rotation.z = SpotPrawnModel.BEND[k] * (1 - stretch * 0.6) + curl * (k === 0 ? 0.2 : 0.42) + wob;
    });
    this.pleo.forEach((q, i) => (q.rotation.z = Math.sin(p.phase * 7 - i * 0.9) * 0.6));
    this.legs.forEach((g, i) => (g.rotation.z = Math.sin(p.phase * 3 + i * 0.8) * 0.12 - curl * 0.3));
    // Antenas que ondulan hacia atrás
    const spines: THREE.Vector3[][] = [];
    for (const s of [1, -1]) {
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 18; k++) {
        const t = k / 18;
        const sway = Math.sin(p.phase * 1.2 - t * 3 + (s > 0 ? 0 : 1.3)) * H * 0.5 * t;
        pts.push(new THREE.Vector3(
          L * 0.42 + L * 0.28 * t - L * 1.85 * t * t,
          H * 0.12 + L * 0.42 * t - L * 0.18 * t * t + sway,
          s * (H * 0.16 + L * 0.2 * t),
        ));
      }
      spines.push(pts);
    }
    this.ant.set(spines);
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ================================================================== pez roca

export interface RockPalette {
  rock: number;
  rockLight: number;
  rockDark: number;
}

/** Montículo de roca hecho de bloques facetados: lo mismo sirve de roca señuelo que de lomo del pez roca. */
export function rockMound(len: number, h: number, pal: RockPalette, seed: number, mats: THREE.MeshToonMaterial[]): THREE.Group {
  const g = new THREE.Group();
  const r = rnd(seed);
  const rock = col(pal.rock);
  const light = col(pal.rockLight);
  const dark = col(pal.rockDark);
  // Bloques redondeados, medio enterrados, del mismo gris que la roca de la cueva
  const chunks = 5;
  for (let k = 0; k < chunks; k++) {
    const t = k / (chunks - 1);
    const rad = h * (0.42 + Math.sin(t * Math.PI) * 0.3) * (0.9 + r() * 0.2);
    let geo: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 2);
    geo.deleteAttribute('uv');
    geo.deleteAttribute('normal');
    geo = mergeVertices(geo);
    const p = geo.attributes.position;
    const ph = seed * 1.7 + k * 2.3;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const n = 0.86 + 0.12 * Math.sin(x * 2.6 + ph) * Math.sin(y * 2.2 + ph * 0.7) + 0.08 * Math.sin(z * 3.1 + x * 1.3 + ph);
      const flat = y < -0.35 ? 0.6 + (y + 1) * 0.6 : 1; // base aplastada contra el suelo
      p.setXYZ(i, x * n, y * n * flat, z * n);
    }
    geo.scale(rad * (1.15 + r() * 0.25), rad * (0.72 + r() * 0.15), rad * 0.95);
    geo.computeVertexNormals();
    const m = vmesh(geo, mats, (x, y, z) => {
      const n = Math.sin(x * 0.12 + z * 0.09 + seed) * Math.sin(y * 0.15 + k);
      const c = rock.clone().lerp(light, THREE.MathUtils.clamp(0.65 + (y / rad) * 0.5, 0, 1)).lerp(col(0xffffff), y > 0 ? 0.18 : 0.05);
      return n > 0.6 ? c.lerp(dark, 0.25) : n < -0.75 ? c.lerp(col(0xffffff), 0.15) : c;
    });
    m.position.set(len * (-0.4 + t * 0.8) + (r() - 0.5) * h * 0.1, -h * 0.5 + rad * 0.45, (r() - 0.5) * h * 0.2);
    m.rotation.y = r() * 3;
    g.add(m);
  }
  // Una esponja de cristal que ha crecido encima: parte del camuflaje
  const pts: THREE.Vector2[] = [];
  for (let k = 0; k <= 8; k++) {
    const t = k / 8;
    pts.push(new THREE.Vector2(h * (0.08 + 0.1 * Math.sin(t * 2.6)), t * h * 0.55));
  }
  const sp = vmesh(new THREE.LatheGeometry(pts, 10), mats, (_x, y) => (Math.sin(y * 0.6) > 0.7 ? col(0xffffff) : col(0xcfe2ee)));
  sp.position.set(len * (r() - 0.5) * 0.4, h * 0.05, 0);
  sp.rotation.z = (r() - 0.5) * 0.4;
  g.add(sp);
  return g;
}

/**
 * Pez roca: mientras duerme es un montículo de roca idéntico a los de alrededor.
 * extend = despertar (0 roca, 1 pez): se levanta, abre unos ojos amarillos, la boca y las aletas.
 */
export class RockfishModel implements Model3D {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private jaw = new THREE.Group();
  private eyes: THREE.Mesh[] = [];
  private fins: THREE.Object3D[] = [];
  private spines: THREE.Mesh[] = [];
  private tail = new THREE.Group();
  private mats: THREE.MeshToonMaterial[] = [];
  private face = Math.PI;
  private H: number;
  constructor(def: EnemyDef, pal: RockPalette) {
    const L = def.len;
    const H = (this.H = def.h);
    this.obj.add(this.body);
    this.body.add(rockMound(L, H, pal, 7, this.mats));
    // Mandíbula: un bloque más que se separa al abrir la boca
    const jg = new THREE.IcosahedronGeometry(1, 1);
    jg.scale(H * 0.42, H * 0.2, H * 0.36);
    const jm = vmesh(jg, this.mats, () => col(pal.rock).lerp(col(pal.rockLight), 0.4), true);
    jm.position.set(H * 0.3, 0, 0);
    this.jaw.add(jm);
    this.jaw.position.set(L * 0.34, -H * 0.3, 0);
    this.body.add(this.jaw);
    const throat = vmesh(new THREE.SphereGeometry(H * 0.28, 10, 8), this.mats, solid(0x6a1a22));
    throat.position.set(L * 0.47, -H * 0.22, 0);
    this.body.add(throat);
    // Ojos amarillos (cerrados mientras es una roca)
    for (const s of [1, -1]) {
      const e = vmesh(new THREE.SphereGeometry(H * 0.13, 10, 8), this.mats, solid(0xffd23f));
      e.position.set(L * 0.38, H * 0.02, s * H * 0.52);
      this.body.add(e);
      this.eyes.push(e);
      const pu = vmesh(new THREE.SphereGeometry(H * 0.06, 8, 6), this.mats, solid(0x111111));
      pu.scale.set(0.5, 1.4, 1);
      pu.position.set(H * 0.04, 0, s * H * 0.1);
      e.add(pu);
    }
    // Aletas pectorales en abanico con radios de roca
    for (const s of [1, -1]) {
      const fin = new THREE.Group();
      fin.position.set(L * 0.1, -H * 0.12, s * H * 0.55);
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      for (let k = 0; k <= 6; k++) {
        const a = -0.6 - (k / 6) * 1.9;
        const rr = H * (0.75 + (k % 2) * 0.12);
        shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      shape.lineTo(0, 0);
      const fg = new THREE.ExtrudeGeometry(shape, { depth: 3, bevelEnabled: false });
      const fm = vmesh(fg, this.mats, (x, y) => (Math.hypot(x, y) > H * 0.6 ? col(pal.rockDark) : col(0x9a5a3a)));
      fm.rotation.x = s * 0.5;
      fin.add(fm);
      this.body.add(fin);
      this.fins.push(fin);
    }
    // Espinas dorsales que salen de entre las rocas
    for (let k = 0; k < 6; k++) {
      const sg = new THREE.ConeGeometry(H * 0.05, H * 0.5, 4);
      sg.translate(0, H * 0.25, 0);
      const sm = vmesh(sg, this.mats, (_x, y) => (y > H * 0.35 ? col(0xe8d0a0) : col(pal.rockDark)));
      sm.position.set(L * (0.22 - k * 0.11), H * 0.32, 0);
      sm.rotation.z = 0.35;
      this.body.add(sm);
      this.spines.push(sm);
    }
    // Cola de losa
    const tsh = new THREE.Shape();
    tsh.moveTo(0, 0);
    tsh.lineTo(-H * 0.7, H * 0.55);
    tsh.lineTo(-H * 0.55, 0);
    tsh.lineTo(-H * 0.7, -H * 0.55);
    tsh.lineTo(0, 0);
    const tgeo = new THREE.ExtrudeGeometry(tsh, { depth: 6, bevelEnabled: false });
    tgeo.translate(0, 0, -3);
    this.tail.add(vmesh(tgeo, this.mats, () => col(pal.rock).lerp(col(pal.rockDark), 0.3), true));
    this.tail.position.set(-L * 0.46, 0, 0);
    this.body.add(this.tail);
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    const a = THREE.MathUtils.clamp(p.extend, 0, 1);
    const H = this.H;
    // Al despertar tiembla, se levanta del suelo y se gira hacia ti
    const wake = a > 0 && a < 1 ? Math.sin(p.phase * 40) * (1 - a) * 0.06 : 0;
    const swim = a >= 1 ? Math.sin(p.phase * 2) * H * 0.04 : 0;
    this.obj.position.set(p.x, -p.y + a * H * 0.18 + swim, 0);
    if (a > 0.6) this.face += ((Math.cos(p.angle) >= 0 ? 0 : Math.PI) - this.face) * Math.min(1, dt * 3);
    this.obj.rotation.set(p.dead ? Math.PI : 0, -this.face + 0.25 * Math.cos(this.face) * a, wake + (a >= 1 ? Math.sin(p.phase) * 0.04 : 0));
    const grow = (x: number) => THREE.MathUtils.smoothstep(a, x, x + 0.35);
    this.eyes.forEach((e) => e.scale.set(1, Math.max(0.001, grow(0.15)), 1));
    this.fins.forEach((f, i) => {
      const g = Math.max(0.001, grow(0.35));
      f.scale.setScalar(g);
      f.rotation.z = Math.sin(p.phase * 3 + i) * 0.25 * a;
    });
    this.spines.forEach((s, i) => s.scale.set(1, Math.max(0.001, grow(0.45 + i * 0.03)), 1));
    this.tail.scale.setScalar(Math.max(0.001, grow(0.5)));
    this.tail.rotation.y = Math.sin(p.phase * 2.5) * 0.3 * a;
    this.jaw.rotation.z = -(0.08 + p.mouth * 0.55) * grow(0.3);
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

/** Roca señuelo, igual que el pez roca dormido. */
export function makeRockDecoy(len: number, h: number, pal: RockPalette, seed: number): THREE.Group {
  const mats: THREE.MeshToonMaterial[] = [];
  const g = rockMound(len, h, pal, seed, mats);
  g.traverse((o) => (o.frustumCulled = false));
  return g;
}

// =========================================================== cangrejo de caja

/** Brazo del cangrejo en coordenadas de mundo (y hacia abajo): hombro, codo, muñeca y eje de la palma. */
export interface CrabArm {
  sx: number;
  sy: number;
  ex: number;
  ey: number;
  wx: number;
  wy: number;
  ang: number; // ángulo del eje de la palma en pantalla
  z: number; // cuánto sobresale hacia la cámara (plegada delante de la cara)
  open: number; // dedo móvil abierto (0–1)
}

export interface CrabRig {
  x: number;
  base: number; // y de la arena bajo el cangrejo
  walk: number;
  arms: [CrabArm, CrabArm]; // [derecha, izquierda]
  flash: number;
  eyes: number; // 0 escondidos, 1 asomando
  dead: number; // 0–1
}

export const BOXCRAB = {
  shoulderX: 104,
  shoulderY: 64,
  palmLen: 124,
  faceY: 92,
};

/**
 * Cangrejo de caja gigante visto de frente: caparazón abombado con tubérculos y dos pinzas planas con cresta
 * que, plegadas, le tapan la cara como un escudo. Las patas asoman a los lados.
 */
export class BoxCrabFrontModel {
  readonly obj = new THREE.Group();
  private mats: THREE.MeshToonMaterial[] = [];
  private legs: { g: THREE.Group; lo: THREE.Group; s: number; k: number }[] = [];
  private armSeg: [THREE.Mesh, THREE.Mesh][] = [];
  private palms: THREE.Group[] = [];
  private fingers: THREE.Group[] = [];
  private eyeG: THREE.Group[] = [];
  private up = new THREE.Vector3(0, 1, 0);
  constructor() {
    const SHELL = col(0xd8874c);
    const LIGHT = col(0xf2b67e);
    const DARK = col(0x8c472a);
    const BUMP = col(0xf7d6a6);
    const PURP = col(0x8a4c74);
    // Caparazón: cúpula ancha y alta, más clara arriba, con manchas
    const dg = new THREE.SphereGeometry(1, 36, 18, 0, Math.PI * 2, 0, Math.PI * 0.6);
    dg.scale(160, 128, 118);
    const dome = vmesh(dg, this.mats, (x, y, z) => {
      const n = Math.sin(x * 0.07 + z * 0.05) * Math.sin(y * 0.09 + x * 0.02);
      let c = SHELL.clone().lerp(y > 60 ? LIGHT : DARK, Math.min(1, Math.abs(y - 60) / 80) * 0.6);
      if (n > 0.6) c = c.lerp(PURP, 0.3);
      return c;
    });
    dome.position.y = 40;
    this.obj.add(dome);
    // Faldón del caparazón: tapa las patas por detrás, como en los cangrejos de caja
    const sg = new THREE.CylinderGeometry(168, 172, 26, 36, 1, true);
    const skirt = vmesh(sg, this.mats, solid(0x9a5230));
    skirt.position.y = 42;
    this.obj.add(skirt);
    // Tubérculos repartidos por la cúpula
    const r = rnd(3);
    for (let k = 0; k < 70; k++) {
      const th = r() * Math.PI * 2;
      const ph = 0.15 + r() * Math.PI * 0.42;
      const x = Math.sin(ph) * Math.cos(th) * 160;
      const z = Math.sin(ph) * Math.sin(th) * 118;
      const y = Math.cos(ph) * 128 + 40;
      if (z < -20) continue;
      const b = vmesh(new THREE.SphereGeometry(4 + r() * 6, 7, 5), this.mats, () => BUMP.clone().lerp(SHELL, r() * 0.3));
      b.position.set(x, y, z);
      this.obj.add(b);
    }
    // Dientes del borde frontal
    for (let k = -6; k <= 6; k++) {
      const a = (k / 6) * 1.1;
      const tg = new THREE.ConeGeometry(6, 18, 4);
      tg.rotateX(Math.PI / 2);
      const t = vmesh(tg, this.mats, solid(0xe8a46a));
      t.position.set(Math.sin(a) * 158, 56 + Math.cos(a) * 6, Math.cos(a) * 116);
      t.lookAt(Math.sin(a) * 400, 40, Math.cos(a) * 400);
      this.obj.add(t);
    }
    // Cara: piezas bucales (el punto débil) y ojos pequeños en sus órbitas
    const face = vmesh(new THREE.SphereGeometry(1, 16, 10), this.mats, (_x, y) => (Math.sin(y * 0.6) > 0.5 ? col(0x5a1a2a) : col(0x8e2f42)));
    face.scale.set(46, 36, 16);
    face.position.set(0, BOXCRAB.faceY, 112);
    this.obj.add(face);
    for (const s of [1, -1]) {
      const eg = new THREE.Group();
      eg.position.set(s * 26, 130, 104);
      const st = vmesh(new THREE.CylinderGeometry(4, 5, 22, 6), this.mats, solid(0xb06a3e));
      st.position.y = 8;
      eg.add(st);
      const e = vmesh(new THREE.SphereGeometry(8, 10, 8), this.mats, solid(0x161214));
      e.position.y = 20;
      eg.add(e);
      const hl = vmesh(new THREE.SphereGeometry(2.5, 6, 4), this.mats, solid(0xffffff));
      hl.position.set(-2, 23, 7);
      eg.add(hl);
      this.obj.add(eg);
      this.eyeG.push(eg);
    }
    // Patas: cuatro por lado, saliendo bajo el faldón
    for (const s of [1, -1]) {
      for (let k = 0; k < 4; k++) {
        const g = new THREE.Group();
        g.position.set(s * (70 + k * 26), 48, 40 - k * 26);
        const ug = new THREE.CylinderGeometry(9, 12, 80, 6);
        ug.translate(0, 40, 0);
        const u = vmesh(ug, this.mats, (_x, y) => (y > 70 ? DARK.clone() : SHELL.clone()));
        u.rotation.z = -s * 1.15;
        g.add(u);
        const lo = new THREE.Group();
        lo.position.set(s * Math.sin(1.15) * 80, Math.cos(1.15) * 80, 0);
        const lg = new THREE.ConeGeometry(9, 86, 6);
        lg.translate(0, -43, 0);
        const l = vmesh(lg, this.mats, (_x, y) => (y < -70 ? col(0x3a1a10) : SHELL.clone().lerp(LIGHT, 0.2)));
        lo.add(l);
        lo.rotation.z = s * 0.35;
        g.add(lo);
        this.obj.add(g);
        this.legs.push({ g, lo, s, k });
      }
    }
    // Brazos (dos segmentos) y palmas aplastadas con cresta dentada
    for (let i = 0; i < 2; i++) {
      const cg = new THREE.CylinderGeometry(1, 1, 1, 8);
      const a = vmesh(cg.clone(), this.mats, solid(0xc4733e));
      const b = vmesh(cg.clone(), this.mats, solid(0xd8874c));
      this.obj.add(a, b);
      this.armSeg.push([a, b]);
      const palm = new THREE.Group();
      const P = BOXCRAB.palmLen;
      const sh = new THREE.Shape();
      sh.moveTo(0, -10);
      sh.lineTo(P * 0.78, -12);
      sh.lineTo(P, -4); // dedo fijo
      sh.lineTo(P * 0.86, 6);
      // borde exterior con la cresta
      const n = 9;
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const x = P * (0.84 - t * 0.84);
        const y = 6 + Math.sin(t * Math.PI) * 44 + (t > 0.85 ? -(t - 0.85) * 120 : 0);
        sh.lineTo(x, y);
        if (k < n) sh.lineTo(x - P * 0.045, y + 9);
      }
      sh.lineTo(0, 18);
      sh.lineTo(0, -10);
      const pg = new THREE.ExtrudeGeometry(sh, { depth: 22, bevelEnabled: true, bevelThickness: 6, bevelSize: 5, bevelSegments: 2 });
      pg.translate(0, 0, -11);
      const pm = vmesh(pg, this.mats, (x, y) => {
        if (y > 40) return col(0xf0c08c).lerp(PURP, 0.25);
        const nn = Math.sin(x * 0.2) * Math.sin(y * 0.25);
        return (nn > 0.5 ? BUMP.clone() : SHELL.clone().lerp(LIGHT, 0.25 + y / 120));
      });
      palm.add(pm);
      // Tubérculos de la palma
      for (let k = 0; k < 9; k++) {
        const bb = vmesh(new THREE.SphereGeometry(4 + (k % 3) * 1.5, 6, 4), this.mats, () => BUMP.clone());
        bb.position.set(P * (0.12 + (k % 5) * 0.14), 4 + Math.floor(k / 5) * 18 + (k % 2) * 5, 14);
        palm.add(bb);
      }
      // Dedo móvil
      const fg = new THREE.Group();
      fg.position.set(P * 0.78, -12, 0);
      const dg2 = new THREE.ConeGeometry(8, 40, 5);
      dg2.rotateZ(-Math.PI / 2);
      dg2.translate(20, -4, 0);
      fg.add(vmesh(dg2, this.mats, (x) => (x > 28 ? col(0x2e140c) : col(0xc06a3a))));
      palm.add(fg);
      this.fingers.push(fg);
      this.obj.add(palm);
      this.palms.push(palm);
    }
    this.obj.traverse((o) => (o.frustumCulled = false));
  }

  private seg(m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3, r: number): void {
    const d = new THREE.Vector3().subVectors(b, a);
    const len = Math.max(1, d.length());
    m.position.copy(a).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(this.up, d.normalize());
    m.scale.set(r, len, r);
  }

  update(rig: CrabRig, t: number): void {
    const o = this.obj;
    const sink = rig.dead * 40;
    o.position.set(rig.x, -rig.base - sink, -160);
    o.rotation.x = -rig.dead * 0.35;
    const L = (wx: number, wy: number, z: number) => new THREE.Vector3(wx - rig.x, rig.base - wy, z);
    rig.arms.forEach((a, i) => {
      const s = i === 0 ? 1 : -1;
      const S = L(a.sx, a.sy, 60);
      const E = L(a.ex, a.ey, 60 + (a.z - 60) * 0.6);
      const W = L(a.wx, a.wy, a.z);
      this.seg(this.armSeg[i][0], S, E, 16);
      this.seg(this.armSeg[i][1], E, W, 14);
      const p = this.palms[i];
      p.position.copy(W);
      p.rotation.set(0, 0, -a.ang);
      p.scale.set(1, -s, 1);
      this.fingers[i].rotation.z = -a.open * 0.9;
    });
    // Patas: paso lateral alterno
    for (const l of this.legs) {
      const ph = rig.walk * 2 + l.k * 1.4 + (l.s > 0 ? 0 : Math.PI);
      const lift = Math.max(0, Math.sin(ph));
      l.g.rotation.z = l.s * lift * 0.18;
      l.lo.rotation.z = l.s * (0.35 + lift * 0.25);
    }
    this.eyeG.forEach((e, i) => {
      e.scale.setScalar(0.6 + rig.eyes * 0.4);
      e.rotation.z = Math.sin(t * 1.3 + i * 2) * 0.12;
      e.position.y = 122 + rig.eyes * 12;
    });
    setFx(this.mats, rig.flash, 0);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ================================================================= oso polar

export interface BearPose {
  x: number;
  y: number;
  face: number; // 1 derecha, -1 izquierda
  tilt: number; // cabeceo (rad, + = morro hacia arriba)
  swim: number; // fase del braceo
  mouth: number; // 0–1
  swipe: number; // 0–1, zarpa delantera levantada y lanzada
  stand: number; // 0–1, de pie sobre el hielo
  eat: number; // 0–1, cabeza agachada comiendo
  flash: number;
  dead: number;
  walk?: number; // 0–1, andando sobre el hielo
}

/** Cuerpo de una pieza, de la grupa al hocico, a partir de perfiles (centro, alto y ancho a lo largo del eje). */
function loftBody(L: number, H: number, keys: [number, number, number, number][], color: (u: number, yn: number, zn: number) => THREE.Color, rings = 40, sides = 22): THREE.BufferGeometry {
  const at = (u: number) => {
    let i = 0;
    while (i < keys.length - 2 && keys[i + 1][0] < u) i++;
    const a = keys[i];
    const b = keys[i + 1];
    const t = THREE.MathUtils.clamp((u - a[0]) / (b[0] - a[0] || 1), 0, 1);
    const e = t * t * (3 - 2 * t);
    return [a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e, a[3] + (b[3] - a[3]) * e];
  };
  const pos: number[] = [];
  const colr: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r <= rings; r++) {
    const u = r / rings;
    const [cy, hh, hw] = at(u);
    const x = L * (u - 0.5);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      let yn = Math.sin(a);
      const zn = Math.cos(a);
      // Vientre algo más plano que el lomo
      if (yn < 0) yn *= 0.88;
      pos.push(x, H * (cy + yn * hh), H * zn * hw);
      const c = color(u, Math.sin(a), zn);
      colr.push(c.r, c.g, c.b);
    }
  }
  for (let r = 0; r < rings; r++) {
    for (let k = 0; k < sides; k++) {
      const a = r * sides + k;
      const b = r * sides + ((k + 1) % sides);
      const c = (r + 1) * sides + k;
      const d = (r + 1) * sides + ((k + 1) % sides);
      idx.push(a, c, b, b, c, d);
    }
  }
  // Tapas
  const t0 = pos.length / 3;
  const c0 = at(0);
  pos.push(-L * 0.5 - 1, H * c0[0], 0);
  const cc0 = color(0, 0, 0);
  colr.push(cc0.r, cc0.g, cc0.b);
  const t1 = pos.length / 3;
  const c1 = at(1);
  pos.push(L * 0.5 + 1, H * c1[0], 0);
  const cc1 = color(1, 0, 0);
  colr.push(cc1.r, cc1.g, cc1.b);
  for (let k = 0; k < sides; k++) {
    idx.push(t0, (k + 1) % sides, k);
    const base = rings * sides;
    idx.push(t1, base + k, base + ((k + 1) % sides));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Pata gruesa y cónica con una zarpa ancha (eje hacia abajo). */
function bearLeg(H: number, len: number, thick: number, front: boolean): THREE.BufferGeometry {
  const keys: [number, number, number, number][] = front
    ? [[0, 0, thick * 1.05, thick * 0.95], [0.35, 0, thick * 0.9, thick * 0.8], [0.75, 0.02, thick * 0.62, thick * 0.6], [0.9, 0.05, thick * 0.66, thick * 0.72], [1, 0.08, thick * 0.3, thick * 0.4]]
    : [[0, 0, thick * 1.35, thick * 1.1], [0.3, 0, thick * 1.15, thick], [0.65, -0.02, thick * 0.66, thick * 0.6], [0.9, 0.04, thick * 0.66, thick * 0.74], [1, 0.08, thick * 0.3, thick * 0.4]];
  const FUR = col(0xf3efe2);
  const SH = col(0xd6cdb4);
  const g = loftBody(len, H, keys, (u, yn) => FUR.clone().lerp(SH, THREE.MathUtils.clamp(u * 0.6 - yn * 0.2, 0, 0.7)), 14, 14);
  // El eje de la pata va hacia abajo: la "u" de 0 a 1 es de la cadera a la zarpa
  g.rotateZ(-Math.PI / 2);
  g.translate(0, -len / 2, 0);
  return g;
}

/** Oso polar: cuerpo alargado de una pieza (grupa ancha, joroba en los hombros, cuello largo, cabeza pequeña y hocico). */
export class PolarBearModel {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private jaw = new THREE.Group();
  private legs: { g: THREE.Group; front: boolean; side: number }[] = [];
  private mats: THREE.MeshToonMaterial[] = [];
  private faceA = 0;
  constructor(L = 220, H = 110) {
    const FUR = col(0xf6f3ea);
    const CREAM = col(0xe9e1c9);
    const SHADE = col(0xcfc4a6);
    const DARK = col(0x1b1b1d);
    this.obj.add(this.body);
    // u: 0 grupa → 1 punta del hocico; [u, centro, semialto, semiancho] en unidades de H
    const keys: [number, number, number, number][] = [
      [0, 0.08, 0.04, 0.04], [0.035, 0.08, 0.27, 0.27], [0.1, 0.05, 0.4, 0.38], [0.26, 0.02, 0.43, 0.41],
      [0.44, 0.07, 0.46, 0.4], [0.55, 0.08, 0.39, 0.33], [0.64, 0.1, 0.27, 0.24], [0.72, 0.1, 0.24, 0.22],
      [0.79, 0.09, 0.25, 0.23], [0.86, 0.06, 0.21, 0.2], [0.92, 0.02, 0.135, 0.13], [0.975, 0.0, 0.085, 0.085], [1, 0.0, 0.02, 0.02],
    ];
    const body = loftBody(L, H, keys, (u, yn, zn) => {
      const n = Math.sin(u * 61 + zn * 9) * Math.sin(yn * 13 + u * 23);
      let c = FUR.clone().lerp(CREAM, THREE.MathUtils.clamp(0.35 - yn * 0.55, 0, 1)).lerp(SHADE, THREE.MathUtils.clamp(-yn - 0.4, 0, 0.6));
      if (n > 0.55) c = c.lerp(SHADE, 0.18);
      if (u > 0.985) c = DARK.clone(); // nariz
      return c;
    });
    this.body.add(vkeep(body, this.mats));
    // Nariz, ojos y orejas
    const nose = vmesh(new THREE.SphereGeometry(1, 12, 8), this.mats, solid(0x141416));
    nose.scale.set(H * 0.05, H * 0.045, H * 0.065);
    nose.position.set(L * 0.5 - H * 0.02, H * 0.02, 0);
    this.body.add(nose);
    for (const s of [1, -1]) {
      const eye = vmesh(new THREE.SphereGeometry(H * 0.026, 8, 6), this.mats, solid(0x0e0e10));
      eye.position.set(L * 0.36, H * 0.17, s * H * 0.12);
      this.body.add(eye);
      const ear = vmesh(new THREE.SphereGeometry(1, 10, 8), this.mats, (_x, y) => (y < 0 ? col(0x6a6056) : col(0xece6d6)));
      ear.scale.set(H * 0.04, H * 0.055, H * 0.025);
      ear.position.set(L * 0.29, H * 0.31, s * H * 0.12);
      ear.rotation.y = s * 0.4;
      this.body.add(ear);
    }
    // Mandíbula inferior (se abre al morder)
    this.jaw.position.set(L * 0.385, -H * 0.03, 0);
    const jg = loftBody(H * 0.26, H, [[0, 0, 0.07, 0.1], [0.6, -0.01, 0.055, 0.08], [1, -0.02, 0.02, 0.03]], () => CREAM.clone(), 10, 10);
    jg.translate(H * 0.13, -H * 0.04, 0);
    const jaw = vmesh(jg, this.mats, () => CREAM.clone());
    this.jaw.add(jaw);
    const inner = vmesh(new THREE.SphereGeometry(1, 10, 6), this.mats, solid(0x5a1c24));
    inner.scale.set(H * 0.11, H * 0.025, H * 0.06);
    inner.position.set(H * 0.12, -H * 0.01, 0);
    this.jaw.add(inner);
    for (const s of [1, -1]) {
      const fang = vmesh(new THREE.ConeGeometry(H * 0.014, H * 0.05, 4), this.mats, solid(0xfdfdf5));
      fang.position.set(H * 0.21, H * 0.02, s * H * 0.035);
      this.jaw.add(fang);
    }
    this.body.add(this.jaw);
    // Patas
    const legLen = H * 0.62;
    for (const [x, front] of [[L * 0.06, true], [-L * 0.32, false]] as [number, boolean][]) {
      for (const s of [1, -1]) {
        const g = new THREE.Group();
        g.position.set(x, -H * 0.14, s * H * 0.24);
        g.add(vkeep(bearLeg(H, legLen, front ? 0.15 : 0.17, front), this.mats));
        // Garras negras
        for (let k = -2; k <= 2; k++) {
          const cg = new THREE.ConeGeometry(H * 0.012, H * 0.06, 4);
          cg.rotateZ(-Math.PI / 2 - 0.6);
          const claw = vmesh(cg, this.mats, solid(0x221e1a));
          claw.position.set(H * 0.07, -legLen - H * 0.02, k * H * 0.03);
          g.add(claw);
        }
        this.body.add(g);
        this.legs.push({ g, front, side: s });
      }
    }
    this.obj.traverse((o) => (o.frustumCulled = false));
  }

  update(p: BearPose, dt: number): void {
    this.obj.position.set(p.x, -p.y - p.dead * 20, 0);
    const target = p.face >= 0 ? 0 : Math.PI;
    this.faceA += (target - this.faceA) * Math.min(1, dt * 6);
    // Al comer agacha el morro; nadando, cabecea con el braceo
    const pitch = p.tilt - p.eat * 0.22 + Math.sin(p.swim * 2) * 0.03 * (1 - p.stand);
    this.obj.rotation.set(p.dead * Math.PI * 0.9, -this.faceA + 0.35 * Math.cos(this.faceA), pitch);
    for (const l of this.legs) {
      const ph = p.swim + (l.front ? 0 : Math.PI) + (l.side > 0 ? 0 : Math.PI * 0.5);
      // Nadando, las patas bracean como un perro; de pie, rectas
      const paddle = (Math.sin(ph) * 0.75 + (l.front ? -0.35 : 0.55)) * (1 - p.stand);
      // Andando: paso alterno de las cuatro patas
      const step = Math.sin(p.swim * 1.6 + (l.front ? 0 : Math.PI) + (l.side > 0 ? 0 : Math.PI)) * 0.45 * (p.walk ?? 0) * p.stand;
      let rot = paddle + step;
      if (l.front && l.side > 0) rot = rot * (1 - p.swipe) + p.swipe * (1.9 + Math.sin(p.swipe * Math.PI) * 0.5);
      l.g.rotation.z = rot;
    }
    this.jaw.rotation.z = -p.mouth * 0.55;
    setFx(this.mats, p.flash, 0);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

/** Zarpa de oso polar que baja por un agujero del hielo: antebrazo peludo, almohadilla negra y garras curvas. */
export class BearPawModel {
  readonly obj = new THREE.Group();
  private arm = new THREE.Group();
  private mats: THREE.MeshToonMaterial[] = [];
  constructor(len = 160, H = 110) {
    this.obj.add(this.arm);
    this.arm.add(vkeep(bearLeg(H, len, 0.28, true), this.mats));
    // Almohadilla bajo la zarpa
    const pad = vmesh(new THREE.SphereGeometry(1, 12, 8), this.mats, solid(0x2a2522));
    pad.scale.set(H * 0.07, H * 0.025, H * 0.09);
    pad.position.set(-H * 0.02, -len + H * 0.01, 0);
    this.arm.add(pad);
    // Garras largas, negras y curvadas hacia delante
    for (let k = -2; k <= 2; k++) {
      for (let j = 0; j < 2; j++) {
        const cg = new THREE.ConeGeometry(H * (0.03 - j * 0.012), H * (0.1 - j * 0.02), 5);
        cg.rotateZ(-Math.PI / 2 - 0.45 - j * 0.65);
        const claw = vmesh(cg, this.mats, solid(0x1a1714));
        claw.position.set(H * (0.13 + j * 0.07), -len - H * (0.0 + j * 0.05), k * H * 0.055);
        this.arm.add(claw);
      }
    }
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  /** x, y: hombro (encima del agujero); reach 0–1: cuánto ha bajado; sweep: ángulo del barrido; face: hacia dónde. */
  update(x: number, y: number, reach: number, sweep: number, face: number, flash: number): void {
    this.obj.position.set(x, -y, 30);
    this.obj.rotation.set(0, face >= 0 ? 0 : Math.PI, sweep);
    this.arm.scale.set(1, 0.35 + 0.65 * reach, 1);
    setFx(this.mats, flash, 0);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ======================================================= medusa melena de león

/**
 * Medusa melena de león (Cyanea capillata): campana enorme con ocho lóbulos, de granate en el centro a ámbar
 * en el borde; debajo, una cortina de brazos orales con volantes (la «melena») y ocho racimos de tentáculos
 * finísimos y larguísimos. Los racimos los mueve la escena (física de cadena) y se pasan con setClusters().
 * extend = contracción de la campana al impulsarse.
 */
export class LionsManeModel implements Model3D {
  readonly obj = new THREE.Group();
  private bell: THREE.Group = new THREE.Group();
  private oral: Tubes;
  private strands: Tubes;
  private mats: THREE.MeshToonMaterial[] = [];
  private clusters: { x: number; y: number }[][] = [];
  private px = 0;
  private py = 0;
  static readonly STRANDS = 5;
  constructor(private R: number, private nClusters = 8, private nodes = 18) {
    const CRIMSON = col(0x8a2014);
    const AMBER = col(0xd8742c);
    const PALE = col(0xffd9a6);
    // Campana con ocho lóbulos y canales radiales
    const bg = new THREE.SphereGeometry(1, 72, 20, 0, Math.PI * 2, 0, Math.PI * 0.52);
    bg.deleteAttribute('uv');
    const p = bg.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i);
      const y = p.getY(i);
      const z = p.getZ(i);
      const rho = Math.min(1, Math.hypot(x, z));
      const th = Math.atan2(z, x);
      const lobe = Math.cos(th * 8);
      const k = 1 + 0.07 * lobe * rho * rho;
      p.setXYZ(i, x * k * R, (y * 0.58 - Math.max(0, lobe) * 0.07 * Math.pow(rho, 4)) * R, z * k * R);
    }
    bg.computeVertexNormals();
    paint(bg, (x, y, z) => {
      const rho = Math.min(1, Math.hypot(x, z) / R);
      const th = Math.atan2(z, x);
      let c = CRIMSON.clone().lerp(AMBER, THREE.MathUtils.smoothstep(rho, 0.15, 0.7)).lerp(PALE, THREE.MathUtils.smoothstep(rho, 0.75, 1));
      const canal = Math.abs(Math.sin(th * 8));
      if (canal < 0.12 && rho > 0.25) c = c.lerp(CRIMSON, 0.45);
      if (y > R * 0.5) c = c.lerp(col(0x6a140c), 0.3);
      return c;
    });
    const bm = vcMat({ transparent: true, opacity: 0.9, emissive: AMBER.clone().multiplyScalar(0.18) });
    this.mats.push(bm);
    const bell = new THREE.Mesh(bg, bm);
    bell.frustumCulled = false;
    this.bell.add(bell);
    // Subumbrela oscura con pliegues
    const sg = new THREE.CircleGeometry(R * 0.96, 48);
    sg.rotateX(Math.PI / 2);
    sg.deleteAttribute('uv');
    paint(sg, (x, _y, z) => (Math.sin(Math.atan2(z, x) * 16) > 0.6 ? col(0x9a2a18) : col(0x5a120c)));
    const sm = vcMat({ transparent: true, opacity: 0.85 });
    this.mats.push(sm);
    const sub = new THREE.Mesh(sg, sm);
    sub.position.y = -R * 0.02;
    sub.frustumCulled = false;
    this.bell.add(sub);
    this.obj.add(this.bell);
    // Brazos orales: cortinas anchas con volantes
    const om = vcMat({ transparent: true, opacity: 0.88 });
    this.mats.push(om);
    this.oral = new Tubes(5, 14, 7, (t) => R * (0.12 - t * 0.07), (t) => CRIMSON.clone().lerp(AMBER, t * 0.6), om);
    this.obj.add(this.oral.mesh);
    // Tentáculos: racimos de filamentos finísimos
    const tm = vcMat({ transparent: true, opacity: 0.75, emissive: AMBER.clone().multiplyScalar(0.12) });
    this.mats.push(tm);
    this.strands = new Tubes(nClusters * LionsManeModel.STRANDS, nodes - 1, 3, (t) => 1.7 - t * 1.1, (t, i) => PALE.clone().lerp(AMBER, (i % 3) * 0.2 + t * 0.2), tm);
    this.obj.add(this.strands.mesh);
    this.obj.traverse((o) => (o.frustumCulled = false));
  }

  /** Puntos (en el mundo) de cada racimo de tentáculos, del borde de la campana a la punta. */
  setClusters(c: { x: number; y: number }[][]): void {
    this.clusters = c;
  }

  update(p: Pose3D, _dt: number): void {
    this.px = p.x;
    this.py = p.y;
    this.obj.position.set(p.x, -p.y, -40);
    const c = THREE.MathUtils.clamp(p.extend, 0, 1);
    const pulse = Math.sin(p.phase * 2) * 0.04;
    this.bell.scale.set(1 - c * 0.2 + pulse, 1 + c * 0.18 - pulse, 1 - c * 0.2 + pulse);
    const R = this.R;
    // Brazos orales colgando del centro, ondulando como cortinas
    const oral: THREE.Vector3[][] = [];
    for (let i = 0; i < 5; i++) {
      const pts: THREE.Vector3[] = [];
      const off = (i - 2) * R * 0.12;
      for (let k = 0; k <= 14; k++) {
        const t = k / 14;
        pts.push(new THREE.Vector3(off + Math.sin(p.phase * 1.4 + t * 5 + i) * R * 0.12 * t, -R * 0.05 - t * R * 1.5, Math.cos(p.phase + t * 4 + i * 1.7) * R * 0.15 * t));
      }
      oral.push(pts);
    }
    this.oral.set(oral);
    // Filamentos: cada racimo se abre en abanico a lo largo del tentáculo
    const spines: THREE.Vector3[][] = [];
    const S = LionsManeModel.STRANDS;
    for (let i = 0; i < this.nClusters; i++) {
      const cl = this.clusters[i];
      for (let j = 0; j < S; j++) {
        const pts: THREE.Vector3[] = [];
        for (let k = 0; k < this.nodes; k++) {
          const q = cl?.[Math.min(k, (cl?.length ?? 1) - 1)] ?? { x: p.x, y: p.y + k * 10 };
          const q2 = cl?.[Math.min(k + 1, (cl?.length ?? 1) - 1)] ?? q;
          const tx = q2.x - q.x;
          const ty = q2.y - q.y;
          const tl = Math.hypot(tx, ty) || 1;
          const t = k / (this.nodes - 1);
          const spread = (j - (S - 1) / 2) * (1.5 + t * 9) + Math.sin(p.phase * 1.7 + k * 0.6 + j * 1.3 + i) * 4 * t;
          pts.push(new THREE.Vector3(q.x - this.px + (ty / tl) * spread, -(q.y - this.py) + (tx / tl) * spread, ((j % 2) - 0.5) * 8 * t + 30));
        }
        spines.push(pts);
      }
    }
    this.strands.set(spines);
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

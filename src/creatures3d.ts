// Criaturas 3D con formas especiales (no basta un cuerpo de pez): plesiosaurio, pulpo, calamar,
// raya, cangrejo, isópodo, medusas... Todas comparten la misma interfaz de actualización.
import * as THREE from 'three';
import type { EnemyDef, FishDef } from './config';
import {
  BodySpec, Creature3D, JAW_Y, bodyGeometry, eelP, enemyGeometry, enemyHas3D, eyes, fishP, merge, mouthParts, orient, shapeFin, sphereGeo, cylGeo, swimMaterial,
} from './models3d';
import { addRim, toonGradient } from './three3d';
import { LionsManeModel, RockPalette, RockfishModel, SpotPrawnModel } from './bosses3d';

export interface Pose3D {
  x: number;
  y: number;
  angle: number;
  phase: number;
  mouth: number;
  flash: number;
  freeze: number;
  extend: number;
  dead: boolean;
}

export interface Model3D {
  obj: THREE.Object3D;
  update(p: Pose3D, dt: number): void;
  dispose(): void;
}

const col = (c: number) => new THREE.Color(c);

export function vcMat(opts: THREE.MeshToonMaterialParameters = {}): THREE.MeshToonMaterial {
  const m = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: toonGradient(), side: THREE.DoubleSide, ...opts });
  addRim(m, undefined, opts.transparent ? 'rim-t' : 'rim');
  return m;
}

export function setFx(mats: THREE.MeshToonMaterial[], flash: number, freeze: number, base?: THREE.Color[]): void {
  mats.forEach((m, i) => {
    const b = base?.[i];
    if (flash > 0) m.emissive.setRGB(flash, flash, flash);
    else if (freeze > 0) m.emissive.setRGB(0.25, 0.45, 0.6);
    else if (b) m.emissive.copy(b);
    else m.emissive.setRGB(0, 0, 0);
  });
}

export function disposeObj(o: THREE.Object3D): void {
  o.removeFromParent();
  o.traverse((x) => {
    const m = x as THREE.Mesh;
    if (m.geometry) m.geometry.dispose();
    const mat = m.material as THREE.Material | THREE.Material[] | undefined;
    if (Array.isArray(mat)) mat.forEach((q) => q.dispose());
    else if (mat) mat.dispose();
  });
}

export function paint(g: THREE.BufferGeometry, fn: (x: number, y: number, z: number) => THREE.Color): THREE.BufferGeometry {
  const p = g.attributes.position;
  const arr = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = fn(p.getX(i), p.getY(i), p.getZ(i));
    arr.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  return g;
}

// ------------------------------------------------------- tubos (tentáculos)

/** Conjunto de tubos que se estrechan, con posiciones recalculadas cada fotograma. */
export class Tubes {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array;
  constructor(private n: number, private segs: number, private sides: number, private radius: (t: number, i: number) => number, color: (t: number, i: number, a: number) => THREE.Color, mat: THREE.Material) {
    const ring = sides;
    const vpt = (segs + 1) * ring;
    this.pos = new Float32Array(n * vpt * 3);
    const colr = new Float32Array(n * vpt * 3);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      for (let s = 0; s <= segs; s++) {
        for (let k = 0; k < ring; k++) {
          const c = color(s / segs, i, (k / ring) * Math.PI * 2);
          colr.set([c.r, c.g, c.b], (i * vpt + s * ring + k) * 3);
        }
      }
      for (let s = 0; s < segs; s++) {
        for (let k = 0; k < ring; k++) {
          const a = i * vpt + s * ring + k;
          const b = i * vpt + s * ring + ((k + 1) % ring);
          idx.push(a, a + ring, b, b, a + ring, b + ring);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(colr, 3));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
  }
  /** spines[i] = puntos (x,y,z) del eje de cada tubo. */
  set(spines: THREE.Vector3[][]): void {
    const ring = this.sides;
    const vpt = (this.segs + 1) * ring;
    const t = new THREE.Vector3();
    const nrm = new THREE.Vector3();
    const bin = new THREE.Vector3();
    const up = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i < this.n; i++) {
      const sp = spines[i];
      for (let s = 0; s <= this.segs; s++) {
        const a = sp[Math.max(0, s - 1)];
        const b = sp[Math.min(this.segs, s + 1)];
        t.subVectors(b, a).normalize();
        nrm.crossVectors(t, up);
        if (nrm.lengthSq() < 1e-4) nrm.set(1, 0, 0);
        nrm.normalize();
        bin.crossVectors(t, nrm).normalize();
        const r = this.radius(s / this.segs, i);
        for (let k = 0; k < ring; k++) {
          const ang = (k / ring) * Math.PI * 2;
          const o = (i * vpt + s * ring + k) * 3;
          this.pos[o] = sp[s].x + (nrm.x * Math.cos(ang) + bin.x * Math.sin(ang)) * r;
          this.pos[o + 1] = sp[s].y + (nrm.y * Math.cos(ang) + bin.y * Math.sin(ang)) * r;
          this.pos[o + 2] = sp[s].z + (nrm.z * Math.cos(ang) + bin.z * Math.sin(ang)) * r;
        }
      }
    }
    const g = this.mesh.geometry;
    g.attributes.position.needsUpdate = true;
    g.computeVertexNormals();
  }
}

// --------------------------------------------------------- cuerpo genérico

class BodyModel implements Model3D {
  readonly obj: THREE.Object3D;
  private c: Creature3D;
  constructor(geo: THREE.BufferGeometry, len: number, amp: number, h: number, jawU = 0.18) {
    this.c = new Creature3D(geo, len, amp, h, jawU);
    this.obj = this.c.mesh;
  }
  update(p: Pose3D, dt: number): void {
    this.c.update(p.x, p.y, p.angle, p.phase, p.mouth, p.flash, p.freeze, dt, p.dead);
  }
  dispose(): void {
    this.c.dispose();
  }
}

const geoCache = new Map<string, THREE.BufferGeometry>();

function lionfishGeometry(def: EnemyDef): THREE.BufferGeometry {
  const L = def.len;
  const H = def.h;
  const W = 0.5;
  const red = col(def.top);
  const cream = col(def.belly);
  const color: BodySpec['color'] = (u) => (Math.sin(u * 46) > 0.15 ? red.clone() : cream.clone());
  const parts = [bodyGeometry({ len: L, h: H, width: W, profile: fishP, color }, 16, 12)];
  // Espinas venenosas en abanico (dorsales y pectorales)
  for (let k = 0; k < 10; k++) {
    const x = L * (0.2 - k * 0.05);
    const len = H * (1.2 + Math.sin(k * 1.7) * 0.25);
    const g = cylGeo(0.35, 0.9, len, k % 2 ? def.fin : def.top, [x - len * 0.15, H * 0.35 + len / 2, 0], 0.3, 4);
    parts.push(g);
  }
  for (const s of [1, -1]) {
    for (let k = 0; k < 6; k++) {
      const a = -0.3 - k * 0.25;
      const len = H * 1.25;
      const g = cylGeo(0.3, 0.9, len, k % 2 ? def.fin : def.top, [L * 0.05 + Math.cos(a) * len * 0.5, -H * 0.1 + Math.sin(a) * len * 0.5, s * (H * 0.3 + k * 2)], Math.PI / 2 + a, 4);
      parts.push(g);
    }
  }
  parts.push(...eyes(L * 0.3, H * 0.1, H * W * 0.32, Math.max(1.6, H * 0.12)));
  return merge(parts);
}

function anglerGeometry(def: EnemyDef): THREE.BufferGeometry {
  const L = def.len;
  const H = def.h;
  const W = 0.75;
  const prof = (u: number) => (u < 0.35 ? 0.75 + 0.25 * Math.sin((u / 0.35) * (Math.PI / 2)) : Math.cos((((u - 0.35) / 0.65) * Math.PI) / 2) * 0.85 + 0.15);
  const top = col(def.top);
  const belly = col(def.belly);
  const color: BodySpec['color'] = (u, yn) => {
    const c = top.clone().lerp(belly, THREE.MathUtils.smoothstep(-yn, -0.2, 0.6));
    if (Math.sin(u * 37) * Math.sin(yn * 15) > 0.7) c.multiplyScalar(0.75);
    return c;
  };
  const parts = [bodyGeometry({ len: L, h: H, width: W, profile: prof, color }, 18, 14)];
  parts.push(shapeFin([[0, 0], [-H * 0.4, H * 0.35], [-H * 0.75, H * 0.45], [-H * 0.6, 0], [-H * 0.75, -H * 0.45], [-H * 0.4, -H * 0.35], [0, -0.01]], 1.2, def.fin, def.belly, (g) => g.translate(-L / 2, 0, 0)));
  // Señuelo luminoso
  parts.push(cylGeo(0.8, 1.2, L * 0.6, def.belly, [L * 0.3, H * 0.55, 0], -0.75, 5));
  parts.push(sphereGeo(4.5, 0xfff6a0, [L * 0.55, H * 0.82, 0], 1));
  parts.push(...eyes(L * 0.3, H * 0.22, H * W * 0.38, 3.5, true, 0x050505));
  parts.push(...mouthParts(L, H, () => H * W * 0.45, 14, 0.3, true));
  return merge(parts);
}

function eelGeometry(def: EnemyDef): THREE.BufferGeometry {
  const L = def.len;
  const H = def.h;
  const top = col(def.top);
  const belly = col(def.belly);
  const spot = col(0xd8e070);
  const color: BodySpec['color'] = (u, yn, zn) => {
    let c = top.clone().lerp(belly, THREE.MathUtils.smoothstep(-yn, 0.1, 0.8));
    if (Math.sin(u * 70) * Math.sin(yn * 9 + zn * 7) > 0.6) c = c.lerp(spot, 0.6);
    return c;
  };
  const parts = [bodyGeometry({ len: L, h: H, width: 0.8, profile: eelP, color }, 28, 12)];
  // Aleta dorsal continua
  const pts: [number, number][] = [[L * 0.35, 0]];
  for (let k = 0; k <= 8; k++) pts.push([L * (0.32 - k * 0.1), H * (0.32 - k * 0.012)]);
  pts.push([-L * 0.5, 0]);
  parts.push(shapeFin(pts, 0.8, def.fin, def.belly, (g) => g.translate(0, H * 0.32, 0)));
  parts.push(...eyes(L * 0.42, H * 0.12, H * 0.3, 2.4, true, 0x101010));
  parts.push(...mouthParts(L, H, () => H * 0.32, 8, 0.12));
  return merge(parts);
}

// ----------------------------------------------------------------- raya

function rayMaterial(): THREE.MeshToonMaterial & { userData: { phase: { value: number }; span: { value: number } } } {
  const phase = { value: 0 };
  const span = { value: 1 };
  const m = vcMat() as THREE.MeshToonMaterial & { userData: { phase: { value: number }; span: { value: number } } };
  m.userData.phase = phase;
  m.userData.span = span;
  addRim(m, (shader) => {
    shader.uniforms.uPhase = phase;
    shader.uniforms.uSpan = span;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uPhase; uniform float uSpan;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
float wz = abs(transformed.z) / uSpan;
transformed.y += sin(uPhase) * pow(wz, 1.6) * uSpan * 0.45;`);
  }, 'ray-v1');
  return m;
}

class RayModel implements Model3D {
  readonly obj = new THREE.Group();
  private mat = rayMaterial();
  constructor(def: EnemyDef) {
    const L = def.len;
    const span = def.h * 0.6;
    const thick = def.h * 0.1;
    const top = col(def.top);
    const belly = col(def.belly);
    const acc = col(def.accent ?? 0x9ff7ff);
    const prof = (u: number) => (u < 0.35 ? Math.sin((u / 0.35) * (Math.PI / 2)) * 0.9 + 0.1 : Math.cos((((u - 0.35) / 0.65) * Math.PI) / 2) * 0.95 + 0.05);
    const color: BodySpec['color'] = (u, yn, zn) => {
      let c = yn > 0 ? top.clone() : belly.clone();
      if (yn > 0.2 && Math.abs(zn) > 0.3 && Math.abs(zn) < 0.7 && Math.sin(u * 30) > 0.6) c = c.lerp(acc, 0.7);
      return c;
    };
    const body = bodyGeometry({ len: L, h: thick, width: span / (thick / 2) / 2, profile: prof, color }, 20, 18);
    const tail = cylGeo(thick * 0.25, 0.5, L * 0.9, def.fin, [-L * 0.5 - L * 0.42, 0, 0], Math.PI / 2, 5);
    const ey = eyes(L * 0.3, thick * 0.4, span * 0.12, 2.2, false, 0x101010);
    this.mat.userData.span.value = span;
    const mesh = new THREE.Mesh(merge([body, tail, ...ey]), this.mat);
    // Inclinada hacia la cámara para que se vea la forma de la raya desde un lado
    mesh.rotation.x = 1.05;
    mesh.frustumCulled = false;
    this.obj.add(mesh);
  }
  update(p: Pose3D, dt: number): void {
    this.obj.position.set(p.x, -p.y, 0);
    orient(this.obj, Math.cos(p.angle) >= 0 ? Math.max(-0.5, Math.min(0.5, p.angle)) : Math.PI - Math.max(-0.5, Math.min(0.5, Math.PI - p.angle)), dt, { belly: p.dead, rate: 3 });
    this.mat.userData.phase.value = p.phase * 0.8;
    // Descarga: brillo eléctrico al prepararla
    if (p.mouth > 0.3 && p.flash <= 0) this.mat.emissive.setRGB(0.2 * p.mouth, 0.6 * p.mouth, 0.7 * p.mouth);
    else setFx([this.mat], p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ----------------------------------------------------- cangrejo e isópodo

class CrabModel implements Model3D {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private legs: { pivot: THREE.Group; knee: THREE.Group; ph: number }[] = [];
  private claws: { arm: THREE.Group; top: THREE.Mesh }[] = [];
  private mats: THREE.MeshToonMaterial[] = [];
  private faceAngle = 0;
  constructor(private def: EnemyDef, isopod = false) {
    const m = (c: number) => {
      const x = vcMat();
      this.mats.push(x);
      return { mat: x, c };
    };
    const shell = m(def.top);
    const dark = m(new THREE.Color(def.top).multiplyScalar(0.7).getHex());
    const W = def.len;
    const H = def.h;
    this.obj.add(this.body);
    const mk = (g: THREE.BufferGeometry, mm: { mat: THREE.MeshToonMaterial; c: number }) => {
      const cc = col(mm.c);
      const light = cc.clone().lerp(col(0xffffff), 0.3);
      paint(g, (_x, y) => (y > 0 ? light : cc));
      const mesh = new THREE.Mesh(g, mm.mat);
      mesh.frustumCulled = false;
      return mesh;
    };
    if (isopod) {
      // Placas de la armadura
      for (let k = 0; k < 8; k++) {
        const t = k / 7;
        const g = new THREE.SphereGeometry(1, 12, 8);
        g.scale(W * 0.085, H * (0.42 + Math.sin(t * Math.PI) * 0.18), H * 0.75);
        g.translate(W * (0.42 - t * 0.84), H * 0.1, 0);
        this.body.add(mk(g, k % 2 ? shell : dark));
      }
      const head = new THREE.SphereGeometry(1, 10, 8);
      head.scale(W * 0.08, H * 0.35, H * 0.55);
      head.translate(W * 0.5, H * 0.05, 0);
      this.body.add(mk(head, dark));
      for (const s of [1, -1]) {
        const ant = mk(new THREE.CylinderGeometry(0.6, 1, W * 0.45, 4), dark);
        ant.position.set(W * 0.68, H * 0.1, s * H * 0.25);
        ant.rotation.set(s * 0.4, 0, -1.1);
        this.body.add(ant);
      }
    } else {
      const g = new THREE.SphereGeometry(1, 16, 10);
      g.scale(W * 0.45, H * 0.38, H * 0.7);
      this.body.add(mk(g, shell));
      // Ojos con pedúnculo
      for (const s of [1, -1]) {
        const st = mk(new THREE.CylinderGeometry(1.2, 1.2, H * 0.35, 5), dark);
        st.position.set(W * 0.2, H * 0.45, s * H * 0.18);
        this.body.add(st);
        const eye = new THREE.Mesh(new THREE.SphereGeometry(3, 8, 6), new THREE.MeshToonMaterial({ color: 0x101010, gradientMap: toonGradient() }));
        eye.position.set(W * 0.2, H * 0.65, s * H * 0.18);
        this.body.add(eye);
      }
      // Pinzas
      for (const s of [1, -1]) {
        const arm = new THREE.Group();
        arm.position.set(W * 0.35, 0, s * H * 0.45);
        const a = mk(new THREE.CylinderGeometry(2.5, 3.5, W * 0.35, 6), dark);
        a.rotation.z = -Math.PI / 2;
        a.position.x = W * 0.17;
        arm.add(a);
        const lowJ = new THREE.ConeGeometry(5, W * 0.35, 6);
        lowJ.rotateZ(-Math.PI / 2);
        lowJ.translate(W * 0.5, -2, 0);
        arm.add(mk(lowJ, shell));
        const topJ = new THREE.ConeGeometry(5.5, W * 0.38, 6);
        topJ.rotateZ(-Math.PI / 2);
        topJ.translate(W * 0.18, 0, 0);
        const top = mk(topJ, shell);
        const hinge = new THREE.Group();
        hinge.position.set(W * 0.34, 3, 0);
        hinge.add(top);
        arm.add(hinge);
        this.body.add(arm);
        this.claws.push({ arm, top: hinge as unknown as THREE.Mesh });
      }
    }
    // Patas
    const nl = isopod ? 7 : 3;
    for (const s of [1, -1]) {
      for (let k = 0; k < nl; k++) {
        const pivot = new THREE.Group();
        const x = isopod ? W * (0.35 - k * 0.11) : W * (0.15 - k * 0.2);
        pivot.position.set(x, -H * 0.05, s * H * (isopod ? 0.5 : 0.55));
        const up = mk(new THREE.CylinderGeometry(1.5, 2, H * 0.55, 5), dark);
        up.position.y = H * 0.27;
        const knee = new THREE.Group();
        knee.position.y = H * 0.55;
        const low = mk(new THREE.CylinderGeometry(0.8, 1.6, H * 0.6, 5), dark);
        low.position.y = H * 0.3;
        knee.add(low);
        pivot.add(up, knee);
        pivot.rotation.x = s * 2.3;
        this.body.add(pivot);
        this.legs.push({ pivot, knee, ph: k * 1.3 + (s > 0 ? 0 : Math.PI) });
      }
    }
    this.obj.traverse((o) => {
      o.frustumCulled = false;
    });
  }
  update(p: Pose3D, dt: number): void {
    this.obj.position.set(p.x, -p.y, 0);
    const target = Math.cos(p.angle) >= 0 ? 0 : Math.PI;
    this.faceAngle += (target - this.faceAngle) * Math.min(1, dt * 5);
    // Gira sobre sí mismo (en 3D) al cambiar de sentido, un poco de frente a la cámara
    this.obj.rotation.set(p.dead ? Math.PI : 0, -this.faceAngle + 0.35 * Math.cos(this.faceAngle), 0);
    for (const l of this.legs) {
      l.pivot.rotation.z = Math.sin(p.phase * 1.6 + l.ph) * 0.35;
      l.knee.rotation.x = 0.5 + Math.sin(p.phase * 1.6 + l.ph - 1) * 0.3;
    }
    const open = 0.2 + p.mouth * 0.7;
    this.claws.forEach((c, i) => {
      // extend: estira las pinzas hacia arriba y hacia fuera (ataque del cangrejo de caja)
      c.arm.rotation.z = 0.25 + p.mouth * 0.35 + Math.sin(p.phase + i) * 0.05 + p.extend * 1.1;
      c.arm.scale.x = 1 + p.extend * 0.6;
      (c.top as unknown as THREE.Group).rotation.z = open;
    });
    setFx(this.mats, p.flash, p.freeze);
    void this.def;
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ------------------------------------------------------ dragón de mar foliáceo

/** Dragón de mar foliáceo: cuerpo fino, hocico en tubo, cola enroscada y frondas de hojas que se mecen. */
export class SeaDragonModel implements Model3D {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private leaves: { m: THREE.Mesh; base: number; ph: number }[] = [];
  private tail: THREE.Group[] = [];
  private mats: THREE.Material[] = [];
  private face = 0;
  private tilt = 0;
  constructor(len = 110) {
    const L = len;
    const H = L * 0.16;
    const mat = (c: number) => {
      const x = new THREE.MeshToonMaterial({ color: c, gradientMap: toonGradient() });
      addRim(x, undefined, 'seadragon');
      this.mats.push(x);
      return x;
    };
    const gold = mat(0xd9a92a);
    const band = mat(0x8a5a1a);
    const leafA = new THREE.MeshToonMaterial({ color: 0xa8c43a, gradientMap: toonGradient(), side: THREE.DoubleSide });
    const leafB = new THREE.MeshToonMaterial({ color: 0xd4c24a, gradientMap: toonGradient(), side: THREE.DoubleSide });
    this.mats.push(leafA, leafB);
    this.obj.add(this.body);
    // Cuerpo: tronco con bandas
    for (let k = 0; k < 7; k++) {
      const t = k / 6;
      const r = H * (0.55 + Math.sin(t * Math.PI) * 0.45);
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), k % 2 ? band : gold);
      m.scale.set(L * 0.06, r, r * 0.8);
      m.position.set(L * (0.25 - t * 0.42), Math.sin(t * Math.PI) * H * 0.4, 0);
      this.body.add(m);
    }
    // Cabeza y hocico largo en tubo
    const head = new THREE.Mesh(new THREE.SphereGeometry(H * 0.75, 12, 8), gold);
    head.scale.set(1.3, 1, 0.8);
    head.position.set(L * 0.32, H * 0.25, 0);
    this.body.add(head);
    const snout = new THREE.Mesh(new THREE.CylinderGeometry(H * 0.18, H * 0.28, L * 0.26, 8), gold);
    snout.rotation.z = -Math.PI / 2 - 0.15;
    snout.position.set(L * 0.47, H * 0.12, 0);
    this.body.add(snout);
    for (const s of [1, -1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(H * 0.2, 8, 6), new THREE.MeshToonMaterial({ color: 0x1a1a10, gradientMap: toonGradient() }));
      eye.position.set(L * 0.34, H * 0.45, s * H * 0.45);
      this.body.add(eye);
      this.mats.push(eye.material as THREE.Material);
    }
    // Cola enroscada: cadena de segmentos que se curvan hacia abajo
    let parent: THREE.Object3D = this.body;
    let px = -L * 0.2;
    for (let k = 0; k < 9; k++) {
      const seg = new THREE.Group();
      seg.position.set(px, k === 0 ? 0 : 0, 0);
      const r = H * (0.5 - k * 0.045);
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), k % 2 ? band : gold);
      m.scale.set(L * 0.04, r, r * 0.8);
      m.position.x = -L * 0.04;
      seg.add(m);
      parent.add(seg);
      this.tail.push(seg);
      parent = seg;
      px = -L * 0.07;
    }
    // Frondas: hojas planas a lo largo del cuerpo, la cabeza y la cola
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.quadraticCurveTo(H * 0.9, H * 0.5, H * 1.9, 0);
    leafShape.quadraticCurveTo(H * 0.9, -H * 0.4, 0, 0);
    const leafGeo = new THREE.ShapeGeometry(leafShape, 6);
    const addLeaf = (host: THREE.Object3D, x: number, y: number, ang: number, scale: number, alt: boolean) => {
      const m = new THREE.Mesh(leafGeo, alt ? leafB : leafA);
      m.position.set(x, y, (Math.random() - 0.5) * H * 0.6);
      m.rotation.z = ang;
      m.scale.setScalar(scale);
      host.add(m);
      this.leaves.push({ m, base: ang, ph: Math.random() * 6 });
    };
    for (let k = 0; k < 6; k++) {
      const x = L * (0.2 - k * 0.08);
      addLeaf(this.body, x, H * 0.9, Math.PI / 2 + 0.4 - k * 0.1, 1.1, k % 2 === 0);
      addLeaf(this.body, x, -H * 0.6, -Math.PI / 2 - 0.3 + k * 0.1, 1, k % 2 === 1);
    }
    addLeaf(this.body, L * 0.3, H * 0.9, Math.PI / 2 + 0.8, 0.8, true);
    addLeaf(this.body, L * 0.26, H * 1.0, Math.PI / 2 - 0.2, 0.7, false);
    this.tail.forEach((seg, i) => {
      if (i % 2 === 0) {
        addLeaf(seg, -L * 0.03, H * 0.4, Math.PI / 2 + 0.6, 0.8 - i * 0.05, i % 4 === 0);
        addLeaf(seg, -L * 0.03, -H * 0.4, -Math.PI / 2 - 0.6, 0.8 - i * 0.05, i % 4 !== 0);
      }
    });
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    this.obj.position.set(p.x, -p.y, 0);
    const right = Math.cos(p.angle) >= 0;
    this.face += ((right ? 0 : Math.PI) - this.face) * Math.min(1, dt * 5);
    this.tilt += (THREE.MathUtils.clamp(-Math.sin(p.angle), -0.6, 0.6) - this.tilt) * Math.min(1, dt * 4);
    this.obj.rotation.set(0, -this.face + 0.25 * Math.cos(this.face), this.tilt + (p.dead ? Math.PI : 0));
    // La cola se enrosca; al dar el coletazo (extend) se estira y barre
    const curl = 0.32 - p.extend * 0.5;
    this.tail.forEach((seg, i) => (seg.rotation.z = curl + Math.sin(p.phase * 1.2 - i * 0.6) * 0.08 + (p.extend > 0 ? Math.sin(p.extend * Math.PI) * 0.4 : 0)));
    for (const l of this.leaves) l.m.rotation.z = l.base + Math.sin(p.phase * 1.5 + l.ph) * 0.18;
    setFx(this.mats.filter((m): m is THREE.MeshToonMaterial => m instanceof THREE.MeshToonMaterial), p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ------------------------------------------------------------- nutria marina

/** Nutria marina: cuerpo alargado y peludo, cara clara con bigotes, patitas y cola plana. Levanta una piedra al lanzar (mouth). */
class OtterModel implements Model3D {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private paws: THREE.Group[] = [];
  private tail = new THREE.Group();
  private stone: THREE.Mesh;
  private mats: THREE.MeshToonMaterial[] = [];
  private face = 0;
  private tilt = 0;
  constructor(def: EnemyDef) {
    const L = def.len;
    const H = def.h;
    const mat = (c: number) => {
      const x = new THREE.MeshToonMaterial({ color: c, gradientMap: toonGradient() });
      addRim(x, undefined, 'otter');
      this.mats.push(x);
      return x;
    };
    const fur = mat(def.top);
    const cream = mat(def.belly);
    const dark = mat(def.fin);
    this.obj.add(this.body);
    // Cuerpo: varias esferas que forman un tubo blando
    for (let k = 0; k < 5; k++) {
      const t = k / 4;
      const r = H * (0.5 - Math.abs(t - 0.45) * 0.35);
      const m = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), fur);
      m.scale.set(L * 0.13, r, r * 1.05);
      m.position.x = L * (-0.32 + t * 0.5);
      this.body.add(m);
    }
    const belly = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), cream);
    belly.scale.set(L * 0.26, H * 0.32, H * 0.42);
    belly.position.set(-L * 0.02, -H * 0.16, 0);
    this.body.add(belly);
    // Cabeza
    const head = new THREE.Group();
    head.position.x = L * 0.3;
    this.body.add(head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(H * 0.46, 14, 10), fur);
    head.add(skull);
    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(H * 0.3, 12, 8), cream);
    muzzle.scale.set(1.1, 0.8, 1);
    muzzle.position.set(H * 0.3, -H * 0.06, 0);
    head.add(muzzle);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(H * 0.09, 8, 6), dark);
    nose.position.set(H * 0.6, 0.02 * H, 0);
    head.add(nose);
    for (const s of [1, -1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(H * 0.075, 8, 6), new THREE.MeshToonMaterial({ color: 0x111111, gradientMap: toonGradient() }));
      eye.position.set(H * 0.28, H * 0.16, s * H * 0.24);
      head.add(eye);
      const ear = new THREE.Mesh(new THREE.SphereGeometry(H * 0.1, 8, 6), dark);
      ear.position.set(-H * 0.05, H * 0.36, s * H * 0.28);
      head.add(ear);
      for (let w = 0; w < 3; w++) {
        const wh = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, H * 0.5, 3), cream);
        wh.position.set(H * 0.42, -H * 0.06 + w * 2, s * H * 0.32);
        wh.rotation.set(Math.PI / 2, 0, (w - 1) * 0.25);
        head.add(wh);
      }
    }
    // Patitas delanteras (una sostiene la piedra)
    for (const s of [1, -1]) {
      const paw = new THREE.Group();
      paw.position.set(L * 0.18, -H * 0.22, s * H * 0.3);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(H * 0.08, H * 0.1, H * 0.45, 6), dark);
      arm.position.y = -H * 0.2;
      paw.add(arm);
      this.body.add(paw);
      this.paws.push(paw);
    }
    this.stone = new THREE.Mesh(new THREE.IcosahedronGeometry(H * 0.2, 0), mat(0x8a8f96));
    this.stone.position.set(0, -H * 0.45, 0);
    this.paws[0].add(this.stone);
    // Patas traseras y cola plana
    for (const s of [1, -1]) {
      const foot = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 6), dark);
      foot.scale.set(H * 0.25, H * 0.08, H * 0.18);
      foot.position.set(-L * 0.36, -H * 0.18, s * H * 0.26);
      this.body.add(foot);
    }
    this.tail.position.x = -L * 0.42;
    const tl = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), fur);
    tl.scale.set(L * 0.2, H * 0.1, H * 0.22);
    tl.position.x = -L * 0.14;
    this.tail.add(tl);
    this.body.add(this.tail);
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    this.obj.position.set(p.x, -p.y, 0);
    const right = Math.cos(p.angle) >= 0;
    this.face += ((right ? 0 : Math.PI) - this.face) * Math.min(1, dt * 6);
    this.tilt += (THREE.MathUtils.clamp(-Math.sin(p.angle), -0.7, 0.7) - this.tilt) * Math.min(1, dt * 5);
    this.obj.rotation.set(p.dead ? Math.PI : Math.sin(p.phase * 0.5) * 0.15, -this.face + 0.3 * Math.cos(this.face), this.tilt);
    // Ondula como una nutria nadando
    this.body.children.forEach((c, i) => {
      if (i < 5) c.position.y = Math.sin(p.phase * 1.4 - i * 0.8) * 2;
    });
    this.tail.rotation.z = Math.sin(p.phase * 1.4 - 4) * 0.4;
    // Brazo con la piedra: atrás al cargar (mouth), adelante al lanzar
    this.paws[0].rotation.z = p.mouth > 0.4 ? 2.4 * p.mouth : -0.3 + Math.sin(p.phase * 1.4) * 0.2;
    this.paws[1].rotation.z = -0.3 + Math.sin(p.phase * 1.4 + 1) * 0.2;
    this.stone.visible = p.extend < 0.5;
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// --------------------------------------------------------- camarón mantis

/** Camarón mantis: cuerpo segmentado, ojos con pedúnculo, abanico de cola y mazos que golpean (extend). */
class MantisModel implements Model3D {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private clubs: THREE.Group[] = [];
  private legs: THREE.Mesh[] = [];
  private tail = new THREE.Group();
  private eyes: THREE.Group[] = [];
  private mats: THREE.MeshToonMaterial[] = [];
  private face = 0;
  private tilt = 0;
  constructor(def: EnemyDef) {
    const L = def.len;
    const H = def.h;
    const mat = (c: number) => {
      const x = new THREE.MeshToonMaterial({ color: c, gradientMap: toonGradient() });
      addRim(x, undefined, 'mantis');
      this.mats.push(x);
      return x;
    };
    const green = mat(def.top);
    const dark = mat(new THREE.Color(def.top).multiplyScalar(0.65).getHex());
    const orange = mat(def.belly);
    const blue = mat(def.fin);
    const red = mat(0xe8344a);
    this.obj.add(this.body);
    // Segmentos del abdomen y caparazón, de la cola a la cabeza
    for (let k = 0; k < 7; k++) {
      const t = k / 6;
      const g = new THREE.SphereGeometry(1, 12, 8);
      const r = H * (0.42 + Math.sin(t * Math.PI * 0.85) * 0.12);
      g.scale(L * 0.085, r, r * 1.1);
      const m = new THREE.Mesh(g, k % 2 ? green : dark);
      m.position.x = L * (-0.42 + t * 0.7);
      this.body.add(m);
      // Rayas de color en el lomo
      if (k % 2 === 0) {
        const st = new THREE.Mesh(new THREE.BoxGeometry(L * 0.04, H * 0.14, r * 2.1), blue);
        st.position.set(m.position.x, r * 0.55, 0);
        this.body.add(st);
      }
    }
    const head = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), green);
    head.scale.set(L * 0.13, H * 0.42, H * 0.5);
    head.position.x = L * 0.36;
    this.body.add(head);
    // Ojos saltones con pedúnculo (de colores)
    for (const s of [1, -1]) {
      const eg = new THREE.Group();
      eg.position.set(L * 0.44, H * 0.38, s * H * 0.16);
      const stalk = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.8, H * 0.4, 6), dark);
      stalk.position.y = H * 0.2;
      eg.add(stalk);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(H * 0.17, 10, 8), mat(0x1fb8a8));
      eye.scale.set(1, 1.3, 1);
      eye.position.y = H * 0.44;
      eg.add(eye);
      const band = new THREE.Mesh(new THREE.TorusGeometry(H * 0.16, 1, 5, 12), mat(0xffe066));
      band.position.y = H * 0.44;
      band.rotation.x = Math.PI / 2;
      eg.add(band);
      this.body.add(eg);
      this.eyes.push(eg);
    }
    const prawn = def.kind === 'spotPrawn';
    // Antenas (larguísimas en el camarón moteado)
    for (const s of [1, -1]) {
      const al = L * (prawn ? 1.2 : 0.5);
      const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.8, al, 4), orange);
      ant.position.set(L * 0.36 + al * 0.45, H * 0.15, s * H * 0.12);
      ant.rotation.set(s * 0.3, 0, prawn ? -1.45 : -1.25);
      this.body.add(ant);
    }
    // Camarón moteado: motas blancas en el caparazón y un rostro afilado
    if (prawn) {
      const white = mat(0xffffff);
      for (let k = 0; k < 10; k++) {
        const sp = new THREE.Mesh(new THREE.SphereGeometry(H * 0.08, 6, 4), white);
        sp.position.set(L * (-0.35 + k * 0.075), H * (0.3 + (k % 2) * 0.08), (k % 2 ? 1 : -1) * H * 0.25);
        this.body.add(sp);
      }
      const rostrum = new THREE.Mesh(new THREE.ConeGeometry(H * 0.12, L * 0.3, 5), dark);
      rostrum.rotation.z = -Math.PI / 2;
      rostrum.position.set(L * 0.56, H * 0.22, 0);
      this.body.add(rostrum);
    }
    // Mazos (apéndices raptores) plegados bajo la cabeza (solo el mantis)
    for (const s of prawn ? [] : [1, -1]) {
      const club = new THREE.Group();
      club.position.set(L * 0.38, -H * 0.3, s * H * 0.3);
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.8, L * 0.22, 6), red);
      arm.rotation.z = -Math.PI / 2;
      arm.position.x = L * 0.11;
      club.add(arm);
      const fist = new THREE.Mesh(new THREE.SphereGeometry(H * 0.2, 10, 8), red);
      fist.scale.set(1.3, 1, 1);
      fist.position.x = L * 0.24;
      club.add(fist);
      this.body.add(club);
      this.clubs.push(club);
    }
    // Patas nadadoras (naranjas)
    for (let k = 0; k < 5; k++) {
      for (const s of [1, -1]) {
        const lg = new THREE.Mesh(new THREE.ConeGeometry(2, H * 0.45, 5), orange);
        lg.position.set(L * (-0.25 + k * 0.1), -H * 0.42, s * H * 0.28);
        lg.rotation.x = Math.PI;
        this.body.add(lg);
        this.legs.push(lg);
      }
    }
    // Abanico de la cola (azul y naranja)
    this.tail.position.x = -L * 0.48;
    for (let k = -2; k <= 2; k++) {
      const fan = new THREE.Mesh(new THREE.ConeGeometry(H * 0.14, L * 0.2, 4), k % 2 ? orange : blue);
      fan.rotation.z = Math.PI / 2 + k * 0.28;
      fan.position.set(-L * 0.08, k * H * 0.06, 0);
      fan.scale.set(1, 1, 0.4);
      this.tail.add(fan);
    }
    this.body.add(this.tail);
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    this.obj.position.set(p.x, -p.y, 0);
    const right = Math.cos(p.angle) >= 0;
    const target = right ? 0 : Math.PI;
    this.face += (target - this.face) * Math.min(1, dt * 6);
    // Inclinación según suba o baje
    const vy = Math.sin(p.angle);
    this.tilt += (THREE.MathUtils.clamp(-vy, -0.6, 0.6) - this.tilt) * Math.min(1, dt * 5);
    this.obj.rotation.set(p.dead ? Math.PI : 0, -this.face + 0.3 * Math.cos(this.face), this.tilt);
    // Ondulación de la cola y las patas
    this.tail.rotation.z = Math.sin(p.phase * 1.3) * 0.25;
    this.legs.forEach((l, i) => (l.rotation.z = Math.sin(p.phase * 2 + i * 0.7) * 0.4));
    this.eyes.forEach((e, i) => (e.rotation.z = Math.sin(p.phase * 0.7 + i * 2) * 0.25));
    // Mazos: se recogen al cargar (mouth) y salen disparados al golpear (extend)
    const pull = p.mouth * 0.9;
    const punch = p.extend;
    for (const c of this.clubs) {
      c.rotation.z = punch > 0 ? 0.2 - punch * 0.3 : -1.6 + pull * -0.5;
      c.scale.setScalar(1 + punch * 0.35);
    }
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ---------------------------------------------------- pulpo, calamar, kraken

class CephalopodModel implements Model3D {
  readonly obj = new THREE.Group();
  private tubes: Tubes;
  private mats: THREE.MeshToonMaterial[] = [];
  private mantle: THREE.Mesh;
  private nArms: number;
  constructor(private L: number, private H: number, top: number, belly: number, private squid: boolean) {
    const mat = vcMat();
    this.mats.push(mat);
    const t = col(top);
    const b = col(belly);
    // Manto
    let mg: THREE.BufferGeometry;
    if (squid) {
      const prof = (u: number) => (u < 0.55 ? 0.25 + 0.75 * Math.sin(((u / 0.55) * Math.PI) / 2) : 1 - (u - 0.55) * 0.85);
      mg = bodyGeometry({ len: L * 0.7, h: H, width: 0.9, profile: prof, color: (u, yn) => t.clone().lerp(b, THREE.MathUtils.smoothstep(-yn, -0.2, 0.8)).multiplyScalar(Math.sin(u * 40) * Math.sin(yn * 12) > 0.75 ? 0.8 : 1) }, 18, 14);
      // La punta del manto mira hacia atrás
      mg.rotateY(Math.PI);
      mg.translate(-L * 0.25, 0, 0);
      const fins = [1, -1].map((s) =>
        shapeFin([[0, 0], [-L * 0.08, H * 0.6], [-L * 0.2, H * 0.75], [-L * 0.2, 0]], 1.2, top, belly, (g) => {
          g.rotateX((s * Math.PI) / 2);
          g.translate(-L * 0.42, 0, 0);
        }),
      );
      mg = merge([mg, ...fins, ...eyes(L * 0.08, H * 0.15, H * 0.42, Math.max(3, H * 0.13), true, 0x101010)]);
    } else {
      const g = new THREE.SphereGeometry(1, 18, 14);
      g.scale(L * 0.42, H * 0.5, H * 0.45);
      g.translate(-L * 0.22, H * 0.12, 0);
      g.deleteAttribute('uv');
      paint(g, (_x, y) => (y > H * 0.15 ? t.clone().lerp(col(0xffffff), 0.08) : t.clone().lerp(b, 0.4)));
      mg = merge([g.toNonIndexed(), ...eyes(L * 0.02, H * 0.05, H * 0.32, Math.max(3, H * 0.1), true, 0x101010)]);
    }
    this.mantle = new THREE.Mesh(mg, mat);
    this.mantle.frustumCulled = false;
    this.obj.add(this.mantle);
    this.nArms = squid ? 10 : 8;
    const tmat = vcMat();
    this.mats.push(tmat);
    this.tubes = new Tubes(this.nArms, 10, 6, (tt, i) => (squid && i >= 8 ? H * 0.06 : H * 0.11) * (1 - tt * 0.85) + 0.6, (tt, _i, a) => {
      const c = t.clone().lerp(b, Math.sin(a) < 0 ? 0.55 : 0);
      if (Math.sin(a) < -0.3 && Math.sin(tt * 40) > 0.4) c.lerp(col(0xffe0e8), 0.6); // ventosas
      return c;
    }, tmat);
    this.obj.add(this.tubes.mesh);
  }
  update(p: Pose3D, dt: number): void {
    this.obj.position.set(p.x, -p.y, 0);
    orient(this.obj, p.angle, dt, { belly: p.dead, rate: 4 });
    const pulse = Math.sin(p.phase * 0.6);
    this.mantle.scale.set(1 - pulse * 0.06, 1 + pulse * 0.08, 1 + pulse * 0.08);
    const grab = p.extend;
    const spines: THREE.Vector3[][] = [];
    const L = this.L;
    const H = this.H;
    for (let i = 0; i < this.nArms; i++) {
      const longT = this.squid && i >= 8;
      const a = (i / this.nArms) * Math.PI * 2;
      const base = new THREE.Vector3(this.squid ? L * 0.12 : L * 0.02, -H * 0.05 + Math.sin(a) * H * 0.18, Math.cos(a) * H * 0.18);
      const len = (longT ? L * (0.5 + grab * 0.9) : L * (this.squid ? 0.32 : 0.75)) * (1 + (i % 3) * 0.08);
      const pts: THREE.Vector3[] = [];
      // Sin atacar: brazos hacia atrás y abajo (pulpo) o hacia delante (calamar); atacando: hacia la presa
      const fwd = this.squid || grab > 0.05;
      const dir = new THREE.Vector3(fwd ? 1 : -0.6, fwd ? 0 : -0.8, 0).normalize();
      const spread = new THREE.Vector3(0, Math.sin(a), Math.cos(a)).multiplyScalar(fwd ? 0.25 * (1 - grab * 0.7) : 0.55);
      for (let s = 0; s <= 10; s++) {
        const tt = s / 10;
        const wave = Math.sin(p.phase * 1.4 + tt * 4 + i) * H * 0.12 * tt * (1 - grab * 0.8);
        pts.push(base.clone()
          .addScaledVector(dir, len * tt)
          .addScaledVector(spread, len * tt)
          .add(new THREE.Vector3(0, wave, Math.cos(p.phase + i + tt * 3) * H * 0.08 * tt)));
      }
      spines.push(pts);
    }
    this.tubes.set(spines);
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// --------------------------------------------------------- plesiosaurio

class PlesioModel implements Model3D {
  readonly obj = new THREE.Group();
  private neck: Tubes;
  private head: THREE.Mesh;
  private headMat: ReturnType<typeof swimMaterial>;
  private flippers: THREE.Group[] = [];
  private mats: THREE.MeshToonMaterial[] = [];
  constructor(private def: EnemyDef) {
    const L = def.len * 0.6;
    const H = def.h;
    const top = col(def.top);
    const belly = col(def.belly);
    const spot = top.clone().multiplyScalar(0.72);
    const color: BodySpec['color'] = (u, yn, zn) => {
      let c = top.clone().lerp(belly, THREE.MathUtils.smoothstep(-yn, -0.1, 0.6));
      if (yn > 0 && Math.sin(u * 30) * Math.sin(zn * 8 + yn * 5) > 0.6) c = spot.clone();
      return c;
    };
    const prof = (u: number) => (u < 0.2 ? 0.45 + 0.55 * Math.sin((u / 0.2) * (Math.PI / 2)) : Math.cos((((u - 0.2) / 0.8) * Math.PI) / 2) * 0.9 + 0.06);
    const bodyMat = vcMat();
    this.mats.push(bodyMat);
    const bodyG = merge([
      bodyGeometry({ len: L, h: H, width: 0.85, profile: prof, color }, 20, 14),
      shapeFin([[0, 0], [-H * 0.3, H * 0.2], [-H * 0.5, 0], [-H * 0.3, -H * 0.15]], 1.5, def.fin, def.belly, (g) => g.translate(-L / 2, 0, 0)),
    ]);
    const body = new THREE.Mesh(bodyG, bodyMat);
    body.frustumCulled = false;
    this.obj.add(body);
    // Cuatro aletas que reman
    const finG = shapeFin([[0, 0], [-H * 0.25, -H * 0.5], [-H * 0.45, -H * 1.0], [-H * 0.55, -H * 0.9], [-H * 0.4, -H * 0.3], [-H * 0.35, 0]], 2, def.fin, def.belly, () => {});
    for (const [fx, sz] of [[L * 0.25, 1], [L * 0.25, -1], [-L * 0.2, 1], [-L * 0.2, -1]] as [number, number][]) {
      const pivot = new THREE.Group();
      pivot.position.set(fx, -H * 0.15, sz * H * 0.38);
      const f = new THREE.Mesh(finG, bodyMat);
      f.rotation.x = sz * 0.9;
      f.frustumCulled = false;
      pivot.add(f);
      this.obj.add(pivot);
      this.flippers.push(pivot);
    }
    // Cuello largo (tubo flexible) y cabeza con mandíbula
    const nmat = vcMat();
    this.mats.push(nmat);
    this.neck = new Tubes(1, 12, 10, (t) => H * (0.3 - t * 0.17), (_t, _i, a) => (Math.sin(a) > 0 ? top.clone() : belly.clone()), nmat);
    this.obj.add(this.neck.mesh);
    const hl = H * 0.75;
    const hh = H * 0.36;
    const headG = merge([
      bodyGeometry({ shark: true, len: hl, h: hh, width: 0.7, profile: (u) => (u < 0.3 ? 0.4 + 0.6 * (u / 0.3) : 1 - (u - 0.3) * 0.5), color: (_u, yn) => (yn > -0.15 ? top.clone() : belly.clone()) }, 12, 10),
      ...eyes(hl * 0.15, hh * 0.2, hh * 0.3, 2.6, true, 0x3a1a00),
      ...mouthParts(hl, hh, () => hh * 0.3, 8, 0.45),
    ]);
    this.headMat = swimMaterial(hl, 0, 0.45, hh * JAW_Y);
    this.head = new THREE.Mesh(headG, this.headMat);
    this.head.frustumCulled = false;
    this.obj.add(this.head);
  }
  update(p: Pose3D, dt: number): void {
    const L = this.def.len * 0.6;
    const H = this.def.h;
    this.obj.position.set(p.x, -p.y, 0);
    orient(this.obj, p.angle, dt, { belly: p.dead, rate: 3 });
    this.flippers.forEach((f, i) => {
      f.rotation.z = Math.sin(p.phase * 0.6 + (i < 2 ? 0 : 1.2)) * 0.7;
      f.rotation.y = Math.cos(p.phase * 0.6 + (i < 2 ? 0 : 1.2)) * 0.3;
    });
    // Cuello: curvado en reposo, recto y estirado al morder
    const ext = p.extend;
    const neckLen = this.def.len * (0.42 + ext * 0.35);
    const pts: THREE.Vector3[] = [];
    for (let s = 0; s <= 12; s++) {
      const t = s / 12;
      const curl = (1 - ext) * Math.sin(t * Math.PI) * 0.35 + Math.sin(p.phase * 0.5 + t * 3) * 0.05 * (1 - ext);
      pts.push(new THREE.Vector3(L * 0.42 + neckLen * t, H * 0.1 + curl * neckLen + t * H * 0.1 * (1 - ext), Math.sin(p.phase * 0.4 + t * 2) * 6 * (1 - ext)));
    }
    this.neck.set([pts]);
    const end = pts[12];
    const prev = pts[10];
    this.head.position.copy(end).add(new THREE.Vector3(H * 0.3, 0, 0).applyAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(end.y - prev.y, end.x - prev.x)));
    this.head.rotation.set(0, 0, Math.atan2(end.y - prev.y, end.x - prev.x));
    this.headMat.userData.u.uMouth.value = p.mouth;
    setFx([...this.mats, this.headMat], p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ----------------------------------------------------------------- medusas

export class JellyModel implements Model3D {
  readonly obj = new THREE.Group();
  private bell: THREE.Mesh;
  private tubes: Tubes;
  private mats: THREE.MeshToonMaterial[] = [];
  constructor(private size: number, color: number, glow: boolean) {
    const c = col(color);
    const mat = vcMat({ transparent: true, opacity: 0.78, emissive: glow ? c.clone().multiplyScalar(0.45) : new THREE.Color(0) });
    this.mats.push(mat);
    const g = new THREE.SphereGeometry(size, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
    g.deleteAttribute('uv');
    paint(g, (_x, y) => c.clone().lerp(col(0xffffff), Math.max(0, y / size) * 0.45));
    this.bell = new THREE.Mesh(g, mat);
    this.bell.scale.y = 0.8;
    this.bell.frustumCulled = false;
    this.obj.add(this.bell);
    const tmat = vcMat({ transparent: true, opacity: 0.7, emissive: glow ? c.clone().multiplyScalar(0.35) : new THREE.Color(0) });
    this.mats.push(tmat);
    this.tubes = new Tubes(6, 8, 4, (t) => size * 0.07 * (1 - t * 0.7), () => c.clone(), tmat);
    this.obj.add(this.tubes.mesh);
  }
  update(p: Pose3D): void {
    this.obj.position.set(p.x, -p.y, 0);
    const pulse = Math.sin(p.phase * 3);
    this.bell.scale.set(1 + pulse * 0.12, 0.8 * (1 - pulse * 0.12), 1 + pulse * 0.12);
    const s = this.size;
    const spines: THREE.Vector3[][] = [];
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= 8; k++) {
        const t = k / 8;
        pts.push(new THREE.Vector3(Math.cos(a) * s * 0.6 + Math.sin(p.phase * 2.2 + t * 4 + i) * s * 0.2 * t, -t * s * 2.4, Math.sin(a) * s * 0.6));
      }
      spines.push(pts);
    }
    this.tubes.set(spines);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

function stonefishGeometry(def: EnemyDef): THREE.BufferGeometry {
  const L = def.len;
  const H = def.h;
  const top = col(def.top);
  const belly = col(def.belly);
  const prof = (u: number) => Math.sqrt(Math.max(0, 1 - Math.pow((u - 0.35) / 0.65, 2))) * 0.9 + 0.1;
  // Piel rugosa del color de la roca
  const color: BodySpec['color'] = (u, yn, zn) => {
    const c = top.clone().lerp(belly, THREE.MathUtils.smoothstep(-yn, -0.3, 0.7));
    const n = Math.sin(u * 53 + zn * 7) * Math.sin(yn * 17 + u * 11);
    return n > 0.4 ? c.multiplyScalar(0.7) : n < -0.6 ? c.lerp(col(0xc0a080), 0.4) : c;
  };
  const parts = [bodyGeometry({ len: L, h: H, width: 1.0, profile: prof, color }, 16, 14)];
  for (let k = 0; k < 7; k++) {
    const x = L * (0.3 - k * 0.09);
    parts.push(cylGeo(0.4, 1.6, H * 0.45, def.fin, [x, H * 0.5, 0], 0.15, 4));
  }
  parts.push(shapeFin([[0, 0], [-H * 0.35, H * 0.3], [-H * 0.5, 0], [-H * 0.35, -H * 0.3]], 1.4, def.fin, def.top, (g) => g.translate(-L / 2, 0, 0)));
  parts.push(...eyes(L * 0.3, H * 0.32, H * 0.38, 2.4, true, 0x2a1a00));
  parts.push(...mouthParts(L, H, () => H * 0.42, 8, 0.25, true));
  return merge(parts);
}

/** Hace casi invisible un modelo (camuflaje) o lo vuelve a mostrar. */
export function setModelAlpha(m: Model3D, a: number): void {
  m.obj.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const mat = mesh.material as THREE.Material | undefined;
    if (!mat || Array.isArray(mat)) return;
    if (a < 0.999) {
      if (!mat.transparent) {
        mat.transparent = true;
        mat.needsUpdate = true;
      }
      mat.opacity = a;
      mat.depthWrite = a > 0.5;
    } else if (mat.opacity !== 1) {
      mat.opacity = 1;
      mat.depthWrite = true;
    }
  });
}

/** Mina antigua: esfera metálica con pinchos. */
export function makeMineModel(): { obj: THREE.Mesh; mat: THREE.MeshToonMaterial } {
  const parts: THREE.BufferGeometry[] = [sphereGeo(14, 0x58606c, [0, 0, 0], 2)];
  const dirs = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [0.7, 0.7, 0], [-0.7, 0.7, 0], [0.7, -0.7, 0], [-0.7, -0.7, 0]];
  for (const [x, y, z] of dirs) {
    const g = new THREE.ConeGeometry(2.6, 9, 6);
    g.deleteAttribute('uv');
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x, y, z).normalize());
    g.applyQuaternion(q);
    g.translate(x * 16, y * 16, z * 16);
    paint(g, () => col(0x5a6068));
    parts.push(g.toNonIndexed());
  }
  parts.push(sphereGeo(4, 0xd02a2a, [0, 0, 13], 1));
  const mat = vcMat();
  const obj = new THREE.Mesh(merge(parts), mat);
  obj.frustumCulled = false;
  obj.scale.setScalar(1.35);
  return { obj, mat };
}

/** Roca del derrumbe. */
export function makeBoulderModel(r: number, color: number, seed: number): THREE.Mesh {
  const g = new THREE.IcosahedronGeometry(r, 1);
  g.deleteAttribute('uv');
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.82 + 0.3 * Math.abs(Math.sin(i * 12.9898 + seed * 78.233));
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  const c = col(color);
  paint(g, (_x, y) => c.clone().multiplyScalar(0.75 + (y / r) * 0.3));
  const m = new THREE.Mesh(g.toNonIndexed(), vcMat());
  m.frustumCulled = false;
  return m;
}

// ----------------------------------------------------------------- fábrica

/** Envuelve un modelo para hacerlo girar sobre su propio eje (narval en modo taladro). extend = ángulo de giro. */
class RollModel implements Model3D {
  readonly obj = new THREE.Group();
  private axis = new THREE.Vector3();
  constructor(private inner: Model3D) {
    this.obj.add(inner.obj);
  }
  update(p: Pose3D, dt: number): void {
    this.obj.position.set(p.x, -p.y, 0);
    this.inner.update({ ...p, x: 0, y: 0 }, dt);
    this.axis.set(Math.cos(p.angle), -Math.sin(p.angle), 0);
    this.obj.quaternion.setFromAxisAngle(this.axis, p.extend);
  }
  dispose(): void {
    this.inner.dispose();
    disposeObj(this.obj);
  }
}

export function makeEnemyModel(def: EnemyDef, pal?: RockPalette): Model3D | null {
  if (def.kind === 'narwhalBoss') return new RollModel(new BodyModel(enemyGeometry(def), def.len, 0.09, def.h));
  if (def.kind === 'lionsMane') return new LionsManeModel(def.len * 0.62);
  if (def.kind === 'spotPrawn') return new SpotPrawnModel(def);
  if (def.kind === 'rockfish') return new RockfishModel(def, pal ?? { rock: 0x6a7a8a, rockLight: 0xb8c8d8, rockDark: 0x2f3a48 });
  if (enemyHas3D(def)) {
    const amp = def.style === 'serpent' ? 0.13 : def.style === 'seal' ? 0.07 : 0.09;
    return new BodyModel(enemyGeometry(def), def.len, amp, def.h);
  }
  const cached = (k: string, fn: () => THREE.BufferGeometry) => {
    let g = geoCache.get(k);
    if (!g) {
      g = fn();
      geoCache.set(k, g);
    }
    return g;
  };
  switch (def.style) {
    case 'lionfish': return new BodyModel(cached(`lion-${def.kind}`, () => lionfishGeometry(def)), def.len, 0.06, def.h);
    case 'angler': return new BodyModel(cached(`angler-${def.kind}`, () => anglerGeometry(def)), def.len, 0.05, def.h, 0.3);
    case 'eel': return new BodyModel(cached(`eel-${def.kind}`, () => eelGeometry(def)), def.len, 0.1, def.h, 0.12);
    case 'stonefish': return new BodyModel(cached(`stone-${def.kind}`, () => stonefishGeometry(def)), def.len, 0.02, def.h, 0.25);
    case 'ray': return new RayModel(def);
    case 'crab': return new CrabModel(def, false);
    case 'isopod': return new CrabModel(def, true);
    case 'octopus': return new CephalopodModel(def.len, def.h, def.top, def.belly, false);
    case 'squid': return new CephalopodModel(def.len, def.h, def.top, def.belly, true);
    case 'plesio': return new PlesioModel(def);
    case 'mantis': return new MantisModel(def);
    case 'otter': return new OtterModel(def);
    default: return null;
  }
}

/** Calamar pequeño (pez del abismo). */
export function makeFishSquid(def: FishDef): Model3D {
  return new CephalopodModel(def.len, def.h, def.top, def.belly, true);
}

/** Dron compañero: básico (una hélice), explorador (antena, cámara y dos hélices) o guardián (más grande, con anillo escudo y cañones). */
export function makeDroneModel(tier = 0): { obj: THREE.Group; prop: THREE.Mesh; top: THREE.Mesh | null; lamp: THREE.MeshToonMaterial; ring: THREE.Mesh | null } {
  const obj = new THREE.Group();
  const bodyCol = [0xffb03a, 0x3ab0ff, 0xb070ff][Math.min(2, tier)];
  const parts = [
    sphereGeo(9, bodyCol, [0, 0, 0], 2),
    sphereGeo(6, 0x9fe8ff, [0, 5, 0], 2),
    cylGeo(2.2, 2.2, 8, 0x4a5058, [-10, 0, 0]),
  ];
  if (tier >= 1) {
    parts.push(cylGeo(0.6, 0.6, 10, 0x2a2e34, [-2, 12, 0], 0));
    parts.push(sphereGeo(1.6, 0xff4040, [-2, 17, 0], 1));
    parts.push(cylGeo(2.4, 2.4, 5, 0x2a2e34, [7, -6, 0]));
  }
  if (tier >= 2) {
    for (const z of [6, -6]) parts.push(cylGeo(1.4, 1.4, 12, 0x3a3e46, [6, -2, z]));
  }
  const body = new THREE.Mesh(merge(parts), vcMat());
  addRim(body.material as THREE.MeshToonMaterial, undefined, 'drone');
  obj.add(body);
  const lampMat = vcMat({ emissive: new THREE.Color(0xfff0a0), emissiveIntensity: 1 });
  const lamp = new THREE.Mesh(sphereGeo(3, 0xffffff, [0, 0, 0], 1), lampMat);
  lamp.position.set(9, -1, 0);
  obj.add(lamp);
  const blade = new THREE.BoxGeometry(1.2, 18, 3);
  blade.deleteAttribute('uv');
  paint(blade, () => col(0x2a2e34));
  const prop = new THREE.Mesh(blade.toNonIndexed(), vcMat());
  prop.position.set(-14, 0, 0);
  obj.add(prop);
  let top: THREE.Mesh | null = null;
  if (tier >= 1) {
    // Segunda hélice, encima, girando en horizontal
    top = new THREE.Mesh(blade.toNonIndexed(), vcMat());
    top.rotation.x = Math.PI / 2;
    const hub = new THREE.Group();
    hub.position.set(-2, 11, 0);
    hub.add(top);
    obj.add(hub);
    top = hub as unknown as THREE.Mesh;
  }
  let ring: THREE.Mesh | null = null;
  if (tier >= 2) {
    ring = new THREE.Mesh(
      new THREE.TorusGeometry(16, 1, 6, 24),
      new THREE.MeshToonMaterial({ color: 0xc8a0ff, gradientMap: toonGradient(), emissive: 0x8a4aff, emissiveIntensity: 0.8, transparent: true, opacity: 0.8 }),
    );
    obj.add(ring);
  }
  obj.traverse((o) => (o.frustumCulled = false));
  obj.scale.setScalar(1.5 + tier * 0.15);
  return { obj, prop, top, lamp: lampMat, ring };
}

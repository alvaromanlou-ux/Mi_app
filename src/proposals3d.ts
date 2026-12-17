// Propuestas de modelos nuevos para los guardianes que desentonan (aún no se usan en el juego):
// camarón mantis pavo real, nutria marina, pulpo de anillos azules, pulpo gigante y dragón de mar foliáceo.
// Misma técnica que Nanuk o Centella: cuerpos de una sola pieza con colores por vértice y sombreado de dibujo animado.
import * as THREE from 'three';
import { INK_REACH, type EnemyDef } from './config';
import { Model3D, Pose3D, Tubes, disposeObj, paint, setFx, vcMat } from './creatures3d';
import type { CrabRig } from './bosses3d';

const col = (c: number) => new THREE.Color(c);
const sstep = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);
const frac = (x: number) => x - Math.floor(x);
/** Transición suave que también funciona con los extremos al revés (a > b). */
const ramp = (a: number, b: number, x: number) => (a <= b ? THREE.MathUtils.smoothstep(x, a, b) : 1 - THREE.MathUtils.smoothstep(x, b, a));
/** Ruido suave barato (suma de senos) para manchas y texturas. */
const noise = (a: number, b: number, s = 1) => Math.sin(a * 12.9 * s + b * 3.1) * Math.sin(b * 9.7 * s - a * 4.3) * Math.sin((a + b) * 5.3 * s);

function mesh(g: THREE.BufferGeometry, mats: THREE.MeshToonMaterial[], fn?: (x: number, y: number, z: number) => THREE.Color, side: THREE.Side = THREE.FrontSide): THREE.Mesh {
  if (fn) {
    if (g.attributes.uv) g.deleteAttribute('uv');
    paint(g, fn);
  }
  const m = vcMat({ side });
  mats.push(m);
  const me = new THREE.Mesh(g, m);
  me.frustumCulled = false;
  return me;
}
const solid = (c: number) => () => col(c);

/**
 * Cuerpo de una pieza a lo largo de un eje (opcionalmente curvo).
 * prof(u) = [centro, semialto, semiancho] en unidades de H; u va de 0 (cola) a 1 (cabeza).
 * spine(u), si se da, es el eje curvo en píxeles: el cuerpo se dobla siguiéndolo.
 */
function loft(L: number, H: number, prof: (u: number) => [number, number, number], color: (u: number, yn: number, zn: number) => THREE.Color, rings = 48, sides = 24, spine?: (u: number) => THREE.Vector2): THREE.BufferGeometry {
  const pos: number[] = [];
  const colr: number[] = [];
  const idx: number[] = [];
  const P = (u: number) => (spine ? spine(u) : new THREE.Vector2(L * (u - 0.5), 0));
  for (let r = 0; r <= rings; r++) {
    const u = r / rings;
    const [cy, hh, hw] = prof(u);
    const c = P(u);
    const a = P(Math.max(0, u - 0.01));
    const b = P(Math.min(1, u + 0.01));
    const t = new THREE.Vector2(b.x - a.x, b.y - a.y).normalize();
    const n = new THREE.Vector2(-t.y, t.x);
    for (let k = 0; k < sides; k++) {
      const ang = (k / sides) * Math.PI * 2;
      const yn = Math.sin(ang);
      const zn = Math.cos(ang);
      const off = H * (cy + yn * hh * (yn < 0 ? 0.92 : 1));
      pos.push(c.x + n.x * off, c.y + n.y * off, H * zn * hw);
      const cc = color(u, yn, zn);
      colr.push(cc.r, cc.g, cc.b);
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
  for (const end of [0, 1]) {
    const c = P(end);
    const [cy] = prof(end);
    const ci = pos.length / 3;
    pos.push(c.x, c.y + H * cy, 0);
    const cc = color(end, 0, 0);
    colr.push(cc.r, cc.g, cc.b);
    const base = end ? rings * sides : 0;
    for (let k = 0; k < sides; k++) {
      if (end) idx.push(ci, base + k, base + ((k + 1) % sides));
      else idx.push(ci, (k + 1) % sides, k);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Interpola claves [u, a, b, c] con suavizado. */
function keyed(keys: number[][]): (u: number) => [number, number, number] {
  return (u: number) => {
    let i = 0;
    while (i < keys.length - 2 && keys[i + 1][0] < u) i++;
    const a = keys[i];
    const b = keys[i + 1];
    const t = THREE.MathUtils.clamp((u - a[0]) / (b[0] - a[0] || 1), 0, 1);
    const e = t * t * (3 - 2 * t);
    return [a[1] + (b[1] - a[1]) * e, a[2] + (b[2] - a[2]) * e, a[3] + (b[3] - a[3]) * e];
  };
}

/** Orientación común: mira a la izquierda o a la derecha y se inclina al subir o bajar. */
class Facing {
  face = 0;
  tilt = 0;
  apply(obj: THREE.Object3D, p: Pose3D, dt: number, maxTilt = 0.55, roll = 0): void {
    obj.position.set(p.x, -p.y, 0);
    const right = Math.cos(p.angle) >= 0;
    this.face += ((right ? 0 : Math.PI) - this.face) * Math.min(1, dt * 6);
    this.tilt += (THREE.MathUtils.clamp(-Math.sin(p.angle), -maxTilt, maxTilt) - this.tilt) * Math.min(1, dt * 5);
    obj.rotation.set(p.dead ? Math.PI : roll, -this.face + 0.32 * Math.cos(this.face), this.tilt);
  }
}

// ================================================================ camarón mantis

/**
 * Camarón mantis pavo real (Odontodactylus scyllarus), visto de lado:
 * - cuerpo largo, casi de la misma altura de punta a punta y algo aplanado, con la cabeza un poco levantada;
 * - seis segmentos del abdomen y tres del tórax bien marcados, con el reborde naranja en los costados;
 * - caparazón corto verde oliva con motas oscuras (piel de leopardo) y borde claro;
 * - cabeza roma con ojos de seta en pedúnculo (con su franja central), placa rostral, escamas antenales ovaladas
 *   naranjas con borde rojo y anténulas de tres látigos;
 * - mazos (apéndices raptores) plegados bajo la cabeza en V, con el «codo» abultado delante: es el arma;
 * - patas marchadoras rojas y finas; abanico de cola ancho con telson espinoso y urópodos azules y naranjas.
 * mouth: carga (recoge los mazos). extend: golpe (los mazos se despliegan hacia delante).
 */
export class MantisShrimpModel implements Model3D {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private clubs: { merus: THREE.Group; fore: THREE.Group }[] = [];
  private pleo: THREE.Mesh[] = [];
  private legs: THREE.Group[] = [];
  private eyes: THREE.Group[] = [];
  private fan = new THREE.Group();
  private mats: THREE.MeshToonMaterial[] = [];
  private f = new Facing();
  constructor(def: EnemyDef) {
    // Algo menor que la longitud del enemigo: con el abanico y los mazos ocupa justo su caja de choque
    const L = def.len * 1.05;
    const H = def.h * 1.05;
    this.obj.add(this.body);
    const GREEN = col(0x2f9e4a);
    const LIME = col(0x86c94a);
    const OLIVE = col(0x5f8a34);
    const GROOVE = col(0x14402a);
    const ORANGE = col(0xf08a2e);
    const BELLY = col(0xf3b27a);
    const SPOT = col(0x1e3418);
    // Eje algo arqueado: la cola un poco abajo y la cabeza un poco arriba
    const sy = (u: number) => H * (0.32 * u * u - 0.12);
    const spine = (u: number) => new THREE.Vector2(L * (u - 0.5), sy(u));
    // Tramos: 6 segmentos de abdomen (0.07–0.55), 3 de tórax (0.55–0.67), caparazón (0.67–0.88), cabeza (0.88–1)
    const seg = (u: number) => (u < 0.015 ? -1 : u < 0.55 ? (u - 0.015) / 0.089 : u < 0.67 ? 6 + (u - 0.55) / 0.04 : -1);
    const base = keyed([[0, 0, 0.14, 0.26], [0.03, 0, 0.18, 0.34], [0.08, 0, 0.23, 0.4], [0.18, 0, 0.28, 0.46], [0.36, 0.01, 0.34, 0.54], [0.55, 0.01, 0.38, 0.58], [0.67, 0.02, 0.36, 0.55], [0.7, 0.04, 0.4, 0.56], [0.86, 0.04, 0.38, 0.5], [0.9, 0.02, 0.3, 0.4], [0.97, 0.02, 0.22, 0.3], [1, 0.02, 0.1, 0.16]]);
    const prof = (u: number): [number, number, number] => {
      const [cy, hh, hw] = base(u);
      const s = seg(u);
      if (s < 0) return [cy, hh, hw];
      // Cada placa es algo más alta por su borde delantero y hay un surco entre placas
      const f = s - Math.floor(s);
      const k = f > 0.9 ? 0.9 : 0.95 + 0.05 * f;
      return [cy, hh * k, hw * (0.97 + 0.03 * f)];
    };
    const g = loft(L, H, prof, (u, yn, zn) => {
      const side = Math.abs(zn);
      if (yn < -0.55) return BELLY.clone();
      const s = seg(u);
      let c = GREEN.clone().lerp(LIME, sstep(0.2, -0.5, yn) * 0.55);
      if (s >= 0) {
        const f = s - Math.floor(s);
        if (f > 0.86) c = GROOVE.clone();
        else if (f < 0.12) c.lerp(col(0x2a7ad0), 0.35); // línea azulada tras cada surco
        // Reborde de las pleuras (costados), naranja
        if (side > 0.88 && yn < -0.26 && yn > -0.46) c = ORANGE.clone();
        else if (side > 0.86 && yn < -0.2 && yn > -0.52) c.lerp(col(0xffd060), 0.45);
      } else if (u >= 0.67 && u < 0.9) {
        // Caparazón: oliva con motas de leopardo y borde claro
        c = OLIVE.clone().lerp(LIME, sstep(0.3, -0.4, yn) * 0.45);
        const n1 = noise(u * 14, zn * 4 + yn * 3, 1.3);
        if (n1 > 0.42) c = SPOT.clone();
        else if (n1 > 0.3) c.lerp(SPOT, 0.4);
        if (side > 0.82 && yn < 0.2) c = col(0xc8e070);
      } else if (u >= 0.9) {
        c = OLIVE.clone().lerp(col(0x3aa070), 0.5).lerp(col(0xe8603a), sstep(0.96, 1, u));
      } else {
        c = GREEN.clone().multiplyScalar(0.8);
      }
      return c;
    }, 110, 28, spine);
    this.body.add(mesh(g, this.mats));
    const at = (u: number, up: number, z = 0) => new THREE.Vector3(L * (u - 0.5), sy(u) + up * H, z * H);

    // Placa rostral entre los ojos
    const rg = new THREE.SphereGeometry(1, 12, 8);
    rg.scale(L * 0.035, H * 0.04, H * 0.12);
    const rostral = mesh(rg, this.mats, solid(0x3aa070));
    rostral.position.copy(at(0.985, 0.18));
    this.body.add(rostral);
    // Ojos de seta en pedúnculo, con la franja central
    for (const s of [1, -1]) {
      const eg = new THREE.Group();
      eg.position.copy(at(0.97, 0.16, s * 0.12));
      eg.rotation.set(s * -0.35, 0, -0.25);
      const st = mesh(new THREE.CylinderGeometry(H * 0.06, H * 0.08, H * 0.26, 10), this.mats, solid(0x3a9a6a));
      st.position.y = H * 0.13;
      eg.add(st);
      const e = new THREE.SphereGeometry(H * 0.17, 18, 14);
      e.scale(1.15, 0.85, 1.15);
      const eye = mesh(e, this.mats, (_x, y) => {
        const yy = y / (H * 0.17 * 0.85);
        if (Math.abs(yy) < 0.14) return col(0x24304a); // franja media
        if (Math.abs(yy) < 0.22) return col(0xd8f0a0);
        return yy > 0 ? col(0x40c8a0) : col(0x2a98b0);
      });
      eye.position.y = H * 0.36;
      eg.add(eye);
      const pupil = mesh(new THREE.SphereGeometry(H * 0.045, 8, 6), this.mats, solid(0x0a0e14));
      pupil.position.set(H * 0.12, H * 0.36, s * H * 0.08);
      eg.add(pupil);
      this.body.add(eg);
      this.eyes.push(eg);
    }
    // Escamas antenales: paletas ovaladas, naranjas con borde rojo, abiertas hacia los lados
    for (const s of [1, -1]) {
      const sg = new THREE.SphereGeometry(1, 18, 12);
      sg.scale(L * 0.065, H * 0.12, H * 0.02);
      sg.translate(L * 0.06, 0, 0);
      const sc = mesh(sg, this.mats, (x, y) => {
        const d = Math.hypot((x - L * 0.06) / (L * 0.065), y / (H * 0.12));
        return d > 0.84 ? col(0xe0303a) : col(0xff9a34).lerp(col(0xffe090), (1 - d) * 0.8);
      });
      sc.position.copy(at(0.95, 0.02, s * 0.32));
      sc.rotation.set(0, s * -0.5, 0.3);
      this.body.add(sc);
    }
    // Anténulas: tres látigos por lado, con bandas
    for (const s of [1, -1]) {
      for (let k = 0; k < 3; k++) {
        const al = L * (0.2 + k * 0.05);
        const ag = new THREE.CylinderGeometry(H * 0.012, H * 0.028, al, 5);
        ag.translate(0, al / 2, 0);
        const an = mesh(ag, this.mats, (_x, y) => (Math.floor(y / (H * 0.07)) % 2 ? col(0xfff0d0) : col(0xe0402a)));
        an.position.copy(at(0.99, 0.1, s * 0.06));
        an.rotation.set(s * (0.15 + k * 0.18), 0, -0.95 + k * 0.18);
        this.body.add(an);
      }
    }
    // Mazos: mero grueso hacia delante y abajo, «codo» abultado (talón del dáctilo) y propodio doblado hacia atrás
    for (const s of [1, -1]) {
      const merus = new THREE.Group();
      merus.position.copy(at(0.82, -0.36, s * 0.36));
      const mg = new THREE.SphereGeometry(1, 16, 12);
      mg.scale(L * 0.115, H * 0.14, H * 0.11);
      mg.translate(L * 0.115, 0, 0);
      merus.add(mesh(mg, this.mats, (x, y, z) => {
        if (noise(x * 0.4, y * 0.4 + z * 0.3, 1.1) > 0.45) return col(0xffffff);
        return col(0xe8384a).lerp(col(0xff9a5a), sstep(-H * 0.05, H * 0.12, y));
      }));
      const fore = new THREE.Group();
      fore.position.x = L * 0.22;
      // Codo: el mazo
      const kg = new THREE.SphereGeometry(H * 0.14, 18, 14);
      kg.scale(1.1, 1, 0.95);
      fore.add(mesh(kg, this.mats, (x, y) => (x > H * 0.09 ? col(0xe8303a) : y > H * 0.06 ? col(0xfff2ea) : col(0xffc8c0))));
      // Propodio pálido con su fila de espinas, plegado hacia atrás
      const pg = new THREE.SphereGeometry(1, 14, 10);
      pg.scale(L * 0.09, H * 0.08, H * 0.08);
      pg.translate(L * 0.09, 0, 0);
      fore.add(mesh(pg, this.mats, (x) => (Math.sin(x * 0.9) > 0.7 ? col(0xe8506a) : col(0xffd8d0))));
      merus.add(fore);
      this.body.add(merus);
      this.clubs.push({ merus, fore });
    }
    // Patas marchadoras: tres pares finos, rojos con bandas, dobladas
    for (let k = 0; k < 3; k++) {
      for (const s of [1, -1]) {
        const lg = new THREE.Group();
        lg.position.copy(at(0.6 + k * 0.035, -0.3, s * 0.4));
        const up = mesh(new THREE.CylinderGeometry(H * 0.022, H * 0.03, H * 0.22, 6), this.mats, (_x, y) => (Math.abs(y) < H * 0.03 ? col(0xfff0d0) : col(0xd8302e)));
        up.position.set(-H * 0.03, -H * 0.1, 0);
        up.rotation.z = -0.35;
        lg.add(up);
        const lo = mesh(new THREE.CylinderGeometry(H * 0.014, H * 0.022, H * 0.2, 6), this.mats, solid(0xe8503a));
        lo.position.set(-H * 0.02, -H * 0.27, 0);
        lo.rotation.z = 0.4;
        lg.add(lo);
        lg.rotation.x = s * 0.25;
        this.body.add(lg);
        this.legs.push(lg);
      }
    }
    // Pleópodos: paletas planas bajo el abdomen (se ve el fleco)
    for (let k = 0; k < 5; k++) {
      const pg = new THREE.SphereGeometry(1, 10, 6);
      pg.scale(L * 0.028, H * 0.045, H * 0.3);
      pg.translate(0, -H * 0.02, 0);
      const pl = mesh(pg, this.mats, (_x, y) => (y < -H * 0.04 ? col(0xd85a2a) : col(0xc87a3a)));
      pl.position.copy(at(0.47 - k * 0.085, -0.25));
      this.body.add(pl);
      this.pleo.push(pl);
    }
    // Espinas (carenas) del sexto segmento del abdomen, justo antes de la cola
    for (const z of [-0.2, 0, 0.2]) {
      const cg2 = new THREE.ConeGeometry(H * 0.035, H * 0.12, 5);
      cg2.rotateZ(Math.PI / 2 + 0.5);
      const sp = mesh(cg2, this.mats, solid(0xffc040));
      sp.position.copy(at(0.035, 0.2, z));
      this.body.add(sp);
    }
    // Abanico de la cola, algo inclinado para que se vea desde el lado
    this.fan.position.copy(at(0.035, 0));
    this.fan.rotation.x = 0.75;
    const tShape = new THREE.Shape();
    tShape.moveTo(0, -H * 0.3);
    tShape.lineTo(-L * 0.1, -H * 0.3);
    for (let k = 0; k <= 6; k++) {
      // Borde trasero con espinas
      const zz = -H * 0.3 + (k / 6) * H * 0.6;
      tShape.lineTo(-L * 0.14 - (k % 2 ? L * 0.03 : 0), zz);
    }
    tShape.lineTo(-L * 0.1, H * 0.3);
    tShape.lineTo(0, H * 0.3);
    tShape.lineTo(0, -H * 0.3);
    const tg = new THREE.ShapeGeometry(tShape);
    const telson = mesh(tg, this.mats, (x, y) => {
      if (Math.abs(y) < H * 0.05) return col(0x1e5a32); // quilla
      if (x < -L * 0.12) return col(0xffc040);
      return col(0x3aa858).lerp(col(0x90d050), Math.abs(y) / (H * 0.3) * 0.5);
    }, THREE.DoubleSide);
    telson.rotation.x = -Math.PI / 2;
    this.fan.add(telson);
    const uShape = new THREE.Shape();
    uShape.ellipse(0, 0, L * 0.1, H * 0.13, 0, Math.PI * 2, false, 0);
    for (const s of [1, -1]) {
      for (const k of [0, 1]) {
        const ug = new THREE.ShapeGeometry(uShape, 16);
        ug.translate(-L * 0.09, 0, 0);
        const u = mesh(ug, this.mats, (x) => {
          const t = -x / (L * 0.19);
          if (t > 0.78) return col(0xe8302a);
          if (t > 0.42) return k ? col(0x3a5ae8) : col(0x6a40c8);
          return col(0xffb030);
        }, THREE.DoubleSide);
        u.rotation.set(-Math.PI / 2, 0, s * (0.45 + k * 0.4));
        u.position.set(-L * 0.01, -H * 0.02 * k, s * H * 0.15);
        this.fan.add(u);
      }
    }
    this.body.add(this.fan);
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    this.f.apply(this.obj, p, dt);
    const charge = p.mouth;
    const punch = p.extend;
    for (const c of this.clubs) {
      // Plegado en V: mero hacia delante y abajo, propodio doblado hacia atrás bajo él
      c.merus.rotation.z = punch > 0 ? -0.2 + punch * 0.3 : -0.72 + charge * 0.25;
      c.fore.rotation.z = punch > 0 ? Math.PI * 0.85 * (1 - punch) : Math.PI * 0.82 + charge * 0.12;
    }
    this.pleo.forEach((q, i) => (q.rotation.z = Math.sin(p.phase * 6 - i * 0.9) * 0.45));
    this.legs.forEach((l, i) => (l.rotation.z = Math.sin(p.phase * 2.5 + i) * 0.12));
    this.eyes.forEach((e, i) => (e.rotation.y = Math.sin(p.phase * 0.6 + i * 2.1) * 0.4));
    this.fan.rotation.z = Math.sin(p.phase * 1.4) * 0.1;
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ================================================================ nutria marina

/**
 * Nutria marina (Enhydra lutris) flotando boca arriba, como se la ve siempre en el agua:
 * - cuerpo largo de comadreja, recto y peludo, marrón oscuro con el vientre algo más claro y el pecho canoso;
 * - cola gruesa y plana como un remo, de punta redondeada, estirada hacia atrás;
 * - cabeza redonda y canosa algo levantada, de frente ancha, hocico corto con dos almohadillas de bigotes abultadas,
 *   nariz negra grande, ojos pequeños y brillantes y orejitas redondas;
 * - patas traseras anchas y palmeadas hacia abajo y atrás; manitas colgando bajo el pecho con una piedra.
 * mouth: levanta la piedra para lanzarla; extend > 0.5: ya la ha lanzado.
 */
export class SeaOtterModel implements Model3D {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private arms: THREE.Group[] = [];
  private feet: THREE.Group[] = [];
  private stone: THREE.Mesh;
  private stoneBase = new THREE.Vector3();
  private head = new THREE.Group();
  private tail!: THREE.Mesh;
  private tailBase!: Float32Array;
  private tailLen = 1;
  private mats: THREE.MeshToonMaterial[] = [];
  private f = new Facing();
  private H: number;
  constructor(def: EnemyDef) {
    // Con la cola larga, a esta escala ocupa más o menos la caja de choque del enemigo
    const L = def.len * 0.95;
    const H = (this.H = def.h * 0.95);
    this.obj.add(this.body);
    const BACK = col(0x3a2416);
    const FUR = col(0x55361f);
    const FUR2 = col(0x6e4a2e);
    const GREY = col(0xd8c8aa);
    const CREAM = col(0xf2e8d4);
    const furColor = (u: number, yn: number, zn: number) => {
      const c = BACK.clone().lerp(FUR, sstep(-0.7, 0.1, yn)).lerp(FUR2, sstep(0.3, 1, yn) * 0.55);
      // Pelo canoso a motas finas
      if (noise(u * 22, yn * 4 + zn * 5, 2.4) > 0.5) c.lerp(col(0x9a7a58), 0.25);
      return c;
    };
    // Tronco: de la grupa (u=0) al cuello (u=1). El vientre mira hacia arriba
    const TL = L * 0.72;
    const tx = -L * 0.005;
    const prof = keyed([[0, 0.05, 0.1, 0.16], [0.05, 0.05, 0.17, 0.25], [0.12, 0.06, 0.29, 0.37], [0.2, 0.06, 0.37, 0.43], [0.4, 0.07, 0.42, 0.46], [0.7, 0.07, 0.4, 0.44], [0.88, 0.06, 0.33, 0.36], [1, 0.05, 0.27, 0.29]]);
    const g = loft(TL, H, prof, (u, yn, zn) => furColor(u, yn, zn).lerp(GREY, sstep(0.74, 1, u) * (0.45 + 0.55 * sstep(-0.3, 0.6, yn))), 60, 26);
    const trunk = mesh(g, this.mats);
    trunk.position.x = tx;
    this.body.add(trunk);
    // Posición x a lo largo del cuerpo (misma escala que antes: 0 = punta de la antigua cola, 1 = cuello)
    const tAt = (u: number) => -L * 0.12 + L * 0.95 * (u - 0.5);
    // Cola: pieza aparte, larga, gruesa y plana como un remo; se dobla y ondula al nadar
    const TaL = L * 0.56;
    const tprof = keyed([[0, 0.02, 0.03, 0.06], [0.04, 0.02, 0.06, 0.12], [0.15, 0.02, 0.075, 0.16], [0.6, 0.03, 0.09, 0.18], [0.86, 0.04, 0.12, 0.2], [1, 0.05, 0.16, 0.24]]);
    const tg = loft(TaL, H, tprof, (u, yn, zn) => furColor(u, yn, zn).multiplyScalar(0.92), 40, 18);
    tg.translate(-TaL / 2, 0, 0);
    this.tail = mesh(tg, this.mats);
    this.tail.position.set(tx - TL / 2 + H * 0.35, H * 0.01, 0);
    this.tailBase = Float32Array.from(tg.attributes.position.array as Float32Array);
    this.tailLen = TaL;
    this.body.add(this.tail);
    // Cabeza: redonda, de frente ancha, algo levantada mirando hacia delante
    this.head.position.set(tx + TL / 2 + H * 0.3, H * 0.16, 0);
    this.head.rotation.z = 0.3;
    this.body.add(this.head);
    const hg = new THREE.SphereGeometry(H * 0.38, 22, 18);
    hg.scale(1.05, 0.9, 1.1);
    this.head.add(mesh(hg, this.mats, (x, y) => {
      let c = GREY.clone().lerp(col(0xb09a7a), sstep(0, -H * 0.35, x) * 0.5);
      if (y < -H * 0.18) c.lerp(col(0x9a8264), 0.3);
      return c;
    }));
    // Almohadillas de los bigotes, abultadas, y barbilla
    for (const s of [1, -1]) {
      const pg = new THREE.SphereGeometry(H * 0.15, 14, 12);
      pg.scale(1.1, 0.9, 1);
      const pad = mesh(pg, this.mats, () => CREAM.clone());
      pad.position.set(H * 0.3, -H * 0.08, s * H * 0.11);
      this.head.add(pad);
    }
    const cg = new THREE.SphereGeometry(H * 0.13, 12, 10);
    const chin = mesh(cg, this.mats, () => CREAM.clone().lerp(GREY, 0.3));
    chin.position.set(H * 0.2, -H * 0.2, 0);
    this.head.add(chin);
    // Nariz negra grande, encima de las almohadillas
    const ng = new THREE.SphereGeometry(H * 0.1, 14, 10);
    ng.scale(0.8, 0.75, 1.3);
    const nose = mesh(ng, this.mats, solid(0x16100c));
    nose.position.set(H * 0.43, H * 0.03, 0);
    this.head.add(nose);
    for (const s of [1, -1]) {
      // Ojos pequeños, negros y brillantes, algo adelantados
      const eye = mesh(new THREE.SphereGeometry(H * 0.065, 12, 10), this.mats, solid(0x0c0906));
      eye.position.set(H * 0.24, H * 0.13, s * H * 0.25);
      this.head.add(eye);
      const shine = mesh(new THREE.SphereGeometry(H * 0.022, 6, 4), this.mats, solid(0xffffff));
      shine.position.set(H * 0.28, H * 0.16, s * H * 0.29);
      this.head.add(shine);
      // Orejitas redondas, pequeñas
      const eg = new THREE.SphereGeometry(H * 0.065, 10, 8);
      eg.scale(0.8, 1, 0.6);
      const ear = mesh(eg, this.mats, solid(0x4a3424));
      ear.position.set(-H * 0.14, H * 0.24, s * H * 0.3);
      this.head.add(ear);
      // Bigotes blancos desde las almohadillas
      for (let w = 0; w < 5; w++) {
        const wl = H * (0.4 + w * 0.03);
        const wg = new THREE.CylinderGeometry(H * 0.005, H * 0.01, wl, 3);
        wg.translate(0, wl / 2, 0);
        const wh = mesh(wg, this.mats, solid(0xfffaf0));
        wh.position.set(H * 0.36, -H * 0.1 + w * H * 0.025, s * H * 0.2);
        wh.rotation.set(s * (1.3 + w * 0.07), 0, -0.4 + w * 0.15);
        this.head.add(wh);
      }
      // Patas traseras: anchas y palmeadas, con los dedos marcados, hacia abajo y atrás
      const ft = new THREE.Group();
      ft.position.set(tAt(0.33), -H * 0.2, s * H * 0.27);
      const lg = new THREE.CylinderGeometry(H * 0.08, H * 0.1, H * 0.18, 8);
      lg.translate(0, H * 0.09, 0);
      ft.add(mesh(lg, this.mats, () => FUR.clone()));
      const fs = new THREE.SphereGeometry(1, 18, 12);
      fs.scale(H * 0.2, H * 0.26, H * 0.045);
      fs.translate(0, H * 0.4, 0);
      ft.add(mesh(fs, this.mats, (x, y) => {
        // Cuatro dedos marcados hacia la punta, con la membrana entre ellos algo más clara
        const toe = Math.cos((x / (H * 0.2)) * Math.PI * 2.2);
        if (y > H * 0.48 && toe > 0.3) return col(0x1a110a);
        return col(0x2e1f14).lerp(col(0x4a3424), sstep(H * 0.35, H * 0.2, y));
      }));
      ft.rotation.set(s * -0.35, 0, Math.PI - 1.15);
      this.body.add(ft);
      this.feet.push(ft);
      // Brazos cortos del hombro a la piedra (se orientan solos hacia ella), con manitas
      const arm = new THREE.Group();
      arm.position.set(tAt(0.86), -H * 0.18, s * H * 0.3);
      const ag = new THREE.CylinderGeometry(H * 0.075, H * 0.095, 1, 10);
      ag.translate(0, 0.5, 0);
      const limb = mesh(ag, this.mats, () => FUR.clone().lerp(GREY, 0.25));
      arm.add(limb);
      const pwg = new THREE.SphereGeometry(H * 0.09, 12, 10);
      pwg.scale(1, 0.85, 1);
      const pw = mesh(pwg, this.mats, solid(0x2e1f14));
      arm.add(pw);
      arm.userData = { limb, pw, side: s };
      this.body.add(arm);
      this.arms.push(arm);
    }
    // Piedra en las manitas, bajo el pecho
    this.stone = mesh(new THREE.IcosahedronGeometry(H * 0.16, 1), this.mats, (x, y) => (noise(x * 0.3, y * 0.3) > 0.3 ? col(0x6e737a) : col(0x9aa0a8)));
    // Las manitas cuelgan bajo el pecho con la piedra
    const [cy, hh] = prof(0.72);
    this.stoneBase.set(tAt(0.86) + H * 0.12, H * (cy - hh * 0.92) - H * 0.2, 0);
    this.stone.position.copy(this.stoneBase);
    this.body.add(this.stone);
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    this.f.apply(this.obj, p, dt, 0.45, Math.sin(p.phase * 0.5) * 0.1);
    const H = this.H;
    this.body.position.y = Math.sin(p.phase * 1.1) * 2;
    this.head.rotation.z = 0.3 + Math.sin(p.phase * 0.7) * 0.05;
    const lift = p.mouth;
    const thrown = p.extend >= 0.5;
    this.stone.visible = !thrown;
    this.stone.position.copy(this.stoneBase).add(new THREE.Vector3(-lift * H * 0.35, -lift * H * 0.1, 0));
    // Cada manita va a un lado de la piedra (o al pecho si ya la lanzó)
    this.arms.forEach((a, i) => {
      const { limb, pw, side } = a.userData as { limb: THREE.Mesh; pw: THREE.Mesh; side: number };
      const target = thrown
        ? this.stoneBase.clone().add(new THREE.Vector3(H * 0.05, H * 0.05, side * H * 0.16))
        : this.stone.position.clone().add(new THREE.Vector3(H * 0.02, -H * 0.02, side * H * 0.15));
      target.y += Math.sin(p.phase * 1.4 + i) * H * 0.02;
      const d = target.sub(a.position);
      limb.scale.set(1, d.length(), 1);
      limb.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
      pw.position.copy(d);
    });
    this.feet.forEach((ft, i) => (ft.rotation.z = Math.PI - 1.15 + Math.sin(p.phase * 1.6 + i * 1.5) * 0.2));
    // Cola flexible: cae un poco, levanta la punta y ondula como un remo blando
    const pos = this.tail.geometry.attributes.position as THREE.BufferAttribute;
    const b = this.tailBase;
    for (let i = 0; i < pos.count; i++) {
      const x = b[i * 3];
      const t = Math.min(1, Math.max(0, -x / this.tailLen));
      const bend = -H * 0.25 * t + H * 0.36 * t * t + Math.sin(p.phase * 1.5 - t * 3.2) * H * 0.32 * t * t;
      pos.setXYZ(i, x, b[i * 3 + 1] + bend, b[i * 3 + 2]);
    }
    pos.needsUpdate = true;
    this.tail.geometry.computeVertexNormals();
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ================================================================ pulpos

export type OctoVariant = 'blueRing' | 'giant';

/**
 * Pulpo de cuerpo único: manto en forma de saco que se inclina hacia atrás, cabeza con ojos de pupila horizontal,
 * sifón y ocho brazos con ventosas que salen en estrella y se enroscan en la punta.
 * blueRing: pequeño, ocre con anillos azules eléctricos rodeados de negro (el aviso de su veneno).
 * giant: grande, rojo oscuro con papilas y manchas claras, brazos largos.
 * extend: agarre (los brazos se lanzan hacia delante).
 */
export class OctopusModel implements Model3D {
  readonly obj = new THREE.Group();
  private arms: Tubes;
  private mantle = new THREE.Group();
  private mats: THREE.MeshToonMaterial[] = [];
  private f = new Facing();
  private L: number;
  private H: number;
  constructor(def: EnemyDef, private v: OctoVariant) {
    const giant = v === 'giant';
    this.L = def.len * (giant ? 1.0 : 1.25);
    const H = (this.H = def.h * (giant ? 1.0 : 1.2));
    const SKIN = col(giant ? 0xa83a26 : 0xd9b048);
    const SKIN2 = col(giant ? 0xd8703a : 0xf0d27a);
    const DARK = col(giant ? 0x5a1a12 : 0x6a4a18);
    const PALE = col(giant ? 0xf0b8a0 : 0xf8e6b0);
    const RING = col(0x38dcff);
    // Anillos: centros repartidos por el manto (u, ángulo)
    const centers: [number, number][] = [];
    const hash = (n: number) => frac(Math.sin(n) * 43758.5453);
    for (let i = 0; i < 40 && centers.length < 18; i++) {
      const cu = 0.32 + hash(i * 12.99 + 1) * 0.6;
      const ca = (hash(i * 78.23 + 7) - 0.5) * Math.PI * 2.2; // sobre todo en la cara que se ve
      if (centers.some(([u2, a2]) => Math.hypot((u2 - cu) * 3, (a2 - ca) * 0.9) < 0.42)) continue;
      centers.push([cu, ca]);
    }
    const skin = (u: number, yn: number, zn: number) => {
      const a = Math.atan2(yn, zn);
      let c = SKIN.clone().lerp(SKIN2, sstep(-0.2, 0.8, noise(u * 5, a, 1.3)) * 0.55);
      if (giant) {
        const sp = Math.sin(u * 40) * Math.sin(a * 7);
        if (sp > 0.7) c = PALE.clone().lerp(SKIN2, 0.5);
        else if (noise(u * 4, a, 0.8) < -0.45) c.lerp(DARK, 0.5);
      } else if (noise(u * 6, a * 2, 1.4) > 0.55) c.lerp(DARK, 0.25);
      return c;
    };
    // Manto + cabeza a lo largo de un eje: u=0 base de los brazos → u=1 punta del manto
    const ML = H * (giant ? 1.25 : 1.15);
    const prof = keyed([[0, 0, 0.36, 0.38], [0.1, 0, 0.42, 0.48], [0.2, 0, 0.36, 0.4], [0.28, 0, 0.34, 0.36], [0.5, 0, 0.5, 0.46], [0.74, 0, 0.5, 0.44], [0.92, 0, 0.32, 0.28], [1, 0, 0.06, 0.06]]);
    const profP = (u: number): [number, number, number] => {
      const [cy, hh, hw] = prof(u);
      return giant ? [cy, hh, hw] : [cy, hh, hw];
    };
    const mg = loft(ML, H, profP, skin, 90, 56);
    if (giant) {
      // Papilas: pequeños bultos en la piel
      const p = mg.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const z = p.getZ(i);
        const n = noise(x * 0.25, Math.atan2(y, z) * 3, 2.5);
        const k = n > 0.6 ? 1.05 : 1;
        p.setXYZ(i, x, y * k, z * k);
      }
      mg.computeVertexNormals();
    }
    mg.translate(ML / 2, 0, 0);
    this.mantle.add(mesh(mg, this.mats));
    if (!giant) {
      // Anillos azules de verdad sobre el manto: aro azul eléctrico con borde negro
      for (const [cu, ca] of centers) {
        const [, hh, hw] = profP(cu);
        const yn = Math.sin(ca);
        const zn = Math.cos(ca);
        const pos = new THREE.Vector3(ML * cu, H * yn * hh * (yn < 0 ? 0.92 : 1), H * zn * hw);
        const nrm = new THREE.Vector3(0, yn / hh, zn / hw).normalize();
        const R = H * (0.07 + frac(cu * 7.3) * 0.03);
        const ringG = new THREE.Group();
        // Un solo aro: borde negro por dentro y por fuera, azul eléctrico en medio
        const ring = mesh(new THREE.RingGeometry(R * 0.45, R * 1.4, 32, 4), this.mats, (x, y) => {
          const d = Math.hypot(x, y) / R;
          return d > 0.68 && d < 1.15 ? RING.clone() : col(0x0e1218);
        }, THREE.DoubleSide);
        ringG.add(ring);
        ringG.position.copy(pos).addScaledVector(nrm, R * 0.15);
        ringG.updateMatrixWorld();
        ringG.lookAt(pos.clone().sub(nrm));
        this.mantle.add(ringG);
      }
    }
    // Ojos con pupila horizontal sobre el abultamiento de la cabeza
    for (const s of [1, -1]) {
      const eg = new THREE.SphereGeometry(H * 0.13, 16, 12);
      // Pupila horizontal en la cara que mira hacia fuera, con un párpado del color de la piel encima
      const eye = mesh(eg, this.mats, (x, y, z) => {
        if (y > H * 0.07) return SKIN.clone().multiplyScalar(0.9);
        if (z * s > H * 0.04 && Math.abs(y + H * 0.005) < H * 0.03 && Math.abs(x) < H * 0.09) return col(0x0c0c10);
        return col(giant ? 0xf0c040 : 0xf8e070);
      });
      eye.position.set(ML * 0.1, H * 0.08, s * H * 0.42);
      this.mantle.add(eye);
      const bg = new THREE.SphereGeometry(H * 0.07, 8, 6);
      bg.scale(1, 1.6, 1);
      const brow = mesh(bg, this.mats, () => SKIN.clone().multiplyScalar(0.85));
      brow.position.set(ML * 0.12, H * 0.27, s * H * 0.4);
      this.mantle.add(brow);
    }
    // Sifón
    const sg = new THREE.CylinderGeometry(H * 0.06, H * 0.09, H * 0.28, 8);
    sg.rotateZ(Math.PI / 2);
    const siph = mesh(sg, this.mats, () => SKIN.clone().lerp(PALE, 0.3));
    siph.position.set(ML * 0.2, -H * 0.12, H * 0.42);
    siph.rotation.y = 0.6;
    this.mantle.add(siph);
    // El manto se inclina hacia atrás y arriba
    this.mantle.rotation.z = 2.05;
    this.mantle.position.set(0, H * 0.05, 0);
    this.obj.add(this.mantle);
    // Base de los brazos (donde se juntan bajo la cabeza)
    const bg2 = new THREE.SphereGeometry(1, 18, 12);
    bg2.scale(H * 0.42, H * 0.26, H * 0.42);
    this.obj.add(mesh(bg2, this.mats, (_x, y) => (y < 0 ? PALE.clone().lerp(SKIN, 0.4) : SKIN.clone())));
    // Brazos
    const amat = vcMat();
    this.mats.push(amat);
    const segs = 36;
    this.arms = new Tubes(8, segs, 12, (t) => H * (giant ? 0.15 : 0.13) * (1 - t * 0.88) + 0.5, (t, i, a) => {
      const under = Math.sin(a) < -0.25;
      if (under) {
        // Ventosas: puntos claros en la cara inferior
        return Math.sin(t * (giant ? 70 : 50)) > 0.2 ? PALE.clone() : PALE.clone().lerp(SKIN, 0.4);
      }
      let c = SKIN.clone().lerp(SKIN2, 0.3 * Math.sin(t * 9 + i));
      if (!giant) {
        const band = frac(t * 7 + i * 0.37);
        if (band > 0.3 && band < 0.6) c = RING.clone();
        else if ((band > 0.2 && band <= 0.3) || (band >= 0.6 && band < 0.7)) c = col(0x10141a);
      } else if (noise(t * 12, i, 1.5) > 0.6) c = PALE.clone().lerp(SKIN2, 0.5);
      return c;
    }, amat);
    this.obj.add(this.arms.mesh);
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    this.f.apply(this.obj, p, dt, 0.4);
    const L = this.L;
    const H = this.H;
    const giant = this.v === 'giant';
    const grab = p.extend;
    const pulse = Math.sin(p.phase * 0.7);
    this.mantle.scale.set(1 + pulse * 0.04, 1 - pulse * 0.05, 1 - pulse * 0.05);
    const spines: THREE.Vector3[][] = [];
    for (let i = 0; i < 8; i++) {
      // Reparto en estrella alrededor del cuerpo (dos brazos delante, dos detrás y los demás a los lados)
      const th = ((i + 0.5) / 8) * Math.PI * 2 + 0.2;
      const len = L * (giant ? 1.2 : 1.05) * (1 + ((i * 7) % 3) * 0.07);
      // Cada brazo es una «tortuga» en su plano vertical (distancia radial, altura): baja abriéndose y la punta
      // se enrosca hacia fuera y arriba. Luego ese plano se gira alrededor del cuerpo.
      const cs = Math.cos(th);
      const sn = Math.sin(th);
      const back = -0.35; // los brazos se van un poco hacia atrás (nadando)
      let r = H * 0.3;
      let y = -H * 0.12;
      let head = -1.05 + Math.sin(p.phase * 0.9 + i) * 0.08;
      const step = len / 36;
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= 36; s++) {
        const t = s / 36;
        const g = grab;
        const px = r * cs * (1 - g) + g * (H * 0.3 + len * t * 0.9) + back * len * t * (1 - g) * 0.5;
        const pz = r * sn * (1 - g * 0.8);
        pts.push(new THREE.Vector3(px, y * (1 - g * 0.7), pz));
        const k = t < 0.45 ? 0.6 : 0.6 + ((t - 0.45) / 0.55) ** 1.6 * 9;
        head += (k / len) * step + Math.sin(p.phase * 1.3 + t * 6 + i * 1.7) * 0.03;
        r += Math.cos(head) * step;
        y += Math.sin(head) * step;
      }
      spines.push(pts);
    }
    this.arms.set(spines);
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ================================================================ pulpo de anillos azules

/**
 * Pulpo de anillos azules (Hapalochlaena lunulata): pequeño, ocre amarillento y lleno de anillos (azul iridiscente
 * con borde negro, cada uno sobre una mancha parda) en el manto y en los brazos. Manto liso en forma de huevo,
 * ojos sobre dos bultos con pupila horizontal, brazos cortos y fuertes con las puntas enroscadas.
 * Los anillos están pintados en la propia piel (no sobresalen). Encima va una copia exacta de la piel que solo suma
 * luz en los anillos: brillan suave en reposo y se encienden al ir a atacar (mouth) o al destellar (flash).
 * extend: agarre (los brazos se lanzan hacia delante).
 */
export class BlueRingOctopusModel implements Model3D {
  readonly obj = new THREE.Group();
  private arms: Tubes;

  private mantle = new THREE.Group();
  private mats: THREE.MeshToonMaterial[] = [];
  private glowMat: THREE.MeshBasicMaterial;
  private f = new Facing();
  private L: number;
  private H: number;
  constructor(def: EnemyDef) {
    const L = (this.L = def.len * 1.15);
    const H = (this.H = def.h * 1.15);
    const SKIN = col(0xd6b45a);
    const SKIN2 = col(0xecd48a);
    const PATCH = col(0x8a5a22);
    const PALE = col(0xf6e6b4);
    const BLUE = col(0x1a88d8);
    const BLACK = col(0x07090c);
    const GLOW = col(0x30b8ff);
    const NONE = col(0x000000);
    this.glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, side: THREE.DoubleSide });
    /** Anillo a una distancia d (en píxeles) de su centro, de radio R: 0 fuera, 1 mancha, 2 borde negro, 3 azul, 4 centro. */
    const ringZone = (d: number, R: number) => (d > R * 1.95 ? 0 : d > R * 1.28 ? 1 : d > R * 1.02 ? 2 : d > R * 0.5 ? 3 : 4);
    const hash = (n: number) => frac(Math.sin(n) * 43758.5453);
    // Manto liso en forma de huevo; u=0 base de los brazos → u=1 punta del manto
    const ML = H * 1.05;
    const prof = keyed([[0, 0, 0.3, 0.32], [0.1, 0, 0.36, 0.42], [0.2, 0, 0.32, 0.36], [0.3, 0, 0.36, 0.38], [0.55, 0, 0.46, 0.43], [0.78, 0, 0.42, 0.38], [0.94, 0, 0.24, 0.22], [1, 0, 0.05, 0.05]]);
    // Centros de los anillos (u, ángulo, radio en píxeles), separados entre sí en distancia real sobre la piel
    const surf = (u1: number, a1: number, u2: number, a2: number) => {
      const [, hh, hw] = prof((u1 + u2) / 2);
      const da = Math.atan2(Math.sin(a1 - a2), Math.cos(a1 - a2));
      return Math.hypot((u1 - u2) * ML, da * H * (hh + hw) * 0.5);
    };
    const centers: [number, number, number][] = [];
    for (let i = 0; i < 400 && centers.length < 40; i++) {
      const cu = 0.26 + hash(i * 12.99 + 3) * 0.68;
      const ca = (hash(i * 78.23 + 11) - 0.5) * Math.PI * 2;
      const R = H * (0.05 + hash(i * 5.1 + 2) * 0.022);
      if (centers.some(([u2, a2, R2]) => surf(cu, ca, u2, a2) < (R + R2) * 1.75)) continue;
      centers.push([cu, ca, R]);
    }
    const mantleZone = (u: number, a: number) => {
      let z = 0;
      for (const [cu, ca, R] of centers) z = Math.max(z, ringZone(surf(u, a, cu, ca), R));
      return z;
    };
    const skinAt = (u: number, a: number, yn: number) => {
      const c = SKIN.clone().lerp(SKIN2, ramp(0.2, 1, noise(u * 4, a, 0.9)) * 0.5);
      if (yn < -0.6 && u < 0.25) c.lerp(PALE, 0.4);
      return c;
    };
    const paintZone = (z: number, base: THREE.Color) => (z === 1 ? base.clone().lerp(PATCH, 0.8) : z === 2 ? BLACK.clone() : z === 3 ? BLUE.clone() : z === 4 ? base.clone().lerp(PATCH, 0.35) : base);
    const mg = loft(ML, H, prof, (u, yn, zn) => {
      const a = Math.atan2(yn, zn);
      return paintZone(mantleZone(u, a), skinAt(u, a, yn));
    }, 200, 150);
    mg.translate(ML / 2, 0, 0);
    this.mantle.add(mesh(mg, this.mats));
    // Copia exacta de la piel que solo suma luz en los anillos
    const gg = mg.clone();
    paint(gg, () => NONE);
    {
      // Vuelve a pintar por vértice usando las mismas coordenadas (u, ángulo) de la malla
      const rings = 200;
      const sides = 150;
      const c = gg.attributes.color as THREE.BufferAttribute;
      for (let r = 0; r <= rings; r++) {
        for (let k = 0; k < sides; k++) {
          const ang = (k / sides) * Math.PI * 2;
          const a = Math.atan2(Math.sin(ang), Math.cos(ang));
          const z = mantleZone(r / rings, a);
          const g = z === 3 ? GLOW : NONE;
          c.setXYZ(r * sides + k, g.r, g.g, g.b);
        }
      }
    }
    const mGlow = new THREE.Mesh(gg, this.glowMat);
    mGlow.frustumCulled = false;
    this.mantle.add(mGlow);
    // Ojos sobre bultos, con pupila horizontal
    for (const s of [1, -1]) {
      const bg = new THREE.SphereGeometry(H * 0.15, 14, 12);
      const bump = mesh(bg, this.mats, () => SKIN.clone().multiplyScalar(0.95));
      bump.position.set(ML * 0.12, H * 0.12, s * H * 0.36);
      this.mantle.add(bump);
      const eg = new THREE.SphereGeometry(H * 0.11, 16, 12);
      const eye = mesh(eg, this.mats, (x, y, z) => {
        if (z * s > H * 0.03 && Math.abs(y) < H * 0.025 && Math.abs(x) < H * 0.08) return col(0x0c0c10);
        return col(0xe8c860).lerp(col(0xb08a30), ramp(H * 0.05, -H * 0.1, y));
      });
      eye.position.set(ML * 0.12, H * 0.12, s * H * 0.44);
      this.mantle.add(eye);
    }
    this.mantle.rotation.z = 2.05;
    this.mantle.position.set(0, H * 0.05, 0);
    this.obj.add(this.mantle);
    // Base de los brazos
    const bg2 = new THREE.SphereGeometry(1, 18, 12);
    bg2.scale(H * 0.38, H * 0.24, H * 0.38);
    this.obj.add(mesh(bg2, this.mats, (_x, y) => (y < 0 ? PALE.clone().lerp(SKIN, 0.4) : SKIN.clone())));
    // Brazos: anillos pintados en la piel (dos filas alternas por la cara de fuera), ventosas claras debajo
    const SEGS = 90;
    const SIDES = 36;
    const armR = (t: number) => H * 0.14 * (1 - t * 0.85) + 0.5;
    const armLen = (i: number) => L * 0.82 * (1 + ((i * 7) % 3) * 0.06);
    const armZone = (t: number, i: number, a: number) => {
      const len = armLen(i);
      let z = 0;
      // Una fila de anillos por la cara de fuera, alternando un poco a cada lado
      for (let k = 0; k < 6; k++) {
        const ct = 0.1 + k * 0.135;
        const ca = -Math.PI / 2 + (k % 2 ? 0.5 : -0.5);
        const r = armR(ct);
        const da = Math.atan2(Math.sin(a - ca), Math.cos(a - ca));
        const d = Math.hypot((t - ct) * len, da * r);
        z = Math.max(z, ringZone(d, r * 0.62));
      }
      return z;
    };
    const amat = vcMat();
    this.mats.push(amat);
    this.arms = new Tubes(8, SEGS, SIDES, armR, (t, i, a) => {
      if (Math.sin(a) > 0.45) return Math.sin(t * 70) > 0.2 ? PALE.clone() : PALE.clone().lerp(SKIN, 0.45);
      return paintZone(armZone(t, i, a), SKIN.clone().lerp(SKIN2, 0.25));
    }, amat);
    this.obj.add(this.arms.mesh);
    // Brillo de los brazos: misma forma (comparte posiciones e índices con los brazos), solo cambia el color
    const glowTubes = new Tubes(8, SEGS, SIDES, armR, (t, i, a) => (Math.sin(a) <= 0.45 && armZone(t, i, a) === 3 ? GLOW : NONE), this.glowMat);
    const ag = this.arms.mesh.geometry;
    const gg2 = new THREE.BufferGeometry();
    gg2.setAttribute('position', ag.attributes.position);
    gg2.setAttribute('color', glowTubes.mesh.geometry.attributes.color);
    gg2.setIndex(ag.index);
    const armsGlow = new THREE.Mesh(gg2, this.glowMat);
    armsGlow.frustumCulled = false;
    this.obj.add(armsGlow);
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    this.f.apply(this.obj, p, dt, 0.4);
    const L = this.L;
    const H = this.H;
    const grab = p.extend;
    const pulse = Math.sin(p.phase * 0.7);
    this.mantle.scale.set(1 + pulse * 0.04, 1 - pulse * 0.05, 1 - pulse * 0.05);
    const spines: THREE.Vector3[][] = [];
    const N = 90;
    for (let i = 0; i < 8; i++) {
      const th = ((i + 0.5) / 8) * Math.PI * 2 + 0.2;
      const len = L * 0.82 * (1 + ((i * 7) % 3) * 0.06);
      const cs = Math.cos(th);
      const sn = Math.sin(th);
      let r = H * 0.28;
      let y = -H * 0.1;
      let head = -0.95 + Math.sin(p.phase * 0.9 + i) * 0.08;
      const step = len / N;
      const pts: THREE.Vector3[] = [];
      for (let s = 0; s <= N; s++) {
        const t = s / N;
        const px = r * cs * (1 - grab) + grab * (H * 0.3 + len * t * 0.9) - 0.3 * len * t * (1 - grab) * 0.5;
        const pz = r * sn * (1 - grab * 0.8);
        pts.push(new THREE.Vector3(px, y * (1 - grab * 0.7), pz));
        const k = t < 0.5 ? 0.7 : 0.7 + ((t - 0.5) / 0.5) ** 1.5 * 10;
        head += (k / len) * step + Math.sin(p.phase * 1.3 + t * 6 + i * 1.7) * (0.03 * 36) / N;
        r += Math.cos(head) * step;
        y += Math.sin(head) * step;
      }
      spines.push(pts);
    }
    this.arms.set(spines);
    // Brillo de los anillos: suave en reposo, intenso al ir a atacar o al destellar
    const hot = Math.min(1, Math.max(p.mouth * 1.6, p.flash, 0.25 + 0.15 * Math.sin(p.phase * 2.2)));
    this.glowMat.color.setScalar(0.25 + 0.95 * hot);
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ================================================================ pulpo gigante

/**
 * Pulpo gigante del Pacífico (Enteroctopus dofleini), el pulpo de los bosques de kelp:
 * - grande, rojizo anaranjado con manchas más claras, pliegues oscuros y pequeñas motas blancas;
 * - manto grande y holgado, con la piel arrugada (pliegues y papilas) y un pliegue de piel a cada lado;
 * - ojos de pupila horizontal sobre bultos, con dos papilas como cuernecitos encima; sifón;
 * - brazos larguísimos y gruesos en la base, con dos filas de ventosas grandes y claras, unidos por una membrana.
 * Al ir a atacar (mouth) se oscurece, como el real cuando se altera. extend: agarre (los brazos se lanzan).
 */
export class GiantOctopusModel implements Model3D {
  readonly obj = new THREE.Group();
  private arms: Tubes;
  private mantle = new THREE.Group();
  private mats: THREE.MeshToonMaterial[] = [];
  private f = new Facing();
  private L: number;
  private H: number;
  constructor(def: EnemyDef) {
    const L = (this.L = def.len);
    const H = (this.H = def.h);
    const RED = col(0xa83a24);
    const ORANGE = col(0xd86a38);
    const DARK = col(0x5a1810);
    const PALE = col(0xf0b8a0);
    const CREAM = col(0xf6e2cc);
    const hash = (n: number) => frac(Math.sin(n) * 43758.5453);
    const skin = (u: number, a: number, yn: number) => {
      let c = RED.clone().lerp(ORANGE, ramp(0.1, 0.8, noise(u * 5, a * 1.5, 0.8)) * 0.6);
      if (noise(u * 9, a * 2.5, 1.7) < -0.55) c.lerp(DARK, 0.45);
      if (yn < -0.55) c.lerp(PALE, ramp(-0.55, -1, yn) * 0.6);
      return c;
    };
    // Manto holgado; u=0 base de los brazos → u=1 punta del manto
    const ML = H * 1.15;
    const prof = keyed([[0, 0, 0.32, 0.34], [0.1, 0, 0.38, 0.44], [0.2, 0, 0.33, 0.37], [0.32, 0, 0.41, 0.42], [0.6, -0.02, 0.53, 0.5], [0.83, -0.03, 0.5, 0.45], [0.95, -0.02, 0.3, 0.27], [1, -0.02, 0.06, 0.06]]);
    const RINGS = 120;
    const SIDES = 90;
    // Relieve de la piel: pliegues transversales, papilas y un pliegue lateral a cada lado
    const relief = (u: number, a: number) => {
      if (u < 0.22) return 1;
      const w = ramp(0.22, 0.35, u) * ramp(1, 0.9, u);
      let k = 0.016 * Math.sin(u * 34 + noise(u * 3, a * 2, 0.7) * 5) + 0.012 * noise(u * 8, a * 3, 1.3);
      const pap = noise(u * 16, a * 5, 2.3);
      if (pap > 0.5) k += (pap - 0.5) * 0.12;
      for (const ra of [-0.3, Math.PI + 0.3]) {
        const da = Math.atan2(Math.sin(a - ra), Math.cos(a - ra));
        k += 0.035 * Math.exp(-((da / 0.14) ** 2));
      }
      return 1 + k * w;
    };
    const mg = loft(ML, H, prof, (u, yn, zn) => {
      const a = Math.atan2(yn, zn);
      let c = skin(u, a, yn);
      // Pliegues oscuros en los surcos y motas blancas
      if (u > 0.22 && Math.sin(u * 34 + noise(u * 3, a * 2, 0.7) * 5) < -0.8) c.lerp(DARK, 0.3);
      // Motitas blancas pequeñas y redondas
      const gu = u * 70;
      const ga = (a + Math.PI) * 20;
      const cell = Math.floor(gu) * 131 + Math.floor(ga);
      if (hash(cell) > 0.9 && u > 0.25 && Math.hypot(frac(gu) - 0.5, frac(ga) - 0.5) < 0.32) c = CREAM.clone();
      for (const ra of [-0.3, Math.PI + 0.3]) if (Math.abs(Math.atan2(Math.sin(a - ra), Math.cos(a - ra))) < 0.08 && u > 0.3) c.lerp(ORANGE, 0.3);
      return c;
    }, RINGS, SIDES);
    {
      const p = mg.attributes.position as THREE.BufferAttribute;
      for (let r = 0; r <= RINGS; r++) {
        const u = r / RINGS;
        const [cy] = prof(u);
        for (let k = 0; k < SIDES; k++) {
          const i = r * SIDES + k;
          const ang = (k / SIDES) * Math.PI * 2;
          const a = Math.atan2(Math.sin(ang), Math.cos(ang));
          const s = relief(u, a);
          const y = p.getY(i);
          const z = p.getZ(i);
          p.setXYZ(i, p.getX(i), H * cy + (y - H * cy) * s, z * s);
        }
      }
      mg.computeVertexNormals();
    }
    mg.translate(ML / 2, 0, 0);
    this.mantle.add(mesh(mg, this.mats));
    // Ojos de pupila horizontal sobre bultos, con dos papilas encima
    for (const s of [1, -1]) {
      const bump = mesh(new THREE.SphereGeometry(H * 0.15, 14, 12), this.mats, () => RED.clone().lerp(ORANGE, 0.3));
      bump.position.set(ML * 0.11, H * 0.12, s * H * 0.38);
      this.mantle.add(bump);
      const eye = mesh(new THREE.SphereGeometry(H * 0.115, 18, 14), this.mats, (x, y, z) => {
        if (y > H * 0.065) return RED.clone().multiplyScalar(0.85); // párpado
        if (z * s > H * 0.03 && Math.abs(y + H * 0.005) < H * 0.025 && Math.abs(x) < H * 0.085) return col(0x0c0a08);
        return col(0xe8b048).lerp(col(0xa87028), ramp(H * 0.04, -H * 0.1, y));
      });
      eye.position.set(ML * 0.11, H * 0.12, s * H * 0.46);
      this.mantle.add(eye);
      for (const [dx, dy] of [[-0.03, 0.2], [0.05, 0.18]]) {
        const cg = new THREE.ConeGeometry(H * 0.035, H * 0.11, 6);
        const horn = mesh(cg, this.mats, () => ORANGE.clone().lerp(RED, 0.3));
        horn.position.set(ML * (0.11 + dx), H * (0.12 + dy), s * H * 0.44);
        horn.rotation.set(s * 0.5, 0, 0.2);
        this.mantle.add(horn);
      }
    }
    // Sifón
    const sg = new THREE.CylinderGeometry(H * 0.06, H * 0.09, H * 0.3, 10);
    sg.rotateZ(Math.PI / 2);
    const siph = mesh(sg, this.mats, () => RED.clone().lerp(PALE, 0.3));
    siph.position.set(ML * 0.22, -H * 0.15, H * 0.42);
    siph.rotation.y = 0.6;
    this.mantle.add(siph);
    this.mantle.rotation.z = 2.0;
    this.mantle.position.set(0, H * 0.05, 0);
    this.obj.add(this.mantle);
    // Base de los brazos
    const bg2 = new THREE.SphereGeometry(1, 20, 12);
    bg2.scale(H * 0.42, H * 0.26, H * 0.42);
    this.obj.add(mesh(bg2, this.mats, (_x, y) => (y < 0 ? PALE.clone().lerp(RED, 0.3) : RED.clone())));
    // Brazos: largos, gruesos en la base; dos filas de ventosas grandes y claras en la cara de dentro
    const SEGS = 130;
    const ASIDES = 44;
    const armR = (t: number) => H * (0.13 + 0.09 * ramp(0.12, 0, t)) * (1 - t * 0.88) + 0.6;
    const armLen = (i: number) => L * 1.05 * (1 + ((i * 7) % 3) * 0.07);
    const SUCK_A = 0; // cara de dentro del brazo (la que mira a la boca): desde fuera no se ven
    const amat = vcMat();
    this.mats.push(amat);
    this.arms = new Tubes(8, SEGS, ASIDES, armR, (t, i, a) => {
      const da = Math.atan2(Math.sin(a - SUCK_A), Math.cos(a - SUCK_A));
      if (Math.abs(da) < 0.66) {
        // Ventosas en dos filas al tresbolillo
        const len = armLen(i);
        const r = armR(t);
        const sr = r * 0.3;
        let best = 9;
        for (const row of [-1, 1]) {
          const off = row * 0.3;
          const pitch = sr * 2.7;
          const tt = (t * len + (row > 0 ? pitch / 2 : 0)) / pitch;
          const dt2 = (tt - Math.round(tt)) * pitch;
          best = Math.min(best, Math.hypot(dt2, (da - off) * r));
        }
        if (best < sr * 0.45) return col(0xe8a898);
        if (best < sr) return CREAM.clone();
        return PALE.clone().lerp(RED, 0.45);
      }
      let c = skin(0.5 + t * 0.4, a + i, 0);
      if (Math.abs(da) < 1.0) c.lerp(PALE, 0.15);
      return c;
    }, amat);
    this.obj.add(this.arms.mesh);
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    this.f.apply(this.obj, p, dt, 0.35);
    const L = this.L;
    const H = this.H;
    const strike = p.extend; // 0–1: alcance del golpe (en el juego, el brazo llega a L·(0.45 + INK_REACH·extend))
    const pulse = Math.sin(p.phase * 0.6);
    this.mantle.scale.set(1 + pulse * 0.04, 1 - pulse * 0.05, 1 - pulse * 0.05);
    // Punto al que llega el golpe, en coordenadas del modelo
    const reach = L * (0.45 + INK_REACH * strike);
    const tip = new THREE.Vector3(Math.cos(p.angle) * reach, -Math.sin(p.angle) * reach, 0).applyQuaternion(this.obj.quaternion.clone().invert());
    const spines: THREE.Vector3[][] = [];
    const refs: THREE.Vector3[][] = [];
    const N = 130;
    for (let i = 0; i < 8; i++) {
      const th = ((i + 0.5) / 8) * Math.PI * 2 + 0.2;
      const len = L * 1.05 * (1 + ((i * 7) % 3) * 0.07);
      const cs = Math.cos(th);
      const sn = Math.sin(th);
      let r = H * 0.32;
      let y = -H * 0.14;
      let head = -1.1 + Math.sin(p.phase * 0.8 + i) * 0.08;
      const step = len / N;
      const pts: THREE.Vector3[] = [];
      const ors: THREE.Vector3[] = [];
      for (let s = 0; s <= N; s++) {
        const t = s / N;
        pts.push(new THREE.Vector3(r * cs - 0.2 * len * t, y, r * sn));
        // Cara de dentro: hacia el centro de la curva del brazo, es decir, hacia la boca (abajo y adentro)
        ors.push(new THREE.Vector3(Math.sin(head) * cs, -Math.cos(head), Math.sin(head) * sn));
        const k = t < 0.55 ? 0.5 : 0.5 + ((t - 0.55) / 0.45) ** 1.5 * 9;
        head += (k / len) * step + (Math.sin(p.phase * 1.1 + t * 5 + i * 1.7) * 1.1) / N;
        r += Math.cos(head) * step;
        y += Math.sin(head) * step;
      }
      // Los dos brazos delanteros se estiran hasta el punto del golpe
      const hitter = i === 0 || i === 7;
      const w = hitter ? Math.min(1, strike * 4) : 0;
      if (w > 0) {
        const base = pts[0];
        const side = new THREE.Vector3(0, 0, i === 0 ? 1 : -1);
        const dir = tip.clone().sub(base);
        const perp = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 0, 1)).normalize();
        for (let s = 0; s <= N; s++) {
          const t = s / N;
          // Línea hacia el objetivo, algo arqueada y con un latigazo que se va calmando al llegar
          // Los dos brazos van juntos, arqueados hacia el mismo lado; la punta se enrosca para agarrar
          const arc = Math.sin(Math.PI * t) * H * (0.22 + 0.4 * (1 - strike)) * (i === 0 ? 1 : 0.8);
          const lash = Math.sin(t * 9 - p.phase * 6) * H * 0.08 * t * (1 - strike);
          const hook = t > 0.82 ? ((t - 0.82) / 0.18) ** 2 : 0;
          const q = base.clone().addScaledVector(dir, t - hook * 0.05).addScaledVector(perp, arc + lash - hook * H * 0.35).addScaledVector(side, Math.sin(Math.PI * t) * H * 0.05);
          pts[s].lerp(q, w);
          ors[s].lerp(perp.clone().negate(), w).normalize();
        }
      }
      spines.push(pts);
      refs.push(ors);
    }
    this.arms.set(spines, refs);
    // Se oscurece al ir a atacar
    const flush = Math.min(1, p.mouth * 1.5);
    for (const m of this.mats) m.color.setRGB(1 - flush * 0.35, 1 - flush * 0.5, 1 - flush * 0.5);
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ================================================================ dragón de mar foliáceo

/**
 * Dragón de mar foliáceo (Phycodurus eques), visto de lado nadando:
 * - cuerpo de una pieza con coraza ósea (sección algo angulosa y anillos), dorado con franjas finas claras azuladas;
 * - hocico de tubo largo, cabeza con ojo dorado, cuello arqueado y tronco alto;
 * - cola larga que se afina y apenas se curva (no se enrosca como la de un caballito de mar);
 * - apéndices como hojas lobuladas, casi translúcidas, sobre espinas: cabeza, cuello, lomo, vientre y cola;
 * - aleta dorsal y aletas pectorales pequeñas y transparentes que vibran.
 * extend: coletazo (la cola se recoge y luego barre). El hocico acaba a 0.5·len del centro (de ahí salen las burbujas).
 */
export class LeafyDragonModel implements Model3D {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private bodyMesh: THREE.Mesh;
  private bodyBase: Float32Array;
  private bodyU: Float32Array;
  private leaves: { g: THREE.Group; base: THREE.Vector3; rot: number; u: number; ph: number }[] = [];
  private fins: THREE.Mesh[] = [];
  private mats: THREE.MeshToonMaterial[] = [];
  private f = new Facing();
  private pivot = new THREE.Vector2();
  constructor(len = 110) {
    const L = len;
    const H = L * 0.13;
    this.obj.add(this.body);
    const GOLD = col(0xc0c840); // verde amarillento, como sus propias hojas
    const OCHRE = col(0x8a8a26);
    const PALE = col(0xf0eca0);
    const LILAC = col(0xf4f0ff);
    // Eje: punta de la cola (u=0) → punta del hocico (u=1)
    const curve = new THREE.CatmullRomCurve3([
      [-0.56, -0.15], [-0.46, -0.09], [-0.34, -0.03], [-0.2, 0.01], [-0.05, 0.02], [0.08, 0.035], [0.16, 0.08], [0.22, 0.12], [0.29, 0.13], [0.38, 0.11], [0.5, 0.07],
    ].map(([x, y]) => new THREE.Vector3(x * L, y * L, 0)), false, 'centripetal');
    const spine = (u: number) => {
      const q = curve.getPointAt(u);
      return new THREE.Vector2(q.x, q.y);
    };
    const prof = keyed([[0, 0, 0.05, 0.05], [0.12, 0, 0.1, 0.09], [0.28, 0, 0.18, 0.15], [0.38, 0.02, 0.36, 0.25], [0.46, 0.09, 0.74, 0.34], [0.56, 0.09, 0.76, 0.34], [0.63, 0.02, 0.4, 0.27], [0.69, 0, 0.29, 0.22], [0.74, 0.02, 0.4, 0.3], [0.78, 0.01, 0.36, 0.28], [0.82, 0, 0.14, 0.13], [0.96, 0, 0.11, 0.1], [1, 0, 0.14, 0.12]]);
    const RINGS = 160;
    const SIDES = 32;
    const g = loft(L, H, (u) => {
      const [cy, hh, hw] = prof(u);
      return [cy, hh, hw];
    }, (u, yn, zn) => {
      let c = GOLD.clone().lerp(OCHRE, ramp(0.2, 0.9, yn) * 0.45).lerp(PALE, ramp(-0.2, -0.8, yn) * 0.5);
      // Anillos de la coraza
      if (frac(u * 36) < 0.16 && u < 0.8) c.lerp(OCHRE, 0.55);
      // Franjas finas claras azuladas en el tronco y el cuello
      if (u > 0.36 && u < 0.72 && Math.abs(Math.sin(u * 90 + yn * 1.2)) < 0.13 && yn > -0.6) c = LILAC.clone();
      // Hocico: algo más oscuro, con rayitas finas
      if (u > 0.82) c = OCHRE.clone().lerp(GOLD, 0.5).lerp(LILAC, Math.abs(Math.sin(u * 160)) < 0.1 ? 0.6 : 0);
      // Cola más oliva hacia la punta
      if (u < 0.3) c.lerp(col(0xb0b040), ramp(0.3, 0, u) * 0.4);
      void zn;
      return c;
    }, RINGS, SIDES, spine);
    // Coraza: sección algo angulosa (seis aristas) en el tronco y la cola
    {
      const p = g.attributes.position as THREE.BufferAttribute;
      const uArr = new Float32Array(p.count);
      for (let r = 0; r <= RINGS; r++) {
        const u = r / RINGS;
        const c = curve.getPointAt(u);
        const [cy] = prof(u);
        const t = curve.getTangentAt(u);
        const n = new THREE.Vector2(-t.y, t.x);
        const cx = c.x + n.x * H * cy;
        const cyy = c.y + n.y * H * cy;
        for (let k = 0; k < SIDES; k++) {
          const i = r * SIDES + k;
          uArr[i] = u;
          if (u > 0.8) continue;
          const a = (k / SIDES) * Math.PI * 2;
          const s = 1 + 0.035 * Math.cos(a * 6);
          p.setXYZ(i, cx + (p.getX(i) - cx) * s, cyy + (p.getY(i) - cyy) * s, p.getZ(i) * s);
        }
      }
      for (let i = (RINGS + 1) * SIDES; i < p.count; i++) uArr[i] = i === (RINGS + 1) * SIDES ? 0 : 1;
      g.computeVertexNormals();
      this.bodyU = uArr;
    }
    this.bodyMesh = mesh(g, this.mats);
    this.bodyBase = Float32Array.from(g.attributes.position.array as Float32Array);
    this.body.add(this.bodyMesh);
    const tb = curve.getPointAt(0.38);
    this.pivot.set(tb.x, tb.y);
    // Ojo dorado con pupila
    const hp = curve.getPointAt(0.765);
    for (const s of [1, -1]) {
      const eye = mesh(new THREE.SphereGeometry(H * 0.16, 16, 12), this.mats, (x, y) => (x > H * 0.05 ? col(0x14100a) : Math.abs(y) < H * 0.04 ? col(0x3a2a10) : col(0xe8c040)));
      eye.position.set(hp.x + H * 0.04, hp.y + H * 0.06, s * H * 0.26);
      this.body.add(eye);
    }
    // Hoja: pala alargada de punta redondeada y borde algo ondulado, curvada y un poco retorcida (no plana),
    // translúcida, con el nervio central y manchas pardas como las reales
    const LEAF = col(0xb4cc3c);
    const leafGeo = (len: number, wid: number, bend: number, twist: number, seed: number) => {
      const g2 = new THREE.PlaneGeometry(1, 1, 12, 4);
      const p = g2.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        const t = p.getX(i) + 0.5; // 0 base → 1 punta
        const v = p.getY(i) * 2; // -1 … 1 a lo ancho
        // Pala: estrecha en la base, ancha y redondeada en la punta
        const w = wid * Math.pow(Math.sin(Math.PI * Math.min(0.999, t * 0.55 + 0.45 * t * t + 0.02)), 0.45) * (0.7 + 0.35 * t) * (1 + 0.08 * Math.sin(t * 9 + seed));
        let x = t * len;
        let y = v * w;
        let z = bend * len * t * t;
        const tw = twist * t;
        const yy = y * Math.cos(tw);
        z += y * Math.sin(tw) + Math.abs(v) * w * 0.15;
        y = yy;
        x += 0;
        p.setXYZ(i, x, y, z);
      }
      g2.computeVertexNormals();
      paint(g2, (x, y) => {
        const t = x / len;
        let c = LEAF.clone().lerp(col(0x9a9a30), ramp(0.3, 0, t) * 0.5).lerp(col(0xe8e890), ramp(0.6, 1, t) * 0.3);
        if (Math.abs(y) < wid * 0.08) c.lerp(col(0x8a8a30), 0.45); // nervio
        const bl = noise(t * 3 + seed, y / wid * 1.5, 1.1);
        if (bl > 0.3) c.lerp(col(0x6a5a20), 0.65); // manchas pardas
        else if (bl > 0.22) c.lerp(col(0x6a5a20), 0.3);
        return c;
      });
      return g2;
    };
    const leafMat = vcMat({ side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
    this.mats.push(leafMat);
    const stalkMat = (len2: number, r: number) => {
      const sg = new THREE.CylinderGeometry(r * 0.55, r, len2, 6);
      sg.rotateZ(-Math.PI / 2);
      sg.translate(len2 / 2, 0, 0);
      return mesh(sg, this.mats, solid(0xb8b440));
    };
    let seedN = 1;
    // Ramillete: un tallo que se divide en dos o tres ramas, cada una acabada en hojas; alguna hoja suelta en el tallo
    const cluster = (size: number, depth: number): THREE.Group => {
      const g1 = new THREE.Group();
      const sl = H * 0.75 * size;
      g1.add(stalkMat(sl, H * 0.045 * size));
      const nBr = depth > 0 ? 2 : 0;
      for (let k = 0; k < nBr; k++) {
        const br = cluster(size * 0.62, depth - 1);
        br.position.x = sl;
        br.rotation.z = (k - (nBr - 1) / 2) * 0.75 + Math.sin(seedN * 3.1) * 0.15;
        br.rotation.x = (k - 1) * 0.35;
        g1.add(br);
        seedN++;
      }
      if (depth === 0) {
        // Una hoja larga en cada punta (dos, de vez en cuando)
        for (const a of seedN % 3 === 0 ? [-0.3, 0.3] : [0.05]) {
          const lf = new THREE.Mesh(leafGeo(H * 1.7 * size + H * 0.6, H * 0.42 * size + H * 0.12, 0.25, 0.5, seedN++), leafMat);
          lf.position.x = sl;
          lf.rotation.z = a;
          lf.frustumCulled = false;
          g1.add(lf);
        }
      } else {
        const lf = new THREE.Mesh(leafGeo(H * 1.0 * size, H * 0.32 * size, -0.2, -0.4, seedN++), leafMat);
        lf.position.x = sl * 0.5;
        lf.rotation.z = 0.9;
        lf.frustumCulled = false;
        g1.add(lf);
      }
      return g1;
    };
    const addFrond = (u: number, side: 1 | -1, size: number, spread = 0, z = 0, depth = 1) => {
      const c = curve.getPointAt(u);
      const t = curve.getTangentAt(u);
      const n = new THREE.Vector2(-t.y, t.x).multiplyScalar(side);
      const [cy, hh] = prof(u);
      const g0 = cluster(size, depth);
      const base = new THREE.Vector3(c.x + (n.x * hh * 0.85 + (-t.y) * cy) * H, c.y + (n.y * hh * 0.85 + t.x * cy) * H, z * H);
      g0.position.copy(base);
      const rot = Math.atan2(n.y, n.x) + spread;
      g0.rotation.z = rot;
      this.body.add(g0);
      this.leaves.push({ g: g0, base, rot, u, ph: u * 23 + side });
    };
    // Cabeza: ramillete encima y hojitas bajo el hocico
    addFrond(0.775, 1, 0.6, -0.35, 0, 1);
    addFrond(0.86, -1, 0.35, 0.5, 0, 0);
    // Cuello
    addFrond(0.7, 1, 0.75, 0.1, 0, 1);
    addFrond(0.71, -1, 0.55, -0.2, 0, 1);
    // Lomo y vientre del tronco: los ramilletes grandes
    addFrond(0.6, 1, 1.0, -0.15, 0.1, 2);
    addFrond(0.49, 1, 1.1, 0.15, -0.1, 2);
    addFrond(0.55, -1, 0.95, 0.25, 0.1, 2);
    addFrond(0.44, -1, 0.9, -0.2, -0.1, 2);
    // Cola: ramilletes a lo largo y uno grande en la punta
    addFrond(0.33, 1, 0.75, 0.3, 0, 1);
    addFrond(0.3, -1, 0.7, -0.3, 0, 1);
    addFrond(0.19, 1, 0.6, 0.35, 0, 1);
    addFrond(0.15, -1, 0.55, -0.35, 0, 1);
    {
      // Ramillete de la punta de la cola, hacia atrás
      const tp = curve.getPointAt(0.005);
      const tt = curve.getTangentAt(0.005);
      const g0 = cluster(0.85, 2);
      const base = new THREE.Vector3(tp.x, tp.y, 0);
      g0.position.copy(base);
      const rot = Math.atan2(-tt.y, -tt.x) - 0.25;
      g0.rotation.z = rot;
      this.body.add(g0);
      this.leaves.push({ g: g0, base, rot, u: 0.005, ph: 7 });
    }
    // Hilera de espinitas en las aristas del lomo y del vientre (como un peine)
    for (let k = 0; k < 46; k++) {
      const u = 0.04 + (k / 46) * 0.74;
      for (const side of [1, -1]) {
        const c = curve.getPointAt(u);
        const t = curve.getTangentAt(u);
        const [cy, hh] = prof(u);
        const n = new THREE.Vector2(-t.y, t.x).multiplyScalar(side);
        const sp = mesh(new THREE.ConeGeometry(H * 0.025, H * (0.12 + hh * 0.18), 4), this.mats, solid(0xd8d070));
        sp.position.set(c.x + (n.x * hh + (-t.y) * cy) * H, c.y + (n.y * hh + t.x * cy) * H, 0);
        sp.rotation.z = Math.atan2(n.y, n.x) - Math.PI / 2 - side * 0.35;
        this.body.add(sp);
        this.leaves.push({ g: sp as unknown as THREE.Group, base: sp.position.clone(), rot: sp.rotation.z, u, ph: 0 });
      }
    }
    // Aleta dorsal y aletas pectorales: pequeñas y transparentes
    const finMat = vcMat({ transparent: true, opacity: 0.45, side: THREE.DoubleSide });
    this.mats.push(finMat);
    const mkFin = (u: number, side: number, w: number, h: number, z: number) => {
      const c = curve.getPointAt(u);
      const [cy, hh] = prof(u);
      const fg = new THREE.CircleGeometry(1, 16, 0, Math.PI);
      fg.scale(w, h, 1);
      paint(fg, () => col(0xfff4d0));
      const m = new THREE.Mesh(fg, finMat);
      m.position.set(c.x, c.y + side * (hh + cy) * H * 0.92, z);
      if (side < 0) m.rotation.z = Math.PI;
      this.body.add(m);
      this.fins.push(m);
    };
    mkFin(0.42, 1, H * 0.5, H * 0.35, 0);
    for (const s of [1, -1]) mkFin(0.7, -1, H * 0.22, H * 0.25, s * H * 0.24);
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    this.f.apply(this.obj, p, dt, 0.55);
    this.body.position.y = Math.sin(p.phase * 0.8) * 2;
    // Cola: se recoge con el coletazo (extend) y barre; en reposo ondula muy poco
    const curl = Math.sin(Math.min(1, p.extend) * Math.PI) * 1.1 - (p.extend > 0.85 ? (p.extend - 0.85) * 2.5 : 0);
    const sway = Math.sin(p.phase * 1.1) * 0.06;
    const pos = this.bodyMesh.geometry.attributes.position as THREE.BufferAttribute;
    const b = this.bodyBase;
    const px = this.pivot.x;
    const py = this.pivot.y;
    const bendAt = (u: number) => (u >= 0.38 ? 0 : (curl + sway) * ((0.38 - u) / 0.38) ** 1.3);
    for (let i = 0; i < pos.count; i++) {
      const u = this.bodyU[i];
      const a = bendAt(u);
      if (a === 0) {
        pos.setXYZ(i, b[i * 3], b[i * 3 + 1], b[i * 3 + 2]);
        continue;
      }
      const x = b[i * 3] - px;
      const y = b[i * 3 + 1] - py;
      const c = Math.cos(a);
      const s = Math.sin(a);
      pos.setXYZ(i, px + x * c - y * s, py + x * s + y * c, b[i * 3 + 2]);
    }
    pos.needsUpdate = true;
    this.bodyMesh.geometry.computeVertexNormals();
    // Las hojas siguen a la cola y se mecen
    for (const l of this.leaves) {
      const a = bendAt(l.u);
      const x = l.base.x - px;
      const y = l.base.y - py;
      l.g.position.set(px + x * Math.cos(a) - y * Math.sin(a), py + x * Math.sin(a) + y * Math.cos(a), l.base.z);
      l.g.rotation.z = l.rot + a + (l.ph ? Math.sin(p.phase * 1.3 + l.ph) * 0.12 : 0);
    }
    // Aletas transparentes que vibran
    this.fins.forEach((m, i) => (m.scale.y = 1 + Math.sin(p.phase * 7 + i) * 0.18));
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ================================================================ pez piedra

export interface StonePalette {
  rock: number;
  rockLight: number;
  rockDark: number;
}

/**
 * Malla de aleta en abanico con color por vértice: radios desde el centro entre los ángulos a0 y a1, borde
 * festoneado entre radio y radio. color(r 0–1, t 0–1 a lo ancho, enRadio).
 */
function fanFin(R: (t: number) => number, a0: number, a1: number, rays: number, color: (r: number, t: number, ray: boolean) => THREE.Color, rIn = 0): THREE.BufferGeometry {
  const NA = rays * 6;
  const NR = 7;
  const pos: number[] = [];
  const colr: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= NA; j++) {
    const t = j / NA;
    const a = a0 + (a1 - a0) * t;
    const rt = (t * rays) % 1;
    const ray = Math.abs(rt - 0.5) > 0.4;
    const scal = 1 - 0.1 * Math.sin(rt * Math.PI); // festón entre radios
    for (let i = 0; i <= NR; i++) {
      const r = i / NR;
      const rr = rIn + (R(t) * scal - rIn) * r;
      pos.push(Math.cos(a) * rr, Math.sin(a) * rr, 0);
      const c = color(r, t, ray);
      colr.push(c.r, c.g, c.b);
    }
  }
  for (let j = 0; j < NA; j++) {
    for (let i = 0; i < NR; i++) {
      const a = j * (NR + 1) + i;
      const b = a + NR + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Pez piedra (Synanceia verrucosa) adaptado al juego, a partir de la lámina de Hennig y fotos reales:
 * - cuerpo alto con una cabeza enorme y la boca vuelta casi hacia arriba, con labios gruesos;
 * - ojos en lo alto de la cabeza, sobre un reborde óseo;
 * - aleta dorsal continua de espinas unidas por piel (con glándulas de veneno), aletas pectorales enormes y
 *   redondeadas con bandas, aleta anal y cola redondeada con bandas;
 * - piel con verrugas suaves, manchas claras y bandas oscuras, del color de la roca del nivel (camuflaje).
 * extend: 0 roca dormida (aletas plegadas, ojos cerrados) → 1 despierto; de 1 a 2 eriza la dorsal.
 * mouth: traga (la mandíbula se abre hacia abajo y deja ver la garganta).
 */
export class StonefishModel implements Model3D {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private jaw = new THREE.Group();
  private lids: THREE.Mesh[] = [];
  private pecs: THREE.Group[] = [];
  private dorsal = new THREE.Group();
  private glands: THREE.Mesh[] = [];
  private tail = new THREE.Group();
  private anal = new THREE.Group();
  private mats: THREE.MeshToonMaterial[] = [];
  private face = 0;
  private H: number;
  constructor(def: EnemyDef, pal: StonePalette, seed = 7) {
    const L = def.len;
    const H = (this.H = def.h);
    this.obj.add(this.body);
    const ROCK = col(pal.rock);
    const LIGHT = col(pal.rockLight);
    const DARK = col(pal.rockDark);
    const WARM = col(0xa0583a); // incrustaciones rojizas
    const hash = (n: number) => frac(Math.sin(n * 12.9898 + seed * 78.233) * 43758.5453);
    // Patrón de la piel: manchas claras grandes, tres bandas oscuras en silla de montar, incrustaciones y motitas
    const skinAt = (u: number, a: number, yn: number) => {
      let c = ROCK.clone().lerp(LIGHT, ramp(-0.4, 0.8, yn) * 0.2);
      // Bandas oscuras en silla de montar (como en la lámina) y manchas claras grandes, con bordes suaves
      const band = Math.sin((u - 0.1) * Math.PI * 5.5 + Math.sin(a * 2) * 0.4);
      if (yn > -0.35) c.lerp(DARK, ramp(0.3, 0.75, band) * 0.7);
      const blot = noise(u * 4.5 + seed, a * 1.5, 0.9);
      c.lerp(LIGHT, ramp(0.3, 0.55, blot) * 0.65);
      c.lerp(WARM, ramp(0.4, 0.6, noise(u * 7 + 3, a * 2.4 + seed, 1.3)) * 0.45);
      if (hash(Math.floor(u * 70) * 131 + Math.floor((a + Math.PI) * 16)) > 0.94) c.lerp(col(0xf4f0e0), 0.6);
      if (yn < -0.55) c.lerp(LIGHT, 0.25);
      return c;
    };
    const finColor = (r: number, t: number, ray: boolean) => {
      let c = ROCK.clone().lerp(DARK, 0.2);
      if (Math.sin(r * 13 + t * 2) > 0.45) c.lerp(LIGHT, 0.45); // bandas
      if (ray) c.lerp(DARK, 0.5);
      if (noise(r * 3 + seed, t * 4, 1) > 0.45) c.lerp(WARM, 0.35);
      if (r > 0.9) c.lerp(LIGHT, 0.3);
      return c;
    };
    const finMat = () => {
      const m = vcMat({ side: THREE.DoubleSide });
      this.mats.push(m);
      return m;
    };
    // Cuerpo: cola (u=0) → hocico (u=1); alto, cabeza ancha, tripa plana
    const BL = L * 0.74;
    const bx = -L * 0.02;
    const prof = keyed([[0, 0.02, 0.13, 0.08], [0.12, 0.02, 0.19, 0.13], [0.32, 0.05, 0.42, 0.3], [0.55, 0.06, 0.55, 0.42], [0.74, 0.06, 0.56, 0.5], [0.88, 0.07, 0.49, 0.48], [0.96, 0.1, 0.36, 0.38], [1, 0.12, 0.12, 0.14]]);
    const RINGS = 80;
    const SIDES = 44;
    const wart = (u: number, a: number) => noise(u * 8 + seed, a * 2.2, 1.3);
    const g = loft(BL, H, prof, (u, yn, zn) => {
      const a = Math.atan2(yn, zn);
      const c = skinAt(u, a, yn);
      const w = wart(u, a);
      return c.lerp(w > 0 ? LIGHT : DARK, Math.min(0.3, Math.abs(w) * 0.4));
    }, RINGS, SIDES);
    {
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let r = 0; r <= RINGS; r++) {
        const u = r / RINGS;
        const [cy] = prof(u);
        for (let k = 0; k < SIDES; k++) {
          const i = r * SIDES + k;
          const ang = (k / SIDES) * Math.PI * 2;
          const a = Math.atan2(Math.sin(ang), Math.cos(ang));
          const yn = Math.sin(a);
          // Verrugas suaves y redondeadas (no pinchos)
          const w = wart(u, a);
          const sc = u > 0.1 ? 1 + 0.05 * Math.max(0, w) * (yn > -0.3 ? 1 : 0.3) : 1;
          let y = H * cy + (p.getY(i) - H * cy) * sc;
          if (yn < 0) y = H * cy + (y - H * cy) * 0.72;
          p.setXYZ(i, p.getX(i), y, p.getZ(i) * sc);
        }
      }
      g.computeVertexNormals();
    }
    const bodyMesh = mesh(g, this.mats);
    bodyMesh.position.x = bx;
    this.body.add(bodyMesh);
    const at = (u: number, yn: number, zn: number, out = 1) => {
      const [cy, hh, hw] = prof(u);
      return new THREE.Vector3(bx + BL * (u - 0.5), H * (cy + yn * hh * (yn < 0 ? 0.72 : 1) * out), H * zn * hw * out);
    };
    // Boca vuelta hacia arriba: garganta roja, labio superior grueso y mandíbula (barbilla) que sube por delante
    const snout = at(1, 0, 0);
    const throat = mesh(new THREE.SphereGeometry(H * 0.2, 16, 12), this.mats, (_x, y) => (y > H * 0.06 ? col(0xf2b8b0) : col(0x6a1820)));
    throat.scale.set(0.8, 1, 1.4);
    throat.position.set(snout.x - H * 0.2, snout.y + H * 0.02, 0);
    this.body.add(throat);
    const LIP = LIGHT.clone().lerp(ROCK, 0.3).lerp(col(0xd8b8a8), 0.25); // labios del color de la roca, algo más claros
    // Mandíbula: casquete redondeado que forma la parte baja de la cara, cortado por arriba por el plano de la boca
    // (inclinado: la boca mira hacia arriba). Cerrada solo se ve la línea de la boca; al tragar bascula hacia
    // delante y abajo y deja ver la boca y la garganta
    {
      const jg = new THREE.SphereGeometry(1, 30, 22);
      jg.deleteAttribute('uv');
      jg.scale(H * 0.28, H * 0.3, H * 0.4);
      const p = jg.attributes.position as THREE.BufferAttribute;
      const plane = (x: number) => H * 0.06 + x * 1.15;
      const flag = new Float32Array(p.count);
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i);
        const y = p.getY(i);
        const yp = plane(x);
        if (y > yp) {
          p.setY(i, yp - (y - yp) * 0.08); // tapa casi plana, algo hundida
          flag[i] = 1;
        } else if (y > yp - H * 0.05) flag[i] = 0.5;
      }
      jg.computeVertexNormals();
      paint(jg, (x, y, z) => {
        const yp = plane(x);
        if (y > yp - H * 0.035 && y < yp + H * 0.01 && Math.abs(z) > H * 0.05) return LIP.clone();
        if (y > yp - H * 0.04) return col(0x7a2028).lerp(col(0xd88a80), ramp(H * 0.35, 0, Math.abs(z)) * 0.6);
        return skinAt(0.95 + x / H * 0.05, Math.atan2(y, z), y / (H * 0.36) * 0.5).lerp(DARK, 0.1);
      });
      void flag;
      const jm = new THREE.Mesh(jg, finMat());
      jm.frustumCulled = false;
      jm.position.set(H * 0.2, H * 0.2, 0);
      this.jaw.add(jm);
      this.jaw.position.set(snout.x - H * 0.4, snout.y - H * 0.3, 0);
      this.body.add(this.jaw);
    }
    // Ojos altos, sobre un reborde óseo, con párpado de roca (cerrado mientras duerme)
    for (const s of [1, -1]) {
      const ep = at(0.86, 0.8, s * 0.42);
      const socket = mesh(new THREE.SphereGeometry(H * 0.085, 12, 10), this.mats, () => ROCK.clone().lerp(DARK, 0.25));
      socket.position.copy(ep);
      this.body.add(socket);
      const eye = mesh(new THREE.SphereGeometry(H * 0.055, 14, 12), this.mats, (x, y) => {
        const r = Math.hypot(y, x - H * 0.02);
        if (x > H * 0.025 && r < H * 0.028) return col(0x0c0a08);
        return col(0xc89030).lerp(col(0x6a4010), ramp(H * 0.02, -H * 0.05, y));
      });
      eye.position.copy(ep).add(new THREE.Vector3(H * 0.02, H * 0.03, s * H * 0.035));
      this.body.add(eye);
      const lid = mesh(new THREE.SphereGeometry(H * 0.062, 12, 10), this.mats, () => ROCK.clone().lerp(LIGHT, 0.2));
      lid.position.copy(eye.position);
      this.body.add(lid);
      this.lids.push(lid);
      const ridge = mesh(new THREE.ConeGeometry(H * 0.05, H * 0.14, 6), this.mats, () => ROCK.clone().lerp(DARK, 0.2));
      ridge.position.copy(ep).add(new THREE.Vector3(-H * 0.07, H * 0.08, 0));
      ridge.rotation.z = 0.6;
      this.body.add(ridge);
    }
    // Aleta dorsal: espinas gruesas unidas por piel, festoneada; las glándulas de veneno asoman al erizarse
    {
      const N = 11;
      const pts: THREE.Vector3[] = [];
      for (let k = 0; k <= N * 4; k++) {
        const u = 0.82 - (k / (N * 4)) * 0.56;
        pts.push(at(u, 1, 0, 0.94));
      }
      const pos: number[] = [];
      const colr: number[] = [];
      const idx: number[] = [];
      const tipH = (t: number) => H * (0.3 - 0.06 * t) * (t > 0.78 ? 1.15 : 1);
      for (let k = 0; k < pts.length; k++) {
        const t = k / (pts.length - 1);
        const rt = (k % 4) / 4;
        const h = tipH(t) * (1 - 0.35 * Math.sin(rt * Math.PI));
        const b = pts[k];
        for (const f of [0, 0.5, 1]) {
          pos.push(b.x - f * h * 0.35, b.y + f * h, 0);
          const c = finColor(f, t, rt === 0);
          colr.push(c.r, c.g, c.b);
        }
      }
      for (let k = 0; k < pts.length - 1; k++) {
        for (let j = 0; j < 2; j++) {
          const a = k * 3 + j;
          idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4);
        }
      }
      const dg = new THREE.BufferGeometry();
      dg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      dg.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
      dg.setIndex(idx);
      dg.computeVertexNormals();
      const dm = new THREE.Mesh(dg, finMat());
      dm.frustumCulled = false;
      this.dorsal.add(dm);
      for (let k = 0; k <= N; k++) {
        const t = k / N;
        const b = pts[k * 4];
        const h = tipH(t);
        const sp = mesh(new THREE.ConeGeometry(H * 0.022, h * 1.08, 5), this.mats, (_x, y) => (y > h * 0.3 ? col(0xf0e8d8) : DARK.clone()));
        sp.position.set(b.x - h * 0.19, b.y + h * 0.54, 0);
        sp.rotation.z = 0.33;
        this.dorsal.add(sp);
        const gl = mesh(new THREE.SphereGeometry(H * 0.032, 8, 6), this.mats, solid(0xc84848));
        gl.scale.set(1, 1.5, 1);
        gl.position.set(b.x - h * 0.27, b.y + h * 0.78, 0);
        this.dorsal.add(gl);
        this.glands.push(gl);
      }
      this.body.add(this.dorsal);
    }
    // Aletas pectorales: enormes y redondeadas, bajas tras la cabeza (con ellas «camina» por el fondo)
    for (const s of [1, -1]) {
      const pg = new THREE.Group();
      pg.position.copy(at(0.66, -0.25, s * 0.98));
      const fm = new THREE.Mesh(fanFin((t) => H * (0.62 + 0.18 * Math.sin(t * Math.PI)), Math.PI * 0.5, Math.PI * 1.45, 10, finColor, H * 0.05), finMat());
      fm.frustumCulled = false;
      pg.add(fm);
      pg.userData.side = s;
      this.body.add(pg);
      this.pecs.push(pg);
    }
    // Aleta anal y cola redondeada con bandas
    {
      const am = new THREE.Mesh(fanFin(() => H * 0.28, Math.PI * 1.05, Math.PI * 1.5, 5, finColor, H * 0.02), finMat());
      am.frustumCulled = false;
      this.anal.add(am);
      this.anal.position.copy(at(0.28, -1, 0, 0.9));
      this.body.add(this.anal);
      const tm = new THREE.Mesh(fanFin((t) => H * (0.36 + 0.06 * Math.sin(t * Math.PI)), Math.PI * 0.68, Math.PI * 1.32, 8, finColor, H * 0.03), finMat());
      tm.frustumCulled = false;
      this.tail.add(tm);
      this.tail.position.copy(at(0.03, 0, 0));
      this.body.add(this.tail);
    }
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    const a = THREE.MathUtils.clamp(p.extend, 0, 1);
    const spike = THREE.MathUtils.clamp(p.extend - 1, 0, 1);
    const H = this.H;
    const open = THREE.MathUtils.smoothstep(a, 0.15, 0.7);
    const breathe = Math.sin(p.phase * 1.2) * 0.015 * (1 - a);
    this.obj.position.set(p.x, -p.y + a * H * 0.1 + (a >= 1 ? Math.sin(p.phase * 2) * H * 0.02 : 0), 0);
    if (a > 0.6) this.face += ((Math.cos(p.angle) >= 0 ? 0 : Math.PI) - this.face) * Math.min(1, dt * 3);
    this.obj.rotation.set(p.dead ? Math.PI : 0, -this.face + 0.3 * Math.cos(this.face) * a, a >= 1 ? Math.sin(p.phase) * 0.03 : 0);
    this.body.scale.set(1, 1 + breathe, 1 + breathe);
    this.lids.forEach((l) => l.scale.setScalar(Math.max(0.001, 1 - THREE.MathUtils.smoothstep(a, 0.1, 0.4) * 0.9)));
    // Pectorales: plegadas contra el cuerpo al dormir → abanico abierto que rema despacio
    this.pecs.forEach((f, i) => {
      const s = f.userData.side as number;
      const walk = Math.sin(p.phase * 2.2 + i * Math.PI) * 0.18 * a;
      f.rotation.set(s * (0.05 + 0.3 * open), 0, 0.9 * (1 - open) + walk);
      f.scale.setScalar(Math.max(0.001, 0.12 + 0.88 * open));
    });
    // Dorsal: plegada sobre el lomo → levantada; erizada del todo al enfadarse
    this.dorsal.scale.set(1, Math.max(0.001, 0.08 + 0.62 * open + 0.3 * spike), 1);
    this.glands.forEach((gl) => gl.scale.set(Math.max(0.001, spike), Math.max(0.001, spike * 1.5), Math.max(0.001, spike)));
    this.anal.scale.setScalar(Math.max(0.001, 0.1 + 0.9 * open));
    this.tail.scale.set(Math.max(0.001, 0.25 + 0.75 * open), Math.max(0.001, 0.3 + 0.7 * open), 1);
    this.tail.rotation.y = Math.sin(p.phase * 2.2) * 0.35 * a;
    // Boca: la barbilla bascula hacia delante y abajo y deja ver la garganta
    this.jaw.rotation.z = -p.mouth * 0.6;
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ================================================================ cangrejo de caja (Acorazado)
// Calappa flammea / C. granulata: caparazón muy abombado y liso, crema rosado con llamas rojizas que bajan
// desde la cima, expansiones laterales dentadas que tapan las patas, y dos pinzas enormes y aplastadas,
// con una cresta de dientes en el borde, que se cierran delante de la cara como las dos hojas de una puerta.

const CRAB_P = 124; // = BOXCRAB.palmLen

/** Palma aplastada con cresta: placa lenticular (gruesa en el centro, fina en el borde) con la cara exterior granulada. */
function crabPalmGeo(P: number): THREE.BufferGeometry {
  const NU = 40;
  const NV = 18;
  // Medio óvalo: borde interior recto (el que se junta con la otra pinza) y borde exterior muy curvo,
  // con la cresta de dientes triangulares desde la mitad hasta la punta.
  const inner = (u: number) => -19 + 3 * Math.sin(Math.PI * u);
  const tooth = (u: number) => {
    if (u < 0.34 || u > 0.99) return 0;
    const k = frac((u - 0.34) * 11);
    return 11 * (1 - Math.abs(k - 0.5) * 2) * ramp(0.34, 0.44, u) * ramp(1, 0.94, u);
  };
  const outer = (u: number) => inner(u) + 82 * Math.sqrt(Math.max(0.04, 1 - ((u - 0.56) / 0.46) ** 2)) + tooth(u);
  const pos: number[] = [];
  const idx: number[] = [];
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= NU; i++) {
      const u = i / NU;
      for (let j = 0; j <= NV; j++) {
        const v = j / NV;
        const y = inner(u) + (outer(u) - inner(u)) * v;
        const th = Math.sqrt(Math.sin(Math.PI * v) * Math.sin(Math.PI * Math.min(1, u * 1.15 + 0.02)));
        let z = th * 15;
        if (side > 0) z += th * 3 * Math.max(0, noise(u * 3.2, v * 2.4, 1.4));
        pos.push(u * P, y, side * z);
      }
    }
    for (let i = 0; i < NU; i++)
      for (let j = 0; j < NV; j++) {
        const a = base + i * (NV + 1) + j;
        const b = a + NV + 1;
        if (side > 0) idx.push(a, b, a + 1, b, b + 1, a + 1);
        else idx.push(a, a + 1, b, b, a + 1, b + 1);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class BoxCrabModel {
  readonly obj = new THREE.Group();
  private mats: THREE.MeshToonMaterial[] = [];
  private legs: { g: THREE.Group; lo: THREE.Group; s: number; k: number }[] = [];
  private armSeg: [THREE.Mesh, THREE.Mesh][] = [];
  private palms: THREE.Group[] = [];
  private fingers: THREE.Group[] = [];
  private eyeG: THREE.Group[] = [];
  private elbows: THREE.Mesh[] = [];
  private up = new THREE.Vector3(0, 1, 0);
  constructor() {
    const CREAM = col(0xf1d2bc);
    const PINK = col(0xe9a690);
    const FLAME = col(0xa8302c);
    const FLAME2 = col(0xcc5544);
    const RIM = col(0xd9b49a);
    const SPOT = col(0xb3322e);
    const DOME_Y = 34;
    const RX = 162;
    const RY = 132;
    const RZ = 120;
    // ---- Caparazón: cúpula lisa y alta con expansiones laterales dentadas
    const dg = new THREE.SphereGeometry(1, 80, 40, 0, Math.PI * 2, 0, Math.PI * 0.54);
    const p = dg.attributes.position as THREE.BufferAttribute;
    const dirs: THREE.Vector3[] = [];
    for (let i = 0; i < p.count; i++) {
      const n = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i));
      dirs.push(n.clone());
      const phi = Math.acos(THREE.MathUtils.clamp(n.y, -1, 1));
      const th = Math.atan2(n.z, n.x);
      // Expansión lateral (clipeiforme): el borde de atrás y de los lados se ensancha en un ala con dientes
      const lat = Math.abs(n.x) / Math.max(0.001, Math.hypot(n.x, n.z));
      const wing = ramp(0.3 * Math.PI, 0.5 * Math.PI, phi) * ramp(0.3, 0.8, lat) * ramp(0.5, -0.1, n.z);
      const teeth = wing * 0.05 * Math.max(0, Math.sin(th * 30));
      // Granulado suave
      const gr = 0.012 * Math.max(0, noise(n.x * 2.2, n.z * 2.2 + n.y * 1.7, 2.2));
      const f = 1 + gr + wing * 0.18 + teeth;
      // El ala queda casi horizontal: se aplana hacia abajo
      p.setXYZ(i, n.x * RX * f, n.y * RY * (1 - wing * 0.25) + wing * 10, n.z * RZ * f);
    }
    dg.computeVertexNormals();
    const dome = mesh(dg, this.mats, (x, y, z) => {
      const n = new THREE.Vector3(x / RX, y / RY, z / RZ).normalize();
      const phi = Math.acos(THREE.MathUtils.clamp(n.y, -1, 1));
      const th = Math.atan2(n.z, n.x);
      let c = CREAM.clone().lerp(PINK, 0.35 + 0.3 * Math.sin(phi * 2));
      // Llamas: franjas onduladas que bajan desde la cima, más marcadas atrás y en los lados
      const fl = Math.sin(th * 15 + Math.sin(phi * 9 + th * 2) * 1.4);
      const fade = ramp(0.08 * Math.PI, 0.2 * Math.PI, phi) * ramp(0.5 * Math.PI, 0.38 * Math.PI, phi);
      if (fl > 0.35) c.lerp(fl > 0.7 ? FLAME : FLAME2, fade * (0.75 + 0.25 * ramp(0.6, -0.3, n.z)));
      // Motas rojas en el frente
      if (noise(n.x * 3.1, n.y * 3.3 + n.z, 1.6) > 0.62) c.lerp(SPOT, 0.55);
      if (phi > 0.44 * Math.PI) c.lerp(RIM, 0.5);
      return c;
    }, THREE.DoubleSide);
    dome.position.y = DOME_Y;
    this.obj.add(dome);
    void dirs;
    // Panza: tapa la base
    const belly = mesh(new THREE.CircleGeometry(1, 40), this.mats, solid(0xe2c6ae), THREE.DoubleSide);
    belly.rotation.x = Math.PI / 2;
    belly.scale.set(RX * 0.98, RZ * 0.98, 1);
    belly.position.y = DOME_Y + Math.cos(Math.PI * 0.54) * RY + 2;
    this.obj.add(belly);
    // ---- Cara (punto débil): marco bucal y los dos maxilípedos como puertecitas
    const frame = mesh(new THREE.SphereGeometry(1, 24, 14), this.mats, (x, y) => (y > 0.5 ? col(0xe8b5a0) : col(0xb94a44).lerp(col(0x7a2234), ramp(0.3, -0.8, y))));
    frame.scale.set(44, 34, 12);
    frame.position.set(0, 90, 110);
    this.obj.add(frame);
    for (const s of [1, -1]) {
      const mx = mesh(new THREE.SphereGeometry(1, 16, 12), this.mats, (x, y) => {
        return col(0xe07a68).lerp(col(0xf3c0a8), ramp(0.2, 0.9, y) * 0.6).lerp(col(0x8a2a36), ramp(0.55, 1, Math.abs(x)) * 0.7);
      });
      mx.scale.set(17, 29, 7);
      mx.position.set(s * 12, 86, 121);
      mx.rotation.z = s * 0.08;
      this.obj.add(mx);
    }
    // ---- Ojos: cortos, en sus órbitas del borde frontal, asomando por encima de las pinzas
    for (const s of [1, -1]) {
      const orb = mesh(new THREE.SphereGeometry(11, 12, 8), this.mats, solid(0x6a2a2a));
      orb.scale.set(1.3, 0.8, 0.6);
      orb.position.set(s * 26, 128, 92);
      this.obj.add(orb);
      const eg = new THREE.Group();
      eg.position.set(s * 26, 122, 96);
      const st = mesh(new THREE.CylinderGeometry(4, 5.5, 18, 8), this.mats, solid(0xf1d6c2));
      st.position.y = 7;
      eg.add(st);
      const e = mesh(new THREE.SphereGeometry(7.5, 12, 10), this.mats, (_x, y) => (y > 2 ? col(0x2a1c22) : col(0x6b4a3e)));
      e.position.y = 18;
      eg.add(e);
      const hl = mesh(new THREE.SphereGeometry(2.4, 6, 4), this.mats, solid(0xffffff));
      hl.position.set(-2, 21, 6.5);
      eg.add(hl);
      // Antenitas plumosas entre los ojos
      const an = mesh(new THREE.ConeGeometry(1.6, 16, 5), this.mats, solid(0xe7b7a0));
      an.position.set(-s * 10, 10, 2);
      an.rotation.z = s * 0.5;
      eg.add(an);
      this.obj.add(eg);
      this.eyeG.push(eg);
    }
    // ---- Patas: recogidas bajo las alas del caparazón; solo asoman las puntas
    for (const s of [1, -1]) {
      for (let k = 0; k < 4; k++) {
        const g = new THREE.Group();
        g.position.set(s * (100 + k * 12), 42, 46 - k * 34);
        const ug = new THREE.CylinderGeometry(8, 10, 46, 8);
        ug.scale(1, 1, 0.7);
        ug.translate(0, 23, 0);
        const u = mesh(ug, this.mats, (_x, y) => CREAM.clone().lerp(PINK, y / 46).lerp(SPOT, Math.sin(y * 0.3) > 0.8 ? 0.4 : 0));
        u.rotation.z = -s * 1.3;
        g.add(u);
        const lo = new THREE.Group();
        lo.position.set(s * Math.sin(1.3) * 46, Math.cos(1.3) * 46, 0);
        const lg = new THREE.ConeGeometry(7, 52, 7);
        lg.scale(1, 1, 0.7);
        lg.translate(0, -26, 0);
        const l = mesh(lg, this.mats, (_x, y) => (y < -40 ? col(0x8a4a3a) : CREAM.clone().lerp(PINK, 0.4)));
        lo.add(l);
        lo.add(mesh(new THREE.SphereGeometry(7.5, 10, 8), this.mats, () => CREAM.clone().lerp(PINK, 0.5)));
        lo.rotation.z = s * 0.25;
        g.add(lo);
        this.obj.add(g);
        this.legs.push({ g, lo, s, k });
      }
    }
    // ---- Brazos (mero y carpo, cortos y aplastados) y las pinzas-escudo
    for (let i = 0; i < 2; i++) {
      const cg = new THREE.CylinderGeometry(1, 1.1, 1, 10);
      cg.scale(1, 1, 0.75);
      const mk = () => mesh(cg.clone(), this.mats, (x, y) => CREAM.clone().lerp(PINK, 0.4 + y * 0.4).lerp(SPOT, noise(x * 2, y * 4, 1) > 0.6 ? 0.6 : 0));
      const a = mk();
      const b = mk();
      const elbow = mesh(new THREE.SphereGeometry(17, 12, 10), this.mats, () => PINK.clone().lerp(CREAM, 0.3));
      this.obj.add(a, b, elbow);
      this.armSeg.push([a, b]);
      this.elbows.push(elbow);
      const palm = new THREE.Group();
      const P = CRAB_P;
      const pg = crabPalmGeo(P);
      const pm = mesh(pg, this.mats, (x, y, z) => {
        const u = x / P;
        const t = Math.abs(z);
        let c = col(0xe39a82).lerp(col(0xf5d2bd), ramp(2, 12, t) * 0.55);
        // Borde fino y la cresta: dientes claros con la punta roja
        if (t < 3) c.lerp(col(0xfbe9da), 0.7);
        if (y > 52 && t < 5) c.lerp(SPOT, ramp(52, 66, y));
        // Motas rojas grandes en la cara exterior, como C. granulata
        if (z > 4 && noise(u * 2.6, y * 0.04, 1.2) > 0.5) c.lerp(FLAME, 0.8);
        if (z < -2) c.lerp(col(0xfbf1e8), 0.4);
        return c;
      }, THREE.DoubleSide);
      palm.add(pm);
      // Dedos cortos y ganchudos en la esquina interior de la punta, doblados hacia dentro
      const hook = (len: number, r0: number, ang: number) => {
        const h = new THREE.ConeGeometry(r0, len, 8);
        h.scale(1, 1, 0.7);
        h.translate(0, len / 2, 0);
        h.rotateZ(ang);
        return h;
      };
      const fx = hook(20, 6, Math.PI + 0.3);
      fx.translate(P * 0.93, -14, 0);
      palm.add(mesh(fx, this.mats, (_x, y) => (y < -34 ? col(0x6a2a24) : CREAM.clone().lerp(PINK, 0.5))));
      const fg = new THREE.Group();
      fg.position.set(P * 0.8, -16, 0);
      fg.add(mesh(hook(24, 6.5, Math.PI + 0.1), this.mats, (_x, y) => (y < -24 ? col(0x5a2420) : col(0xe9b9a4))));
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
      this.seg(this.armSeg[i][0], S, E, 17);
      this.seg(this.armSeg[i][1], E, W, 15);
      this.elbows[i].position.copy(E);
      const p = this.palms[i];
      p.position.copy(W);
      p.rotation.set(0, 0, -a.ang);
      p.scale.set(1, -s, 1);
      this.fingers[i].rotation.z = -a.open * 0.9;
    });
    for (const l of this.legs) {
      const ph = rig.walk * 2 + l.k * 1.4 + (l.s > 0 ? 0 : Math.PI);
      const lift = Math.max(0, Math.sin(ph));
      l.g.rotation.z = l.s * lift * 0.12;
      l.lo.rotation.z = l.s * (0.25 + lift * 0.2);
    }
    this.eyeG.forEach((e, i) => {
      e.scale.setScalar(0.6 + rig.eyes * 0.4);
      e.rotation.z = Math.sin(t * 1.3 + i * 2) * 0.12;
      e.position.y = 116 + rig.eyes * 12;
    });
    setFx(this.mats, rig.flash, 0);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

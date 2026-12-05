// Propuestas de modelos nuevos para los guardianes que desentonan (aún no se usan en el juego):
// camarón mantis pavo real, nutria marina, pulpo de anillos azules, pulpo gigante y dragón de mar foliáceo.
// Misma técnica que Nanuk o Centella: cuerpos de una sola pieza con colores por vértice y sombreado de dibujo animado.
import * as THREE from 'three';
import type { EnemyDef } from '../src/config';
import { Model3D, Pose3D, Tubes, disposeObj, paint, setFx, vcMat } from '../src/creatures3d';

const col = (c: number) => new THREE.Color(c);
const sstep = (a: number, b: number, x: number) => THREE.MathUtils.smoothstep(x, a, b);
const frac = (x: number) => x - Math.floor(x);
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
 * Camarón mantis pavo real (Odontodactylus scyllarus): cuerpo largo y algo aplanado de una pieza, verde con el
 * caparazón moteado, ojos trinoculares en pedúnculo, escamas antenales naranjas, patas rojas, abanico de cola con
 * manchas azules y rojas, y los mazos (apéndices raptores) plegados bajo la cabeza como una navaja.
 * mouth: carga (los mazos se recogen). extend: golpe (salen disparados hacia delante).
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
    const L = def.len * 1.3;
    const H = def.h * 1.3;
    this.obj.add(this.body);
    const GREEN = col(0x2f9a52);
    const LIME = col(0x8fd04a);
    const OLIVE = col(0x5e7a2c);
    const DARK = col(0x1d4a2a);
    const BELLY = col(0xf0a868);
    const BLUE = col(0x2a6cf0);
    // Abdomen de 6 segmentos con borde marcado; caparazón delante (u > 0.62)
    const base = keyed([[0, 0, 0.14, 0.2], [0.05, 0, 0.28, 0.36], [0.14, 0.01, 0.38, 0.46], [0.4, 0.03, 0.44, 0.5], [0.6, 0.04, 0.45, 0.5], [0.64, 0.04, 0.43, 0.48], [0.8, 0.03, 0.38, 0.42], [0.92, 0.01, 0.28, 0.3], [1, 0, 0.12, 0.14]]);
    const segOf = (u: number) => (u > 0.06 && u < 0.62 ? (u - 0.06) / 0.56 * 6 : -1);
    const prof = (u: number): [number, number, number] => {
      const [cy, hh, hw] = base(u);
      const s = segOf(u);
      const k = s >= 0 ? 0.93 + 0.07 * frac(s) : 1;
      return [cy, hh * k, hw * k];
    };
    const g = loft(L, H, prof, (u, yn, zn) => {
      if (yn < -0.45) return BELLY.clone().lerp(col(0xffd8a8), sstep(-0.6, -1, yn));
      const s = segOf(u);
      let c = GREEN.clone().lerp(LIME, sstep(0.1, -0.4, yn) * 0.7);
      if (s >= 0 && frac(s) > 0.88) c = DARK.clone().lerp(BLUE, 0.35);
      if (u >= 0.62) {
        c = OLIVE.clone().lerp(LIME, sstep(0.2, -0.4, yn) * 0.5);
        if (noise(u * 8, zn * 3 + yn * 2, 1.7) > 0.35) c = DARK.clone();
      }
      if (u > 0.9) c = col(0xe8603a).lerp(col(0xffa040), sstep(0.92, 1, u));
      if (Math.abs(zn) > 0.92 && yn > -0.3 && u < 0.62) c.lerp(col(0xff8a3a), 0.5); // reborde naranja a los lados
      return c;
    }, 64, 26);
    this.body.add(mesh(g, this.mats));
    // Ojos: pedúnculo y ojo alargado con su franja central
    for (const s of [1, -1]) {
      const eg = new THREE.Group();
      eg.position.set(L * 0.47, H * 0.18, s * H * 0.09);
      eg.rotation.z = -0.35;
      eg.rotation.x = s * -0.25;
      const st = mesh(new THREE.CylinderGeometry(H * 0.05, H * 0.07, H * 0.32, 8), this.mats, solid(0x2f8a52));
      st.position.y = H * 0.16;
      eg.add(st);
      const eg2 = new THREE.SphereGeometry(H * 0.13, 14, 12);
      eg2.scale(1, 1.45, 1);
      const eye = mesh(eg2, this.mats, (_x, y) => (Math.abs(y) < H * 0.025 ? col(0x14202a) : y > 0 ? col(0x36d0c0) : col(0x1aa0b8)));
      eye.position.y = H * 0.42;
      eg.add(eye);
      this.body.add(eg);
      this.eyes.push(eg);
    }
    // Escamas antenales (paletas naranjas con borde rojo) y anténulas
    for (const s of [1, -1]) {
      const sg = new THREE.SphereGeometry(1, 12, 8);
      sg.scale(L * 0.075, H * 0.035, H * 0.14);
      const sc = mesh(sg, this.mats, (x) => (x > L * 0.05 ? col(0xd8303a) : col(0xff9a3a)));
      sc.position.set(L * 0.53, H * 0.04, s * H * 0.24);
      sc.rotation.set(s * 0.5, s * 0.3, 0.15);
      this.body.add(sc);
      for (const k of [0, 1]) {
        const al = L * (0.32 + k * 0.08);
        const ag = new THREE.CylinderGeometry(H * 0.012, H * 0.03, al, 5);
        ag.translate(0, al / 2, 0);
        const an = mesh(ag, this.mats, (_x, y) => (Math.floor(y / (H * 0.12)) % 2 ? col(0xffd060) : col(0xe86030)));
        an.position.set(L * 0.5, H * 0.1, s * H * (0.06 + k * 0.06));
        an.rotation.set(s * (0.25 + k * 0.2), 0, -1.05 + k * 0.25);
        this.body.add(an);
      }
    }
    // Mazos: mero (grueso, rojo con motas blancas) + antebrazo con el mazo (bola), plegados como una navaja
    for (const s of [1, -1]) {
      const merus = new THREE.Group();
      merus.position.set(L * 0.38, -H * 0.3, s * H * 0.28);
      const mg = new THREE.SphereGeometry(1, 14, 10);
      mg.scale(L * 0.12, H * 0.11, H * 0.1);
      mg.translate(L * 0.12, 0, 0);
      merus.add(mesh(mg, this.mats, (x, y, z) => (noise(x * 0.3, y * 0.3 + z * 0.2) > 0.55 ? col(0xfff2e0) : col(0xd8344a).lerp(col(0xff7a5a), sstep(0, H * 0.1, y)))));
      const fore = new THREE.Group();
      fore.position.x = L * 0.23;
      const fg = new THREE.CylinderGeometry(H * 0.06, H * 0.08, L * 0.14, 8);
      fg.rotateZ(-Math.PI / 2);
      fg.translate(L * 0.07, 0, 0);
      fore.add(mesh(fg, this.mats, solid(0xe84a5a)));
      const cg = new THREE.SphereGeometry(H * 0.13, 14, 12);
      cg.scale(1.35, 1, 0.9);
      const club = mesh(cg, this.mats, (x) => (x > H * 0.08 ? col(0xfff4e8) : col(0xc8203a)));
      club.position.x = L * 0.16;
      fore.add(club);
      merus.add(fore);
      this.body.add(merus);
      this.clubs.push({ merus, fore });
    }
    // Patas marchadoras (rojas, finas) bajo el tórax
    for (let k = 0; k < 3; k++) {
      for (const s of [1, -1]) {
        const lg = new THREE.Group();
        lg.position.set(L * (0.22 - k * 0.055), -H * 0.32, s * H * 0.32);
        const a = mesh(new THREE.CylinderGeometry(H * 0.025, H * 0.035, H * 0.4, 5), this.mats, solid(0xd83a3a));
        a.position.y = -H * 0.18;
        a.rotation.z = 0.25;
        lg.add(a);
        lg.rotation.x = s * 0.35;
        this.body.add(lg);
        this.legs.push(lg);
      }
    }
    // Pleópodos (paletas nadadoras) bajo el abdomen
    for (let k = 0; k < 5; k++) {
      const pg = new THREE.SphereGeometry(1, 8, 6);
      pg.scale(L * 0.035, H * 0.12, H * 0.02);
      pg.translate(0, -H * 0.1, 0);
      const pl = mesh(pg, this.mats, solid(0xf08a50));
      pl.position.set(L * (0.06 - k * 0.085), -H * 0.3, 0);
      this.body.add(pl);
      this.pleo.push(pl);
    }
    // Abanico de la cola: telson verde con quillas y urópodos con manchas azules y rojas
    this.fan.position.set(-L * 0.47, H * 0.01, 0);
    const tg = new THREE.SphereGeometry(1, 14, 8);
    tg.scale(L * 0.11, H * 0.07, H * 0.3);
    tg.translate(-L * 0.06, 0, 0);
    this.fan.add(mesh(tg, this.mats, (x, _y, z) => (Math.abs(Math.sin(z * 0.6)) < 0.2 ? col(0xffc040) : x < -L * 0.11 ? col(0x1d4a2a) : col(0x3aa858))));
    for (const s of [1, -1]) {
      for (const k of [0, 1]) {
        const ug = new THREE.SphereGeometry(1, 12, 8);
        ug.scale(L * 0.11, H * 0.05, H * 0.2);
        ug.translate(-L * 0.06, 0, 0);
        const u = mesh(ug, this.mats, (x) => (x < -L * 0.1 ? col(0xe83a2a) : x < -L * 0.04 ? BLUE.clone() : col(0xffb040)));
        u.position.set(0, 0, s * H * (0.16 + k * 0.12));
        u.rotation.set(s * (0.3 + k * 0.25), s * (0.35 + k * 0.3), (k ? -1 : 1) * 0.35);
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
      // Plegado: mero hacia delante y abajo, antebrazo doblado hacia atrás bajo él
      c.merus.rotation.z = punch > 0 ? -0.15 + punch * 0.25 : -0.55 + charge * 0.25;
      c.fore.rotation.z = punch > 0 ? -2.9 * (1 - punch) : -2.75 - charge * 0.2;
    }
    this.pleo.forEach((q, i) => (q.rotation.z = Math.sin(p.phase * 6 - i * 0.9) * 0.5));
    this.legs.forEach((l, i) => (l.rotation.z = Math.sin(p.phase * 2.5 + i) * 0.15));
    this.eyes.forEach((e, i) => (e.rotation.y = Math.sin(p.phase * 0.6 + i * 2.1) * 0.5));
    this.fan.rotation.z = Math.sin(p.phase * 1.4) * 0.15;
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

// ================================================================ nutria marina

/**
 * Nutria marina (Enhydra lutris): flota boca arriba, cuerpo largo y peludo de una pieza, marrón oscuro con la cabeza
 * y el pecho canosos, hocico corto con nariz negra y bigotes, patas traseras palmeadas como aletas y cola plana.
 * Sujeta una piedra sobre el pecho. mouth: la levanta para lanzarla; extend > 0.5: ya la ha lanzado.
 */
export class SeaOtterModel implements Model3D {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private arms: THREE.Group[] = [];
  private feet: THREE.Group[] = [];
  private stone: THREE.Mesh;
  private head = new THREE.Group();
  private mats: THREE.MeshToonMaterial[] = [];
  private f = new Facing();
  private sx: number;
  private sy: number;
  private sh: number;
  constructor(def: EnemyDef) {
    const L = def.len * 1.25;
    const H = def.h * 1.25;
    this.sx = L * 0.15;
    this.sy = H * 0.66;
    this.sh = H;
    this.obj.add(this.body);
    const FUR = col(0x4e3220);
    const FUR2 = col(0x6e4a30);
    const GREY = col(0xd8c8aa);
    // Tronco boca arriba: de la cola (u=0) al cuello (u=1). El vientre mira hacia arriba
    const prof = keyed([[0, 0.05, 0.05, 0.12], [0.1, 0.05, 0.07, 0.2], [0.2, 0.04, 0.12, 0.24], [0.26, 0.05, 0.3, 0.36], [0.5, 0.08, 0.44, 0.46], [0.74, 0.08, 0.42, 0.44], [0.9, 0.06, 0.32, 0.34], [1, 0.05, 0.26, 0.28]]);
    const g = loft(L * 0.82, H, prof, (u, yn, zn) => {
      let c = FUR.clone().lerp(FUR2, sstep(0.3, 1, yn) * 0.6);
      if (noise(u * 9, yn * 2 + zn * 3, 2.2) > 0.5) c.lerp(col(0x8a6648), 0.35);
      c.lerp(GREY, sstep(0.78, 1, u) * (0.5 + 0.5 * sstep(-0.3, 0.6, yn)));
      return c;
    }, 50, 24);
    const trunk = mesh(g, this.mats);
    trunk.position.x = -L * 0.1;
    this.body.add(trunk);
    // Cabeza redonda, canosa, girada hacia arriba-delante
    this.head.position.set(L * 0.36, H * 0.12, 0);
    this.head.rotation.z = 0.35;
    this.body.add(this.head);
    const hg = new THREE.SphereGeometry(H * 0.36, 20, 16);
    hg.scale(1.1, 0.95, 1.05);
    this.head.add(mesh(hg, this.mats, (x, y) => GREY.clone().lerp(col(0xa08868), sstep(H * 0.1, -H * 0.3, x) * 0.6 + (y < -H * 0.2 ? 0.2 : 0))));
    const mg = new THREE.SphereGeometry(H * 0.2, 16, 12);
    mg.scale(1.15, 0.8, 1.25);
    const muzzle = mesh(mg, this.mats, solid(0xeee2cc));
    muzzle.position.set(H * 0.3, -H * 0.06, 0);
    this.head.add(muzzle);
    const ng = new THREE.SphereGeometry(H * 0.075, 10, 8);
    ng.scale(1, 0.7, 1.4);
    const nose = mesh(ng, this.mats, solid(0x18120e));
    nose.position.set(H * 0.5, -H * 0.0, 0);
    this.head.add(nose);
    for (const s of [1, -1]) {
      const eye = mesh(new THREE.SphereGeometry(H * 0.055, 10, 8), this.mats, solid(0x0c0a08));
      eye.position.set(H * 0.24, H * 0.13, s * H * 0.22);
      this.head.add(eye);
      const shine = mesh(new THREE.SphereGeometry(H * 0.018, 6, 4), this.mats, solid(0xffffff));
      shine.position.set(H * 0.27, H * 0.16, s * H * 0.255);
      this.head.add(shine);
      const ear = mesh(new THREE.SphereGeometry(H * 0.06, 8, 6), this.mats, solid(0x5a4030));
      ear.position.set(-H * 0.12, H * 0.22, s * H * 0.28);
      this.head.add(ear);
      for (let w = 0; w < 4; w++) {
        const wg = new THREE.CylinderGeometry(H * 0.006, H * 0.01, H * 0.42, 3);
        wg.translate(0, H * 0.21, 0);
        const wh = mesh(wg, this.mats, solid(0xfffaf0));
        wh.position.set(H * 0.38, -H * 0.08 + w * H * 0.03, s * H * 0.16);
        wh.rotation.set(s * (1.25 + w * 0.08), 0, -0.25 + w * 0.12);
        this.head.add(wh);
      }
    }
    // Brazos cortos que sujetan la piedra sobre el pecho
    for (const s of [1, -1]) {
      const arm = new THREE.Group();
      arm.position.set(L * 0.2, H * 0.3, s * H * 0.24);
      const ag = new THREE.CylinderGeometry(H * 0.07, H * 0.09, H * 0.34, 8);
      ag.translate(0, H * 0.17, 0);
      arm.add(mesh(ag, this.mats, solid(0x3e2818)));
      const pw = mesh(new THREE.SphereGeometry(H * 0.09, 10, 8), this.mats, solid(0x2e1e12));
      pw.position.y = H * 0.36;
      arm.add(pw);
      arm.rotation.set(s * -0.5, 0, -0.5);
      this.body.add(arm);
      this.arms.push(arm);
    }
    this.stone = mesh(new THREE.IcosahedronGeometry(H * 0.16, 1), this.mats, (x, y) => (noise(x * 0.3, y * 0.3) > 0.3 ? col(0x6e737a) : col(0x9aa0a8)));
    this.stone.position.set(L * 0.13, H * 0.66, 0);
    this.body.add(this.stone);
    // Patas traseras palmeadas (grandes, asomando hacia arriba) y cola plana
    for (const s of [1, -1]) {
      const ft = new THREE.Group();
      ft.position.set(-L * 0.28, H * 0.22, s * H * 0.22);
      const lg = new THREE.CylinderGeometry(H * 0.07, H * 0.09, H * 0.22, 8);
      lg.translate(0, H * 0.11, 0);
      ft.add(mesh(lg, this.mats, solid(0x3e2818)));
      const fg = new THREE.SphereGeometry(1, 12, 8);
      fg.scale(H * 0.12, H * 0.3, H * 0.05);
      fg.translate(0, H * 0.45, 0);
      ft.add(mesh(fg, this.mats, (_x, y) => (y > H * 0.62 ? col(0x1e140c) : col(0x34241a))));
      ft.rotation.set(s * 0.4, 0, 0.55);
      this.body.add(ft);
      this.feet.push(ft);
    }
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    this.f.apply(this.obj, p, dt, 0.45, Math.sin(p.phase * 0.5) * 0.12);
    const bob = Math.sin(p.phase * 1.1);
    this.body.position.y = bob * 2;
    this.head.rotation.z = 0.35 + Math.sin(p.phase * 0.7) * 0.06;
    const lift = p.mouth;
    const thrown = p.extend > 0.5;
    this.arms.forEach((a, i) => (a.rotation.z = -0.5 + lift * 1.3 + Math.sin(p.phase * 1.4 + i) * 0.05));
    this.stone.visible = !thrown;
    this.stone.position.set(this.sx - lift * this.sh * 0.3, this.sy + lift * this.sh * 0.45, 0);
    this.feet.forEach((ft, i) => (ft.rotation.z = 0.55 + Math.sin(p.phase * 1.6 + i * 1.5) * 0.25));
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

// ================================================================ dragón de mar foliáceo

/**
 * Dragón de mar foliáceo (Phycodurus eques): cuerpo liso de una pieza siguiendo una curva (hocico de tubo largo,
 * cabeza, cuello arqueado, tronco alto con anillos óseos y cola que se enrosca hacia abajo), dorado con franjas
 * claras, y apéndices en forma de hoja ramificados en la cabeza, el lomo, el vientre y la cola.
 * extend: coletazo (la cola se estira).
 */
export class LeafyDragonModel implements Model3D {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  private leaves: { g: THREE.Group; base: number; ph: number }[] = [];
  private mats: THREE.MeshToonMaterial[] = [];
  private f = new Facing();
  constructor(len = 110) {
    const L = len;
    const H = L * 0.15;
    this.obj.add(this.body);
    const GOLD = col(0xd9a22a);
    const OCHRE = col(0xa8701c);
    const PALE = col(0xf6dc8a);
    const STRIPE = col(0xe8f0ff);
    // Eje: de la punta de la cola (u=0) a la punta del hocico (u=1)
    const curve = new THREE.CatmullRomCurve3([
      [-0.2, -0.3], [-0.34, -0.26], [-0.42, -0.14], [-0.4, -0.02], [-0.3, 0.05], [-0.15, 0.06], [0.0, 0.05], [0.12, 0.08],
      [0.2, 0.15], [0.26, 0.2], [0.33, 0.2], [0.42, 0.17], [0.55, 0.12],
    ].map(([x, y]) => new THREE.Vector3(x * L, y * L, 0)), false, 'centripetal');
    const spine = (u: number) => {
      const q = curve.getPointAt(u);
      return new THREE.Vector2(q.x, q.y);
    };
    const prof = keyed([[0, 0, 0.06, 0.06], [0.2, 0, 0.14, 0.13], [0.36, 0, 0.3, 0.24], [0.46, 0.08, 0.66, 0.36], [0.56, 0.07, 0.68, 0.36], [0.64, 0, 0.36, 0.26], [0.7, 0, 0.3, 0.24], [0.76, 0.02, 0.42, 0.3], [0.8, 0, 0.3, 0.24], [0.84, 0, 0.13, 0.12], [0.97, 0, 0.11, 0.1], [1, 0, 0.14, 0.12]]);
    const g = loft(L, H, prof, (u, yn) => {
      let c = GOLD.clone().lerp(PALE, sstep(0.1, -0.7, yn) * 0.6);
      // Anillos óseos
      if (frac(u * 34) < 0.18 && u < 0.72) c.lerp(OCHRE, 0.7);
      // Franjas claras finas en el tronco
      if (u > 0.4 && u < 0.62 && Math.abs(Math.sin(u * 60 + yn * 3)) < 0.12) c = STRIPE.clone();
      if (u > 0.84) c = OCHRE.clone().lerp(GOLD, 0.4);
      return c;
    }, 90, 18, spine);
    this.body.add(mesh(g, this.mats));
    // Ojo
    const hp = curve.getPointAt(0.775);
    for (const s of [1, -1]) {
      const eye = mesh(new THREE.SphereGeometry(H * 0.16, 12, 10), this.mats, (x) => (x > H * 0.04 ? col(0x14100a) : col(0xe8c040)));
      eye.position.set(hp.x + H * 0.05, hp.y + H * 0.08, s * H * 0.24);
      this.body.add(eye);
    }
    // Hojas ramificadas: un tallo con dos o tres hojas
    const leafShape = new THREE.Shape();
    leafShape.moveTo(0, 0);
    leafShape.bezierCurveTo(H * 0.5, H * 0.45, H * 1.3, H * 0.4, H * 1.8, 0);
    leafShape.bezierCurveTo(H * 1.2, -H * 0.28, H * 0.5, -H * 0.3, 0, 0);
    const greens = [0xa8c43a, 0xc8c84a, 0x8aa83a, 0xd8b84a];
    const addFrond = (u: number, side: 1 | -1, size: number, spread = 0) => {
      const c = curve.getPointAt(u);
      const t = curve.getTangentAt(u);
      const n = new THREE.Vector2(-t.y, t.x).multiplyScalar(side);
      const [, hh] = prof(u);
      const g0 = new THREE.Group();
      g0.position.set(c.x + n.x * H * hh * 0.8, c.y + n.y * H * hh * 0.8, (Math.random() - 0.5) * H * 0.3);
      const ang = Math.atan2(n.y, n.x) + spread;
      g0.rotation.z = ang;
      const stalkL = H * 0.9 * size;
      const sg = new THREE.CylinderGeometry(H * 0.03, H * 0.05, stalkL, 5);
      sg.rotateZ(-Math.PI / 2);
      sg.translate(stalkL / 2, 0, 0);
      g0.add(mesh(sg, this.mats, solid(0xb8902a)));
      const forks: [number, number, number][] = [[1, 0.5, 1], [1, -0.55, 0.9], [0.55, 0.9, 0.75]];
      forks.forEach(([at, a, sc], k) => {
        const lg = new THREE.ShapeGeometry(leafShape, 8);
        const leaf = mesh(lg, this.mats, (x, y) => col(greens[(k + Math.round(u * 13)) % 4]).lerp(col(0x5a7a2a), Math.abs(y) < H * 0.03 && x > H * 0.1 ? 0.4 : 0), THREE.DoubleSide);
        leaf.position.set(stalkL * at, 0, (k - 1) * H * 0.08);
        leaf.rotation.set(0.4 * (k - 1), 0, a);
        leaf.scale.setScalar(size * sc);
        g0.add(leaf);
      });
      this.body.add(g0);
      this.leaves.push({ g: g0, base: ang, ph: u * 20 + side });
    };
    // Cabeza y cuello
    addFrond(0.79, 1, 0.7, 0.3);
    addFrond(0.72, 1, 0.8, -0.2);
    addFrond(0.74, -1, 0.6, 0.2);
    // Lomo y vientre del tronco
    for (const [u, sz] of [[0.6, 1.1], [0.52, 1.25], [0.44, 1.1]] as [number, number][]) addFrond(u, 1, sz, (u - 0.52) * 2);
    for (const [u, sz] of [[0.56, 0.9], [0.46, 0.95]] as [number, number][]) addFrond(u, -1, sz, (u - 0.5) * -2);
    // Cola
    addFrond(0.32, 1, 0.8, 0.3);
    addFrond(0.26, -1, 0.75, -0.3);
    addFrond(0.16, 1, 0.6, 0.4);
    this.obj.traverse((o) => (o.frustumCulled = false));
  }
  update(p: Pose3D, dt: number): void {
    this.f.apply(this.obj, p, dt, 0.5);
    this.body.position.y = Math.sin(p.phase * 0.8) * 2;
    for (const l of this.leaves) l.g.rotation.z = l.base + Math.sin(p.phase * 1.3 + l.ph) * 0.14;
    setFx(this.mats, p.flash, p.freeze);
  }
  dispose(): void {
    disposeObj(this.obj);
  }
}

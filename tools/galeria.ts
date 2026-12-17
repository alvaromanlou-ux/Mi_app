// Galería de guardianes y jefes con sus modelos 3D reales (herramienta del creador: npm run dev → /tools/galeria.html)
import * as THREE from 'three';
import { BOSS_TITLES, ENEMIES, EnemyKind, LEVELS } from '../src/config';
import { makeEnemyModel } from '../src/creatures3d';
import { LeafyDragonModel, StonefishModel } from '../src/proposals3d';
import { BOXCRAB, BoxCrabFrontModel, PolarBearModel } from '../src/bosses3d';

const CW = 440, CH = 360, COLS = 4;
// Estado de cada modelo: rehecho en esta revisión, propuesta aún sin meter en el juego, o sin revisar todavía
type Tag = 'nuevo' | 'propuesta' | 'sin revisar';
interface Entry { title: string; sub: string; where: string; obj: THREE.Object3D; boss: boolean; tag: Tag }
const REVISED: string[] = ['blueRing', 'mantis', 'otter', 'inkOcto'];
const entries: Entry[] = [];
const pose = (extend = 0) => ({ x: 0, y: 0, angle: 0, phase: 0.6, mouth: 0.35, flash: 0, freeze: 0, extend, dead: false });

const guards: [EnemyKind, string][] = [['blueRing', 'Océano 1 · nivel 4'], ['mantis', 'Océano 1 · nivel 8'], ['otter', 'Océano 2 · nivel 4'], ['inkOcto', 'Océano 2 · nivel 8'],
  ['rockfish', 'Océano 3 · nivel 4'], ['spotPrawn', 'Océano 3 · nivel 8'], ['narwhalBoss', 'Océano 4 · nivel 4'], ['lionsMane', 'Océano 4 · nivel 8']];
for (const [k, where] of guards) {
  const def = ENEMIES[k];
  const m = makeEnemyModel(def, k === 'rockfish' ? LEVELS[27].biome : undefined)!;
  if (k === 'lionsMane') {
    // Racimos de tentáculos colgando, como en el juego
    const cl: { x: number; y: number }[][] = [];
    for (let c = 0; c < 8; c++) {
      const bx = (c - 3.5) * def.len * 0.08;
      cl.push(Array.from({ length: 18 }, (_, i) => ({ x: bx + Math.sin(i * 0.5 + c) * 10 * (i / 18), y: def.h * 0.15 + i * 16 })));
    }
    (m as unknown as { setClusters: (c: { x: number; y: number }[][]) => void }).setClusters(cl);
  }
  for (let i = 0; i < 40; i++) m.update(pose(k === 'rockfish' ? 1 : 0), 0.05);
  const t = BOSS_TITLES[k]!;
  entries.push({ title: t[0], sub: t[1], where: `Guardián · ${where}`, obj: m.obj, boss: false, tag: REVISED.includes(k) ? 'nuevo' : 'sin revisar' });
  if (k === 'rockfish') {
    // La propuesta del pez piedra, junto al que hay ahora en el juego
    const sf = new StonefishModel(def, LEVELS[27].biome);
    for (let i = 0; i < 40; i++) sf.update(pose(1), 0.05);
    entries.push({ title: t[0], sub: 'pez piedra (propuesta)', where: `Guardián · ${where}`, obj: sf.obj, boss: false, tag: 'propuesta' });
  }
}
{
  const m = makeEnemyModel(ENEMIES.tiger)!;
  for (let i = 0; i < 10; i++) m.update(pose(), 0.05);
  entries.push({ title: 'COLMILLO', sub: 'el tiburón tigre', where: 'Jefe · Océano 1', obj: m.obj, boss: true, tag: 'sin revisar' });
}
{
  const m = new LeafyDragonModel(220);
  for (let i = 0; i < 10; i++) m.update(pose(), 0.05);
  entries.push({ title: 'FRONDA', sub: 'el dragón de mar foliáceo', where: 'Jefe · Océano 2', obj: m.obj, boss: true, tag: 'nuevo' });
}
{
  const m = new BoxCrabFrontModel();
  const arm = (s: number) => ({ sx: s * BOXCRAB.shoulderX, sy: -BOXCRAB.shoulderY, ex: s * 80, ey: -42, wx: s * 16, wy: -22, ang: -Math.PI / 2 + s * 0.1, z: 150, open: 0 });
  m.update({ x: 0, base: 0, walk: 0, arms: [arm(1), arm(-1)], flash: 0, eyes: 1, dead: 0 }, 0);
  entries.push({ title: 'ACORAZADO', sub: 'el cangrejo de caja', where: 'Jefe · Océano 3', obj: m.obj, boss: true, tag: 'sin revisar' });
}
{
  const m = new PolarBearModel(220, 110);
  for (let i = 0; i < 10; i++) m.update({ x: 0, y: 0, face: 1, tilt: 0, swim: 0.4, mouth: 0.4, swipe: 0, stand: 1, eat: 0, flash: 0, dead: 0, walk: 0.6 }, 0.05);
  entries.push({ title: 'NANUK', sub: 'el oso polar', where: 'Jefe · Océano 4', obj: m.obj, boss: true, tag: 'sin revisar' });
}

const rows = Math.ceil(entries.length / COLS);
const W = CW * COLS, H = CH * rows;
const root = document.getElementById('root')!;
root.style.cssText = `position:relative;width:${W}px;height:${H}px;background:linear-gradient(#0d4d78,#06243d)`;
const canvas = document.createElement('canvas');
canvas.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px`;
root.appendChild(canvas);
const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setPixelRatio(window.devicePixelRatio);
r.setSize(W, H, false);
r.setScissorTest(true);
entries.forEach((e, i) => {
  const cx = (i % COLS) * CW, cy = Math.floor(i / COLS) * CH;
  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xdff6ff, 0x203040, 1.3));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-0.4, 1, 0.8);
  scene.add(sun, e.obj);
  e.obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(e.obj);
  const c = box.getCenter(new THREE.Vector3());
  const sz = box.getSize(new THREE.Vector3());
  const availW = CW - 50, availH = CH - 110;
  const k = Math.min(availW / sz.x, availH / sz.y);
  const hw = CW / 2 / k, hh = CH / 2 / k;
  const cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, -5000, 5000);
  cam.position.set(c.x, c.y - 20 / k, 1000);
  cam.updateProjectionMatrix();
  const gy = H - cy - CH;
  r.setViewport(cx, gy, CW, CH);
  r.setScissor(cx, gy, CW, CH);
  r.render(scene, cam);
  const lab = document.createElement('div');
  lab.style.cssText = `position:absolute;left:${cx}px;top:${cy}px;width:${CW}px;height:${CH}px;box-sizing:border-box;border:1px solid rgba(255,255,255,0.08);color:#fff;text-align:center`;
  lab.innerHTML = `<div style="position:absolute;top:10px;width:100%;font-size:12px;letter-spacing:1px;color:${e.boss ? '#ffb03a' : '#7dd3fc'}">${e.boss ? '👑 ' : ''}${e.where.toUpperCase()}</div>
    <div style="position:absolute;top:30px;right:12px;font-size:11px;font-weight:900;letter-spacing:1px;padding:3px 8px;border-radius:9px;${{ nuevo: 'background:#16a34a;color:#fff', propuesta: 'background:#f59e0b;color:#1f1300', 'sin revisar': 'background:rgba(255,255,255,0.15);color:#e2e8f0' }[e.tag]}">${e.tag.toUpperCase()}</div>
    <div style="position:absolute;bottom:34px;width:100%;font-size:26px;font-weight:900;letter-spacing:2px">${e.title}</div>
    <div style="position:absolute;bottom:14px;width:100%;font-size:14px;color:#cbd5e1">${e.sub}</div>`;
  root.appendChild(lab);
});
(window as unknown as { __done: boolean }).__done = true;

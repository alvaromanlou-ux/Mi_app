// Comparativa: modelo actual frente a la propuesta nueva (npm run dev → /tools/propuestas.html)
import * as THREE from 'three';
import { ENEMIES } from '../src/config';
import { makeEnemyModel, Model3D, SeaDragonModel } from '../src/creatures3d';
import { LeafyDragonModel, MantisShrimpModel, OctopusModel, SeaOtterModel } from '../src/proposals3d';

const CW = 560, CH = 380, NAME = 230;
const q = new URLSearchParams(location.search);
const only = q.get('only');
const pose = (extend = 0, mouth = 0.2) => ({ x: 0, y: 0, angle: 0, phase: 0.6, mouth, flash: 0, freeze: 0, extend, dead: false });
const rows: [string, string, () => Model3D, () => Model3D][] = [
  ['PUÑOTRUENO', 'camarón mantis pavo real', () => makeEnemyModel(ENEMIES.mantis)!, () => new MantisShrimpModel(ENEMIES.mantis)],
  ['GUIJARRO', 'nutria marina', () => makeEnemyModel(ENEMIES.otter)!, () => new SeaOtterModel(ENEMIES.otter)],
  ['AZULETE', 'pulpo de anillos azules', () => makeEnemyModel(ENEMIES.blueRing)!, () => new OctopusModel(ENEMIES.blueRing, 'blueRing')],
  ['TINTAOSCURA', 'pulpo gigante', () => makeEnemyModel(ENEMIES.inkOcto)!, () => new OctopusModel(ENEMIES.inkOcto, 'giant')],
  ['FRONDA', 'dragón de mar foliáceo', () => new SeaDragonModel(220), () => new LeafyDragonModel(220)],
];
const list = only ? rows.filter((r) => r[0] === only) : rows;
const W = NAME + CW * 2, H = CH * list.length + 50;
const root = document.getElementById('root')!;
root.style.cssText = `position:relative;width:${W}px;height:${H}px;background:linear-gradient(#0d4d78,#06243d)`;
const canvas = document.createElement('canvas');
canvas.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px`;
root.appendChild(canvas);
const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setPixelRatio(window.devicePixelRatio);
r.setSize(W, H, false);
r.setScissorTest(true);
const head = (x: number, txt: string, c: string) => {
  const d = document.createElement('div');
  d.style.cssText = `position:absolute;left:${x}px;top:12px;width:${CW}px;text-align:center;color:${c};font-weight:900;font-size:18px;letter-spacing:3px`;
  d.textContent = txt;
  root.appendChild(d);
};
head(NAME, 'ANTES', '#94a3b8');
head(NAME + CW, 'PROPUESTA', '#fde68a');
list.forEach(([title, sub, oldF, newF], row) => {
  const cy = 50 + row * CH;
  [oldF, newF].forEach((mk, colI) => {
    const m = mk();
    for (let i = 0; i < 30; i++) m.update(pose(), 0.05);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xdff6ff, 0x203040, 1.3));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-0.4, 1, 0.8);
    scene.add(sun, m.obj);
    m.obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m.obj);
    const c = box.getCenter(new THREE.Vector3());
    const sz = box.getSize(new THREE.Vector3());
    const k = Math.min((CW - 60) / sz.x, (CH - 50) / sz.y);
    const hw = CW / 2 / k, hh = CH / 2 / k;
    const cam = new THREE.OrthographicCamera(-hw, hw, hh, -hh, -5000, 5000);
    cam.position.set(c.x, c.y, 1000);
    cam.updateProjectionMatrix();
    const cx = NAME + colI * CW;
    const gy = H - cy - CH;
    r.setViewport(cx, gy, CW, CH);
    r.setScissor(cx, gy, CW, CH);
    r.render(scene, cam);
    const fr = document.createElement('div');
    fr.style.cssText = `position:absolute;left:${cx}px;top:${cy}px;width:${CW}px;height:${CH}px;box-sizing:border-box;border:1px solid rgba(255,255,255,${colI ? 0.25 : 0.08});${colI ? 'background:rgba(253,230,138,0.04)' : ''}`;
    root.appendChild(fr);
  });
  const lab = document.createElement('div');
  lab.style.cssText = `position:absolute;left:0;top:${cy}px;width:${NAME}px;height:${CH}px;display:flex;flex-direction:column;justify-content:center;align-items:center;color:#fff;text-align:center`;
  lab.innerHTML = `<div style="font-size:24px;font-weight:900;letter-spacing:2px">${title}</div><div style="font-size:14px;color:#cbd5e1;margin-top:4px;padding:0 10px">${sub}</div>`;
  root.appendChild(lab);
});
(window as unknown as { __done: boolean }).__done = true;

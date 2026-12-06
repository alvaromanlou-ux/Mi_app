// Refinado de un guardián: versión anterior frente a la nueva, desde varias vistas (npm run dev → /tools/refinar.html?m=mantis)
import * as THREE from 'three';
import { ENEMIES, LEVELS } from '../src/config';
import { RockfishModel } from '../src/bosses3d';
import type { Model3D } from '../src/creatures3d';
import * as V2 from '../src/proposals3d';
import * as V1 from './proposals_v1';

const CW = 620, CH = 400, NAME = 170;
const q = new URLSearchParams(location.search);
const which = q.get('m') ?? 'mantis';
const makers: Record<string, [string, () => Model3D, () => Model3D]> = {
  mantis: ['PUÑOTRUENO', () => new V1.MantisShrimpModel(ENEMIES.mantis), () => new V2.MantisShrimpModel(ENEMIES.mantis)],
  otter: ['GUIJARRO', () => new V1.SeaOtterModel(ENEMIES.otter), () => new V2.SeaOtterModel(ENEMIES.otter)],
  blueRing: ['AZULETE', () => new V1.OctopusModel(ENEMIES.blueRing, 'blueRing'), () => new V2.BlueRingOctopusModel(ENEMIES.blueRing)],
  giant: ['TINTAOSCURA', () => new V1.OctopusModel(ENEMIES.inkOcto, 'giant'), () => new V2.GiantOctopusModel(ENEMIES.inkOcto)],
  rockfish: ['PEDRUSCO', () => new RockfishModel(ENEMIES.rockfish, LEVELS[27].biome), () => new V2.StonefishModel(ENEMIES.rockfish, LEVELS[27].biome)],
  dragon: ['FRONDA', () => new V1.LeafyDragonModel(220), () => new V2.LeafyDragonModel(220)],
};
const [title, mkOld, mkNew] = makers[which];
// Vistas: [nombre, giro en Y, inclinación de cámara en X, pose]
const views: [string, number, number, { mouth: number; extend: number }][] = which === 'rockfish' ? [
  ['Dormido: una roca más', 0, 0, { mouth: 0, extend: 0 }],
  ['Despierto (tres cuartos)', -0.7, 0.45, { mouth: 0.1, extend: 1 }],
  ['Tragando (succión)', 0, 0, { mouth: 1, extend: 1 }],
  ['Espinas erizadas', -0.5, 0.3, { mouth: 0.15, extend: 2 }],
] : [
  ['De lado (como en el juego)', 0, 0, { mouth: 0.2, extend: 0 }],
  ['Tres cuartos desde arriba', -0.7, 0.55, { mouth: 0.2, extend: 0 }],
  ['Atacando', 0, 0, { mouth: 0, extend: 1 }],
];
const W = NAME + CW * 2, H = CH * views.length + 50;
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
head(NAME, `${title} · ANTERIOR`, '#94a3b8');
head(NAME + CW, `${title} · NUEVA`, '#fde68a');
views.forEach(([vname, yaw, pitch, pz], row) => {
  const cy = 50 + row * CH;
  [mkOld, mkNew].forEach((mk, colI) => {
    const m = mk();
    for (let i = 0; i < 30; i++) m.update({ x: 0, y: 0, angle: 0, phase: 0.6, mouth: pz.mouth, flash: 0, freeze: 0, extend: pz.extend, dead: false }, 0.05);
    const pivot = new THREE.Group();
    pivot.add(m.obj);
    pivot.rotation.set(pitch, yaw, 0);
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight(0xdff6ff, 0x203040, 1.3));
    const sun = new THREE.DirectionalLight(0xffffff, 1.6);
    sun.position.set(-0.4, 1, 0.8);
    scene.add(sun, pivot);
    pivot.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(pivot);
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
  lab.style.cssText = `position:absolute;left:0;top:${cy}px;width:${NAME}px;height:${CH}px;display:flex;align-items:center;justify-content:center;color:#cbd5e1;text-align:center;font-size:15px;padding:0 12px;box-sizing:border-box`;
  lab.textContent = vname;
  root.appendChild(lab);
});
(window as unknown as { __done: boolean }).__done = true;

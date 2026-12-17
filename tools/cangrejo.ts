// Acorazado: modelo actual frente a la propuesta, en las poses de su pelea (npm run dev → /tools/cangrejo.html)
import * as THREE from 'three';
import { BOXCRAB, BoxCrabFrontModel, CrabArm, CrabRig } from '../src/bosses3d';
import { BoxCrabModel } from '../src/proposals3d';

const CW = 620, CH = 420, NAME = 170;
type Arm = { fold: number; ang: number; ext: number; open: number };
// Igual que BoxCrabArenaScene.armPose, con el cangrejo en x = 0 y la arena en y = 0
function armPose(i: number, a: Arm): CrabArm {
  const s = i === 0 ? 1 : -1;
  const sx = s * BOXCRAB.shoulderX, sy = -BOXCRAB.shoulderY;
  const l1 = 70 + 50 * a.ext, l2 = l1;
  const dx = Math.cos(a.ang), dy = Math.sin(a.ang);
  const exE = { x: sx + dx * l1, y: sy + dy * l1 - 18 };
  const exW = { x: sx + dx * (l1 + l2), y: sy + dy * (l1 + l2) };
  const fE = { x: s * 80, y: -42 }, fW = { x: s * 16, y: -22 };
  const fAng = -Math.PI / 2 + s * 0.1;
  const f = a.fold;
  const L = (u: number, v: number) => u + (v - u) * f;
  return { sx, sy, ex: L(exE.x, fE.x), ey: L(exE.y, fE.y), wx: L(exW.x, fW.x), wy: L(exW.y, fW.y), ang: L(a.ang, fAng), z: L(135, 150), open: a.open };
}
const poses: [string, Arm, Arm, number, number][] = [
  ['En guardia: pinzas cerradas como un escudo', { fold: 1, ang: 0, ext: 0, open: 0 }, { fold: 1, ang: Math.PI, ext: 0, open: 0 }, 0, 0.12],
  ['Tres cuartos desde arriba', { fold: 1, ang: 0, ext: 0, open: 0 }, { fold: 1, ang: Math.PI, ext: 0, open: 0 }, -0.6, 0.5],
  ['Barrido: una pinza estirada', { fold: 1, ang: 0, ext: 0, open: 0 }, { fold: 0, ang: Math.PI + 0.25, ext: 1, open: 0.8 }, 0, 0.12],
  ['Cara al descubierto (punto débil)', { fold: 0, ang: -0.5, ext: 0.2, open: 0.3 }, { fold: 0, ang: Math.PI + 0.5, ext: 0.2, open: 0.3 }, 0, 0.12],
];
const W = NAME + CW * 2, H = CH * poses.length + 50;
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
head(NAME, 'ACORAZADO · ACTUAL', '#94a3b8');
head(NAME + CW, 'ACORAZADO · PROPUESTA', '#fde68a');
poses.forEach(([name, ra, la, yaw, pitch], row) => {
  const cy = 50 + row * CH;
  [() => new BoxCrabFrontModel(), () => new BoxCrabModel()].forEach((mk, colI) => {
    const m = mk();
    const rig: CrabRig = { x: 0, base: 0, walk: 0.3, arms: [armPose(0, ra), armPose(1, la)], flash: 0, eyes: 1, dead: 0 };
    m.update(rig, 0.5);
    m.obj.position.z = 0;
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
    const k = Math.min((CW - 40) / sz.x, (CH - 40) / sz.y);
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
    fr.style.cssText = `position:absolute;left:${cx}px;top:${cy}px;width:${CW}px;height:${CH}px;box-sizing:border-box;border:1px solid rgba(255,255,255,${colI ? 0.25 : 0.08})`;
    root.appendChild(fr);
  });
  const lab = document.createElement('div');
  lab.style.cssText = `position:absolute;left:0;top:${cy}px;width:${NAME}px;height:${CH}px;display:flex;align-items:center;justify-content:center;color:#cbd5e1;text-align:center;font-size:15px;padding:0 12px;box-sizing:border-box`;
  lab.textContent = name;
  root.appendChild(lab);
});
(window as unknown as { __done: boolean }).__done = true;

// Puente entre Phaser y Three.js: los dos dibujan en el mismo lienzo WebGL.
// La escena 3D se pinta dentro de la lista de Phaser (objeto Extern), así respeta el orden de capas.
import Phaser from 'phaser';
import * as THREE from 'three';
import { GAME_H, GAME_W } from './config';

let renderer: THREE.WebGLRenderer | null = null;

function getRenderer(game: Phaser.Game): THREE.WebGLRenderer {
  if (renderer) return renderer;
  const pr = game.renderer as Phaser.Renderer.WebGL.WebGLRenderer;
  renderer = new THREE.WebGLRenderer({ canvas: game.canvas, context: pr.gl as WebGL2RenderingContext, antialias: true });
  renderer.autoClear = false;
  renderer.setPixelRatio(1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  return renderer;
}

/** Degradado de 3 tonos para el sombreado tipo dibujo animado. */
let toonRamp: THREE.DataTexture | null = null;
export function toonGradient(): THREE.DataTexture {
  if (toonRamp) return toonRamp;
  const data = new Uint8Array([90, 90, 90, 255, 175, 175, 175, 255, 255, 255, 255, 255]);
  toonRamp = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat);
  toonRamp.minFilter = THREE.NearestFilter;
  toonRamp.magFilter = THREE.NearestFilter;
  toonRamp.needsUpdate = true;
  return toonRamp;
}

export class World3D {
  readonly scene = new THREE.Scene();
  readonly camera: THREE.OrthographicCamera;
  readonly hemi: THREE.HemisphereLight;
  readonly sun: THREE.DirectionalLight;
  readonly lamp: THREE.PointLight;
  private extern: Phaser.GameObjects.Extern;

  constructor(phaserScene: Phaser.Scene, depth: number) {
    const r = getRenderer(phaserScene.game);
    this.camera = new THREE.OrthographicCamera(0, GAME_W, 0, -GAME_H, -3000, 3000);
    this.camera.position.set(0, 0, 1000);
    this.hemi = new THREE.HemisphereLight(0xdff6ff, 0x203040, 1.3);
    this.sun = new THREE.DirectionalLight(0xffffff, 1.6);
    this.sun.position.set(-0.4, 1, 0.8);
    this.lamp = new THREE.PointLight(0xfff0c0, 0, 420, 1.2);
    this.scene.add(this.hemi, this.sun, this.sun.target, this.lamp);

    this.extern = phaserScene.add.extern().setDepth(depth);
    const ext = this.extern as unknown as { render: (pr: Phaser.Renderer.WebGL.WebGLRenderer) => void };
    ext.render = (pr) => {
      // Phaser termina lo que tenga pendiente y suelta el estado de WebGL
      pr.pipelines.clear();
      const gl = pr.gl;
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      r.resetState();
      r.setSize(pr.width, pr.height, false);
      r.setViewport(0, 0, pr.width, pr.height);
      r.clearDepth();
      r.render(this.scene, this.camera);
      r.resetState();
      pr.pipelines.rebind();
    };
    phaserScene.events.once('shutdown', () => this.dispose());
  }

  /** Alinea la cámara 3D con la de Phaser (coordenadas de mundo en píxeles; en 3D el eje Y va hacia arriba). */
  syncCamera(scrollX: number, scrollY: number): void {
    const c = this.camera;
    c.left = scrollX;
    c.right = scrollX + GAME_W;
    c.top = -scrollY;
    c.bottom = -(scrollY + GAME_H);
    c.updateProjectionMatrix();
  }

  dispose(): void {
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
      const mat = m.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((x) => x.dispose());
      else if (mat) mat.dispose();
    });
    this.scene.clear();
  }
}

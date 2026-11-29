import Phaser from 'phaser';
import { audio } from './audio';
import { GAME_H, GAME_W, RES } from './config';
import { getSave } from './save';
import { BootScene } from './scenes/BootScene';
import { DiveScene } from './scenes/DiveScene';
import { ResultScene } from './scenes/ResultScene';
import { ShopScene } from './scenes/ShopScene';
import { UpgradeScene } from './scenes/UpgradeScene';
import { AlbumScene } from './scenes/AlbumScene';
import { ArmoryScene } from './scenes/ArmoryScene';

// Lienzo y contexto propios: WebGL2 con búfer de profundidad, para que Three.js
// (criaturas 3D) y Phaser compartan el mismo lienzo.
const canvas = document.createElement('canvas');
const context = canvas.getContext('webgl2', {
  alpha: false,
  depth: true,
  stencil: true,
  antialias: true,
  premultipliedAlpha: true,
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance',
});

const game = new Phaser.Game({
  type: Phaser.WEBGL,
  canvas,
  context: context as unknown as CanvasRenderingContext2D,
  render: { antialias: true },
  parent: 'game',
  width: GAME_W * RES,
  height: GAME_H * RES,
  backgroundColor: '#04122b',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  input: { activePointers: 2 },
  scene: [BootScene, ShopScene, UpgradeScene, ArmoryScene, AlbumScene, DiveScene, ResultScene],
});

// El navegador solo deja sonar el audio tras un gesto del usuario.
audio.setMuted(getSave().muted);
window.addEventListener('pointerdown', () => audio.unlock());
window.addEventListener('keydown', () => audio.unlock());

// Acceso para depurar desde la consola del navegador.
(window as unknown as { __game: Phaser.Game }).__game = game;

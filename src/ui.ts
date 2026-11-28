import Phaser from 'phaser';
import { audio } from './audio';
import { RES } from './config';

/** Cámara con zoom para dibujar a alta resolución manteniendo coordenadas de 540×960. */
export function setupCamera(scene: Phaser.Scene): void {
  scene.cameras.main.setOrigin(0, 0).setZoom(RES);
}

export const FONT = '"Trebuchet MS", "Arial Rounded MT Bold", Arial, sans-serif';

export function text(
  scene: Phaser.Scene,
  x: number,
  y: number,
  str: string,
  size = 24,
  color = '#ffffff',
  bold = true,
): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, str, {
      fontFamily: FONT,
      fontSize: `${size}px`,
      color,
      fontStyle: bold ? 'bold' : 'normal',
      stroke: '#04122b',
      strokeThickness: Math.max(2, Math.round(size / 7)),
      align: 'center',
      resolution: RES,
    })
    .setOrigin(0.5);
}

export interface Button {
  container: Phaser.GameObjects.Container;
  label: Phaser.GameObjects.Text;
  setEnabled: (on: boolean) => void;
}

export function button(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  color: number,
  onClick: () => void,
  size = 26,
): Button {
  const c = scene.add.container(x, y);
  const shadow = scene.add.graphics();
  shadow.fillStyle(0x000000, 0.35);
  shadow.fillRoundedRect(-w / 2, -h / 2 + 6, w, h, 18);
  const bg = scene.add.graphics();
  const draw = (fill: number) => {
    bg.clear();
    bg.fillStyle(fill);
    bg.fillRoundedRect(-w / 2, -h / 2, w, h, 18);
    bg.fillStyle(0xffffff, 0.18);
    bg.fillRoundedRect(-w / 2 + 6, -h / 2 + 4, w - 12, h * 0.4, 12);
  };
  draw(color);
  const t = text(scene, 0, 0, label, size);
  c.add([shadow, bg, t]);
  c.setSize(w, h);
  c.setInteractive({ useHandCursor: true });
  let enabled = true;
  c.on('pointerdown', () => {
    audio.unlock();
    audio.click();
    if (!enabled) {
      onClick();
      return;
    }
    scene.tweens.add({ targets: c, scale: 0.94, duration: 60, yoyo: true });
    onClick();
  });
  return {
    container: c,
    label: t,
    setEnabled: (on: boolean) => {
      enabled = on;
      draw(on ? color : 0x55606e);
      t.setAlpha(on ? 1 : 0.7);
    },
  };
}

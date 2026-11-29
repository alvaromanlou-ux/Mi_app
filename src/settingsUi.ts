import Phaser from 'phaser';
import { audio } from './audio';
import { GAME_H, GAME_W, Quality } from './config';
import { getQuality, getSave, getSettings, persist, setQuality, vibrate } from './save';
import { text } from './ui';

/**
 * Panel de ajustes reutilizable (menú principal y pausa).
 * Volumen de música y efectos, vibración, sensibilidad, tipo de joystick, calidad y tutorial.
 */
export function openSettings(scene: Phaser.Scene, onClose?: () => void, depth = 200): Phaser.GameObjects.Container {
  const st = getSettings();
  const layer = scene.add.container(0, 0).setDepth(depth).setScrollFactor(0);
  const block = scene.add.rectangle(0, 0, GAME_W, GAME_H, 0x000000, 0.7).setOrigin(0).setInteractive();
  const g = scene.add.graphics();
  g.fillStyle(0x0c2c52, 1);
  g.fillRoundedRect(30, 120, GAME_W - 60, 720, 26);
  g.lineStyle(3, 0x5cc8ff, 0.6);
  g.strokeRoundedRect(30, 120, GAME_W - 60, 720, 26);
  layer.add([block, g, text(scene, GAME_W / 2, 164, '⚙️ AJUSTES', 30, '#ffe066')]);

  const rows: (() => void)[] = [];
  const refresh = () => rows.forEach((r) => r());
  const hit = (x: number, y: number, w: number, h: number, fn: () => void) => {
    const z = scene.add.zone(x, y, w, h).setInteractive({ useHandCursor: true });
    z.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Phaser.Types.Input.EventData) => {
      ev?.stopPropagation?.();
      audio.unlock();
      fn();
      refresh();
      persist();
    });
    layer.add(z);
  };
  const pill = (gg: Phaser.GameObjects.Graphics, x: number, y: number, w: number, on: boolean) => {
    gg.fillStyle(on ? 0xff7a2f : 0x000000, on ? 1 : 0.35);
    gg.fillRoundedRect(x - w / 2, y - 20, w, 40, 20);
  };

  // Deslizadores de volumen (10 pasos)
  const slider = (y: number, label: string, get: () => number, set: (v: number) => void) => {
    layer.add(text(scene, 60, y, label, 19).setOrigin(0, 0.5));
    const sg = scene.add.graphics();
    const val = text(scene, GAME_W - 70, y, '', 17, '#ffe066');
    layer.add([sg, val]);
    const x0 = 220;
    const w = 190;
    rows.push(() => {
      const v = get();
      sg.clear();
      sg.fillStyle(0x000000, 0.4);
      sg.fillRoundedRect(x0, y - 7, w, 14, 7);
      sg.fillStyle(0x7dffb0);
      sg.fillRoundedRect(x0, y - 7, Math.max(14, w * v), 14, 7);
      sg.fillStyle(0xffffff);
      sg.fillCircle(x0 + w * v, y, 13);
      val.setText(`${Math.round(v * 100)}%`);
    });
    for (let k = 0; k <= 10; k++) hit(x0 + (w * k) / 10, y, w / 10 + 2, 44, () => set(k / 10));
  };
  slider(232, '🎵 Música', () => st.music, (v) => {
    st.music = v;
    audio.setVolumes(st.music, st.sfx);
  });
  slider(300, '🔊 Efectos', () => st.sfx, (v) => {
    st.sfx = v;
    audio.setVolumes(st.music, st.sfx);
    audio.click();
  });

  // Silencio total
  const save = getSave();
  layer.add(text(scene, 60, 366, '🔇 Silenciar todo', 19).setOrigin(0, 0.5));
  const mg = scene.add.graphics();
  const mt = text(scene, GAME_W - 112, 366, '', 17);
  layer.add([mg, mt]);
  rows.push(() => {
    mg.clear();
    pill(mg, GAME_W - 112, 366, 120, save.muted);
    mt.setText(save.muted ? 'Sí' : 'No');
  });
  hit(GAME_W - 112, 366, 120, 40, () => {
    save.muted = !save.muted;
    audio.setMuted(save.muted);
  });

  // Vibración
  layer.add(text(scene, 60, 428, '📳 Vibración', 19).setOrigin(0, 0.5));
  const vg = scene.add.graphics();
  const vt = text(scene, GAME_W - 112, 428, '', 17);
  layer.add([vg, vt]);
  rows.push(() => {
    vg.clear();
    pill(vg, GAME_W - 112, 428, 120, st.vibration);
    vt.setText(st.vibration ? 'Sí' : 'No');
  });
  hit(GAME_W - 112, 428, 120, 40, () => {
    st.vibration = !st.vibration;
    vibrate(40);
  });

  // Sensibilidad del joystick
  layer.add(text(scene, 60, 494, '🕹️ Sensibilidad', 19).setOrigin(0, 0.5));
  const sv = text(scene, GAME_W - 130, 494, '', 18, '#ffe066');
  layer.add(sv);
  rows.push(() => sv.setText(`${st.sensitivity.toFixed(1)}×`));
  layer.add(text(scene, GAME_W - 200, 494, '−', 30));
  layer.add(text(scene, GAME_W - 62, 494, '+', 30));
  hit(GAME_W - 200, 494, 50, 44, () => (st.sensitivity = Math.max(0.6, Math.round((st.sensitivity - 0.1) * 10) / 10)));
  hit(GAME_W - 62, 494, 50, 44, () => (st.sensitivity = Math.min(1.6, Math.round((st.sensitivity + 0.1) * 10) / 10)));

  // Joystick fijo o flotante
  layer.add(text(scene, 60, 560, 'Joystick', 19).setOrigin(0, 0.5));
  const jg = scene.add.graphics();
  layer.add(jg);
  const jt1 = text(scene, GAME_W - 200, 560, 'Flotante', 15);
  const jt2 = text(scene, GAME_W - 90, 560, 'Fijo', 15);
  rows.push(() => {
    jg.clear();
    pill(jg, GAME_W - 200, 560, 104, st.joystick === 'floating');
    pill(jg, GAME_W - 90, 560, 104, st.joystick === 'fixed');
  });
  layer.add([jt1, jt2]);
  hit(GAME_W - 200, 560, 104, 40, () => (st.joystick = 'floating'));
  hit(GAME_W - 90, 560, 104, 40, () => (st.joystick = 'fixed'));
  layer.add(text(scene, GAME_W / 2, 592, 'Flotante: aparece donde tocas · Fijo: abajo a la izquierda', 12, '#9fc8e0', false));

  // Calidad gráfica (recarga el juego)
  layer.add(text(scene, 60, 640, 'Gráficos', 19).setOrigin(0, 0.5));
  const qg = scene.add.graphics();
  layer.add(qg);
  const qs: Quality[] = ['baja', 'media', 'alta'];
  const q = getQuality();
  qs.forEach((x, i) => {
    const cx = GAME_W - 260 + i * 92;
    qg.fillStyle(x === q ? 0xff7a2f : 0x000000, x === q ? 1 : 0.35);
    qg.fillRoundedRect(cx - 42, 620, 84, 40, 20);
    layer.add(text(scene, cx, 640, { baja: 'Baja', media: 'Media', alta: 'Alta' }[x], 15));
    hit(cx, 640, 84, 40, () => {
      if (x !== q) setQuality(x);
    });
  });
  layer.add(text(scene, GAME_W / 2, 672, 'Cambiar la calidad reinicia el juego', 12, '#9fc8e0', false));

  // Tutorial
  const tg = scene.add.graphics();
  tg.fillStyle(0x2e86c1);
  tg.fillRoundedRect(GAME_W / 2 - 150, 704, 300, 44, 18);
  const tt = text(scene, GAME_W / 2, 726, '', 17);
  layer.add([tg, tt]);
  rows.push(() => tt.setText(st.tutorialDone ? '🎓 Repetir el tutorial' : '🎓 Tutorial activado (nivel 1)'));
  hit(GAME_W / 2, 726, 300, 44, () => (st.tutorialDone = !st.tutorialDone));

  // Cerrar
  const cg = scene.add.graphics();
  cg.fillStyle(0x2ecc71);
  cg.fillRoundedRect(GAME_W / 2 - 110, 768, 220, 54, 18);
  layer.add([cg, text(scene, GAME_W / 2, 795, 'Listo', 22)]);
  const close = scene.add.zone(GAME_W / 2, 795, 220, 54).setInteractive({ useHandCursor: true });
  close.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, ev: Phaser.Types.Input.EventData) => {
    ev?.stopPropagation?.();
    audio.click();
    persist();
    layer.destroy();
    onClose?.();
  });
  layer.add(close);
  // Para que los toques funcionen aunque la cámara esté desplazada
  for (const o of layer.list) (o as unknown as { setScrollFactor?: (v: number) => void }).setScrollFactor?.(0);
  refresh();
  return layer;
}

import Phaser from 'phaser';
import { audio } from './audio';
import { GAME_H, GAME_W, Quality, RES } from './config';
import { AB_S, CONTROLS_DEFAULT, Controls, JOY_R, controls, setControls } from './controls';
import { C, label, panel, pill, pinToScreen } from './kit';
import { getQuality, getSave, getSettings, persist, setQuality, vibrate } from './save';

/**
 * Panel de ajustes reutilizable (menú principal y pausa).
 * Volumen de música y efectos, vibración, sensibilidad, tipo de joystick, calidad y tutorial.
 */
export function openSettings(scene: Phaser.Scene, onClose?: () => void, depth = 200, onCreator?: () => void): Phaser.GameObjects.Container {
  const st = getSettings();
  const save = getSave();
  const layer = scene.add.container(0, 0).setDepth(depth);
  layer.add(scene.add.rectangle(0, 0, GAME_W, GAME_H, 0x111827, 0.6).setOrigin(0).setInteractive());
  const top = 96;
  const H = 790;
  layer.add(panel(scene, 22, top, GAME_W - 44, H, [0xffffff, 0xffffff], { radius: 30, shadow: true, flat: 0xffffff }));
  layer.add(label(scene, GAME_W / 2, top + 42, 'Ajustes', 26, C.ink, 900));

  const rows: (() => void)[] = [];
  const refresh = () => rows.forEach((r) => r());
  const hit = (x: number, y: number, w: number, h: number, fn: () => void) => {
    const z = scene.add.zone(x, y, w, h).setInteractive({ useHandCursor: true });
    z.on('pointerup', () => {
      audio.unlock();
      fn();
      refresh();
      persist();
    });
    layer.add(z);
  };
  const line = (y: number) => {
    const g = scene.add.graphics();
    g.fillStyle(C.line);
    g.fillRect(46, y, GAME_W - 92, 1.5);
    layer.add(g);
  };
  const name = (y: number, s: string) => layer.add(label(scene, 48, y, s, 17, C.ink, 800).setOrigin(0, 0.5));

  // Deslizador (10 pasos)
  const slider = (y: number, s: string, get: () => number, set: (v: number) => void) => {
    name(y, s);
    const g = scene.add.graphics();
    const val = label(scene, GAME_W - 50, y, '', 15, C.indigo, 900).setOrigin(1, 0.5);
    layer.add([g, val]);
    const x0 = 210;
    const w = 210;
    rows.push(() => {
      const v = get();
      g.clear();
      g.fillStyle(C.soft);
      g.fillRoundedRect(x0, y - 6, w, 12, 6);
      g.fillStyle(0x4f46e5);
      g.fillRoundedRect(x0, y - 6, Math.max(12, w * v), 12, 6);
      g.fillStyle(0xffffff);
      g.fillCircle(x0 + w * v, y, 12);
      g.lineStyle(3, 0x4f46e5);
      g.strokeCircle(x0 + w * v, y, 12);
      val.setText(`${Math.round(v * 100)}%`);
    });
    for (let k = 0; k <= 10; k++) hit(x0 + (w * k) / 10, y, w / 10 + 2, 44, () => set(k / 10));
  };
  // Interruptor
  const toggle = (y: number, s: string, get: () => boolean, set: () => void) => {
    name(y, s);
    const g = scene.add.graphics();
    layer.add(g);
    const x = GAME_W - 80;
    rows.push(() => {
      const on = get();
      g.clear();
      g.fillStyle(on ? 0x22c55e : 0xd1d5db);
      g.fillRoundedRect(x - 28, y - 16, 56, 32, 16);
      g.fillStyle(0xffffff);
      g.fillCircle(on ? x + 12 : x - 12, y, 12);
    });
    hit(x, y, 70, 44, set);
  };
  // Opciones
  const choice = <T extends string>(y: number, s: string, opts: [T, string][], get: () => T, set: (v: T) => void) => {
    name(y, s);
    const g = scene.add.graphics();
    layer.add(g);
    const ow = 82;
    const x0 = GAME_W - 46 - ow * opts.length;
    const labels = opts.map(([, t], i) => label(scene, x0 + ow * i + ow / 2, y, t, 14, C.grey, 900));
    layer.add(labels);
    rows.push(() => {
      g.clear();
      g.fillStyle(C.soft);
      g.fillRoundedRect(x0 - 3, y - 19, ow * opts.length + 6, 38, 19);
      opts.forEach(([v], i) => {
        const on = get() === v;
        if (on) {
          g.fillStyle(0xffffff);
          g.fillRoundedRect(x0 + ow * i, y - 16, ow, 32, 16);
        }
        labels[i].setColor(on ? C.ink : C.grey);
      });
    });
    opts.forEach(([v], i) => hit(x0 + ow * i + ow / 2, y, ow, 40, () => set(v)));
  };

  let y = top + 100;
  slider(y, '🎵 Música', () => st.music, (v) => {
    st.music = v;
    audio.setVolumes(st.music, st.sfx);
  });
  line(y + 32);
  y += 64;
  slider(y, '🔊 Efectos', () => st.sfx, (v) => {
    st.sfx = v;
    audio.setVolumes(st.music, st.sfx);
    audio.click();
  });
  line(y + 32);
  y += 64;
  toggle(y, '🔇 Silenciar todo', () => save.muted, () => {
    save.muted = !save.muted;
    audio.setMuted(save.muted);
  });
  line(y + 32);
  y += 64;
  toggle(y, '📳 Vibración', () => st.vibration, () => {
    st.vibration = !st.vibration;
    vibrate(40);
  });
  line(y + 32);
  y += 64;
  name(y, '🕹️ Sensibilidad');
  const sv = label(scene, GAME_W - 112, y, '', 16, C.indigo, 900);
  layer.add(sv);
  rows.push(() => sv.setText(`${st.sensitivity.toFixed(1)}×`));
  for (const [dx, s, d] of [[-62, '−', -0.1], [0, '+', 0.1]] as [number, string, number][]) {
    const bx = GAME_W - 112 + (dx === 0 ? 56 : -56);
    const g = scene.add.graphics();
    g.fillStyle(C.soft);
    g.fillCircle(bx, y, 18);
    layer.add([g, label(scene, bx, y - 1, s, 22, C.ink, 900)]);
    hit(bx, y, 44, 44, () => (st.sensitivity = Math.min(1.6, Math.max(0.6, Math.round((st.sensitivity + d) * 10) / 10))));
  }
  line(y + 32);
  y += 64;
  layer.add(pill(scene, GAME_W / 2, y, GAME_W - 100, 48, '🎮 Ajustar controles', () => openControlsEditor(scene, depth + 20), { fill: C.indigoBg, color: C.indigo, size: 16 }));
  layer.add(label(scene, GAME_W / 2, y + 34, 'Posición y tamaño del joystick y de los botones', 12, C.grey, 700));
  line(y + 52);
  y += 84;
  const q = getQuality();
  choice<Quality>(y, 'Gráficos', [['baja', 'Baja'], ['media', 'Media'], ['alta', 'Alta']], () => q, (v) => {
    if (v !== q) setQuality(v);
  });
  layer.add(label(scene, 48, y + 30, 'Cambiar la calidad reinicia el juego', 12, C.grey, 700).setOrigin(0, 0.5));
  y += 70;

  const tut = pill(scene, GAME_W / 2, y, GAME_W - 100, 48, '', () => {
    st.tutorialDone = !st.tutorialDone;
    persist();
    refresh();
  }, { fill: C.indigoBg, color: C.indigo, size: 16 });
  layer.add(tut);
  const tutText = tut.list[1] as Phaser.GameObjects.Text;
  rows.push(() => tutText.setText(st.tutorialDone ? '🎓 Repetir el tutorial' : '🎓 Tutorial activado (nivel 1)'));
  y += 62;
  if (onCreator) {
    layer.add(pill(scene, GAME_W / 2, y, GAME_W - 100, 48, '🛠 Para el creador', () => onCreator(), { fill: C.soft, color: C.ink, size: 16 }));
    y += 62;
  }
  layer.add(pill(scene, GAME_W / 2, top + H - 46, GAME_W - 100, 56, 'Listo', () => {
    persist();
    layer.destroy();
    onClose?.();
  }, { fill: C.inkN, size: 19 }));
  pinToScreen(layer);
  refresh();
  return layer;
}

/** Editor de controles: arrastrar el joystick y los botones, y cambiar su tamaño. */
export function openControlsEditor(scene: Phaser.Scene, depth = 220): void {
  const d: Controls = { ...controls() };
  const layer = scene.add.container(0, 0).setDepth(depth);
  layer.add(scene.add.rectangle(0, 0, GAME_W, GAME_H, 0x0b3f66, 1).setOrigin(0).setInteractive());
  layer.add(label(scene, GAME_W / 2, 70, 'Ajustar controles', 26, '#ffffff', 900));
  layer.add(label(scene, GAME_W / 2, 104, 'Arrastra el joystick y los botones adonde\nte resulten más cómodos', 14, '#cfe8ff', 700).setLineSpacing(2));
  const g = scene.add.graphics();
  layer.add(g);
  const icons = ['💨', '📡', '🫧'].map((ic) => label(scene, 0, 0, ic, 30, '#ffffff', 800));
  layer.add(icons);
  const joyTxt = label(scene, 0, 0, 'Joystick', 13, '#ffffff', 900);
  const abTxt = label(scene, 0, 0, 'Habilidades', 13, '#ffffff', 900);
  layer.add([joyTxt, abTxt]);
  const sliders: { y: number; get: () => number; set: (v: number) => void; name: string; txt: Phaser.GameObjects.Text }[] = [];
  const X0 = 60;
  const SW = GAME_W - 120;
  const addSlider = (y: number, name: string, get: () => number, set: (v: number) => void) => {
    const txt = label(scene, X0, y - 24, '', 15, '#ffffff', 800).setOrigin(0, 0.5);
    layer.add(txt);
    sliders.push({ y, get, set, name, txt });
  };
  addSlider(190, 'Tamaño del joystick', () => (d.joyR - JOY_R.min) / (JOY_R.max - JOY_R.min), (v) => (d.joyR = JOY_R.min + v * (JOY_R.max - JOY_R.min)));
  addSlider(270, 'Tamaño de los botones', () => (d.abS - AB_S.min) / (AB_S.max - AB_S.min), (v) => (d.abS = AB_S.min + v * (AB_S.max - AB_S.min)));
  const TOP = 330;
  const clampAll = () => {
    d.joyX = Phaser.Math.Clamp(d.joyX, d.joyR + 8, GAME_W - d.joyR - 8);
    d.joyY = Phaser.Math.Clamp(d.joyY, TOP + d.joyR, GAME_H - d.joyR - 8);
    const r = 36 * d.abS;
    d.abX = Phaser.Math.Clamp(d.abX, r + 8, GAME_W - r - 8);
    d.abY = Phaser.Math.Clamp(d.abY, TOP + r + 2 * 84 * d.abS, GAME_H - r - 8);
  };
  const draw = () => {
    clampAll();
    g.clear();
    // Zona de juego de ejemplo
    g.lineStyle(2, 0xffffff, 0.15);
    g.strokeRoundedRect(12, TOP - 14, GAME_W - 24, GAME_H - TOP + 2, 18);
    // Joystick
    g.fillStyle(0xffffff, 0.08);
    g.fillCircle(d.joyX, d.joyY, d.joyR);
    g.lineStyle(3, 0xffffff, 0.6);
    g.strokeCircle(d.joyX, d.joyY, d.joyR);
    g.fillStyle(0xffffff, 0.35);
    g.fillCircle(d.joyX, d.joyY, d.joyR * 0.42);
    joyTxt.setPosition(d.joyX, d.joyY - d.joyR - 14);
    // Botones de habilidad
    for (let i = 0; i < 3; i++) {
      const x = d.abX;
      const y = d.abY - i * 84 * d.abS;
      g.fillStyle(0x000000, 0.45);
      g.fillCircle(x, y, 36 * d.abS);
      g.fillStyle(0x2e86c1, 0.95);
      g.fillCircle(x, y, 32 * d.abS);
      g.lineStyle(3, 0xffffff, 0.8);
      g.strokeCircle(x, y, 34 * d.abS);
      icons[i].setPosition(x, y).setScale(d.abS);
    }
    abTxt.setPosition(d.abX, d.abY - 2 * 84 * d.abS - 36 * d.abS - 14);
    // Deslizadores
    for (const sl of sliders) {
      const v = sl.get();
      g.fillStyle(0xffffff, 0.2);
      g.fillRoundedRect(X0, sl.y - 6, SW, 12, 6);
      g.fillStyle(0x7dd3fc);
      g.fillRoundedRect(X0, sl.y - 6, Math.max(12, SW * v), 12, 6);
      g.fillStyle(0xffffff);
      g.fillCircle(X0 + SW * v, sl.y, 13);
      sl.txt.setText(`${sl.name} · ${Math.round(60 + v * 80)}%`);
    }
  };
  // Arrastre
  let drag: { kind: 'joy' | 'ab' | 'slider'; ox: number; oy: number; sl?: (typeof sliders)[number] } | null = null;
  const zone = scene.add.zone(0, 0, GAME_W, GAME_H).setOrigin(0).setInteractive();
  layer.add(zone);
  const pt = (p: Phaser.Input.Pointer) => ({ x: p.x / RES, y: p.y / RES });
  const onDown = (p: Phaser.Input.Pointer) => {
    const { x, y } = pt(p);
    const sl = sliders.find((q) => Math.abs(y - q.y) < 24 && x > X0 - 20 && x < X0 + SW + 20);
    if (sl) {
      drag = { kind: 'slider', ox: 0, oy: 0, sl };
      sl.set(Phaser.Math.Clamp((x - X0) / SW, 0, 1));
      draw();
      return;
    }
    if (Math.hypot(x - d.joyX, y - d.joyY) < d.joyR * 1.2) drag = { kind: 'joy', ox: x - d.joyX, oy: y - d.joyY };
    else {
      for (let i = 0; i < 3; i++) {
        if (Math.hypot(x - d.abX, y - (d.abY - i * 84 * d.abS)) < 42 * d.abS) drag = { kind: 'ab', ox: x - d.abX, oy: y - d.abY };
      }
    }
  };
  const onMove = (p: Phaser.Input.Pointer) => {
    if (!drag || !p.isDown) return;
    const { x, y } = pt(p);
    if (drag.kind === 'slider') drag.sl!.set(Phaser.Math.Clamp((x - X0) / SW, 0, 1));
    else if (drag.kind === 'joy') {
      d.joyX = x - drag.ox;
      d.joyY = y - drag.oy;
    } else {
      d.abX = x - drag.ox;
      d.abY = y - drag.oy;
    }
    draw();
  };
  const onUp = () => (drag = null);
  zone.on('pointerdown', onDown);
  scene.input.on('pointermove', onMove);
  scene.input.on('pointerup', onUp);
  const close = (save: boolean) => {
    if (save) {
      setControls(d);
      persist();
    }
    scene.input.off('pointermove', onMove);
    scene.input.off('pointerup', onUp);
    layer.destroy();
  };
  // Botones (encima de la zona de arrastre)
  layer.add(pill(scene, GAME_W / 2 - 112, GAME_H - 46, 200, 50, 'Restablecer', () => {
    Object.assign(d, CONTROLS_DEFAULT);
    draw();
  }, { fill: 0xffffff, color: C.ink, size: 16 }));
  layer.add(pill(scene, GAME_W / 2 + 112, GAME_H - 46, 200, 50, 'Guardar', () => close(true), { fill: 0x22c55e, size: 17 }));
  layer.add(pill(scene, GAME_W - 60, 70, 80, 40, '✕', () => close(false), { fill: 0xffffff, color: C.ink, size: 16 }));
  pinToScreen(layer);
  draw();
}

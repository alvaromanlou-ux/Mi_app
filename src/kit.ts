import Phaser from 'phaser';
import { audio } from './audio';
import { GAME_H, GAME_W, RES } from './config';

/**
 * Kit de interfaz con la misma esencia que el resto de apps del estudio:
 * fondo blanco, cabecera limpia, letra redondeada muy gruesa, tarjetas grandes con
 * degradado y círculos decorativos, botones en píldora y modales oscuros con borde brillante.
 */

export const UI_FONT = '"Nunito", "Trebuchet MS", Arial, sans-serif';

export const C = {
  ink: '#111827',
  inkN: 0x111827,
  grey: '#6b7280',
  greyN: 0x6b7280,
  soft: 0xf3f4f6,
  line: 0xe5e7eb,
  indigo: '#4f46e5',
  indigoBg: 0xeef2ff,
  pink: '#db2777',
  white: 0xffffff,
};

/** Degradados de tarjeta (de arriba-izquierda a abajo-derecha). */
export const GRAD = {
  blue: [0x2563eb, 0x1e3a8a],
  sunset: [0xf97316, 0xbe185d],
  purple: [0xc026d3, 0x6d28d9],
  green: [0x10b981, 0x0f766e],
  orange: [0xf97316, 0xea580c],
  teal: [0x06b6d4, 0x0e7490],
  red: [0x9b1c1c, 0x1f1020],
  night: [0x1e293b, 0x0f172a],
  gold: [0xf59e0b, 0xb45309],
  grey: [0x9ca3af, 0x6b7280],
} as const;

const hex = (c: number) => `#${c.toString(16).padStart(6, '0')}`;

/** Texto de la interfaz (sin contorno, Nunito). */
export function label(
  scene: Phaser.Scene, x: number, y: number, str: string, size = 18, color = C.ink, weight: 600 | 700 | 800 | 900 = 800,
): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, str, { fontFamily: UI_FONT, fontSize: `${size}px`, color, fontStyle: `${weight}`, align: 'center', resolution: RES })
    .setOrigin(0.5);
}

/** Textura de lienzo a alta resolución, cacheada por clave. */
function canvasTex(scene: Phaser.Scene, key: string, w: number, h: number, pad: number, draw: (ctx: CanvasRenderingContext2D) => void): string {
  if (scene.textures.exists(key)) return key;
  const tex = scene.textures.createCanvas(key, Math.ceil((w + pad * 2) * RES), Math.ceil((h + pad * 2) * RES))!;
  const ctx = tex.getContext();
  ctx.scale(RES, RES);
  ctx.translate(pad, pad);
  draw(ctx);
  tex.refresh();
  return key;
}

function rr(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export interface PanelOpts {
  radius?: number;
  circles?: boolean; // círculos decorativos
  shadow?: boolean;
  glow?: number; // borde brillante (color)
  border?: number; // borde fino (color)
  flat?: number; // color liso en lugar de degradado
}

/** Panel redondeado con degradado (imagen). (x, y) es la esquina superior izquierda. */
export function panel(scene: Phaser.Scene, x: number, y: number, w: number, h: number, grad: readonly number[], o: PanelOpts = {}): Phaser.GameObjects.Image {
  const r = o.radius ?? 26;
  const pad = o.glow !== undefined ? 26 : o.shadow ? 18 : 2;
  const key = `ui-${w}x${h}-${grad.join('-')}-${r}-${o.circles ? 1 : 0}-${o.shadow ? 1 : 0}-${o.glow ?? ''}-${o.border ?? ''}-${o.flat ?? ''}`;
  canvasTex(scene, key, w, h, pad, (ctx) => {
    if (o.shadow) {
      ctx.save();
      ctx.shadowColor = 'rgba(17,24,39,0.18)';
      ctx.shadowBlur = 18;
      ctx.shadowOffsetY = 6;
      rr(ctx, 0, 0, w, h, r);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    }
    if (o.glow !== undefined) {
      ctx.save();
      ctx.shadowColor = hex(o.glow);
      ctx.shadowBlur = 24;
      rr(ctx, 0, 0, w, h, r);
      ctx.fillStyle = hex(grad[0]);
      ctx.fill();
      ctx.restore();
    }
    rr(ctx, 0, 0, w, h, r);
    if (o.flat !== undefined) ctx.fillStyle = hex(o.flat);
    else {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, hex(grad[0]));
      g.addColorStop(1, hex(grad[1]));
      ctx.fillStyle = g;
    }
    ctx.fill();
    if (o.circles) {
      ctx.save();
      rr(ctx, 0, 0, w, h, r);
      ctx.clip();
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.beginPath();
      ctx.arc(w * 0.82, h * 0.12, Math.min(w, h) * 0.55, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.arc(w * 0.62, h * 1.02, Math.min(w, h) * 0.32, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (o.border !== undefined || o.glow !== undefined) {
      rr(ctx, 1.5, 1.5, w - 3, h - 3, r - 1.5);
      ctx.lineWidth = o.glow !== undefined ? 4 : 1.5;
      ctx.strokeStyle = hex(o.glow ?? o.border!);
      ctx.stroke();
    }
  });
  return scene.add.image(x - pad, y - pad, key).setOrigin(0).setDisplaySize(w + pad * 2, h + pad * 2);
}

/** Tarjeta blanca con sombra suave. */
export function whiteCard(scene: Phaser.Scene, x: number, y: number, w: number, h: number, radius = 22): Phaser.GameObjects.Image {
  return panel(scene, x, y, w, h, [0xffffff, 0xffffff], { radius, shadow: true, border: 0xeef0f4, flat: 0xffffff });
}

/** Hace un objeto pulsable con efecto de presión. */
export function tappable(scene: Phaser.Scene, target: Phaser.GameObjects.Container, w: number, h: number, onTap: () => void): void {
  target.setSize(w, h);
  target.setInteractive({ useHandCursor: true });
  target.on('pointerdown', () => {
    audio.unlock();
    scene.tweens.add({ targets: target, scale: 0.96, duration: 70, yoyo: true });
  });
  target.on('pointerup', () => {
    audio.click();
    onTap();
  });
}

export interface PillOpts {
  fill?: number;
  color?: string;
  size?: number;
  outline?: number;
  disabled?: boolean;
}

/** Botón en píldora. (x, y) es el centro. */
export function pill(scene: Phaser.Scene, x: number, y: number, w: number, h: number, str: string, onTap: () => void, o: PillOpts = {}): Phaser.GameObjects.Container {
  const c = scene.add.container(x, y);
  const g = scene.add.graphics();
  const fill = o.disabled ? 0xd1d5db : o.fill ?? 0xffffff;
  if (o.outline !== undefined) {
    g.lineStyle(3, o.outline, 0.85);
    g.strokeRoundedRect(-w / 2, -h / 2, w, h, h / 2);
  } else {
    g.fillStyle(0x000000, 0.12);
    g.fillRoundedRect(-w / 2, -h / 2 + 4, w, h, h / 2);
    g.fillStyle(fill);
    g.fillRoundedRect(-w / 2, -h / 2, w, h, h / 2);
  }
  const t = label(scene, 0, 0, str, o.size ?? 19, o.disabled ? '#6b7280' : o.color ?? (fill === 0xffffff ? C.ink : '#ffffff'), 900);
  c.add([g, t]);
  tappable(scene, c, w, h, () => {
    if (o.disabled) {
      audio.denied();
      return;
    }
    onTap();
  });
  return c;
}

/** Texto claro sobre el fondo del océano (con sombra suave para que se lea). */
export function lt(scene: Phaser.Scene, x: number, y: number, str: string, size = 18, color = '#ffffff', weight: 600 | 700 | 800 | 900 = 900): Phaser.GameObjects.Text {
  return label(scene, x, y, str, size, color, weight).setShadow(0, 2, 'rgba(2,12,30,0.45)', 4, false, true);
}

/** Colores claros para texto sobre el océano. */
export const L = { white: '#ffffff', soft: '#cdeeff', gold: '#ffe066', green: '#86efac' };

/** Panel translúcido oscuro con borde fino (las tarjetas sobre el océano). */
export function glass(scene: Phaser.Scene, x: number, y: number, w: number, h: number, r = 24, alpha = 0.42): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics();
  g.fillStyle(0x021a33, alpha);
  g.fillRoundedRect(x, y, w, h, r);
  g.lineStyle(1.5, 0xffffff, 0.2);
  g.strokeRoundedRect(x, y, w, h, r);
  return g;
}

/** Fondo del océano con siluetas, cáusticas, burbujas y peces nadando. Devuelve la función que anima los peces. */
export function oceanBg(scene: Phaser.Scene, biome: { surface: number; rockDark: number; decor: string }, deep: number, fish: { def: unknown; draw: (g: Phaser.GameObjects.Graphics, x: number, y: number, a: number, ph: number) => void }[] = []): (dt: number) => void {
  const bg = scene.add.graphics();
  bg.fillGradientStyle(biome.surface, biome.surface, deep, deep, 1);
  bg.fillRect(0, 0, GAME_W, GAME_H);
  scene.add.tileSprite(0, 0, GAME_W, GAME_H, `bg-far-${biome.decor}`).setOrigin(0).setTint(biome.rockDark).setAlpha(0.35);
  scene.add.tileSprite(0, 0, GAME_W, GAME_H, `bg-mid-${biome.decor}`).setOrigin(0).setTint(biome.rockDark).setAlpha(0.7);
  scene.add.tileSprite(0, 0, GAME_W, GAME_H, 'caustics').setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.1).setTileScale(1.8);
  const fg = scene.add.graphics().setAlpha(0.6);
  scene.add.particles(0, 0, 'bubble', {
    x: { min: 0, max: GAME_W }, y: GAME_H + 10, speedY: { min: -40, max: -90 }, speedX: { min: -8, max: 8 },
    scale: { min: 0.4, max: 1.1 }, alpha: { start: 0.6, end: 0 }, lifespan: 9000, frequency: 400,
  });
  const sw = fish.map((f, i) => ({ f, x: Math.random() * GAME_W, y: 240 + i * 110, vx: (i % 2 ? -1 : 1) * (25 + Math.random() * 30), ph: i }));
  return (dt: number) => {
    fg.clear();
    for (const s of sw) {
      s.x += s.vx * dt;
      s.ph += dt * 7;
      if (s.x > GAME_W + 60) s.x = -60;
      if (s.x < -60) s.x = GAME_W + 60;
      s.f.draw(fg, s.x, s.y + Math.sin(s.ph * 0.2) * 6, s.vx > 0 ? 0 : Math.PI, s.ph);
    }
  };
}

/** Cabecera sobre el océano: atrás, título, monedas y ajustes. */
export function header(
  scene: Phaser.Scene,
  title: string,
  o: { back?: () => void; coins?: number; gear?: () => void } = {},
): { coins?: Phaser.GameObjects.Text } {
  if (title) lt(scene, GAME_W / 2, 38, title, 23, '#ffffff', 900).setDepth(51);
  if (o.back) {
    const b = scene.add.container(40, 38).setDepth(51);
    const bg = scene.add.graphics();
    bg.fillStyle(0xffffff, 0.22);
    bg.fillCircle(0, 0, 25);
    bg.lineStyle(1.5, 0xffffff, 0.4);
    bg.strokeCircle(0, 0, 25);
    bg.lineStyle(3.5, 0xffffff);
    bg.beginPath();
    bg.moveTo(5, -9);
    bg.lineTo(-5, 0);
    bg.lineTo(5, 9);
    bg.strokePath();
    b.add(bg);
    tappable(scene, b, 54, 54, o.back);
  }
  let coins: Phaser.GameObjects.Text | undefined;
  if (o.coins !== undefined) {
    const cx = GAME_W - (o.gear ? 116 : 70);
    const pg = scene.add.graphics().setDepth(51);
    pg.fillStyle(0x021a33, 0.45);
    pg.fillRoundedRect(cx - 58, 16, 116, 44, 22);
    pg.lineStyle(1.5, 0xffffff, 0.25);
    pg.strokeRoundedRect(cx - 58, 16, 116, 44, 22);
    scene.add.image(cx - 32, 38, 'coin').setScale(0.95).setDepth(51);
    coins = label(scene, cx + 10, 39, `${o.coins}`, 18, L.gold, 900).setDepth(51);
  }
  if (o.gear) {
    const gc = scene.add.container(GAME_W - 36, 38).setDepth(51);
    const gg = scene.add.graphics();
    gg.fillStyle(0xffffff, 0.22);
    gg.fillCircle(0, 0, 25);
    gg.lineStyle(3, 0xffffff);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      gg.lineBetween(Math.cos(a) * 8, Math.sin(a) * 8, Math.cos(a) * 12.5, Math.sin(a) * 12.5);
    }
    gg.strokeCircle(0, 0, 8.5);
    gg.strokeCircle(0, 0, 3.5);
    gc.add(gg);
    tappable(scene, gc, 52, 52, o.gear);
  }
  return { coins };
}

/** Control segmentado tipo píldora (sobre el océano). */
export function segmented(scene: Phaser.Scene, x: number, y: number, w: number, options: string[], active: number, onPick: (i: number) => void, h = 46): void {
  const g = scene.add.graphics();
  g.fillStyle(0x021a33, 0.45);
  g.fillRoundedRect(x - w / 2, y - h / 2, w, h, h / 2);
  g.lineStyle(1.5, 0xffffff, 0.2);
  g.strokeRoundedRect(x - w / 2, y - h / 2, w, h, h / 2);
  const sw = (w - 8) / options.length;
  options.forEach((opt, i) => {
    const cx = x - w / 2 + 4 + sw * i + sw / 2;
    if (i === active) {
      g.fillStyle(0xffffff);
      g.fillRoundedRect(cx - sw / 2, y - h / 2 + 4, sw, h - 8, (h - 8) / 2);
    }
    label(scene, cx, y, opt, 15, i === active ? C.ink : L.soft, 900);
    if (i !== active) {
      const z = scene.add.zone(cx, y, sw, h).setInteractive({ useHandCursor: true });
      z.on('pointerup', () => {
        audio.unlock();
        audio.click();
        onPick(i);
      });
    }
  });
}

/** Círculo de icono translúcido (como en las tarjetas). */
export function iconBadge(scene: Phaser.Scene, x: number, y: number, r: number, icon: string, fill = 0xffffff, alpha = 0.22): Phaser.GameObjects.Container {
  const c = scene.add.container(x, y);
  const g = scene.add.graphics();
  g.fillStyle(fill, alpha);
  g.fillCircle(0, 0, r);
  g.lineStyle(2, 0xffffff, 0.45);
  g.strokeCircle(0, 0, r);
  c.add([g, label(scene, 0, 1, icon, r * 0.95, '#ffffff', 800)]);
  return c;
}

/** Etiqueta blanca tipo "NUEVO". */
export function tag(scene: Phaser.Scene, x: number, y: number, str: string, color: string): Phaser.GameObjects.Container {
  const t = label(scene, 0, 0, str, 13, color, 900).setLetterSpacing(1.5);
  const w = t.width + 26;
  const c = scene.add.container(x - w / 2, y);
  const g = scene.add.graphics();
  g.fillStyle(0xffffff);
  g.fillRoundedRect(-w / 2, -14, w, 28, 14);
  c.add([g, t]);
  return c;
}

export interface CardOpts {
  icon: string;
  title: string;
  sub?: string;
  badge?: string;
  badgeColor?: string;
  cta?: string;
  big?: boolean;
  onTap: () => void;
}

/** Tarjeta de juego grande con degradado. (x, y) esquina superior izquierda. */
export function gameCard(scene: Phaser.Scene, x: number, y: number, w: number, h: number, grad: readonly number[], o: CardOpts): Phaser.GameObjects.Container {
  const c = scene.add.container(x + w / 2, y + h / 2);
  const img = panel(scene, -w / 2, -h / 2, w, h, grad, { radius: o.big ? 30 : 26, circles: true, shadow: true });
  c.add(img);
  const pad = o.big ? 28 : 20;
  const ir = o.big ? 34 : 28;
  c.add(iconBadge(scene, -w / 2 + pad + ir, -h / 2 + pad + ir, ir, o.icon));
  if (o.badge) c.add(tag(scene, w / 2 - pad, -h / 2 + pad + 12, o.badge, o.badgeColor ?? C.pink));
  if (o.big) {
    const t = label(scene, -w / 2 + pad, -h / 2 + 128, o.title, 38, '#ffffff', 900).setOrigin(0, 0.5);
    c.add(t);
    if (o.sub) c.add(label(scene, -w / 2 + pad, -h / 2 + 152, o.sub, 15, '#e0e7ff', 700).setOrigin(0, 0).setAlign('left').setLineSpacing(2).setWordWrapWidth(w - pad * 2));
    if (o.cta) {
      const b = scene.add.container(-w / 2 + pad + 84, h / 2 - 42);
      const bg = scene.add.graphics();
      bg.fillStyle(0xffffff);
      bg.fillRoundedRect(-84, -25, 168, 50, 25);
      b.add([bg, label(scene, -6, 1, `${o.cta}  →`, 18, C.ink, 900)]);
      c.add(b);
    }
  } else {
    c.add(label(scene, -w / 2 + pad, h / 2 - (o.sub ? 52 : 30), o.title, 21, '#ffffff', 900).setOrigin(0, 0.5).setAlign('left').setWordWrapWidth(w - pad * 2));
    if (o.sub) c.add(label(scene, -w / 2 + pad, h / 2 - 24, o.sub, 13, 'rgba(255,255,255,0.88)', 700).setOrigin(0, 0.5).setAlign('left'));
  }
  tappable(scene, c, w, h, o.onTap);
  return c;
}

/** Fondo blanco de pantalla. */
export function whiteBg(scene: Phaser.Scene): void {
  scene.cameras.main.setBackgroundColor('#ffffff');
  scene.add.rectangle(0, 0, GAME_W, GAME_H, 0xffffff).setOrigin(0);
}

/** Capa modal: oscurece y muestra un panel oscuro con borde brillante. Devuelve el contenedor. */
export function modal(scene: Phaser.Scene, w: number, h: number, grad: readonly number[] = GRAD.red, glow = 0xf87171, depth = 200): Phaser.GameObjects.Container {
  const layer = scene.add.container(0, 0).setDepth(depth).setScrollFactor(0);
  const dim = scene.add.rectangle(0, 0, GAME_W, GAME_H, 0x111827, 0.72).setOrigin(0).setInteractive();
  layer.add(dim);
  layer.add(panel(scene, (GAME_W - w) / 2, (GAME_H - h) / 2, w, h, grad, { radius: 30, glow }));
  return layer;
}

/** Fija la cámara (scrollFactor 0) de todo lo que hay en un contenedor. */
export function pinToScreen(c: Phaser.GameObjects.Container): void {
  c.setScrollFactor(0);
  for (const o of c.list) {
    (o as unknown as { setScrollFactor?: (v: number) => void }).setScrollFactor?.(0);
    if (o instanceof Phaser.GameObjects.Container) pinToScreen(o);
  }
}

import { getSettings } from '../save';
import { audio } from '../audio';
import Phaser from 'phaser';
import { Rng } from '../rng';

/** Genera todas las texturas por código: no hacen falta imágenes para el prototipo. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    audio.setVolumes(getSettings().music, getSettings().sfx);
    this.makeSimple();
    this.makeCanvasTextures();
    this.scene.start('Shop');
  }

  private makeSimple(): void {
    let g = this.add.graphics();
    g.lineStyle(2, 0xffffff, 0.7);
    g.strokeCircle(8, 8, 6);
    g.fillStyle(0xffffff, 0.6);
    g.fillCircle(6, 6, 1.5);
    g.generateTexture('bubble', 16, 16);
    g.destroy();

    g = this.add.graphics();
    g.fillStyle(0xffffff);
    g.fillCircle(4, 4, 4);
    g.generateTexture('dot', 8, 8);
    g.destroy();

    g = this.add.graphics();
    g.fillStyle(0xffd23f);
    g.fillCircle(10, 10, 10);
    g.fillStyle(0xffb000);
    g.fillCircle(10, 10, 6);
    g.fillStyle(0xfff3b0);
    g.fillRect(8, 5, 4, 10);
    g.generateTexture('coin', 20, 20);
    g.destroy();
  }

  /** Cáusticas: red de luz ondulante (Voronoi F2−F1) que se repite sin costuras. */
  private makeCaustics(): void {
    const S = 256;
    const tex = this.textures.createCanvas('caustics', S, S)!;
    const ctx = tex.getContext();
    const img = ctx.createImageData(S, S);
    const rng = new Rng('causticas');
    const pts: [number, number][] = [];
    for (let k = 0; k < 18; k++) pts.push([rng.range(0, S), rng.range(0, S)]);
    for (let y = 0; y < S; y++) {
      for (let x0 = 0; x0 < S; x0++) {
        // Deformación periódica para que las celdas sean onduladas, no polígonos
        const x = x0 + Math.sin((y / S) * Math.PI * 4) * 7 + Math.sin((y / S) * Math.PI * 10) * 2.5;
        const yy = y + Math.sin((x0 / S) * Math.PI * 6) * 6;
        let f1 = 1e9;
        let f2 = 1e9;
        for (const [px, py] of pts) {
          let dx = Math.abs((((x - px) % S) + S) % S);
          let dy = Math.abs((((yy - py) % S) + S) % S);
          if (dx > S / 2) dx = S - dx;
          if (dy > S / 2) dy = S - dy;
          const d = Math.sqrt(dx * dx + dy * dy);
          if (d < f1) {
            f2 = f1;
            f1 = d;
          } else if (d < f2) f2 = d;
        }
        const edge = Math.max(0, 1 - (f2 - f1) / 14);
        const v = Math.pow(edge, 3) * 255;
        const o = (y * S + x0) * 4;
        img.data[o] = 210;
        img.data[o + 1] = 245;
        img.data[o + 2] = 255;
        img.data[o + 3] = v;
      }
    }
    ctx.putImageData(img, 0, 0);
    tex.refresh();

    // Rayo de luz suave
    const r = this.textures.createCanvas('ray', 80, 640)!;
    const rc = r.getContext();
    const gx = rc.createLinearGradient(0, 0, 80, 0);
    gx.addColorStop(0, 'rgba(255,255,255,0)');
    gx.addColorStop(0.5, 'rgba(255,255,255,1)');
    gx.addColorStop(1, 'rgba(255,255,255,0)');
    rc.fillStyle = gx;
    rc.fillRect(0, 0, 80, 640);
    rc.globalCompositeOperation = 'destination-in';
    const gy = rc.createLinearGradient(0, 0, 0, 640);
    gy.addColorStop(0, 'rgba(0,0,0,1)');
    gy.addColorStop(1, 'rgba(0,0,0,0)');
    rc.fillStyle = gy;
    rc.fillRect(0, 0, 80, 640);
    r.refresh();
  }

  /** Siluetas de fondo de cada océano (blancas; se tiñen en el juego). Se repiten en vertical. */
  private makeBackdrops(): void {
    const W = 540;
    const H = 1024;
    for (const theme of ['sand', 'reef', 'kelp', 'ice', 'volcano', 'abyss', 'sponge']) {
      for (const layer of ['far', 'mid']) {
        const tex = this.textures.createCanvas(`bg-${layer}-${theme}`, W, H)!;
        const c = tex.getContext();
        const rng = new Rng(`fondo-${theme}-${layer}`);
        const far = layer === 'far';
        c.fillStyle = '#ffffff';
        c.strokeStyle = '#ffffff';
        c.globalAlpha = far ? 0.55 : 0.85;
        // Dibuja una forma y su copia desplazada para que el patrón se repita en vertical
        const wrap = (fn: (dy: number) => void) => {
          fn(0);
          fn(-H);
          fn(H);
        };
        const sideX = () => (rng.chance(0.5) ? rng.range(-40, far ? 200 : 120) : W - rng.range(-40, far ? 200 : 120));
        const n = far ? 16 : 10;
        for (let k = 0; k < n; k++) {
          const x = far ? rng.range(-40, W + 40) : sideX();
          const y = rng.range(0, H);
          const s = rng.range(0.6, 1.4) * (far ? 0.8 : 1.2);
          wrap((dy) => {
            c.save();
            c.translate(x, y + dy);
            c.scale(s, s);
            this.backdropShape(c, theme, rng.int(0, 1e6));
            c.restore();
          });
        }
        tex.refresh();
      }
    }
  }

  private backdropShape(c: CanvasRenderingContext2D, theme: string, seed: number): void {
    const rng = new Rng(seed);
    c.beginPath();
    if (theme === 'kelp') {
      c.lineWidth = rng.range(6, 12);
      c.lineCap = 'round';
      c.moveTo(0, 160);
      for (let k = 1; k <= 8; k++) c.quadraticCurveTo(Math.sin(k) * 18, 160 - k * 40 + 20, Math.sin(k * 1.3) * 12, 160 - k * 40);
      c.stroke();
      for (let k = 1; k < 8; k++) {
        c.beginPath();
        c.ellipse((k % 2 ? 1 : -1) * 14, 160 - k * 40, 16, 6, 0, 0, 6.3);
        c.fill();
      }
      return;
    }
    if (theme === 'reef') {
      for (let k = 0; k < 6; k++) {
        c.beginPath();
        c.arc(rng.range(-60, 60), rng.range(-20, 30), rng.range(20, 45), 0, 6.3);
        c.fill();
      }
      c.lineWidth = 7;
      c.lineCap = 'round';
      const branch = (x: number, y: number, a: number, l: number, d: number) => {
        const ex = x + Math.cos(a) * l;
        const ey = y + Math.sin(a) * l;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(ex, ey);
        c.stroke();
        if (d > 0) {
          branch(ex, ey, a - 0.5, l * 0.75, d - 1);
          branch(ex, ey, a + 0.5, l * 0.75, d - 1);
        }
      };
      branch(rng.range(-30, 30), -20, -Math.PI / 2, 40, 3);
      return;
    }
    if (theme === 'sponge') {
      // Siluetas de esponjas de cristal: jarrones de distintos tamaños
      const n = rng.int(2, 4);
      for (let k = 0; k < n; k++) {
        const bx = rng.range(-90, 90);
        const h = rng.range(80, 200);
        const w = h * rng.range(0.3, 0.42);
        c.beginPath();
        c.moveTo(bx - w * 0.35, 150);
        c.quadraticCurveTo(bx - w * 0.85, 150 - h * 0.5, bx - w * 0.55, 150 - h);
        c.lineTo(bx + w * 0.55, 150 - h);
        c.quadraticCurveTo(bx + w * 0.85, 150 - h * 0.5, bx + w * 0.35, 150);
        c.closePath();
        c.fill();
      }
      return;
    }
    if (theme === 'ice') {
      c.moveTo(-120, 120);
      let x = -120;
      while (x < 120) {
        x += rng.range(15, 35);
        c.lineTo(x, rng.range(-140, 40));
      }
      c.lineTo(120, 120);
      c.closePath();
      c.fill();
      for (let k = 0; k < 5; k++) {
        const ix = rng.range(-100, 100);
        c.beginPath();
        c.moveTo(ix - 8, -150);
        c.lineTo(ix + 8, -150);
        c.lineTo(ix, -150 + rng.range(40, 90));
        c.fill();
      }
      return;
    }
    if (theme === 'volcano' || theme === 'abyss') {
      const spires = rng.int(2, 4);
      for (let k = 0; k < spires; k++) {
        const bx = rng.range(-80, 80);
        const h = rng.range(140, 300);
        const w = rng.range(25, 50);
        c.beginPath();
        c.moveTo(bx - w, 150);
        c.lineTo(bx - w * 0.4, 150 - h * 0.6);
        c.lineTo(bx - w * 0.15 + rng.range(-8, 8), 150 - h);
        c.lineTo(bx + w * 0.25, 150 - h * 0.7);
        c.lineTo(bx + w, 150);
        c.closePath();
        c.fill();
      }
      return;
    }
    // Arena: lomas y rocas redondeadas
    c.ellipse(0, 60, rng.range(90, 150), rng.range(40, 80), 0, 0, 6.3);
    c.fill();
    c.beginPath();
    c.ellipse(rng.range(-50, 50), 20, rng.range(30, 60), rng.range(30, 60), 0, 0, 6.3);
    c.fill();
  }

  private makeCanvasTextures(): void {
    this.makeCaustics();
    this.makeBackdrops();
    // Oscuridad con hueco de linterna alrededor del buceador
    const v = this.textures.createCanvas('vignette', 1024, 1024)!;
    const c = v.getContext();
    const grd = c.createRadialGradient(512, 512, 70, 512, 512, 300);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(0.45, 'rgba(0,0,0,0.6)');
    grd.addColorStop(1, 'rgba(0,0,0,1)');
    c.fillStyle = grd;
    c.fillRect(0, 0, 1024, 1024);
    v.refresh();

    // Haz de la linterna: halo alrededor del buceador + cono hacia delante (eje +X)
    const lb = this.textures.createCanvas('lightbeam', 1024, 1024)!;
    const lc = lb.getContext();
    lc.globalCompositeOperation = 'lighter';
    const halo = lc.createRadialGradient(512, 512, 0, 512, 512, 190);
    halo.addColorStop(0, 'rgba(255,255,255,1)');
    halo.addColorStop(0.45, 'rgba(255,255,255,0.85)');
    halo.addColorStop(1, 'rgba(255,255,255,0)');
    lc.fillStyle = halo;
    lc.fillRect(0, 0, 1024, 1024);
    for (let k = 0; k < 7; k++) {
      const half = 0.16 + k * 0.05;
      const cone = lc.createRadialGradient(512, 512, 20, 512, 512, 500);
      cone.addColorStop(0, 'rgba(255,255,255,0.2)');
      cone.addColorStop(0.7, 'rgba(255,255,255,0.12)');
      cone.addColorStop(1, 'rgba(255,255,255,0)');
      lc.fillStyle = cone;
      lc.beginPath();
      lc.moveTo(512, 512);
      lc.arc(512, 512, 500, -half, half);
      lc.closePath();
      lc.fill();
    }
    lb.refresh();

    // Viñeta suave de pantalla (aspecto más cinematográfico)
    const sv = this.textures.createCanvas('screenVig', 270, 480)!;
    const sc = sv.getContext();
    const sg = sc.createRadialGradient(135, 240, 120, 135, 240, 300);
    sg.addColorStop(0, 'rgba(0,0,0,0)');
    sg.addColorStop(1, 'rgba(0,0,0,0.55)');
    sc.fillStyle = sg;
    sc.fillRect(0, 0, 270, 480);
    sv.refresh();

    // Brillo suave
    const gl = this.textures.createCanvas('glow', 128, 128)!;
    const gc = gl.getContext();
    const gg = gc.createRadialGradient(64, 64, 0, 64, 64, 64);
    gg.addColorStop(0, 'rgba(255,255,255,0.9)');
    gg.addColorStop(1, 'rgba(255,255,255,0)');
    gc.fillStyle = gg;
    gc.fillRect(0, 0, 128, 128);
    gl.refresh();

    // Acantilados de fondo (se repite en vertical, para el efecto parallax)
    const H = 1024;
    const b = this.textures.createCanvas('cliffs', 540, H)!;
    const bc = b.getContext();
    bc.fillStyle = '#ffffff';
    const edge = (y: number, seed: number) =>
      60 + 34 * Math.sin((y / H) * Math.PI * 2 * 2 + seed) + 18 * Math.sin((y / H) * Math.PI * 2 * 5 + seed * 2) + 8 * Math.sin((y / H) * Math.PI * 2 * 11 + seed);
    bc.beginPath();
    bc.moveTo(0, 0);
    for (let y = 0; y <= H; y += 8) bc.lineTo(edge(y, 1), y);
    bc.lineTo(0, H);
    bc.closePath();
    bc.fill();
    bc.beginPath();
    bc.moveTo(540, 0);
    for (let y = 0; y <= H; y += 8) bc.lineTo(540 - edge(y, 4), y);
    bc.lineTo(540, H);
    bc.closePath();
    bc.fill();
    b.refresh();
  }
}

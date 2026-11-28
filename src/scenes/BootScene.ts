import Phaser from 'phaser';

/** Genera todas las texturas por código: no hacen falta imágenes para el prototipo. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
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

  private makeCanvasTextures(): void {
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

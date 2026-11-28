import Phaser from 'phaser';

/** Genera todas las texturas por código: no hacen falta imágenes para el prototipo. */
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    this.makeDiver();
    this.makeFish();
    this.makeJelly();
    this.makeSimple();
    this.scene.start('Shop');
  }

  private makeDiver(): void {
    const g = this.add.graphics();
    // Aletas
    g.fillStyle(0xffc531);
    g.fillTriangle(8, 52, 18, 52, 6, 70);
    g.fillTriangle(22, 52, 32, 52, 34, 70);
    // Piernas
    g.fillStyle(0x1b2a3a);
    g.fillRoundedRect(10, 34, 8, 20, 3);
    g.fillRoundedRect(22, 34, 8, 20, 3);
    // Cuerpo (traje)
    g.fillStyle(0xff5a3c);
    g.fillRoundedRect(8, 14, 24, 26, 8);
    // Botella de oxígeno
    g.fillStyle(0xd9e2ec);
    g.fillRoundedRect(13, 16, 14, 18, 5);
    g.fillStyle(0xff5a3c);
    g.fillRect(13, 22, 14, 3);
    // Casco
    g.fillStyle(0xffd23f);
    g.fillCircle(20, 10, 10);
    g.fillStyle(0x7fe3ff);
    g.fillCircle(20, 10, 6);
    g.fillStyle(0xffffff, 0.8);
    g.fillCircle(18, 8, 2);
    g.generateTexture('diver', 40, 72);
    g.destroy();
  }

  private makeFish(): void {
    const palettes: [number, number, number, number][] = [
      // cuerpo, aleta, ancho, alto
      [0xb8c7d6, 0x7e93a8, 26, 12],
      [0xff8a1f, 0xffffff, 26, 16],
      [0xf5c542, 0xe0912a, 34, 18],
      [0xe9d27a, 0xa88e35, 30, 26],
      [0x3a4a8c, 0x9ff7ff, 34, 16],
      [0x4c3b52, 0xffe066, 44, 30],
      [0xd6456b, 0xff9db5, 58, 22],
    ];
    palettes.forEach(([body, fin, w, h], i) => {
      const g = this.add.graphics();
      const tw = w + 14;
      const th = h + 10;
      const cy = th / 2;
      g.fillStyle(fin);
      g.fillTriangle(0, cy - h / 2, 0, cy + h / 2, 12, cy);
      g.fillStyle(body);
      g.fillEllipse(8 + w / 2, cy, w, h);
      if (i === 1) {
        // rayas del pez payaso
        g.fillStyle(0xffffff);
        g.fillRect(8 + w * 0.35, cy - h / 2 + 2, 4, h - 4);
        g.fillRect(8 + w * 0.65, cy - h / 2 + 3, 3, h - 6);
      }
      if (i === 3) {
        // pinchos del pez globo
        g.fillStyle(fin);
        for (let a = 0; a < Math.PI * 2; a += Math.PI / 5) {
          g.fillCircle(8 + w / 2 + Math.cos(a) * (w / 2), cy + Math.sin(a) * (h / 2), 2);
        }
      }
      if (i === 4 || i === 5) {
        // farolillo luminoso
        g.fillStyle(fin);
        g.fillCircle(8 + w + 3, cy - h / 2 - 1, 3);
      }
      g.fillStyle(0xffffff);
      g.fillCircle(8 + w * 0.78, cy - h * 0.12, Math.max(2.5, h * 0.14));
      g.fillStyle(0x101820);
      g.fillCircle(8 + w * 0.8, cy - h * 0.12, Math.max(1.2, h * 0.07));
      g.generateTexture(`fish${i}`, tw, th);
      g.destroy();
    });
  }

  private makeJelly(): void {
    const g = this.add.graphics();
    g.lineStyle(3, 0xf6a6ff, 0.8);
    for (let i = 0; i < 5; i++) {
      const x = 8 + i * 6;
      g.beginPath();
      g.moveTo(x, 18);
      g.lineTo(x + 3, 30);
      g.lineTo(x - 2, 42);
      g.lineTo(x + 2, 52);
      g.strokePath();
    }
    g.fillStyle(0xe27bff, 0.9);
    g.slice(20, 20, 18, Math.PI, 0, false);
    g.fillPath();
    g.fillStyle(0xffffff, 0.5);
    g.fillEllipse(14, 10, 8, 5);
    g.generateTexture('jelly', 40, 56);
    g.destroy();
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
}

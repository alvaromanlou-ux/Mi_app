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
    this.makeEnemies();
    this.makeItems();
    this.makeSimple();
    this.makeCanvasTextures();
    this.scene.start('Shop');
  }

  private makeDiver(): void {
    const g = this.add.graphics();
    // Aletas
    g.fillStyle(0xffc531);
    g.fillTriangle(7, 54, 19, 54, 4, 74);
    g.fillTriangle(21, 54, 33, 54, 36, 74);
    g.fillStyle(0xe0a020);
    g.fillTriangle(9, 58, 17, 56, 8, 70);
    g.fillTriangle(23, 56, 31, 58, 32, 70);
    // Piernas
    g.fillStyle(0x1b2a3a);
    g.fillRoundedRect(10, 36, 8, 20, 3);
    g.fillRoundedRect(22, 36, 8, 20, 3);
    // Botella de oxígeno (detrás)
    g.fillStyle(0xb8c4d0);
    g.fillRoundedRect(12, 12, 16, 26, 6);
    g.fillStyle(0xe8eef4);
    g.fillRoundedRect(14, 14, 5, 22, 3);
    // Cuerpo (traje)
    g.fillStyle(0xff5a3c);
    g.fillRoundedRect(8, 16, 24, 26, 9);
    g.fillStyle(0xff8a6c);
    g.fillRoundedRect(11, 18, 6, 20, 3);
    // Cinturón
    g.fillStyle(0x222222);
    g.fillRect(8, 34, 24, 4);
    g.fillStyle(0xffd23f);
    g.fillRect(18, 34, 4, 4);
    // Brazos
    g.fillStyle(0xff5a3c);
    g.fillRoundedRect(3, 18, 6, 16, 3);
    g.fillRoundedRect(31, 18, 6, 16, 3);
    // Casco
    g.fillStyle(0xffd23f);
    g.fillCircle(20, 11, 11);
    g.fillStyle(0xe0b020);
    g.fillCircle(20, 13, 9);
    g.fillStyle(0x7fe3ff);
    g.fillCircle(20, 11, 7);
    g.fillStyle(0x4fb8e0);
    g.fillCircle(21, 12, 4);
    g.fillStyle(0xffffff, 0.85);
    g.fillCircle(17, 8, 2.2);
    g.generateTexture('diver', 40, 76);
    g.destroy();
  }

  private fishTexture(key: string, body: number, belly: number, fin: number, w: number, h: number, extra?: (g: Phaser.GameObjects.Graphics, cx: number, cy: number) => void): void {
    const g = this.add.graphics();
    const tw = w + 18;
    const th = h + 14;
    const cy = th / 2;
    const cx = 10 + w / 2;
    // Cola
    g.fillStyle(fin);
    g.fillTriangle(0, cy - h * 0.55, 0, cy + h * 0.55, 14, cy);
    // Aleta dorsal
    g.fillTriangle(cx - w * 0.2, cy - h / 2 + 2, cx + w * 0.15, cy - h / 2 + 2, cx - w * 0.1, cy - h / 2 - 6);
    // Cuerpo con vientre más claro
    g.fillStyle(body);
    g.fillEllipse(cx, cy, w, h);
    g.fillStyle(belly);
    g.fillEllipse(cx + 2, cy + h * 0.18, w * 0.8, h * 0.5);
    // Aleta pectoral
    g.fillStyle(fin, 0.9);
    g.fillTriangle(cx, cy + 1, cx - 8, cy + h * 0.35, cx + 4, cy + h * 0.2);
    extra?.(g, cx, cy);
    // Ojo
    const er = Math.max(2.6, h * 0.14);
    g.fillStyle(0xffffff);
    g.fillCircle(cx + w * 0.3, cy - h * 0.12, er);
    g.fillStyle(0x101820);
    g.fillCircle(cx + w * 0.31, cy - h * 0.12, er * 0.55);
    g.generateTexture(key, tw, th);
    g.destroy();
  }

  private makeFish(): void {
    this.fishTexture('fish0', 0x9fb4c8, 0xe6eef5, 0x7e93a8, 26, 12, (g, cx, cy) => {
      g.fillStyle(0x5f7890);
      g.fillRect(cx - 10, cy - 3, 20, 2);
    });
    this.fishTexture('fish1', 0xff8a1f, 0xffb066, 0x222222, 28, 17, (g, cx, cy) => {
      g.fillStyle(0xffffff);
      g.fillRect(cx - 6, cy - 7, 4, 14);
      g.fillRect(cx + 6, cy - 6, 3, 12);
      g.fillStyle(0x222222);
      g.fillRect(cx - 7, cy - 7, 1, 14);
    });
    this.fishTexture('fish2', 0xf5c542, 0xfff0b0, 0xe0912a, 34, 18);
    this.fishTexture('fish3', 0xe9d27a, 0xfff6cc, 0xa88e35, 30, 26, (g, cx, cy) => {
      g.fillStyle(0xa88e35);
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 6) g.fillCircle(cx + Math.cos(a) * 15, cy + Math.sin(a) * 13, 2);
    });
    this.fishTexture('fish4', 0x3a4a8c, 0x5a6ab0, 0x9ff7ff, 34, 16, (g, cx, cy) => {
      g.fillStyle(0x9ff7ff);
      for (let i = 0; i < 4; i++) g.fillCircle(cx - 10 + i * 6, cy + 4, 1.5);
    });
    this.fishTexture('fish5', 0x4c3b52, 0x6b5872, 0x2c2232, 44, 30, (g, cx, cy) => {
      // Farolillo del rape
      g.lineStyle(2, 0x6b5872);
      g.beginPath();
      g.moveTo(cx + 8, cy - 14);
      g.lineTo(cx + 20, cy - 24);
      g.lineTo(cx + 28, cy - 18);
      g.strokePath();
      g.fillStyle(0xfff6a0);
      g.fillCircle(cx + 28, cy - 16, 4);
      // Dientes
      g.fillStyle(0xffffff);
      for (let i = 0; i < 4; i++) g.fillTriangle(cx + 12 + i * 3, cy + 6, cx + 14 + i * 3, cy + 6, cx + 13 + i * 3, cy + 10);
    });
    this.fishTexture('fish6', 0xd6456b, 0xff9db5, 0xb02a50, 58, 22, (g, cx, cy) => {
      // Tentáculos del calamar (hacia la cola)
      g.lineStyle(3, 0xb02a50);
      for (let i = -2; i <= 2; i++) g.lineBetween(cx - 26, cy + i * 3, cx - 38, cy + i * 5);
    });
    this.fishTexture('fishGold', 0xffd700, 0xfff6b0, 0xffa500, 32, 18, (g, cx, cy) => {
      g.fillStyle(0xffffff, 0.9);
      g.fillCircle(cx - 6, cy - 4, 2);
      g.fillCircle(cx + 2, cy + 3, 1.5);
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
    g.fillStyle(0xffb8ff, 0.8);
    g.fillEllipse(20, 19, 34, 6);
    g.fillStyle(0xffffff, 0.5);
    g.fillEllipse(14, 10, 8, 5);
    g.generateTexture('jelly', 40, 56);
    g.destroy();
  }

  private sharkBody(g: Phaser.GameObjects.Graphics, w: number, h: number, top: number, belly: number, ox = 0, oy = 0): void {
    const cy = oy + h / 2 + 12;
    // Cola
    g.fillStyle(top);
    g.fillTriangle(ox, cy - h * 0.8, ox + w * 0.18, cy, ox + 6, cy);
    g.fillTriangle(ox + 4, cy + h * 0.6, ox + w * 0.18, cy, ox + 8, cy);
    // Aleta dorsal
    g.fillTriangle(ox + w * 0.42, cy - h / 2 + 3, ox + w * 0.62, cy - h / 2 + 3, ox + w * 0.47, cy - h / 2 - h * 0.55);
    // Cuerpo
    g.fillEllipse(ox + w * 0.55, cy, w * 0.8, h);
    g.fillTriangle(ox + w * 0.85, cy - h * 0.35, ox + w, cy + h * 0.05, ox + w * 0.85, cy + h * 0.3);
    g.fillStyle(belly);
    g.fillEllipse(ox + w * 0.6, cy + h * 0.2, w * 0.65, h * 0.45);
    // Aleta pectoral
    g.fillStyle(top);
    g.fillTriangle(ox + w * 0.58, cy + h * 0.1, ox + w * 0.46, cy + h * 0.75, ox + w * 0.68, cy + h * 0.2);
    // Branquias
    g.lineStyle(1.5, 0x000000, 0.3);
    for (let i = 0; i < 3; i++) g.lineBetween(ox + w * 0.72 + i * 4, cy - h * 0.2, ox + w * 0.7 + i * 4, cy + h * 0.15);
    // Ojo
    g.fillStyle(0x000000);
    g.fillCircle(ox + w * 0.86, cy - h * 0.12, 2.5);
    // Boca
    g.lineStyle(2, 0x000000, 0.5);
    g.lineBetween(ox + w * 0.82, cy + h * 0.2, ox + w * 0.95, cy + h * 0.12);
  }

  private makeEnemies(): void {
    let g = this.add.graphics();
    this.sharkBody(g, 110, 34, 0x6c8299, 0xdfe7ee);
    g.generateTexture('shark', 112, 64);
    g.destroy();

    g = this.add.graphics();
    this.sharkBody(g, 116, 32, 0x7d8a6a, 0xe2e6d4);
    // Cabeza de martillo
    g.fillStyle(0x7d8a6a);
    g.fillRoundedRect(104, 14, 12, 40, 5);
    g.fillStyle(0x000000);
    g.fillCircle(110, 17, 2.5);
    g.fillCircle(110, 51, 2.5);
    g.generateTexture('hammer', 120, 68);
    g.destroy();

    g = this.add.graphics();
    // Pez espada
    g.fillStyle(0x2f5fa8);
    g.fillTriangle(0, 6, 16, 22, 0, 38);
    g.fillTriangle(30, 14, 64, 14, 36, -4 + 4);
    g.fillEllipse(48, 22, 64, 18);
    g.fillStyle(0xbfd6f2);
    g.fillEllipse(50, 26, 50, 8);
    g.fillStyle(0x203f70);
    g.fillRect(78, 20, 44, 3);
    g.fillStyle(0x000000);
    g.fillCircle(70, 19, 2.2);
    g.generateTexture('swordfish', 124, 42);
    g.destroy();

    g = this.add.graphics();
    this.sharkBody(g, 160, 52, 0x8a96a3, 0xf2f5f8);
    // Dientes
    g.fillStyle(0xffffff);
    for (let i = 0; i < 6; i++) g.fillTriangle(132 + i * 4, 49, 135 + i * 4, 49, 133.5 + i * 4, 54);
    g.generateTexture('white', 162, 90);
    g.destroy();

    g = this.add.graphics();
    // Plesiosaurio
    const body = 0x2f6b5a;
    const belly = 0x7fb89a;
    g.fillStyle(body);
    g.fillTriangle(0, 78, 50, 70, 50, 90); // cola
    g.fillEllipse(95, 82, 110, 52); // cuerpo
    g.fillStyle(belly);
    g.fillEllipse(100, 94, 86, 22);
    g.fillStyle(0x24574a);
    // Aletas
    g.fillEllipse(70, 108, 46, 14);
    g.fillEllipse(125, 108, 50, 14);
    g.fillEllipse(68, 58, 40, 12);
    // Cuello largo
    g.lineStyle(18, body);
    g.beginPath();
    g.moveTo(140, 72);
    g.lineTo(165, 52);
    g.lineTo(185, 32);
    g.lineTo(205, 24);
    g.strokePath();
    // Cabeza
    g.fillStyle(body);
    g.fillEllipse(214, 22, 30, 18);
    g.fillStyle(0xffd23f);
    g.fillCircle(218, 18, 3);
    g.fillStyle(0x000000);
    g.fillCircle(219, 18, 1.5);
    g.fillStyle(0xffffff);
    for (let i = 0; i < 4; i++) g.fillTriangle(212 + i * 4, 27, 214 + i * 4, 27, 213 + i * 4, 31);
    // Manchas
    g.fillStyle(0x24574a);
    for (const [x, y] of [[80, 74], [100, 68], [118, 78], [92, 86]]) g.fillCircle(x, y, 4);
    g.generateTexture('plesio', 232, 124);
    g.destroy();
  }

  private makeItems(): void {
    // Erizo de mar
    let g = this.add.graphics();
    g.lineStyle(2, 0x2a1838);
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 10) g.lineBetween(20, 20, 20 + Math.cos(a) * 19, 20 + Math.sin(a) * 19);
    g.fillStyle(0x4a2a5e);
    g.fillCircle(20, 20, 10);
    g.fillStyle(0x7a4a9e);
    g.fillCircle(17, 17, 3);
    g.generateTexture('urchin', 40, 40);
    g.destroy();

    // Arpón (objeto que se recoge)
    g = this.add.graphics();
    g.fillStyle(0xffe066, 0.25);
    g.fillCircle(28, 28, 27);
    g.lineStyle(3, 0xffe066, 0.9);
    g.strokeCircle(28, 28, 25);
    g.fillStyle(0x8e6b3e);
    g.fillRect(10, 26, 30, 5);
    g.fillStyle(0xcfd8e0);
    g.fillTriangle(40, 21, 40, 36, 50, 28);
    g.fillRect(4, 25, 7, 7);
    g.generateTexture('harpoonItem', 56, 56);
    g.destroy();

    // Proyectil de arpón
    g = this.add.graphics();
    g.fillStyle(0x8e6b3e);
    g.fillRect(0, 3, 26, 3);
    g.fillStyle(0xe8eef4);
    g.fillTriangle(26, 0, 26, 9, 34, 4.5);
    g.generateTexture('harpoonShot', 34, 9);
    g.destroy();

    // Burbuja de oxígeno
    g = this.add.graphics();
    g.fillStyle(0x9ff0ff, 0.25);
    g.fillCircle(22, 22, 20);
    g.lineStyle(3, 0xdffcff, 0.9);
    g.strokeCircle(22, 22, 20);
    g.fillStyle(0xffffff, 0.8);
    g.fillEllipse(15, 13, 10, 6);
    g.generateTexture('airBubble', 44, 44);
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

  private makeCanvasTextures(): void {
    // Oscuridad con hueco de linterna alrededor del buceador
    const v = this.textures.createCanvas('vignette', 1024, 1024)!;
    const c = v.getContext();
    const grd = c.createRadialGradient(512, 512, 90, 512, 512, 360);
    grd.addColorStop(0, 'rgba(0,0,0,0)');
    grd.addColorStop(0.5, 'rgba(0,0,0,0.55)');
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

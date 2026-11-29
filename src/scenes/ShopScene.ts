import Phaser from 'phaser';
import { audio } from '../audio';
import { ENDLESS_BAND_M, ENDLESS_DARK_M, ENDLESS_LEVEL, FishDef, FISH_POOLS, GAME_H, GAME_W, LEVELS, LEVELS_PER_OCEAN, OCEANS, UPGRADES } from '../config';
import { drawFish } from '../draw';
import { GameMode, getMode, getQuality, getSave, persist, resetSave, setMode, setQuality, getMeta } from '../save';
import { fishGoal, starText } from '../meta';
import { button, setupCamera, text } from '../ui';

/** Menú principal: elegir océano y nivel. */
export class ShopScene extends Phaser.Scene {
  private ocean = 0;
  private swimmers: { def: FishDef; x: number; y: number; vx: number; ph: number }[] = [];
  private fishG!: Phaser.GameObjects.Graphics;
  private t = 0;

  constructor() {
    super('Shop');
  }

  create(): void {
    setupCamera(this);
    audio.setMusic('menu');
    const save = getSave();
    const mode = getMode();
    this.ocean = mode === 'endless' ? 0 : Math.floor(save.level / LEVELS_PER_OCEAN);
    this.swimmers = [];
    const oc = OCEANS[this.ocean];
    const biome = oc.biomes[0];
    const unlockedOcean = (o: number) => save.unlocked >= o * LEVELS_PER_OCEAN;

    // Fondo del océano elegido
    const bg = this.add.graphics();
    bg.fillGradientStyle(biome.surface, biome.surface, oc.biomes[1].deep, oc.biomes[1].deep, 1);
    bg.fillRect(0, 0, GAME_W, GAME_H);
    this.add.tileSprite(0, 0, GAME_W, GAME_H, `bg-far-${biome.decor}`).setOrigin(0).setTint(biome.rockDark).setAlpha(0.35);
    this.add.tileSprite(0, 0, GAME_W, GAME_H, `bg-mid-${biome.decor}`).setOrigin(0).setTint(biome.rockDark).setAlpha(0.7);
    this.add.tileSprite(0, 0, GAME_W, GAME_H, 'caustics').setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.1).setTileScale(1.8);
    this.fishG = this.add.graphics().setAlpha(0.6);
    this.add.particles(0, 0, 'bubble', {
      x: { min: 0, max: GAME_W }, y: GAME_H + 10, speedY: { min: -40, max: -90 }, speedX: { min: -8, max: 8 },
      scale: { min: 0.4, max: 1.1 }, alpha: { start: 0.6, end: 0 }, lifespan: 9000, frequency: 400,
    });
    FISH_POOLS[this.ocean].forEach((def, i) => {
      const dir = i % 2 ? -1 : 1;
      this.swimmers.push({ def, x: Phaser.Math.Between(0, GAME_W), y: 260 + i * 110, vx: dir * Phaser.Math.Between(25, 55), ph: i });
    });

    // Cabecera
    const creator = text(this, 76, 24, '🛠 Creador', 17, '#ffffff').setInteractive({ useHandCursor: true });
    creator.on('pointerdown', () => {
      audio.unlock();
      audio.click();
      this.openCreatorPanel();
    });
    // Calidad gráfica: cambia la resolución y los efectos (recarga el juego)
    const q = getQuality();
    const qLabel = { alta: 'Alta', media: 'Media', baja: 'Baja' }[q];
    const qt = text(this, GAME_W - 112, 24, `⚙️ ${qLabel}`, 16, '#ffffff').setInteractive({ useHandCursor: true });
    qt.on('pointerdown', () => {
      audio.unlock();
      audio.click();
      setQuality(q === 'alta' ? 'media' : q === 'media' ? 'baja' : 'alta');
    });
    const mute = text(this, GAME_W - 34, 24, save.muted ? '🔇' : '🔊', 24).setInteractive({ useHandCursor: true });
    mute.on('pointerdown', () => {
      save.muted = !save.muted;
      audio.setMuted(save.muted);
      audio.unlock();
      persist();
      mute.setText(save.muted ? '🔇' : '🔊');
    });
    text(this, GAME_W / 2, 64, 'HASTA EL FONDO', 40, '#ffe066');
    this.add.image(GAME_W / 2 - 52, 24, 'coin').setScale(1.1);
    text(this, GAME_W / 2 - 34, 24, `${save.coins}`, 22, '#ffe066').setOrigin(0, 0.5);

    // Selector de modo: cada modo tiene sus propias monedas y mejoras
    const tab = (x: number, m: GameMode, label: string) => {
      const on = mode === m;
      const g = this.add.graphics();
      g.fillStyle(on ? 0xff7a2f : 0x000000, on ? 1 : 0.35);
      g.fillRoundedRect(x - 112, 92, 224, 42, 21);
      if (on) {
        g.fillStyle(0xffffff, 0.18);
        g.fillRoundedRect(x - 106, 95, 212, 16, 8);
      }
      text(this, x, 113, label, 19, on ? '#ffffff' : '#cfefff');
      const z = this.add.zone(x, 113, 224, 42).setInteractive({ useHandCursor: true });
      z.on('pointerdown', () => {
        audio.unlock();
        if (on) return;
        audio.click();
        setMode(m);
        this.scene.restart();
      });
    };
    tab(GAME_W / 2 - 116, 'levels', '🗺️ Niveles');
    tab(GAME_W / 2 + 116, 'endless', '♾️ Infinito');
    if (mode === 'endless') {
      this.buildEndlessMenu();
      return;
    }

    // Tarjeta del océano
    const card = this.add.graphics();
    card.fillStyle(0x000000, 0.35);
    card.fillRoundedRect(24, 150, GAME_W - 48, 116, 22);
    card.lineStyle(2, 0xffffff, 0.25);
    card.strokeRoundedRect(24, 150, GAME_W - 48, 116, 22);
    const meta = getMeta();
    const done = OCEANS.map((_, o) => LEVELS.filter((l) => l.ocean === o && (save.best[l.index] ?? 0) >= l.goalM).length);
    text(this, GAME_W / 2, 182, `${oc.icon} ${oc.name}`, 28);
    text(this, GAME_W / 2, 214, oc.desc, 15, '#cfefff', false);
    text(this, GAME_W / 2, 240, `Océano ${this.ocean + 1}/${OCEANS.length} · ${done[this.ocean]}/${LEVELS_PER_OCEAN} completados`, 15, '#ffe066', false);
    const arrow = (x: number, d: number) => {
      const o = this.ocean + d;
      const ok = o >= 0 && o < OCEANS.length && unlockedOcean(o);
      const a = text(this, x, 208, d < 0 ? '◀' : '▶', 38).setAlpha(ok ? 1 : 0.25).setInteractive({ useHandCursor: true });
      a.on('pointerdown', () => {
        audio.unlock();
        if (!ok) {
          audio.denied();
          if (o >= 0 && o < OCEANS.length) this.toast('Completa el océano anterior');
          return;
        }
        audio.click();
        // Al cambiar de océano, selecciona su último nivel disponible
        save.level = Math.min(save.unlocked, o * LEVELS_PER_OCEAN + LEVELS_PER_OCEAN - 1);
        persist();
        this.scene.restart();
      });
    };
    arrow(52, -1);
    arrow(GAME_W - 52, 1);

    // Cuadrícula de 12 niveles
    const colW = 116;
    const rowH = 104;
    const gx0 = GAME_W / 2 - colW * 1.5;
    for (let i = 0; i < LEVELS_PER_OCEAN; i++) {
      const lv = LEVELS[this.ocean * LEVELS_PER_OCEAN + i];
      const cx = gx0 + (i % 4) * colW;
      const cy = 340 + Math.floor(i / 4) * rowH;
      const locked = lv.index > save.unlocked;
      const best = save.best[lv.index] ?? 0;
      const cleared = best >= lv.goalM;
      const selected = lv.index === save.level;
      const g = this.add.graphics();
      const base = locked ? 0x3a4450 : cleared ? 0x2e9e5e : 0x2a6fb0;
      g.fillStyle(0x000000, 0.35);
      g.fillRoundedRect(cx - 50, cy - 40 + 5, 100, 84, 18);
      g.fillStyle(base);
      g.fillRoundedRect(cx - 50, cy - 40, 100, 84, 18);
      g.fillStyle(0xffffff, 0.16);
      g.fillRoundedRect(cx - 44, cy - 35, 88, 30, 12);
      if (selected) {
        g.lineStyle(4, 0xffe066, 1);
        g.strokeRoundedRect(cx - 52, cy - 42, 104, 88, 20);
      }
      if (locked) {
        text(this, cx, cy - 4, '🔒', 28, '#ffffff', false);
      } else {
        text(this, cx, cy - 14, `${i + 1}`, 30);
        if (cleared) text(this, cx, cy + 20, `${lv.boss ? '👑' : ''}${starText(meta.stars[lv.index])}`, 16, '#ffd23f', false);
        else text(this, cx, cy + 20, lv.boss ? '👑 Jefe' : `${lv.goalM} m`, 15, '#dff3ff', false);
      }
      const zone = this.add.zone(cx, cy, 100, 84).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => {
        audio.unlock();
        if (locked) {
          audio.denied();
          this.toast('Supera el nivel anterior');
          return;
        }
        audio.click();
        save.level = lv.index;
        persist();
        this.scene.restart();
      });
    }

    // Información del nivel elegido
    const lv = LEVELS[save.level];
    const best = save.best[lv.index] ?? 0;
    const info = this.add.graphics();
    info.fillStyle(0x000000, 0.35);
    info.fillRoundedRect(24, 670, GAME_W - 48, 108, 20);
    text(this, GAME_W / 2, 694, lv.name, 21);
    text(this, GAME_W / 2, 722, `Meta ${lv.goalM} m · Récord ${best} m${lv.boss ? ' · ¡Jefe!' : ''}`, 15, '#cfefff', false);
    const m = meta.stars[lv.index] ?? 0;
    const ck = (b: number) => (m & b ? '★' : '☆');
    text(this, GAME_W / 2, 752, `${ck(1)} Meta   ${ck(2)} ${fishGoal(lv)} peces   ${ck(4)} Pieza escondida`, 15, '#ffd23f', false);

    button(this, GAME_W / 2 - 128, 840, 220, 76, '🔧 Taller', 0x2e9e5e, () => this.scene.start('Upgrades'), 26);
    const dive = button(this, GAME_W / 2 + 118, 840, 240, 76, '¡A BUCEAR!', 0xff7a2f, () => this.scene.start('Dive', { level: save.level }), 28);
    this.tweens.add({ targets: dive.container, scale: 1.04, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.InOut' });
    button(this, GAME_W / 2, 918, 300, 52, `📒 Álbum${this.albumBadge()}`, 0x7a4ab0, () => this.scene.start('Album'), 20);
    void UPGRADES;
  }

  /** Aviso de recompensas de logros pendientes. */
  private albumBadge(): string {
    const meta = getMeta();
    const n = meta.achDone.filter((a) => !meta.achClaimed.includes(a)).length;
    return n ? `  (🏆 ${n})` : '';
  }

  /** Pantalla del modo infinito. */
  private buildEndlessMenu(): void {
    const save = getSave();
    const best = save.best[0] ?? 0;
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.35);
    g.fillRoundedRect(24, 150, GAME_W - 48, 520, 24);
    text(this, GAME_W / 2, 196, '♾️ MODO INFINITO', 32);
    text(this, GAME_W / 2, 240, 'Baja todo lo que puedas: cada 300 m\ncambias de océano y todo se complica', 17, '#cfefff', false);
    text(this, GAME_W / 2, 306, `Récord: ${best} m`, 30, '#ffe066');
    // Franjas de profundidad
    const bands = ENDLESS_LEVEL.bands!;
    for (let k = 0; k < 10; k++) {
      const b = bands[k];
      const y = 360 + k * 28;
      const reached = best >= b.fromM;
      const oc = OCEANS[b.ocean];
      g.fillStyle(b.biome.surface, reached ? 0.9 : 0.25);
      g.fillRoundedRect(60, y - 11, GAME_W - 120, 22, 8);
      text(this, 80, y, `${oc.icon} ${b.biome.name}`, 15, reached ? '#ffffff' : '#8aa0b0', false).setOrigin(0, 0.5);
      text(this, GAME_W - 80, y, `${b.fromM}–${b.toM} m`, 14, reached ? '#ffffff' : '#8aa0b0', false).setOrigin(1, 0.5);
    }
    text(this, GAME_W / 2, 650, `Pasados 3000 m el ciclo se repite, más oscuro y difícil.\nMinijefe cada 1000 m · linterna desde ${ENDLESS_DARK_M} m`, 13, '#9fc8e0', false);
    void ENDLESS_BAND_M;
    button(this, GAME_W / 2 - 128, 760, 220, 76, '🔧 Taller', 0x2e9e5e, () => this.scene.start('Upgrades'), 26);
    const dive = button(this, GAME_W / 2 + 118, 760, 240, 76, '¡A BUCEAR!', 0xff7a2f, () => this.scene.start('Dive', { level: 0 }), 28);
    this.tweens.add({ targets: dive.container, scale: 1.04, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.InOut' });
    button(this, GAME_W / 2, 852, 300, 56, `📒 Álbum${this.albumBadge()}`, 0x7a4ab0, () => this.scene.start('Album'), 20);
    text(this, GAME_W / 2, 920, 'Las monedas y mejoras del modo infinito\nson independientes del modo niveles', 14, '#9fc8e0', false).setAlpha(0.8);
  }

  update(_t: number, dms: number): void {
    const dt = dms / 1000;
    this.t += dt;
    this.fishG.clear();
    for (const f of this.swimmers) {
      f.x += f.vx * dt;
      f.ph += dt * 7;
      if (f.x > GAME_W + 60) f.x = -60;
      if (f.x < -60) f.x = GAME_W + 60;
      drawFish(this.fishG, f.def, f.x, f.y + Math.sin(f.ph * 0.2) * 6, f.vx > 0 ? 0 : Math.PI, f.ph, 1.4);
    }
  }

  private toast(msg: string): void {
    const t = text(this, GAME_W / 2, 640, msg, 20, '#ffd27a').setDepth(150);
    this.tweens.add({ targets: t, alpha: 0, y: 610, delay: 800, duration: 500, onComplete: () => t.destroy() });
  }

  // ------------------------------------------------------------ modo creador

  private openCreatorPanel(): void {
    const save = getSave();
    const layer = this.add.container(0, 0).setDepth(200);
    const shade = this.add.rectangle(0, 0, GAME_W, GAME_H, 0x000000, 0.7).setOrigin(0).setInteractive();
    const panel = this.add.graphics();
    panel.fillStyle(0x0a2a4f);
    panel.fillRoundedRect(40, 190, GAME_W - 80, 600, 24);
    panel.lineStyle(3, 0xffe066, 0.8);
    panel.strokeRoundedRect(40, 190, GAME_W - 80, 600, 24);
    const title = text(this, GAME_W / 2, 236, '🛠 PARA EL CREADOR', 28, '#ffe066');
    const sub = text(this, GAME_W / 2, 272, 'Herramientas de prueba', 17, '#bfe9ff', false);
    layer.add([shade, panel, title, sub]);

    const finish = (msg: string) => {
      persist();
      audio.buy();
      this.scene.restart();
      this.time.delayedCall(50, () => this.toast(msg));
    };
    const items: [string, number, () => void][] = [
      ['Todo desbloqueado y al máximo', 0x2ecc71, () => {
        save.unlocked = LEVELS.length - 1;
        for (const u of UPGRADES) save.upgrades[u.id] = u.maxLevel;
        if (getMode() === 'endless') save.best[0] = Math.max(save.best[0] ?? 0, ENDLESS_DARK_M);
        finish('Todo desbloqueado');
      }],
      ['Desbloquear todos los niveles', 0x3498db, () => {
        save.unlocked = LEVELS.length - 1;
        finish('Niveles desbloqueados');
      }],
      ['+100.000 monedas', 0xf1c40f, () => {
        save.coins += 100000;
        finish('+100.000 monedas');
      }],
      ['Mejoras a cero', 0x9b59b6, () => {
        for (const u of UPGRADES) save.upgrades[u.id] = 0;
        finish('Mejoras a cero');
      }],
      ['Borrar todo el progreso', 0xe74c3c, () => {
        resetSave();
        audio.setMuted(false);
        finish('Progreso borrado');
      }],
    ];
    items.forEach(([label, color, fn], i) => {
      const b = button(this, GAME_W / 2, 330 + i * 78, GAME_W - 140, 62, label, color, fn, 21);
      layer.add(b.container);
    });
    const close = button(this, GAME_W / 2, 735, 200, 54, 'Cerrar', 0x55606e, () => layer.destroy(), 22);
    layer.add(close.container);
  }
}

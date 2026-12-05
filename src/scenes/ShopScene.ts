import Phaser from 'phaser';
import { audio } from '../audio';
import { ENDLESS_BAND_M, ENDLESS_DARK_M, ENDLESS_LEVEL, GAME_W, LEVELS, LEVELS_PER_OCEAN, OCEANS, UPGRADES } from '../config';
import { C, GRAD, L, glass, header, iconBadge, label, lt, modal, panel, pill, pinToScreen, segmented, tappable } from '../kit';
import { menuOcean } from '../menuBg';
import { fishGoal, starCount } from '../meta';
import { GameMode, getMeta, getMode, getSave, getSettings, persist, resetSave, setMode } from '../save';
import { openSettings } from '../settingsUi';
import { setupCamera } from '../ui';

/** Degradado de cada océano (tarjetas del bestiario). */
export const OCEAN_GRAD: [number, number][] = [
  [0x06b6d4, 0x0e7490],
  [0x10b981, 0x166534],
  [0x60a5fa, 0x1e3a8a],
  [0xf97316, 0x991b1b],
  [0x7c3aed, 0x111827],
];

/** Menú principal: el océano de fondo, sus 12 niveles y los accesos al taller, la armería y el álbum. */
export class ShopScene extends Phaser.Scene {
  private ocean = 0;
  private animFish: (dt: number) => void = () => undefined;

  constructor() {
    super('Shop');
  }

  create(): void {
    setupCamera(this);
    audio.setMusic('menu');
    const save = getSave();
    const mode = getMode();
    this.ocean = mode === 'endless' ? 0 : Math.floor(save.level / LEVELS_PER_OCEAN);
    this.animFish = menuOcean(this, this.ocean);

    header(this, '', {
      coins: save.coins,
      gear: () => openSettings(this, () => this.scene.restart(), 200, () => this.openCreatorPanel()),
    });
    // Título
    const a = lt(this, 0, 100, 'HASTA ', 40, '#ffffff', 900);
    const b = lt(this, 0, 100, 'EL ', 40, '#ff6fb1', 900);
    const c = lt(this, 0, 100, 'FONDO', 40, '#ffffff', 900);
    const tw = a.width + b.width + c.width;
    a.setOrigin(0, 0.5).setX(GAME_W / 2 - tw / 2);
    b.setOrigin(0, 0.5).setX(a.x + a.width);
    c.setOrigin(0, 0.5).setX(b.x + b.width);

    segmented(this, GAME_W / 2, 152, GAME_W - 60, ['🗺️  Niveles', '♾️  Infinito'], mode === 'levels' ? 0 : 1, (i) => {
      setMode((i === 0 ? 'levels' : 'endless') as GameMode);
      this.scene.restart();
    }, 44);

    if (mode === 'endless') this.buildEndless();
    else this.buildLevels();

    // Botones principales
    const by = 812;
    pill(this, GAME_W / 2 - 128, by, 220, 66, '🔧 Taller', () => this.scene.start('Upgrades'), { outline: 0xffffff, color: '#ffffff', size: 21 });
    const dive = pill(this, GAME_W / 2 + 118, by, 240, 66, '¡A BUCEAR!  →', () => this.scene.start('Dive', { level: mode === 'endless' ? 0 : save.level }), { size: 21 });
    this.tweens.add({ targets: dive, scale: 1.04, yoyo: true, repeat: -1, duration: 700, ease: 'Sine.InOut' });
    const meta = getMeta();
    const pending = meta.achDone.filter((x) => !meta.achClaimed.includes(x)).length;
    this.smallButton(GAME_W / 2 - 128, 896, '🔱 Armería', () => this.scene.start('Armory'));
    this.smallButton(GAME_W / 2 + 118, 896, `🏆 Álbum${pending ? `  (${pending})` : ''}`, () => this.scene.start('Album', { tab: 'ach' }));
  }

  update(_t: number, dms: number): void {
    this.animFish(dms / 1000);
  }

  private smallButton(x: number, y: number, str: string, fn: () => void): void {
    const c = this.add.container(x, y);
    c.add(glass(this, -110, -24, 220, 48, 24, 0.5));
    c.add(label(this, 0, 0, str, 17, '#ffffff', 900));
    tappable(this, c, 220, 48, fn);
  }

  /** Modo niveles: tarjeta del océano, cuadrícula de 12 niveles e información del nivel elegido. */
  private buildLevels(): void {
    const save = getSave();
    const meta = getMeta();
    const oc = OCEANS[this.ocean];
    const unlockedOcean = (o: number) => save.unlocked >= o * LEVELS_PER_OCEAN;

    // Tarjeta del océano
    const lvls = LEVELS.filter((l) => l.ocean === this.ocean);
    const done = lvls.filter((l) => (save.best[l.index] ?? 0) >= l.goalM).length;
    const stars = lvls.reduce((s, l) => s + starCount(meta.stars[l.index]), 0);
    glass(this, 24, 190, GAME_W - 48, 124, 26);
    lt(this, GAME_W / 2, 222, `${oc.icon} ${oc.name}`, 26);
    lt(this, GAME_W / 2, 254, oc.desc, 14, L.soft, 700);
    lt(this, GAME_W / 2, 284, `Océano ${this.ocean + 1}/${OCEANS.length}  ·  ✔ ${done}/${LEVELS_PER_OCEAN}  ·  ★ ${stars}/${LEVELS_PER_OCEAN * 3}`, 14, L.gold, 900);
    const arrow = (x: number, d: number) => {
      const o = this.ocean + d;
      const ok = o >= 0 && o < OCEANS.length && unlockedOcean(o);
      const cnt = this.add.container(x, 252);
      const g = this.add.graphics();
      g.fillStyle(0xffffff, ok ? 1 : 0.25);
      g.fillCircle(0, 0, 20);
      g.lineStyle(3.5, C.inkN, ok ? 1 : 0.4);
      g.beginPath();
      g.moveTo(-d * 4, -8);
      g.lineTo(d * 5, 0);
      g.lineTo(-d * 4, 8);
      g.strokePath();
      cnt.add(g);
      tappable(this, cnt, 46, 46, () => {
        if (!ok) {
          audio.denied();
          if (o >= 0 && o < OCEANS.length) this.toast('Completa el océano anterior');
          else if (o >= OCEANS.length) this.toast('Más océanos, próximamente');
          return;
        }
        save.level = Math.min(save.unlocked, o * LEVELS_PER_OCEAN + LEVELS_PER_OCEAN - 1);
        persist();
        this.scene.restart();
      });
    };
    arrow(50, -1);
    arrow(GAME_W - 50, 1);

    // Cuadrícula de 12 niveles
    const colW = 118;
    const rowH = 106;
    const tw = 102;
    const th = 88;
    const gx0 = GAME_W / 2 - colW * 1.5;
    lvls.forEach((lv, i) => {
      const cx = gx0 + (i % 4) * colW;
      const cy = 384 + Math.floor(i / 4) * rowH;
      const locked = lv.index > save.unlocked;
      const cleared = (save.best[lv.index] ?? 0) >= lv.goalM;
      const sel = lv.index === save.level;
      const cnt = this.add.container(cx, cy);
      if (locked) cnt.add(glass(this, -tw / 2, -th / 2, tw, th, 22, 0.45));
      else cnt.add(panel(this, -tw / 2, -th / 2, tw, th, cleared ? [0x34d399, 0x047857] : [0x3b82f6, 0x1e40af], { radius: 22, shadow: true, circles: true }));
      if (sel) {
        const ring = this.add.graphics();
        ring.lineStyle(4, 0xffe066);
        ring.strokeRoundedRect(-tw / 2 - 5, -th / 2 - 5, tw + 10, th + 10, 26);
        cnt.add(ring);
      }
      if (locked) cnt.add(label(this, 0, 0, '🔒', 26, '#ffffff', 800).setAlpha(0.7));
      else {
        cnt.add(label(this, 0, -12, `${i + 1}`, 30, '#ffffff', 900));
        const m = meta.stars[lv.index] ?? 0;
        const sub = lv.boss && !cleared ? '👑 Jefe' : cleared ? `${lv.boss ? '👑' : ''}${'★'.repeat(starCount(m))}${'☆'.repeat(3 - starCount(m))}` : `${lv.goalM} m`;
        cnt.add(label(this, 0, 22, sub, cleared ? 16 : 14, cleared ? L.gold : '#dbeafe', 900));
      }
      tappable(this, cnt, tw, th, () => {
        if (locked) {
          audio.denied();
          this.toast('Supera el nivel anterior');
          return;
        }
        save.level = lv.index;
        persist();
        this.scene.restart();
      });
    });

    // Nivel elegido
    const lv = LEVELS[save.level];
    const best = save.best[lv.index] ?? 0;
    const m = meta.stars[lv.index] ?? 0;
    glass(this, 24, 660, GAME_W - 48, 104, 24);
    lt(this, GAME_W / 2, 688, lv.name, 21);
    lt(this, GAME_W / 2, 716, `Meta ${lv.goalM} m · Récord ${best} m${lv.boss ? ' · ¡Jefe!' : ''}`, 14, L.soft, 800);
    const ck = (bit: number) => (m & bit ? '★' : '☆');
    lt(this, GAME_W / 2, 742, `${ck(1)} Meta    ${ck(2)} ${fishGoal(lv)} peces    ${ck(4)} Pieza escondida`, 14, L.gold, 900);
  }

  /** Modo infinito: récord y franjas de profundidad. */
  private buildEndless(): void {
    const save = getSave();
    const best = save.best[0] ?? 0;
    glass(this, 24, 190, GAME_W - 48, 560, 26);
    this.add.existing(iconBadge(this, GAME_W / 2, 238, 28, '♾️'));
    lt(this, GAME_W / 2, 292, 'MODO INFINITO', 28);
    lt(this, GAME_W / 2, 330, 'Baja todo lo que puedas: cada 300 m\ncambias de océano y todo se complica', 15, L.soft, 700);
    lt(this, GAME_W / 2, 384, `Récord: ${best} m`, 28, L.gold, 900);
    const bands = ENDLESS_LEVEL.bands!;
    const g = this.add.graphics();
    for (let k = 0; k < 10; k++) {
      const bd = bands[k];
      const y = 428 + k * 26;
      const reached = best >= bd.fromM;
      g.fillStyle(bd.biome.surface, reached ? 0.9 : 0.25);
      g.fillRoundedRect(56, y - 11, GAME_W - 112, 22, 11);
      lt(this, 74, y, `${OCEANS[bd.ocean].icon} ${bd.biome.name}`, 13, reached ? '#ffffff' : '#9fb8c8', 800).setOrigin(0, 0.5);
      lt(this, GAME_W - 74, y, `${bd.fromM}–${bd.toM} m`, 13, reached ? '#ffffff' : '#9fb8c8', 800).setOrigin(1, 0.5);
    }
    lt(this, GAME_W / 2, 712, `Pasados ${ENDLESS_BAND_M * OCEANS.length * 2} m el ciclo se repite, más oscuro y difícil.\nMinijefe cada 1000 m · linterna desde ${ENDLESS_DARK_M} m`, 12, L.soft, 700);
  }

  private toast(msg: string): void {
    const t = label(this, GAME_W / 2, 630, msg, 17, '#ffffff', 900).setDepth(301);
    const bg = this.add.graphics().setDepth(300);
    bg.fillStyle(0x111827, 0.92);
    bg.fillRoundedRect(GAME_W / 2 - t.width / 2 - 20, 608, t.width + 40, 44, 22);
    this.tweens.add({ targets: [t, bg], alpha: 0, delay: 1100, duration: 400, onComplete: () => { t.destroy(); bg.destroy(); } });
  }

  // ------------------------------------------------------------ modo creador

  private openCreatorPanel(): void {
    const save = getSave();
    const layer = modal(this, GAME_W - 70, 600, GRAD.night, 0xfbbf24, 300);
    layer.add(label(this, GAME_W / 2, 220, '🛠 Para el creador', 26, '#fde68a', 900));
    layer.add(label(this, GAME_W / 2, 252, 'Herramientas de prueba', 15, '#cbd5e1', 700));
    const finish = (msg: string) => {
      persist();
      audio.buy();
      this.scene.restart();
      this.time.delayedCall(50, () => this.toast(msg));
    };
    const tp = !!getSettings().creatorTp;
    const items: [string, () => void][] = [
      [`Teletransporte al fondo: ${tp ? 'SÍ' : 'NO'}`, () => {
        getSettings().creatorTp = !tp;
        finish(tp ? 'Teletransporte desactivado' : 'Teletransporte activado: está en la pausa');
      }],
      ['Todo desbloqueado y al máximo', () => {
        save.unlocked = LEVELS.length - 1;
        for (const u of UPGRADES) save.upgrades[u.id] = u.maxLevel;
        if (getMode() === 'endless') save.best[0] = Math.max(save.best[0] ?? 0, ENDLESS_DARK_M);
        finish('Todo desbloqueado');
      }],
      ['Desbloquear todos los niveles', () => {
        save.unlocked = LEVELS.length - 1;
        finish('Niveles desbloqueados');
      }],
      ['+100.000 monedas', () => {
        save.coins += 100000;
        finish('+100.000 monedas');
      }],
      ['Mejoras a cero', () => {
        for (const u of UPGRADES) save.upgrades[u.id] = 0;
        finish('Mejoras a cero');
      }],
      ['Borrar todo el progreso', () => {
        resetSave();
        audio.setMuted(false);
        finish('Progreso borrado');
      }],
    ];
    items.forEach(([txt, fn], i) => layer.add(pill(this, GAME_W / 2, 296 + i * 64, GAME_W - 130, 52, txt, fn, { size: 17, color: i === 5 ? '#b91c1c' : i === 0 ? '#92400e' : C.ink })));
    layer.add(pill(this, GAME_W / 2, 690, 200, 52, 'Cerrar', () => layer.destroy(), { outline: 0xffffff, color: '#ffffff' }));
    pinToScreen(layer);
  }
}

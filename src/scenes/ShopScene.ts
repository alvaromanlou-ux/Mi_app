import Phaser from 'phaser';
import { audio } from '../audio';
import { ENDLESS_DARK_M, GAME_H, GAME_W, LEVELS, LEVELS_PER_OCEAN, OCEANS, UPGRADES } from '../config';
import { C, GRAD, gameCard, header, label, modal, pill, pinToScreen, segmented, whiteBg } from '../kit';
import { BESTIARY, starCount } from '../meta';
import { GameMode, getMeta, getMode, getSave, persist, resetSave, setMode } from '../save';
import { openSettings } from '../settingsUi';
import { setupCamera } from '../ui';

/** Degradado de cada océano (tarjetas y menús). */
export const OCEAN_GRAD: [number, number][] = [
  [0x06b6d4, 0x0e7490],
  [0x10b981, 0x166534],
  [0x60a5fa, 0x1e3a8a],
  [0xf97316, 0x991b1b],
  [0x7c3aed, 0x111827],
];

/** Menú principal con el estilo de las apps del estudio. */
export class ShopScene extends Phaser.Scene {
  constructor() {
    super('Shop');
  }

  create(): void {
    setupCamera(this);
    whiteBg(this);
    audio.setMusic('menu');
    const save = getSave();
    const mode = getMode();
    const meta = getMeta();

    header(this, 'Hasta el Fondo', {
      coins: save.coins,
      gear: () => openSettings(this, () => this.scene.restart(), 200, () => this.openCreatorPanel()),
    });

    // Gran título
    const t1 = label(this, 28, 132, 'Hasta ', 54, C.ink, 900).setOrigin(0, 0.5);
    const t2 = label(this, 28 + t1.width, 132, 'el ', 54, C.pink, 900).setOrigin(0, 0.5);
    label(this, 28 + t1.width + t2.width, 132, 'Fondo', 54, C.ink, 900).setOrigin(0, 0.5);
    label(this, 30, 180, 'BUCEA · MEJORA · DESCUBRE', 15, C.grey, 900).setOrigin(0, 0.5).setLetterSpacing(4);

    // Modo de juego: cada uno tiene sus monedas y mejoras
    segmented(this, GAME_W / 2, 234, GAME_W - 56, ['🗺️  Niveles', '♾️  Infinito'], mode === 'levels' ? 0 : 1, (i) => {
      setMode((i === 0 ? 'levels' : 'endless') as GameMode);
      this.scene.restart();
    });

    label(this, 28, 290, '¿Hasta dónde bajas hoy?', 22, C.ink, 900).setOrigin(0, 0.5);

    // Tarjeta principal
    const W = GAME_W - 50;
    if (mode === 'levels') {
      const lv = LEVELS[save.level];
      const oc = OCEANS[lv.ocean];
      const stars = LEVELS.reduce((a, l) => a + starCount(meta.stars[l.index]), 0);
      gameCard(this, 25, 314, W, 284, GRAD.blue, {
        big: true,
        icon: '🌊',
        title: 'Océanos',
        sub: `${oc.icon} ${oc.name} · nivel ${lv.local + 1}/${LEVELS_PER_OCEAN}\n★ ${stars}/${LEVELS.length * 3} estrellas`,
        cta: 'JUGAR',
        onTap: () => this.scene.start('Levels'),
      });
    } else {
      const best = save.best[0] ?? 0;
      gameCard(this, 25, 314, W, 284, GRAD.purple, {
        big: true,
        icon: '♾️',
        title: 'Infinito',
        sub: `Récord: ${best} m · cada 300 m cambia el océano.\nMinijefe cada 1000 m · linterna desde ${ENDLESS_DARK_M} m`,
        cta: 'BUCEAR',
        onTap: () => this.scene.start('Dive', { level: 0 }),
      });
    }

    // Tarjetas pequeñas
    const sw = (W - 16) / 2;
    const pending = meta.achDone.filter((a) => !meta.achClaimed.includes(a)).length;
    gameCard(this, 25, 614, sw, 156, GRAD.sunset, { icon: '🔧', title: 'Taller', sub: 'Mejora tu equipo', onTap: () => this.scene.start('Upgrades') });
    gameCard(this, 25 + sw + 16, 614, sw, 156, GRAD.teal, { icon: '🔱', title: 'Armería', sub: 'Armas y munición', onTap: () => this.scene.start('Armory') });
    gameCard(this, 25, 786, sw, 156, GRAD.green, {
      icon: '🏆', title: 'Álbum', sub: 'Logros y colección', badge: pending ? `${pending} NUEVO${pending > 1 ? 'S' : ''}` : undefined, badgeColor: '#047857',
      onTap: () => this.scene.start('Album', { tab: 'ach' }),
    });
    const seen = new Set(meta.seen).size;
    gameCard(this, 25 + sw + 16, 786, sw, 156, GRAD.orange, { icon: '📖', title: 'Bestiario', sub: `${seen}/${BESTIARY.length} criaturas`, onTap: () => this.scene.start('Album', { tab: 'beasts' }) });
    void GAME_H;
  }

  private toast(msg: string): void {
    const t = label(this, GAME_W / 2, 560, msg, 18, '#ffffff', 900).setDepth(300);
    const bg = this.add.graphics().setDepth(299);
    bg.fillStyle(0x111827, 0.92);
    bg.fillRoundedRect(GAME_W / 2 - t.width / 2 - 20, 538, t.width + 40, 44, 22);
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
    const items: [string, () => void][] = [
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
    items.forEach(([txt, fn], i) => layer.add(pill(this, GAME_W / 2, 310 + i * 70, GAME_W - 130, 56, txt, fn, { size: 17, color: i === 4 ? '#b91c1c' : C.ink })));
    layer.add(pill(this, GAME_W / 2, 690, 200, 52, 'Cerrar', () => layer.destroy(), { outline: 0xffffff, color: '#ffffff' }));
    pinToScreen(layer);
  }
}

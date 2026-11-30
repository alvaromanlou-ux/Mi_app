import Phaser from 'phaser';
import { audio } from '../audio';
import { GAME_W, LEVELS, LEVELS_PER_OCEAN, OCEANS } from '../config';
import { C, header, iconBadge, label, panel, pill, tappable, whiteBg, whiteCard } from '../kit';
import { fishGoal, starCount } from '../meta';
import { getMeta, getSave, persist } from '../save';
import { setupCamera } from '../ui';
import { OCEAN_GRAD } from './ShopScene';

/** Colores de las casillas de nivel (como los botones de respuesta). */
const TILE = [0xe11d48, 0x1d6fd1, 0xd69e00, 0x268a0e];

/** Elegir océano y nivel. */
export class LevelsScene extends Phaser.Scene {
  constructor() {
    super('Levels');
  }

  create(): void {
    setupCamera(this);
    whiteBg(this);
    audio.setMusic('menu');
    const save = getSave();
    const meta = getMeta();
    const ocean = Math.floor(save.level / LEVELS_PER_OCEAN);
    const oc = OCEANS[ocean];
    const unlockedOcean = (o: number) => save.unlocked >= o * LEVELS_PER_OCEAN;
    header(this, 'Océanos', { back: () => this.scene.start('Shop'), coins: save.coins });

    // Tarjeta del océano
    const lvls = LEVELS.filter((l) => l.ocean === ocean);
    const done = lvls.filter((l) => (save.best[l.index] ?? 0) >= l.goalM).length;
    const stars = lvls.reduce((a, l) => a + starCount(meta.stars[l.index]), 0);
    panel(this, 25, 92, GAME_W - 50, 176, OCEAN_GRAD[ocean], { radius: 28, circles: true, shadow: true });
    this.add.existing(iconBadge(this, 81, 148, 30, oc.icon));
    label(this, 128, 136, oc.name, 27, '#ffffff', 900).setOrigin(0, 0.5);
    label(this, 128, 166, `Océano ${ocean + 1} de ${OCEANS.length}`, 14, 'rgba(255,255,255,0.85)', 800).setOrigin(0, 0.5);
    label(this, 50, 208, oc.desc, 15, '#ffffff', 700).setOrigin(0, 0.5);
    label(this, 50, 240, `✔ ${done}/${LEVELS_PER_OCEAN}   ★ ${stars}/${LEVELS_PER_OCEAN * 3}`, 16, '#ffffff', 900).setOrigin(0, 0.5);

    // Selector de océanos
    OCEANS.forEach((o, i) => {
      const x = GAME_W / 2 + (i - 2) * 92;
      const y = 306;
      const ok = unlockedOcean(i);
      const c = this.add.container(x, y);
      const g = this.add.graphics();
      if (i === ocean) {
        g.fillStyle(C.inkN);
        g.fillRoundedRect(-40, -24, 80, 48, 24);
      } else {
        g.fillStyle(C.soft);
        g.fillRoundedRect(-40, -24, 80, 48, 24);
      }
      c.add([g, label(this, 0, 1, ok ? o.icon : '🔒', 22, '#ffffff', 800).setAlpha(ok ? 1 : 0.5)]);
      tappable(this, c, 80, 48, () => {
        if (!ok) {
          audio.denied();
          this.toast('Completa el océano anterior');
          return;
        }
        save.level = Math.min(save.unlocked, i * LEVELS_PER_OCEAN + LEVELS_PER_OCEAN - 1);
        persist();
        this.scene.restart();
      });
    });

    // Cuadrícula de niveles
    const tw = 112;
    const th = 98;
    const gap = (GAME_W - 50 - tw * 4) / 3;
    lvls.forEach((lv, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4);
      const x = 25 + col * (tw + gap);
      const y = 350 + row * (th + 14);
      const locked = lv.index > save.unlocked;
      const cleared = (save.best[lv.index] ?? 0) >= lv.goalM;
      const sel = lv.index === save.level;
      const c = this.add.container(x + tw / 2, y + th / 2);
      const color = locked ? 0xe5e7eb : TILE[col];
      c.add(panel(this, -tw / 2, -th / 2, tw, th, [color, color], { radius: 22, shadow: !locked, flat: color }));
      if (sel) {
        const ring = this.add.graphics();
        ring.lineStyle(4, C.inkN);
        ring.strokeRoundedRect(-tw / 2 - 5, -th / 2 - 5, tw + 10, th + 10, 26);
        c.add(ring);
      }
      if (locked) c.add(label(this, 0, 0, '🔒', 26, '#9ca3af', 800));
      else {
        c.add(label(this, -tw / 2 + 16, -th / 2 + 22, lv.boss ? '👑' : '▲◆●■'[col], 14, 'rgba(255,255,255,0.85)', 900).setOrigin(0, 0.5));
        c.add(label(this, 0, -2, `${i + 1}`, 32, '#ffffff', 900));
        const m = meta.stars[lv.index] ?? 0;
        c.add(label(this, 0, 30, cleared ? '★'.repeat(starCount(m)) + '☆'.repeat(3 - starCount(m)) : `${lv.goalM} m`, cleared ? 17 : 14, '#ffffff', 900));
      }
      tappable(this, c, tw, th, () => {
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
    whiteCard(this, 25, 694, GAME_W - 50, 118);
    label(this, 48, 724, `${lv.local + 1}. ${lv.name}`, 20, C.ink, 900).setOrigin(0, 0.5);
    label(this, 48, 752, `Meta ${lv.goalM} m · Récord ${best} m${lv.boss ? ' · 👑 Jefe' : ''}`, 14, C.grey, 800).setOrigin(0, 0.5);
    const st = (b: number, s: string) => `${m & b ? '★' : '☆'} ${s}`;
    label(this, 48, 784, `${st(1, 'Meta')}    ${st(2, `${fishGoal(lv)} peces`)}    ${st(4, 'Pieza oculta')}`, 14, '#b45309', 900).setOrigin(0, 0.5);

    pill(this, GAME_W / 2, 876, GAME_W - 50, 64, 'BUCEAR  →', () => this.scene.start('Dive', { level: save.level }), { fill: C.inkN, size: 22 });
  }

  private toast(msg: string): void {
    const t = label(this, GAME_W / 2, 650, msg, 17, '#ffffff', 900).setDepth(301);
    const bg = this.add.graphics().setDepth(300);
    bg.fillStyle(0x111827, 0.92);
    bg.fillRoundedRect(GAME_W / 2 - t.width / 2 - 20, 628, t.width + 40, 44, 22);
    this.tweens.add({ targets: [t, bg], alpha: 0, delay: 1100, duration: 400, onComplete: () => { t.destroy(); bg.destroy(); } });
  }
}

import Phaser from 'phaser';
import { audio } from '../audio';
import { ENDLESS_DARK_M, ENDLESS_LEVEL, GAME_H, GAME_W, LEVELS, LEVELS_PER_OCEAN, LIGHT_UNLOCK_LEVEL, OCEANS } from '../config';
import { achCtx, getMeta, getSave, persist } from '../save';
import { checkAchievements, fishGoal, relicInfo, starCount } from '../meta';
import { button, setupCamera, text } from '../ui';
import type { DiveResult } from './DiveScene';

export class ResultScene extends Phaser.Scene {
  constructor() {
    super('Result');
  }

  create(r: DiveResult): void {
    const save = getSave();
    setupCamera(this);
    const level = r.endless ? ENDLESS_LEVEL : LEVELS[r.level];
    const prevBest = save.best[r.level] ?? 0;
    const newRecord = r.depth > prevBest;
    if (newRecord) save.best[r.level] = r.depth;

    // La recompensa de la meta solo se cobra la primera vez
    const firstClear = r.reachedGoal && prevBest < level.goalM;
    const goalCoins = firstClear ? r.goalCoins : 0;
    const total = r.fishCoins + r.enemyCoins + r.chestCoins + r.depthCoins + goalCoins;
    save.coins += total;

    let unlockedNew = false;
    if (!r.endless && r.reachedGoal && r.level === save.unlocked && save.unlocked < LEVELS.length - 1) {
      save.unlocked++;
      save.level = save.unlocked;
      unlockedNew = true;
    }
    // Progreso compartido: estrellas, piezas, récords y logros
    const meta = getMeta();
    let stars = 0;
    let prevStars = 0;
    if (!r.endless) {
      const mask = (r.reachedGoal ? 1 : 0) | (r.fish >= fishGoal(level) ? 2 : 0) | (r.relics.length ? 4 : 0);
      prevStars = meta.stars[r.level] ?? 0;
      // Las estrellas solo cuentan si se llega a la meta
      meta.stars[r.level] = r.reachedGoal ? prevStars | mask : prevStars;
      stars = r.reachedGoal ? mask : 0;
      if (r.reachedGoal && r.noHit && r.level >= 2) meta.noHit = true;
    } else {
      meta.bestEndless = Math.max(meta.bestEndless, r.depth);
    }
    const newItems = r.relics.filter((id) => !meta.items.includes(id));
    // En niveles, la pieza solo se guarda si se llega a la meta
    if (r.endless || r.reachedGoal) for (const id of newItems) meta.items.push(id);
    const freshAch = checkAchievements(meta, achCtx());
    persist();
    audio.setMusic('menu');

    const bg = this.add.graphics();
    bg.fillGradientStyle(0x0b4f8a, 0x0b4f8a, 0x04122b, 0x04122b, 1);
    bg.fillRect(0, 0, GAME_W, GAME_H);

    text(this, GAME_W / 2, 110, r.reachedGoal ? '¡LO LOGRASTE!' : r.endless ? '♾️ FIN DE LA INMERSIÓN' : 'FIN DE LA INMERSIÓN', 38, '#ffe066');
    text(this, GAME_W / 2, 160, level.name, 22, '#bfe9ff', false);

    if (!r.endless) {
      // Tres estrellas: meta, peces, pieza escondida
      for (let i = 0; i < 3; i++) {
        const on = (stars >> i) & 1 || (meta.stars[r.level] >> i) & 1;
        const st = text(this, GAME_W / 2 + (i - 1) * 64, 208, on ? '★' : '☆', 52, on ? '#ffd23f' : '#5a7a9a');
        if ((stars >> i) & 1 && !((prevStars >> i) & 1)) {
          st.setScale(0);
          this.tweens.add({ targets: st, scale: 1, delay: 300 + i * 250, duration: 400, ease: 'Back.Out', onStart: () => audio.perfect() });
        }
      }
      const req = ['Meta', `${fishGoal(level)} peces`, 'Pieza oculta'];
      req.forEach((t, i) => text(this, GAME_W / 2 + (i - 1) * 64 * 1.7, 244, t, 12, '#9fc8e0', false));
      void starCount;
    }
    const big = text(this, GAME_W / 2, r.endless ? 270 : 300, `${r.depth} m`, r.endless ? 90 : 74);
    big.setScale(0.4);
    this.tweens.add({ targets: big, scale: 1, duration: 500, ease: 'Back.Out' });
    if (newRecord) {
      const nr = text(this, GAME_W / 2, 358, '¡NUEVO RÉCORD!', 26, '#7dffb0');
      this.tweens.add({ targets: nr, scale: 1.12, yoyo: true, repeat: -1, duration: 500 });
    } else {
      text(this, GAME_W / 2, 358, `Récord: ${prevBest} m`, 20, '#bfe9ff', false);
    }

    const panel = this.add.graphics();
    panel.fillStyle(0x000000, 0.3);
    panel.fillRoundedRect(50, 400, GAME_W - 100, 250, 20);
    const rows: [string, string][] = [
      [`Peces pescados (${r.fish})`, `+${r.fishCoins}`],
    ];
    if (r.enemies > 0) rows.push([`Enemigos derrotados (${r.enemies})`, `+${r.enemyCoins}`]);
    if (r.chestCoins > 0) rows.push(['Tesoros', `+${r.chestCoins}`]);
    rows.push(['Bonus de profundidad', `+${r.depthCoins}`]);
    if (goalCoins > 0) rows.push(['Recompensa de la meta', `+${goalCoins}`]);
    rows.forEach(([a, b], i) => {
      text(this, 80, 432 + i * 36, a, 22, '#ffffff', false).setOrigin(0, 0.5);
      text(this, GAME_W - 80, 432 + i * 36, b, 22, '#ffe066').setOrigin(1, 0.5);
    });
    text(this, 80, 610, 'TOTAL', 28).setOrigin(0, 0.5);
    const totalText = text(this, GAME_W - 80, 610, '🪙 0', 30, '#ffe066').setOrigin(1, 0.5);
    this.tweens.addCounter({
      from: 0,
      to: total,
      duration: 900,
      onUpdate: (tw) => {
        const v = Math.round(tw.getValue() ?? 0);
        if (totalText.text !== `🪙 ${v}` && Math.random() < 0.3) audio.coinCount();
        totalText.setText(`🪙 ${v}`);
      },
    });

    const notes: [string, string][] = [];
    const lightNow = r.endless ? prevBest < ENDLESS_DARK_M && r.depth >= ENDLESS_DARK_M : unlockedNew && save.unlocked === LIGHT_UNLOCK_LEVEL;
    if (unlockedNew) {
      const nl = LEVELS[save.unlocked];
      const newOcean = nl.local === 0;
      notes.push([newOcean ? `🌊 ¡Nuevo océano: ${OCEANS[nl.ocean].icon} ${OCEANS[nl.ocean].name}!` : `🔓 Nuevo nivel: ${nl.name}`, '#7dffb0']);
    }
    if (lightNow) notes.push(['🔦 ¡Linterna desbloqueada en el taller!', '#ffe066']);
    for (const id of r.relics) {
      const info = relicInfo(id);
      const kept = r.endless || r.reachedGoal;
      notes.push([`${info.col.icon} ${info.name}${!newItems.includes(id) ? ' (repetida)' : kept ? ' · ¡añadida a la colección!' : ' · llega a la meta para guardarla'}`, kept ? '#fff3b0' : '#ffb0b0']);
    }
    if (r.newSeen > 0) notes.push([`📖 ${r.newSeen} criatura${r.newSeen > 1 ? 's' : ''} nueva${r.newSeen > 1 ? 's' : ''} en el bestiario`, '#bfe9ff']);
    if (!notes.length && r.reason === 'oxygen') notes.push(['Mejora tu equipo en el taller y vuelve a intentarlo', '#bfe9ff']);
    notes.slice(0, 3).forEach(([t, c], i) => text(this, GAME_W / 2, 678 + i * 30, t, 17, c, false));
    // Logros nuevos: cartel que baja desde arriba
    freshAch.forEach((a, i) => {
      const y = 46;
      const c = this.add.container(GAME_W / 2, -60).setDepth(50);
      const g = this.add.graphics();
      g.fillStyle(0x1a1030, 0.95);
      g.fillRoundedRect(-230, -32, 460, 64, 18);
      g.lineStyle(3, 0xffd23f, 1);
      g.strokeRoundedRect(-230, -32, 460, 64, 18);
      c.add([g, text(this, -196, 0, a.icon, 30, '#ffffff', false), text(this, 20, -11, `🏆 Logro: ${a.name}`, 19, '#ffd23f').setOrigin(0.5), text(this, 20, 13, 'Recoge la recompensa en Logros', 14, '#cfefff', false).setOrigin(0.5)]);
      this.tweens.add({ targets: c, y, delay: 800 + i * 2600, duration: 450, ease: 'Back.Out', hold: 1800, yoyo: true, onStart: () => audio.gold() });
    });

    button(this, GAME_W / 2 - 128, 790, 220, 72, '🔧 Taller', 0x2ecc71, () => this.scene.start('Upgrades'), 24);
    button(this, GAME_W / 2 + 118, 790, 240, 72, unlockedNew ? 'Siguiente ▶' : 'Reintentar', 0xff7a2f, () =>
      this.scene.start('Dive', { level: save.level }), 24);
    button(this, GAME_W / 2, 885, 220, 60, '🏠 Menú', 0x3a6a9a, () => this.scene.start('Shop'), 22);
    void LEVELS_PER_OCEAN;
  }
}

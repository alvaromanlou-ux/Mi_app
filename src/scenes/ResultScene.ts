import Phaser from 'phaser';
import { audio } from '../audio';
import { ENDLESS_DARK_M, ENDLESS_LEVEL, GAME_H, GAME_W, LEVELS, LEVELS_PER_OCEAN, LIGHT_UNLOCK_LEVEL, OCEANS } from '../config';
import { getSave, persist } from '../save';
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
    persist();
    audio.setMusic('menu');

    const bg = this.add.graphics();
    bg.fillGradientStyle(0x0b4f8a, 0x0b4f8a, 0x04122b, 0x04122b, 1);
    bg.fillRect(0, 0, GAME_W, GAME_H);

    text(this, GAME_W / 2, 110, r.reachedGoal ? '¡LO LOGRASTE!' : r.endless ? '♾️ FIN DE LA INMERSIÓN' : 'FIN DE LA INMERSIÓN', 38, '#ffe066');
    text(this, GAME_W / 2, 160, level.name, 22, '#bfe9ff', false);

    const big = text(this, GAME_W / 2, 270, `${r.depth} m`, 90);
    big.setScale(0.4);
    this.tweens.add({ targets: big, scale: 1, duration: 500, ease: 'Back.Out' });
    if (newRecord) {
      const nr = text(this, GAME_W / 2, 350, '¡NUEVO RÉCORD!', 28, '#7dffb0');
      this.tweens.add({ targets: nr, scale: 1.12, yoyo: true, repeat: -1, duration: 500 });
    } else {
      text(this, GAME_W / 2, 350, `Récord: ${prevBest} m`, 22, '#bfe9ff', false);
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

    const lightNow = r.endless ? prevBest < ENDLESS_DARK_M && r.depth >= ENDLESS_DARK_M : unlockedNew && save.unlocked === LIGHT_UNLOCK_LEVEL;
    if (lightNow) text(this, GAME_W / 2, 732, '🔦 ¡Linterna desbloqueada en el taller!', 19, '#ffe066');
    if (unlockedNew) {
      const nl = LEVELS[save.unlocked];
      const newOcean = nl.local === 0;
      text(this, GAME_W / 2, 696, newOcean ? `🌊 ¡Nuevo océano: ${OCEANS[nl.ocean].icon} ${OCEANS[nl.ocean].name}!` : `🔓 Nuevo nivel: ${nl.name}`, newOcean ? 24 : 21, '#7dffb0');
    } else if (r.reason === 'oxygen') {
      text(this, GAME_W / 2, 696, 'Mejora tu equipo en el taller y vuelve a intentarlo', 18, '#bfe9ff', false);
    }

    button(this, GAME_W / 2 - 128, 790, 220, 72, '🔧 Taller', 0x2ecc71, () => this.scene.start('Upgrades'), 24);
    button(this, GAME_W / 2 + 118, 790, 240, 72, unlockedNew ? 'Siguiente ▶' : 'Reintentar', 0xff7a2f, () =>
      this.scene.start('Dive', { level: save.level }), 24);
    button(this, GAME_W / 2, 885, 220, 60, '🏠 Menú', 0x3a6a9a, () => this.scene.start('Shop'), 22);
    void LEVELS_PER_OCEAN;
  }
}

import Phaser from 'phaser';
import { audio } from '../audio';
import { ENDLESS_DARK_M, ENDLESS_LEVEL, GAME_H, GAME_W, LEVELS, LEVELS_PER_OCEAN, LIGHT_UNLOCK_LEVEL, OCEANS } from '../config';
import { achCtx, getMeta, getSave, persist } from '../save';
import { checkAchievements, fishGoal, relicInfo, starCount } from '../meta';
import { setupCamera } from '../ui';
import { C, GRAD, label, panel, pill } from '../kit';
import { menuOcean } from '../menuBg';
import type { DiveResult } from './DiveScene';

export class ResultScene extends Phaser.Scene {
  private animFish: (dt: number) => void = () => undefined;

  update(_t: number, dms: number): void {
    this.animFish(dms / 1000);
  }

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
    const total = r.fishCoins + r.enemyCoins + r.chestCoins + r.depthCoins + goalCoins + (r.bossInfo?.coins ?? 0);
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

    this.animFish = menuOcean(this, r.endless ? 0 : level.ocean);
    const win = r.reachedGoal;
    const grad = r.endless ? GRAD.purple : win ? [0x10b981, 0x065f46] : GRAD.red;
    const glow = r.endless ? 0xc084fc : win ? 0x6ee7b7 : 0xf87171;
    const top = 26;
    const H = 810;
    panel(this, 22, top, GAME_W - 44, H, grad, { radius: 32, glow, circles: true });
    label(this, GAME_W / 2, top + 36, r.endless ? '♾️ Modo infinito' : `${OCEANS[level.ocean].icon} ${level.name}`, 15, 'rgba(255,255,255,0.8)', 800);
    const emoji = label(this, GAME_W / 2, top + 98, r.endless ? '🌊' : win ? '🏆' : '🫧', 62, '#ffffff', 800);
    emoji.setScale(0.3);
    this.tweens.add({ targets: emoji, scale: 1, duration: 450, ease: 'Back.Out' });
    label(this, GAME_W / 2, top + 168, win ? '¡LO LOGRASTE!' : r.endless ? '¡GRAN INMERSIÓN!' : '¡SIN OXÍGENO!', 36, '#ffffff', 900).setLetterSpacing(1);

    let y = top + 214;
    if (!r.endless) {
      // Tres estrellas: meta, peces, pieza escondida
      for (let i = 0; i < 3; i++) {
        const on = (stars >> i) & 1 || ((meta.stars[r.level] ?? 0) >> i) & 1;
        const st = label(this, GAME_W / 2 + (i - 1) * 70, y, on ? '★' : '☆', 46, on ? '#fde047' : 'rgba(255,255,255,0.35)', 900);
        if ((stars >> i) & 1 && !((prevStars >> i) & 1)) {
          st.setScale(0);
          this.tweens.add({ targets: st, scale: 1, delay: 300 + i * 250, duration: 400, ease: 'Back.Out', onStart: () => audio.perfect() });
        }
      }
      ['Meta', `${fishGoal(level)} peces`, 'Pieza oculta'].forEach((t, i) => label(this, GAME_W / 2 + (i - 1) * 70 * 1.6, y + 34, t, 12, 'rgba(255,255,255,0.75)', 800));
      void starCount;
      y += 74;
    }
    const big = label(this, GAME_W / 2, y + 20, `${r.depth} m`, 58, '#ffffff', 900);
    big.setScale(0.4);
    this.tweens.add({ targets: big, scale: 1, duration: 500, ease: 'Back.Out' });
    if (newRecord) {
      const nr = label(this, GAME_W / 2, y + 64, '¡NUEVO RÉCORD!', 18, '#fde047', 900).setLetterSpacing(2);
      this.tweens.add({ targets: nr, scale: 1.1, yoyo: true, repeat: -1, duration: 500 });
    } else label(this, GAME_W / 2, y + 64, `Récord: ${prevBest} m`, 15, 'rgba(255,255,255,0.8)', 800);
    y += 92;

    // Tarjeta blanca con el desglose
    const rows: [string, string][] = [[`🐟 Peces (${r.fish})`, `+${r.fishCoins}`]];
    if (r.enemies > 0) rows.push([`⚔️ Enemigos (${r.enemies})`, `+${r.enemyCoins}`]);
    if (r.chestCoins > 0) rows.push(['💰 Tesoros', `+${r.chestCoins}`]);
    rows.push(['📏 Profundidad', `+${r.depthCoins}`]);
    if (goalCoins > 0) rows.push(['🏁 Meta', `+${goalCoins}`]);
    if (r.bossInfo && r.bossInfo.coins > 0) rows.push([`👑 Daño a ${r.bossInfo.name}`, `+${r.bossInfo.coins}`]);
    const ch = 54 + rows.length * 28 + 10;
    panel(this, 48, y, GAME_W - 96, ch, [0xffffff, 0xffffff], { radius: 24, flat: 0xffffff });
    rows.forEach(([a, b], i) => {
      label(this, 72, y + 26 + i * 28, a, 16, C.ink, 800).setOrigin(0, 0.5);
      label(this, GAME_W - 72, y + 26 + i * 28, b, 16, '#b45309', 900).setOrigin(1, 0.5);
    });
    const ty = y + ch - 30;
    label(this, 72, ty, 'TOTAL', 19, C.ink, 900).setOrigin(0, 0.5);
    const totalText = label(this, GAME_W - 72, ty, '🪙 0', 21, C.indigo, 900).setOrigin(1, 0.5);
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
    y += ch + 18;

    const notes: string[] = [];
    const lightNow = r.endless ? prevBest < ENDLESS_DARK_M && r.depth >= ENDLESS_DARK_M : unlockedNew && save.unlocked === LIGHT_UNLOCK_LEVEL;
    if (unlockedNew) {
      const nl = LEVELS[save.unlocked];
      notes.push(nl.local === 0 ? `🌊 ¡Nuevo océano: ${OCEANS[nl.ocean].name}!` : `🔓 Nuevo nivel: ${nl.name}`);
    }
    if (lightNow) notes.push('🔦 ¡Linterna desbloqueada en el taller!');
    for (const id of r.relics) {
      const info = relicInfo(id);
      const kept = r.endless || r.reachedGoal;
      notes.push(`${info.col.icon} ${info.name}${!newItems.includes(id) ? ' (repetida)' : kept ? ' · ¡a la colección!' : ' · llega a la meta para guardarla'}`);
    }
    if (r.newSeen > 0) notes.push(`📖 ${r.newSeen} criatura${r.newSeen > 1 ? 's' : ''} nueva${r.newSeen > 1 ? 's' : ''} en el bestiario`);
    if (r.bossInfo) notes.unshift(`👑 ${r.bossInfo.name}: le queda un ${Math.max(1, Math.round(r.bossInfo.frac * 100))} % de vida. ¡Casi!`);
    if (!notes.length && r.reason === 'oxygen') notes.push('Mejora tu equipo en el taller y vuelve a intentarlo');
    notes.slice(0, 3).forEach((t, i) => label(this, GAME_W / 2, y + i * 22, t, 13, '#ffffff', 800));

    // Botones dentro de la tarjeta
    const next = unlockedNew ? 'Siguiente nivel  →' : r.endless ? 'Bucear otra vez  →' : 'Reintentar  ↻';
    pill(this, GAME_W / 2, top + H - 128, GAME_W - 100, 52, '🔧 Ir al taller', () => this.scene.start('Upgrades'), { outline: 0xffffff, color: '#ffffff', size: 18 });
    pill(this, GAME_W / 2, top + H - 62, GAME_W - 100, 60, next, () => this.scene.start('Dive', { level: r.endless ? 0 : save.level }), { color: win ? '#065f46' : r.endless ? '#6d28d9' : '#991b1b', size: 19 });
    pill(this, GAME_W / 2, top + H + 50, 220, 50, '🏠 Menú', () => this.scene.start('Shop'), { outline: 0xffffff, color: '#ffffff', size: 17 });

    // Logros nuevos: cartel oscuro que baja desde arriba
    freshAch.forEach((a, i) => {
      const c = this.add.container(GAME_W / 2, -60).setDepth(50);
      const t1 = label(this, 22, -10, `🏆 Logro: ${a.name}`, 17, '#fde047', 900);
      const t2 = label(this, 22, 13, 'Recoge la recompensa en el Álbum', 13, '#e5e7eb', 700);
      const w = Math.max(320, t1.width + 110);
      const g = this.add.graphics();
      g.fillStyle(0x111827, 0.96);
      g.fillRoundedRect(-w / 2, -32, w, 64, 32);
      c.add([g, label(this, -w / 2 + 36, 0, a.icon, 26, '#ffffff', 800), t1, t2]);
      this.tweens.add({ targets: c, y: 50, delay: 800 + i * 2600, duration: 450, ease: 'Back.Out', hold: 1800, yoyo: true, onStart: () => audio.gold() });
    });
    void GAME_H;
    void LEVELS_PER_OCEAN;
  }
}

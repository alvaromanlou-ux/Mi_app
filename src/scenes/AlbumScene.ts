import Phaser from 'phaser';
import { audio } from '../audio';
import { ENEMIES, EnemyKind, FISH_POOLS, GAME_H, GAME_W, GOLD_FISH, OCEANS } from '../config';
import { drawEnemy, drawFish } from '../draw';
import {
  ACHIEVEMENTS, BESTIARY, COLLECTIONS, COSMETICS, CosmeticSlot, checkAchievements, collectionCount, cosmeticColor,
} from '../meta';
import { achCtx, getMeta, getSave, persist } from '../save';
import { button, setupCamera, text } from '../ui';

type Tab = 'ach' | 'beasts' | 'items' | 'looks';

const VIEW_TOP = 170;
const VIEW_BOT = 850;

/** Álbum: logros, bestiario, colecciones y aspectos del buceador. */
export class AlbumScene extends Phaser.Scene {
  private tab: Tab = 'ach';
  private content!: Phaser.GameObjects.Container;
  private scrollY = 0;
  private maxScroll = 0;
  private taps: { x0: number; y0: number; x1: number; y1: number; fn: () => void }[] = [];
  private popup: Phaser.GameObjects.Container | null = null;

  constructor() {
    super('Album');
  }

  create(data: { tab?: Tab; scroll?: number }): void {
    setupCamera(this);
    audio.setMusic('menu');
    this.tab = data?.tab ?? 'ach';
    this.taps = [];
    this.popup = null;
    const meta = getMeta();
    if (checkAchievements(meta, achCtx()).length) persist();

    const bg = this.add.graphics();
    bg.fillGradientStyle(0x123a6a, 0x123a6a, 0x030a1a, 0x030a1a, 1);
    bg.fillRect(0, 0, GAME_W, GAME_H);
    this.add.tileSprite(0, 0, GAME_W, GAME_H, 'caustics').setOrigin(0).setBlendMode(Phaser.BlendModes.ADD).setAlpha(0.06).setTileScale(1.8);

    text(this, GAME_W / 2, 44, '📒 ÁLBUM', 34, '#ffe066');
    const tabs: [Tab, string][] = [['ach', '🏆 Logros'], ['beasts', '📖 Bestiario'], ['items', '🦪 Colección'], ['looks', '🎨 Aspecto']];
    tabs.forEach(([id, label], i) => {
      const x = 70 + i * 133;
      const on = id === this.tab;
      const g = this.add.graphics();
      g.fillStyle(on ? 0xff7a2f : 0x000000, on ? 1 : 0.4);
      g.fillRoundedRect(x - 62, 90, 124, 46, 20);
      text(this, x, 113, label, 16, on ? '#ffffff' : '#cfefff');
      const z = this.add.zone(x, 113, 124, 46).setInteractive({ useHandCursor: true });
      z.on('pointerdown', () => {
        if (on) return;
        audio.unlock();
        audio.click();
        this.scene.restart({ tab: id });
      });
    });

    // Zona desplazable
    this.content = this.add.container(0, VIEW_TOP);
    const maskG = this.make.graphics({}, false);
    maskG.fillStyle(0xffffff);
    maskG.fillRect(0, VIEW_TOP, GAME_W, VIEW_BOT - VIEW_TOP);
    this.content.setMask(maskG.createGeometryMask());
    let h = 0;
    if (this.tab === 'ach') h = this.buildAchievements();
    else if (this.tab === 'beasts') h = this.buildBestiary();
    else if (this.tab === 'items') h = this.buildCollections();
    else h = this.buildLooks();
    this.maxScroll = Math.max(0, h - (VIEW_BOT - VIEW_TOP) + 20);
    this.scrollY = Math.min(this.maxScroll, data?.scroll ?? 0);
    this.content.y = VIEW_TOP - this.scrollY;

    // Arrastre y toques
    let downY = 0;
    let downScroll = 0;
    let moved = 0;
    this.input.on('pointerdown', (p: Phaser.Input.Pointer) => {
      downY = p.y;
      downScroll = this.scrollY;
      moved = 0;
    });
    this.input.on('pointermove', (p: Phaser.Input.Pointer) => {
      if (!p.isDown || this.popup) return;
      const dy = (p.y - downY) / this.cameras.main.zoom;
      moved = Math.max(moved, Math.abs(dy));
      this.scrollY = Phaser.Math.Clamp(downScroll - dy, 0, this.maxScroll);
      this.content.y = VIEW_TOP - this.scrollY;
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      if (moved > 10) return;
      const x = p.x / this.cameras.main.zoom;
      const y = p.y / this.cameras.main.zoom;
      if (this.popup) {
        this.popup.destroy();
        this.popup = null;
        return;
      }
      if (y < VIEW_TOP || y > VIEW_BOT) return;
      const cy = y - VIEW_TOP + this.scrollY;
      const hit = this.taps.find((t) => x >= t.x0 && x <= t.x1 && cy >= t.y0 && cy <= t.y1);
      if (hit) {
        audio.unlock();
        hit.fn();
      }
    });
    this.input.on('wheel', (_p: unknown, _o: unknown, _dx: number, dy: number) => {
      this.scrollY = Phaser.Math.Clamp(this.scrollY + dy * 0.5, 0, this.maxScroll);
      this.content.y = VIEW_TOP - this.scrollY;
    });

    button(this, GAME_W / 2, 905, 240, 66, '◀ Menú', 0x3a6a9a, () => this.scene.start('Shop'), 24);
    void getSave;
  }

  private add2(o: Phaser.GameObjects.GameObject): void {
    this.content.add(o);
  }

  private t(x: number, y: number, s: string, size = 18, color = '#ffffff', bold = true): Phaser.GameObjects.Text {
    const o = text(this, x, y, s, size, color, bold);
    this.add2(o);
    return o;
  }

  private restartKeep(): void {
    this.scene.restart({ tab: this.tab, scroll: this.scrollY });
  }

  // ------------------------------------------------------------------ logros

  private buildAchievements(): number {
    const meta = getMeta();
    const ctx = achCtx();
    const g = this.add.graphics();
    this.add2(g);
    const done = meta.achDone.length;
    this.t(GAME_W / 2, 16, `${done} / ${ACHIEVEMENTS.length} conseguidos`, 17, '#ffe066');
    ACHIEVEMENTS.forEach((a, i) => {
      const y = 50 + i * 92;
      const isDone = meta.achDone.includes(a.id);
      const claimed = meta.achClaimed.includes(a.id);
      const [v, max] = a.progress(meta, ctx);
      g.fillStyle(isDone ? 0x2a4a2a : 0x0c2c52, 0.92);
      g.fillRoundedRect(20, y, GAME_W - 40, 82, 16);
      if (isDone && !claimed) {
        g.lineStyle(3, 0xffd23f, 1);
        g.strokeRoundedRect(20, y, GAME_W - 40, 82, 16);
      }
      this.t(54, y + 41, a.icon, 30, '#ffffff', false).setAlpha(isDone ? 1 : 0.5);
      this.t(88, y + 20, a.name, 18).setOrigin(0, 0.5);
      this.t(88, y + 42, a.desc, 13, '#cfefff', false).setOrigin(0, 0.5);
      const reward = `🪙 ${a.coins}${a.reward ? ` + ${COSMETICS.find((c) => c.id === a.reward)?.name}` : ''}`;
      this.t(88, y + 63, reward, 13, '#ffe066', false).setOrigin(0, 0.5);
      if (!isDone) {
        g.fillStyle(0x000000, 0.4);
        g.fillRoundedRect(GAME_W - 150, y + 36, 110, 10, 5);
        g.fillStyle(0x7dffb0);
        g.fillRoundedRect(GAME_W - 150, y + 36, Math.max(6, (110 * Math.min(v, max)) / max), 10, 5);
        this.t(GAME_W - 95, y + 62, `${Math.min(v, max)}/${max}`, 13, '#cfefff', false);
      } else if (claimed) {
        this.t(GAME_W - 95, y + 41, '✔', 30, '#7dffb0');
      } else {
        g.fillStyle(0xff7a2f);
        g.fillRoundedRect(GAME_W - 152, y + 20, 114, 42, 14);
        this.t(GAME_W - 95, y + 41, 'Recoger', 18);
        this.taps.push({
          x0: GAME_W - 160, x1: GAME_W - 30, y0: y + 10, y1: y + 72, fn: () => {
            meta.achClaimed.push(a.id);
            getSave().coins += a.coins;
            persist();
            audio.buy();
            this.restartKeep();
          },
        });
      }
    });
    return 60 + ACHIEVEMENTS.length * 92;
  }

  // --------------------------------------------------------------- bestiario

  private buildBestiary(): number {
    const meta = getMeta();
    const seen = new Set(meta.seen);
    const g = this.add.graphics();
    this.add2(g);
    this.t(GAME_W / 2, 16, `${BESTIARY.filter((b) => seen.has(b.key)).length} / ${BESTIARY.length} criaturas descubiertas`, 17, '#ffe066');
    const cw = 160;
    const ch = 150;
    BESTIARY.forEach((b, i) => {
      const cx = 30 + (i % 3) * (cw + 10);
      const cy = 44 + Math.floor(i / 3) * (ch + 10);
      const known = seen.has(b.key);
      const oc = OCEANS[b.ocean];
      g.fillStyle(known ? oc.biomes[0].deep : 0x1a2230, 0.95);
      g.fillRoundedRect(cx, cy, cw, ch, 16);
      if (b.boss) {
        g.lineStyle(3, 0xffb03a, known ? 1 : 0.3);
        g.strokeRoundedRect(cx, cy, cw, ch, 16);
      }
      const art = this.add.graphics();
      this.add2(art);
      if (b.kind === 'enemy') {
        const def = ENEMIES[b.key.slice(2) as EnemyKind];
        const sc = Math.min(1, 120 / def.len);
        art.setPosition(cx + cw / 2, cy + 64).setScale(sc);
        drawEnemy(art, def, { x: 0, y: 0, angle: 0, phase: 1, mouth: 0.2, flash: 0 });
      } else {
        const def = [...FISH_POOLS.flat(), GOLD_FISH].find((f) => `f:${f.name}` === b.key)!;
        const sc = Math.min(2.2, 110 / def.len);
        art.setPosition(cx + cw / 2, cy + 64);
        drawFish(art, def, 0, 0, 0, 1, sc);
      }
      if (!known) art.setAlpha(0.06);
      this.t(cx + cw / 2, cy + ch - 26, known ? b.name : '???', 14, known ? '#ffffff' : '#7a8a9a').setWordWrapWidth(cw - 10);
      if (known && b.kind === 'enemy') this.t(cx + cw / 2, cy + ch - 9, `⚔ ${meta.kills[b.key.slice(2)] ?? 0}`, 12, '#ffb0b0', false);
      this.taps.push({ x0: cx, x1: cx + cw, y0: cy, y1: cy + ch, fn: () => known && this.beastPopup(b.key) });
    });
    return 60 + Math.ceil(BESTIARY.length / 3) * (ch + 10);
  }

  private beastPopup(key: string): void {
    const b = BESTIARY.find((x) => x.key === key)!;
    const meta = getMeta();
    const c = this.add.container(GAME_W / 2, GAME_H / 2).setDepth(50);
    const g = this.add.graphics();
    g.fillStyle(0x000000, 0.6);
    g.fillRect(-GAME_W / 2, -GAME_H / 2, GAME_W, GAME_H);
    g.fillStyle(0x0c2c52, 1);
    g.fillRoundedRect(-230, -200, 460, 400, 24);
    g.lineStyle(3, 0x5cc8ff, 0.6);
    g.strokeRoundedRect(-230, -200, 460, 400, 24);
    c.add(g);
    const art = this.add.graphics();
    c.add(art);
    const lines: string[] = [`Océano: ${OCEANS[b.ocean].icon} ${OCEANS[b.ocean].name}`];
    if (b.kind === 'enemy') {
      const def = ENEMIES[key.slice(2) as EnemyKind];
      art.setPosition(0, -90).setScale(Math.min(1.8, 300 / def.len));
      drawEnemy(art, def, { x: 0, y: 0, angle: 0, phase: 1, mouth: 0.5, flash: 0 });
      const atk = { lunge: 'Embestida', charge: 'Carga', zap: 'Descarga eléctrica', spikes: 'Espinas venenosas', grab: 'Agarre con tentáculos', strike: 'Ataque relámpago' }[def.attack];
      lines.push(`Ataque: ${atk}`, `Vida: ${def.hp} · Daño: ${def.damage}`, `Derrotados: ${meta.kills[def.kind] ?? 0}`);
      if (def.ambush) lines.push('Se camufla: usa el sonar para verlo');
      if (def.group) lines.push('Caza en grupo');
      if (def.boss) lines.push('👑 Jefe');
    } else {
      const def = [...FISH_POOLS.flat(), GOLD_FISH].find((f) => `f:${f.name}` === key)!;
      art.setPosition(0, -90);
      drawFish(art, def, 0, 0, 0, 1, Math.min(4, 220 / def.len));
      lines.push(`Valor: 🪙 ${def.value}`, `Desde ${def.minDepth} m`);
    }
    c.add(text(this, 0, 10, b.name, 26, '#ffe066'));
    c.add(text(this, 0, 100, lines.join('\n'), 16, '#dff3ff', false).setLineSpacing(4));
    c.add(text(this, 0, 180, 'Toca para cerrar', 13, '#8aa0b0', false));
    this.popup = c;
  }

  // ------------------------------------------------------------- colecciones

  private buildCollections(): number {
    const meta = getMeta();
    const owned = new Set(meta.items);
    const g = this.add.graphics();
    this.add2(g);
    this.t(GAME_W / 2, 16, 'Una pieza escondida en cada nivel y cada 400 m del modo infinito', 13, '#cfefff', false);
    let y = 44;
    for (const col of COLLECTIONS) {
      const n = collectionCount(meta, col.id);
      g.fillStyle(0x000000, 0.35);
      g.fillRoundedRect(20, y, GAME_W - 40, 330, 18);
      this.t(40, y + 26, `${col.icon} ${col.name}`, 20).setOrigin(0, 0.5);
      this.t(GAME_W - 40, y + 26, `${n}/${col.items.length}`, 18, n === col.items.length ? '#7dffb0' : '#ffe066').setOrigin(1, 0.5);
      const rewards = COSMETICS.filter((c) => c.how.includes(col.name) || c.how.includes(col.name.split(' ')[0].toLowerCase()));
      this.t(GAME_W / 2, y + 52, `Recompensas: ${rewards.map((r) => r.name).join(' · ')}`, 12, '#9fc8e0', false);
      col.items.forEach((name, i) => {
        const cx = 66 + (i % 5) * 102;
        const cy = y + 100 + Math.floor(i / 5) * 60;
        const id = `${col.id}-${i}`;
        const has = owned.has(id);
        g.fillStyle(has ? col.color : 0x1a2a3a, has ? 0.9 : 0.8);
        g.fillCircle(cx, cy, 24);
        g.lineStyle(2, 0xffffff, has ? 0.8 : 0.15);
        g.strokeCircle(cx, cy, 24);
        this.t(cx, cy, has ? col.icon : '?', has ? 22 : 18, has ? '#ffffff' : '#5a6a7a', false);
        this.taps.push({ x0: cx - 28, x1: cx + 28, y0: cy - 28, y1: cy + 28, fn: () => this.toast(has ? name : `${name}?  Aún no la has encontrado`) });
      });
      y += 346;
    }
    return y;
  }

  private toast(msg: string): void {
    audio.click();
    const t = text(this, GAME_W / 2, VIEW_BOT - 30, msg, 18, '#ffe066').setDepth(60);
    this.tweens.add({ targets: t, alpha: 0, y: VIEW_BOT - 70, delay: 900, duration: 500, onComplete: () => t.destroy() });
  }

  // ----------------------------------------------------------------- aspecto

  private buildLooks(): number {
    const meta = getMeta();
    const g = this.add.graphics();
    this.add2(g);
    // Vista previa del buceador
    g.fillStyle(0x000000, 0.35);
    g.fillRoundedRect(20, 0, GAME_W - 40, 170, 20);
    const suit = cosmeticColor(meta, 'suit');
    const suitC = suit >= 0 ? suit : [0xd9573e, 0xd97a2e, 0x2fa866, 0x2f7fbf, 0x8455a8, 0x30353d][Math.min(5, Math.floor(getSave().upgrades.suit / 5))];
    const helm = cosmeticColor(meta, 'helmet');
    const fins = cosmeticColor(meta, 'fins');
    const px = GAME_W / 2;
    const py = 86;
    g.fillStyle(0xc8d2dc);
    g.fillRoundedRect(px - 50, py - 34, 70, 18, 9);
    g.fillStyle(suitC);
    g.fillRoundedRect(px - 70, py - 18, 110, 36, 18);
    g.fillRoundedRect(px - 130, py - 12, 70, 14, 7);
    g.fillRoundedRect(px - 130, py + 2, 70, 14, 7);
    g.fillStyle(fins);
    g.fillTriangle(px - 130, py - 12, px - 180, py - 30, px - 175, py + 2);
    g.fillTriangle(px - 130, py + 8, px - 180, py + 30, px - 175, py + 4);
    g.fillStyle(helm);
    g.fillCircle(px + 60, py - 4, 26);
    g.fillStyle(0x7fe3ff);
    g.fillEllipse(px + 72, py - 6, 18, 28);
    g.fillStyle(0xffffff, 0.6);
    g.fillEllipse(px + 68, py - 14, 5, 9);

    const slots: [CosmeticSlot, string][] = [['suit', '🤿 Trajes'], ['helmet', '⛑️ Cascos'], ['fins', '🦶 Aletas']];
    let y = 196;
    for (const [slot, label] of slots) {
      this.t(30, y, label, 20).setOrigin(0, 0.5);
      y += 26;
      for (const c of COSMETICS.filter((x) => x.slot === slot)) {
        const un = c.unlocked(meta);
        const eq = meta.cosmetics[slot] === c.id;
        g.fillStyle(eq ? 0x2a5a3a : 0x0c2c52, un ? 0.95 : 0.5);
        g.fillRoundedRect(20, y, GAME_W - 40, 58, 14);
        if (eq) {
          g.lineStyle(3, 0x7dffb0, 1);
          g.strokeRoundedRect(20, y, GAME_W - 40, 58, 14);
        }
        g.fillStyle(c.color >= 0 ? c.color : suitC, un ? 1 : 0.3);
        g.fillCircle(54, y + 29, 17);
        g.lineStyle(2, 0xffffff, 0.6);
        g.strokeCircle(54, y + 29, 17);
        this.t(84, y + 19, `${un ? '' : '🔒 '}${c.name}`, 17, un ? '#ffffff' : '#8aa0b0').setOrigin(0, 0.5);
        this.t(84, y + 40, c.how, 12, '#9fc8e0', false).setOrigin(0, 0.5);
        if (eq) this.t(GAME_W - 70, y + 29, '✔ Puesto', 15, '#7dffb0');
        else if (un) this.t(GAME_W - 70, y + 29, 'Ponerse', 15, '#ffe066');
        const yy = y;
        this.taps.push({
          x0: 20, x1: GAME_W - 20, y0: yy, y1: yy + 58, fn: () => {
            if (!un) {
              audio.denied();
              this.toast(c.how);
              return;
            }
            meta.cosmetics[slot] = c.id;
            persist();
            audio.buy();
            this.restartKeep();
          },
        });
        y += 66;
      }
      y += 14;
    }
    return y;
  }
}

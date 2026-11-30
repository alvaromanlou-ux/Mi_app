import Phaser from 'phaser';
import { audio } from '../audio';
import { ENEMIES, EnemyKind, FISH_POOLS, GAME_H, GAME_W, GOLD_FISH, OCEANS } from '../config';
import { drawEnemy, drawFish } from '../draw';
import { C, L, glass, header, label, panel, segmented } from '../kit';
import { menuOcean } from '../menuBg';
import {
  ACHIEVEMENTS, BESTIARY, COLLECTIONS, COSMETICS, CosmeticSlot, checkAchievements, collectionCount, cosmeticColor,
} from '../meta';
import { achCtx, getMeta, getSave, persist } from '../save';
import { setupCamera } from '../ui';
import { OCEAN_GRAD } from './ShopScene';

type Tab = 'ach' | 'beasts' | 'items' | 'looks';

const VIEW_TOP = 134;
const VIEW_BOT = GAME_H;

/** Álbum: logros, bestiario, colecciones y aspectos del buceador. */
export class AlbumScene extends Phaser.Scene {
  private tab: Tab = 'ach';
  private animFish: (dt: number) => void = () => undefined;

  update(_t: number, dms: number): void {
    this.animFish(dms / 1000);
  }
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
    this.animFish = menuOcean(this, Math.floor(getSave().level / 12), false);
    audio.setMusic('menu');
    this.tab = data?.tab ?? 'ach';
    this.taps = [];
    this.popup = null;
    const meta = getMeta();
    if (checkAchievements(meta, achCtx()).length) persist();

    // Zona desplazable (debajo de la cabecera)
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

    // Cabecera y pestañas, por encima del contenido
    const bar = this.add.graphics().setDepth(40);
    bar.fillStyle(0x021a33, 0.7);
    bar.fillRect(0, 0, GAME_W, VIEW_TOP);
    header(this, 'Álbum', { back: () => this.scene.start('Shop'), coins: getSave().coins });
    const tabs: Tab[] = ['ach', 'beasts', 'items', 'looks'];
    const segY = 102;
    const before = this.children.list.length;
    segmented(this, GAME_W / 2, segY, GAME_W - 30, ['Logros', 'Bestiario', 'Colección', 'Aspecto'], tabs.indexOf(this.tab), (i) => this.scene.restart({ tab: tabs[i] }), 40);
    for (const o of this.children.list.slice(before)) (o as unknown as { setDepth: (d: number) => void }).setDepth(41);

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
  }

  private add2(...o: Phaser.GameObjects.GameObject[]): void {
    this.content.add(o);
  }

  private t(x: number, y: number, s: string, size = 17, color: string = '#ffffff', weight: 600 | 700 | 800 | 900 = 900): Phaser.GameObjects.Text {
    const o = label(this, x, y, s, size, color, weight);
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
    this.t(24, 22, `${meta.achDone.length} de ${ACHIEVEMENTS.length} conseguidos`, 16, L.soft, 800).setOrigin(0, 0.5);
    ACHIEVEMENTS.forEach((a, i) => {
      const y = 44 + i * 100;
      const isDone = meta.achDone.includes(a.id);
      const claimed = meta.achClaimed.includes(a.id);
      const [v, max] = a.progress(meta, ctx);
      this.add2(glass(this, 18, y, GAME_W - 36, 88, 22, isDone ? 0.55 : 0.45));
      if (isDone && !claimed) {
        const ring = this.add.graphics();
        ring.lineStyle(3, 0xfbbf24);
        ring.strokeRoundedRect(18, y, GAME_W - 36, 88, 22);
        this.add2(ring);
      }
      const g = this.add.graphics();
      this.add2(g);
      g.fillStyle(isDone ? 0x22c55e : 0x9ca3af, 0.15);
      g.fillCircle(56, y + 44, 25);
      this.t(56, y + 45, a.icon, 24, '#ffffff', 800).setAlpha(isDone ? 1 : 0.55);
      this.t(92, y + 22, a.name, 17).setOrigin(0, 0.5);
      this.t(92, y + 44, a.desc, 12, L.soft, 700).setOrigin(0, 0.5);
      const reward = `🪙 ${a.coins}${a.reward ? `  +  ${COSMETICS.find((c) => c.id === a.reward)?.name}` : ''}`;
      this.t(92, y + 66, reward, 12, L.gold, 900).setOrigin(0, 0.5);
      if (!isDone) {
        g.fillStyle(0xffffff, 0.18);
        g.fillRoundedRect(GAME_W - 148, y + 38, 110, 10, 5);
        g.fillStyle(0x4f46e5);
        g.fillRoundedRect(GAME_W - 148, y + 38, Math.max(8, (110 * Math.min(v, max)) / max), 10, 5);
        this.t(GAME_W - 93, y + 62, `${Math.min(v, max)}/${max}`, 12, L.soft, 800);
      } else if (claimed) {
        this.t(GAME_W - 93, y + 44, '✔', 28, L.green);
      } else {
        g.fillStyle(0x000000, 0.1);
        g.fillRoundedRect(GAME_W - 150, y + 26, 114, 42, 21);
        g.fillStyle(0xf97316);
        g.fillRoundedRect(GAME_W - 150, y + 22, 114, 42, 21);
        this.t(GAME_W - 93, y + 43, 'Recoger', 16, '#ffffff');
        this.taps.push({
          x0: GAME_W - 160, x1: GAME_W - 26, y0: y + 10, y1: y + 78, fn: () => {
            meta.achClaimed.push(a.id);
            getSave().coins += a.coins;
            persist();
            audio.buy();
            this.restartKeep();
          },
        });
      }
    });
    return 60 + ACHIEVEMENTS.length * 100;
  }

  // --------------------------------------------------------------- bestiario

  private buildBestiary(): number {
    const meta = getMeta();
    const seen = new Set(meta.seen);
    this.t(24, 22, `${BESTIARY.filter((b) => seen.has(b.key)).length} de ${BESTIARY.length} criaturas descubiertas`, 16, L.soft, 800).setOrigin(0, 0.5);
    const cw = 158;
    const ch = 158;
    const gap = (GAME_W - 36 - cw * 3) / 2;
    BESTIARY.forEach((b, i) => {
      const cx = 18 + (i % 3) * (cw + gap);
      const cy = 44 + Math.floor(i / 3) * (ch + 12);
      const known = seen.has(b.key);
      this.add2(known
        ? panel(this, cx, cy, cw, ch, OCEAN_GRAD[b.ocean], { radius: 24, circles: true, shadow: true })
        : glass(this, cx, cy, cw, ch, 24, 0.5));
      if (b.boss && known) this.t(cx + cw - 22, cy + 22, '👑', 18, '#ffffff', 800);
      const art = this.add.graphics();
      this.add2(art);
      if (b.kind === 'enemy') {
        const def = ENEMIES[b.key.slice(2) as EnemyKind];
        art.setPosition(cx + cw / 2, cy + 66).setScale(Math.min(1, 120 / def.len));
        drawEnemy(art, def, { x: 0, y: 0, angle: 0, phase: 1, mouth: 0.2, flash: 0 });
      } else {
        const def = [...FISH_POOLS.flat(), GOLD_FISH].find((f) => `f:${f.name}` === b.key)!;
        art.setPosition(cx + cw / 2, cy + 66);
        drawFish(art, def, 0, 0, 0, 1, Math.min(2.2, 110 / def.len));
      }
      if (!known) art.setAlpha(0.08);
      this.t(cx + cw / 2, cy + ch - 30, known ? b.name : '???', 14, known ? '#ffffff' : L.soft).setWordWrapWidth(cw - 14);
      if (known && b.kind === 'enemy') this.t(cx + cw / 2, cy + ch - 12, `⚔ ${meta.kills[b.key.slice(2)] ?? 0}`, 12, 'rgba(255,255,255,0.85)', 800);
      this.taps.push({ x0: cx, x1: cx + cw, y0: cy, y1: cy + ch, fn: () => known && this.beastPopup(b.key) });
    });
    return 60 + Math.ceil(BESTIARY.length / 3) * (ch + 12);
  }

  private beastPopup(key: string): void {
    const b = BESTIARY.find((x) => x.key === key)!;
    const meta = getMeta();
    const c = this.add.container(0, 0).setDepth(60);
    c.add(this.add.rectangle(0, 0, GAME_W, GAME_H, 0x111827, 0.6).setOrigin(0));
    c.add(panel(this, 30, GAME_H / 2 - 240, GAME_W - 60, 480, [0xffffff, 0xffffff], { radius: 30, shadow: true, flat: 0xffffff }));
    c.add(panel(this, 30, GAME_H / 2 - 240, GAME_W - 60, 210, OCEAN_GRAD[b.ocean], { radius: 30, circles: true }));
    const art = this.add.graphics();
    c.add(art);
    const lines: string[] = [`Océano: ${OCEANS[b.ocean].icon} ${OCEANS[b.ocean].name}`];
    if (b.kind === 'enemy') {
      const def = ENEMIES[key.slice(2) as EnemyKind];
      art.setPosition(GAME_W / 2, GAME_H / 2 - 135).setScale(Math.min(1.8, 300 / def.len));
      drawEnemy(art, def, { x: 0, y: 0, angle: 0, phase: 1, mouth: 0.5, flash: 0 });
      const atk = { lunge: 'Embestida', charge: 'Carga', zap: 'Descarga eléctrica', spikes: 'Espinas venenosas', grab: 'Agarre con tentáculos', strike: 'Ataque relámpago' }[def.attack];
      lines.push(`Ataque: ${atk}`, `Vida ${def.hp} · Daño ${def.damage}`, `Derrotados: ${meta.kills[def.kind] ?? 0}`);
      if (def.ambush) lines.push('Se camufla: usa el sonar para verlo');
      if (def.group) lines.push('Caza en grupo');
      if (def.boss) lines.push('👑 Jefe');
    } else {
      const def = [...FISH_POOLS.flat(), GOLD_FISH].find((f) => `f:${f.name}` === key)!;
      art.setPosition(GAME_W / 2, GAME_H / 2 - 135);
      drawFish(art, def, 0, 0, 0, 1, Math.min(4, 220 / def.len));
      lines.push(`Valor: 🪙 ${def.value}`, `Aparece desde ${def.minDepth} m`);
    }
    c.add(label(this, GAME_W / 2, GAME_H / 2 + 2, b.name, 26, C.ink, 900));
    c.add(label(this, GAME_W / 2, GAME_H / 2 + 110, lines.join('\n'), 16, C.grey, 800).setLineSpacing(6));
    c.add(label(this, GAME_W / 2, GAME_H / 2 + 216, 'Toca para cerrar', 13, '#9ca3af', 700));
    this.popup = c;
  }

  // ------------------------------------------------------------- colecciones

  private buildCollections(): number {
    const meta = getMeta();
    const owned = new Set(meta.items);
    this.t(24, 22, 'Una pieza escondida en cada nivel y cada 400 m del infinito', 13, L.soft, 800).setOrigin(0, 0.5);
    let y = 44;
    for (const col of COLLECTIONS) {
      const n = collectionCount(meta, col.id);
      this.add2(glass(this, 18, y, GAME_W - 36, 336, 24, 0.5));
      this.t(40, y + 30, `${col.icon} ${col.name}`, 19).setOrigin(0, 0.5);
      this.t(GAME_W - 40, y + 30, `${n}/${col.items.length}`, 17, n === col.items.length ? L.green : L.gold).setOrigin(1, 0.5);
      const rewards = COSMETICS.filter((c) => c.how.includes(col.name) || c.how.includes(col.name.split(' ')[0].toLowerCase()));
      this.t(40, y + 56, `Recompensas: ${rewards.map((r) => r.name).join(' · ')}`, 12, L.soft, 700).setOrigin(0, 0.5);
      const g = this.add.graphics();
      this.add2(g);
      col.items.forEach((name, i) => {
        const cx = 70 + (i % 5) * 100;
        const cy = y + 104 + Math.floor(i / 5) * 60;
        const has = owned.has(`${col.id}-${i}`);
        g.fillStyle(has ? col.color : 0xffffff, has ? 1 : 0.15);
        g.fillCircle(cx, cy, 25);
        if (has) {
          g.lineStyle(3, 0xffffff, 1);
          g.strokeCircle(cx, cy, 25);
        }
        this.t(cx, cy, has ? col.icon : '?', has ? 22 : 17, has ? C.ink : L.soft, 900);
        this.taps.push({ x0: cx - 28, x1: cx + 28, y0: cy - 28, y1: cy + 28, fn: () => this.toast(has ? name : `${name}: aún no la has encontrado`) });
      });
      y += 352;
    }
    return y;
  }

  private toast(msg: string): void {
    audio.click();
    const t = label(this, GAME_W / 2, GAME_H - 70, msg, 16, '#ffffff', 900).setDepth(70);
    const bg = this.add.graphics().setDepth(69);
    bg.fillStyle(0x111827, 0.92);
    bg.fillRoundedRect(GAME_W / 2 - t.width / 2 - 20, GAME_H - 92, t.width + 40, 44, 22);
    this.tweens.add({ targets: [t, bg], alpha: 0, delay: 1100, duration: 400, onComplete: () => { t.destroy(); bg.destroy(); } });
  }

  // ----------------------------------------------------------------- aspecto

  private buildLooks(): number {
    const meta = getMeta();
    // Vista previa
    this.add2(panel(this, 18, 10, GAME_W - 36, 160, [0x8fd8ff, 0x1fa2d6], { radius: 26, circles: true, shadow: true }));
    const g = this.add.graphics();
    this.add2(g);
    const suit = cosmeticColor(meta, 'suit');
    const suitC = suit >= 0 ? suit : [0xd9573e, 0xd97a2e, 0x2fa866, 0x2f7fbf, 0x8455a8, 0x30353d][Math.min(5, Math.floor(getSave().upgrades.suit / 5))];
    const helm = cosmeticColor(meta, 'helmet');
    const fins = cosmeticColor(meta, 'fins');
    const px = GAME_W / 2 + 20;
    const py = 92;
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
    let y = 204;
    for (const [slot, name] of slots) {
      this.t(24, y, name, 19).setOrigin(0, 0.5);
      y += 24;
      for (const c of COSMETICS.filter((x) => x.slot === slot)) {
        const un = c.unlocked(meta);
        const eq = meta.cosmetics[slot] === c.id;
        this.add2(glass(this, 18, y, GAME_W - 36, 62, 20, un ? 0.5 : 0.3));
        if (eq) {
          const ring = this.add.graphics();
          ring.lineStyle(3, 0x4ade80);
          ring.strokeRoundedRect(18, y, GAME_W - 36, 62, 20);
          this.add2(ring);
        }
        const sg = this.add.graphics();
        this.add2(sg);
        sg.fillStyle(c.color >= 0 ? c.color : suitC, un ? 1 : 0.35);
        sg.fillCircle(52, y + 31, 17);
        sg.lineStyle(2, 0xe5e7eb, 1);
        sg.strokeCircle(52, y + 31, 17);
        this.t(82, y + 21, `${un ? '' : '🔒 '}${c.name}`, 16, un ? '#ffffff' : '#9fb8c8').setOrigin(0, 0.5);
        this.t(82, y + 42, c.how, 12, L.soft, 700).setOrigin(0, 0.5);
        if (eq) this.t(GAME_W - 74, y + 31, '✔ Puesto', 14, L.green);
        else if (un) this.t(GAME_W - 74, y + 31, 'Ponerse', 14, L.gold);
        const yy = y;
        this.taps.push({
          x0: 18, x1: GAME_W - 18, y0: yy, y1: yy + 62, fn: () => {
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
        y += 70;
      }
      y += 16;
    }
    return y;
  }
}

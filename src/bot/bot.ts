// Bot jugador para medir la dificultad y la economía. Juega "como una persona normal":
// reacciona con un poco de retraso, apunta con error, se desvía a por aire y cofres cercanos
// y usa el acelerón cuando se atasca o para esquivar. Solo se activa con ?bot en la URL.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { WEAPONS } from '../config';

export const BOT = {
  on: false,
  /** Tolerancia al lanzar desde el barco (0 = perfecto). */
  launchTol: 0.18,
  /** Error de puntería (radianes, desviación típica). */
  aimErr: 0.12,
  /** Tiempo de reacción (s). */
  react: 0.28,
  /** Telemetría de la última inmersión. */
  last: null as any,
  arenaTries: 0,
  arenaLog: [] as { scene: string; win: boolean; hpFrac: number }[],
};

const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 0.75;

export interface BotOut {
  ix: number;
  iy: number;
  shoot: { x: number; y: number } | null;
  dash: boolean;
}

const CELL = 20;

/** Bot de las inmersiones normales. */
export class DiveBot {
  private cols = 0;
  private rows = 0;
  private dist: Float32Array | null = null;
  private startDist = 1;
  private bestDist = Infinity;
  private noProg = 0;
  private jitter = 0;
  private jx = 0;
  private jy = 0;
  private seen = new Map<any, number>();
  private prevO2 = -1;
  private dodgeT = 0;
  private shootT = 0;
  readonly stats = { t: 0, stuck: 0, wall: 0, upCur: 0, whirl: 0, hitLoss: 0, dashes: 0, bossT: 0, progress: 0, airTaken: 0, maxO2: 0, hurtBy: {} as Record<string, number> };

  private build(s: any): void {
    const cave = s.cave;
    this.cols = Math.ceil(cave.W / CELL);
    this.rows = Math.ceil(cave.H / CELL);
    const n = this.cols * this.rows;
    const open = new Uint8Array(n);
    const cost = new Float32Array(n).fill(1);
    for (let j = 0; j < this.rows; j++) {
      for (let i = 0; i < this.cols; i++) {
        const x = i * CELL + CELL / 2;
        const y = j * CELL + CELL / 2;
        if (y < 0) continue;
        open[j * this.cols + i] = cave.isOpen(x, y, 14) ? 1 : 0;
        // Una persona evita los remolinos y las murallas si puede
        for (const w of s.whirls) if (Math.hypot(w.x - x, w.y - y) < w.r) cost[j * this.cols + i] = 6;
      }
    }
    // Dijkstra desde la meta
    const dist = new Float32Array(n).fill(Infinity);
    const gx = Math.min(this.cols - 1, Math.max(0, Math.floor(cave.goal.x / CELL)));
    let gy = Math.min(this.rows - 1, Math.max(0, Math.floor((cave.floorY - 40) / CELL)));
    for (let k = 0; k < 12 && !open[gy * this.cols + gx]; k++) gy--;
    const heap: number[] = [];
    const push = (i: number) => {
      heap.push(i);
      let c = heap.length - 1;
      while (c > 0) {
        const p = (c - 1) >> 1;
        if (dist[heap[p]] <= dist[heap[c]]) break;
        [heap[p], heap[c]] = [heap[c], heap[p]];
        c = p;
      }
    };
    const pop = () => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length) {
        heap[0] = last;
        let c = 0;
        for (;;) {
          const l = c * 2 + 1;
          const r = l + 1;
          let m = c;
          if (l < heap.length && dist[heap[l]] < dist[heap[m]]) m = l;
          if (r < heap.length && dist[heap[r]] < dist[heap[m]]) m = r;
          if (m === c) break;
          [heap[m], heap[c]] = [heap[c], heap[m]];
          c = m;
        }
      }
      return top;
    };
    const g0 = gy * this.cols + gx;
    dist[g0] = 0;
    open[g0] = 1;
    push(g0);
    const nb = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    while (heap.length) {
      const c = pop();
      const ci = c % this.cols;
      const cj = (c - ci) / this.cols;
      for (const [di, dj, w] of nb) {
        const ni = ci + di;
        const nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= this.cols || nj >= this.rows) continue;
        const k = nj * this.cols + ni;
        if (!open[k]) continue;
        const nd = dist[c] + w * cost[k];
        if (nd < dist[k]) {
          dist[k] = nd;
          push(k);
        }
      }
    }
    this.dist = dist;
  }

  private dAt(x: number, y: number): number {
    const i = Math.floor(x / CELL);
    const j = Math.floor(y / CELL);
    if (i < 0 || j < 0 || i >= this.cols || j >= this.rows) return Infinity;
    let best = this.dist![j * this.cols + i];
    if (!isFinite(best)) {
      // Pegado a la pared: mira las celdas vecinas
      for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= this.cols || jj >= this.rows) continue;
        best = Math.min(best, this.dist![jj * this.cols + ii] + Math.hypot(di, dj));
      }
    }
    return best;
  }

  /** Punto hacia el que nadar: baja por el campo de distancias y se queda con el más lejano que se ve. */
  private waypoint(s: any): { x: number; y: number } {
    let i = Math.floor(s.px / CELL);
    let j = Math.floor(s.py / CELL);
    let tx = s.px;
    let ty = s.py;
    const d = this.dist!;
    for (let step = 0; step < 14; step++) {
      let bi = i;
      let bj = j;
      let bd = this.dAt(i * CELL + 10, j * CELL + 10);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ii = i + di;
        const jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= this.cols || jj >= this.rows) continue;
        const v = d[jj * this.cols + ii];
        if (v < bd) {
          bd = v;
          bi = ii;
          bj = jj;
        }
      }
      if (bi === i && bj === j) break;
      i = bi;
      j = bj;
      const cx = i * CELL + CELL / 2;
      const cy = j * CELL + CELL / 2;
      if (step < 3 || s.cave.lineOfSight(s.px, s.py, cx, cy)) {
        tx = cx;
        ty = cy;
      } else break;
    }
    return { x: tx, y: ty };
  }

  think(s: any, dt: number): BotOut {
    if (!this.dist) {
      this.build(s);
      this.startDist = Math.max(1, this.dAt(s.px, Math.max(10, s.py)));
      this.stats.maxO2 = s.stats.oxygen;
    }
    const st = this.stats;
    st.t += dt;
    // Oxígeno perdido por golpes (más de lo que se gasta respirando)
    if (this.prevO2 >= 0) {
      const lost = this.prevO2 - s.oxygen - dt;
      if (lost > 0.4) st.hitLoss += lost;
    }
    this.prevO2 = s.oxygen;
    if (s.bossFight) st.bossT += dt;

    // Corrientes y remolinos donde está
    let up = 0;
    let wall = false;
    for (const c of s.currents) {
      if (s.px > c.x && s.px < c.x + c.w && s.py > c.y && s.py < c.y + c.h) {
        if (c.wall) wall = true;
        if (c.vy < 0) up += -c.vy;
      }
    }
    if (wall) st.wall += dt;
    else if (up > 0) st.upCur += dt;
    if (s.whirls.some((w: any) => Math.hypot(w.x - s.px, w.y - s.py) < w.r)) st.whirl += dt;

    const dNow = this.dAt(s.px, s.py);
    st.progress = Math.max(st.progress, Math.min(1, 1 - dNow / this.startDist));
    if (dNow < this.bestDist - 1.5) {
      this.bestDist = dNow;
      this.noProg = 0;
    } else this.noProg += dt;

    const out: BotOut = { ix: 0, iy: 0, shoot: null, dash: false };
    // ¿Hacia dónde ir?
    let target = this.waypoint(s);
    const nearGoal = Math.hypot(s.cave.goal.x - s.px, s.cave.floorY - 30 - s.py) < 120;
    if (nearGoal) target = { x: s.cave.goal.x, y: s.cave.floorY - 30 };
    // Desvíos: aire si hace falta, cofres y munición si están a mano
    const o2f = s.oxygen / s.stats.oxygen;
    let best: any = null;
    let bscore = 0;
    for (const p of s.pickups) {
      if (p.taken) continue;
      const d = Math.hypot(p.x - s.px, p.y - s.py);
      let want = 0;
      if (p.kind === 'air' && o2f < 0.75) want = (1 - o2f) * 2.2 * (d < 340 ? 1 : 0);
      else if (p.kind === 'chest' && d < 200) want = 0.6;
      else if (p.kind === 'weapon' && s.weapon !== 'knife' && s.ammo < 4 && d < 220) want = 0.7;
      else if (p.kind === 'relic' && d < 160) want = 0.5;
      if (!want) continue;
      const score = want / (1 + d / 150);
      if (score > bscore && s.cave.lineOfSight(s.px, s.py, p.x, p.y)) {
        bscore = score;
        best = p;
      }
    }
    if (best) target = { x: best.x, y: best.y };

    // Enemigos: dispara al más cercano visible; esquiva embestidas
    let threat: any = null;
    let td = Infinity;
    for (const e of s.enemies) {
      if (e.state === 'dead' || !e.revealed || e.invisT > 0) {
        this.seen.delete(e);
        continue;
      }
      const d = Math.hypot(e.x - s.px, e.y - s.py);
      if (d > 420 || !s.cave.lineOfSight(s.px, s.py, e.x, e.y)) {
        this.seen.delete(e);
        continue;
      }
      this.seen.set(e, (this.seen.get(e) ?? 0) + dt);
      if (d < td) {
        td = d;
        threat = e;
      }
    }
    const boss = s.boss && s.boss.state !== 'dead' && s.boss.state !== 'hide' && s.boss.revealed ? s.boss : null;
    const mini = (s.miniBosses as any[]).find((b) => b.state !== 'dead' && b.state !== 'hide' && b.revealed && Math.hypot(b.x - s.px, b.y - s.py) < 600);
    const foe = mini ?? (boss && Math.hypot(boss.x - s.px, boss.y - s.py) < 600 ? boss : null);
    if (foe) {
      // Pelea contra un jefe: mantener distancia y disparar (con cuchillo, pegarse a él)
      const dx = foe.x - s.px;
      const dy = foe.y - s.py;
      const d = Math.hypot(dx, dy) || 1;
      const ranged = s.weapon !== 'knife' && s.ammo > 0;
      if (!ranged) target = { x: foe.x, y: foe.y };
      else {
        const side = Math.sin(st.t * 0.7) > 0 ? 1 : -1;
        const want = d < 170 ? -1 : d > 300 ? 1 : 0;
        target = { x: s.px + (dx / d) * 120 * want - (dy / d) * 90 * side, y: s.py + (dy / d) * 120 * want + (dx / d) * 90 * side };
      }
      threat = foe;
      td = d;
    }
    if (threat && (this.seen.get(threat) ?? BOT.react + 1) > BOT.react && s.weapon !== 'knife' && s.ammo > 0 && s.weaponCd <= 0 && td < (WEAPONS as any)[s.weapon].range + 40) {
      this.shootT -= dt;
      if (this.shootT <= 0) {
        this.shootT = 0.25 + Math.random() * 0.2;
        const lead = Math.min(0.4, td / 700);
        const ex = threat.x + (threat.vx ?? 0) * lead;
        const ey = threat.y + (threat.vy ?? 0) * lead;
        const a = Math.atan2(ey - s.py, ex - s.px) + gauss() * BOT.aimErr;
        out.shoot = { x: s.px + Math.cos(a) * td, y: s.py + Math.sin(a) * td };
      }
    }
    // Esquivar: si un enemigo carga hacia él, acelerón de lado
    this.dodgeT -= dt;
    if (threat && td < 230 && ['windup', 'lunge', 'charge'].includes(threat.state) && this.dodgeT <= 0 && Math.random() < 0.6) {
      this.dodgeT = 1.2;
      if (s.abilCd?.dash <= 0) {
        const a = Math.atan2(threat.y - s.py, threat.x - s.px) + (Math.random() < 0.5 ? 1.57 : -1.57);
        s.lastIx = Math.cos(a);
        s.lastIy = Math.sin(a);
        out.dash = true;
      }
    }

    // Atasco: acelerón hacia el objetivo y luego un rato a la deriva
    if (this.noProg > 2.5 && !foe && !best) {
      if (s.abilCd?.dash <= 0) out.dash = true;
      if (this.noProg > 5) {
        this.jitter = 0.8;
        const a = Math.random() * Math.PI * 2;
        this.jx = Math.cos(a);
        this.jy = Math.sin(a);
        this.noProg = 2.6;
      }
      st.stuck += dt;
    }
    let vx = target.x - s.px;
    let vy = target.y - s.py;
    const l = Math.hypot(vx, vy) || 1;
    vx /= l;
    vy /= l;
    // Apartarse de los enemigos que se acercan (salvo cuando pelea con un jefe a cuchillo)
    if (!(foe && s.weapon === 'knife')) {
      let rx = 0;
      let ry = 0;
      for (const e of s.enemies) {
        if (e.state === 'dead' || !e.revealed || e.def.move === 'anchored' && e.reach < 40) continue;
        const dx = s.px - e.x;
        const dy = s.py - e.y;
        const d = Math.hypot(dx, dy);
        const R = 110 + e.def.r;
        if (d < R && d > 1) {
          rx += (dx / d) * (1 - d / R) * 1.6;
          ry += (dy / d) * (1 - d / R) * 1.6;
        }
      }
      // Nubes de veneno, tinta y minas: rodearlas
      const avoid = (x: number, y: number, R: number, k: number) => {
        const dx = s.px - x;
        const dy = s.py - y;
        const d = Math.hypot(dx, dy);
        if (d < R && d > 1) {
          rx += (dx / d) * (1 - d / R) * k;
          ry += (dy / d) * (1 - d / R) * k;
        }
      };
      for (const c of s.clouds ?? []) avoid(c.x, c.y, c.r + 50, 2.2);
      for (const c of s.inks ?? []) avoid(c.x, c.y, c.r + 40, 1.8);
      for (const m of s.mines ?? []) if (m.state !== 'gone') avoid(m.x, m.y, 110, 2);
      for (const j of s.jellies ?? []) avoid(j.x, j.y, (j.size ?? 20) + 60, 1.8);
      for (const j of [...(s.jets ?? []), ...(s.stones ?? [])]) {
        // Proyectil que viene hacia él: apartarse de lado
        const dx = s.px - j.x;
        const dy = s.py - j.y;
        const d = Math.hypot(dx, dy);
        const sp = Math.hypot(j.vx, j.vy) || 1;
        if (d < 200 && (j.vx * dx + j.vy * dy) / (sp * d) > 0.8) {
          rx += (-j.vy / sp) * 1.5;
          ry += (j.vx / sp) * 1.5;
        }
      }
      vx += rx;
      vy += ry;
      const m = Math.hypot(vx, vy) || 1;
      vx /= m;
      vy /= m;
    }
    if (this.jitter > 0) {
      this.jitter -= dt;
      vx = this.jx;
      vy = this.jy;
    }
    out.ix = vx;
    out.iy = vy;
    if (out.dash && !this.dodgeT) {
      s.lastIx = vx;
      s.lastIy = vy;
    }
    if (out.dash) st.dashes++;
    return out;
  }
}

// ------------------------------------------------------------------ arenas

export interface ArenaOut {
  ix: number;
  iy: number;
  fire: { x: number; y: number } | null;
}

const steer = (s: any, x: number, y: number): { ix: number; iy: number } => {
  const dx = x - s.px;
  const dy = y - s.py;
  const l = Math.hypot(dx, dy);
  if (l < 12) return { ix: 0, iy: -0.05 };
  return { ix: dx / l, iy: dy / l };
};

/** Colmillo: ponerse detrás de un núcleo de roca para que se estrelle al embestir, y engancharle las agallas. */
export class ColmilloBot {
  private react = 0;
  private dodge = 0;
  private dodgeDir = { x: 0, y: 0 };
  think(s: any, dt: number): ArenaOut {
    const o: ArenaOut = { ix: 0, iy: 0, fire: null };
    if (!s.hasWeapon) {
      const p = s.pedestal();
      Object.assign(o, steer(s, p.x, p.y - 30));
      return o;
    }
    if (!s.fighting || s.camTarget) return o;
    // Agallas al descubierto: acercarse y disparar
    if (s.sState === 'stunned') {
      const g = s.gill();
      const d = Math.hypot(g.x - s.px, g.y - s.py);
      this.react += dt;
      if (d > 260) Object.assign(o, steer(s, g.x, g.y));
      if (d < 330 && this.react > BOT.react && s.harpoonCd <= 0 && !s.chain && !s.yank) o.fire = { x: g.x + gauss() * 20, y: g.y + gauss() * 20 };
      return o;
    }
    this.react = 0;
    // Embestida: apartarse de la línea
    if (s.sState === 'windup' || s.sState === 'charge') {
      this.dodge -= dt;
      if (this.dodge <= -0.6) {
        this.dodge = 0.5;
        const a = s.sAngle + (Math.random() < 0.5 ? 1.57 : -1.57);
        this.dodgeDir = { x: Math.cos(a), y: Math.sin(a) };
      }
    }
    // Núcleo más cercano: colocarse al otro lado, pegado a él
    const cores = s.corals.map((c: any) => c.core).filter((c: any) => c.alive);
    let best: any = null;
    let bd = Infinity;
    for (const c of cores) {
      const d = Math.hypot(c.x - s.px, c.y - s.py);
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    let tx = s.px;
    let ty = s.py;
    if (best) {
      const ax = best.x - s.sx;
      const ay = best.y - s.sy;
      const l = Math.hypot(ax, ay) || 1;
      tx = best.x + (ax / l) * (best.r + 40);
      ty = best.y + (ay / l) * (best.r + 40);
    }
    if (this.dodge > 0 && s.sState === 'charge') {
      this.dodge -= dt;
      // Si el núcleo está entre los dos, quedarse quieto; si no, apartarse
      const blocked = best && distToSeg(best.x, best.y, s.sx, s.sy, s.px, s.py) < best.r + 10;
      if (!blocked) {
        o.ix = this.dodgeDir.x;
        o.iy = this.dodgeDir.y;
        return o;
      }
    }
    Object.assign(o, steer(s, tx, ty));
    // Aire si hace falta
    if (s.oxygen / s.maxO2 < 0.35 && s.air?.length) {
      const a = s.air.reduce((p: any, q: any) => (Math.hypot(q.x - s.px, q.y - s.py) < Math.hypot(p.x - s.px, p.y - s.py) ? q : p));
      if (Math.hypot(a.x - s.px, a.y - s.py) < 400) Object.assign(o, steer(s, a.x, a.y));
    }
    return o;
  }
}

function distToSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(ax + vx * t - px, ay + vy * t - py);
}

/** Fronda: esperar a media distancia de las algas; cuando sale, lanzarle la red; reventar burbujas. */
export class FrondaBot {
  private react = 0;
  think(s: any, dt: number): ArenaOut {
    const o: ArenaOut = { ix: 0, iy: 0, fire: null };
    if (!s.hasWeapon) {
      const p = s.pedestal();
      Object.assign(o, steer(s, p.x, p.y - 30));
      return o;
    }
    if (!s.fighting || s.camTarget) return o;
    const vis = s.visible();
    this.react = vis ? this.react + dt : 0;
    // Posición de espera: ~260 px por encima del campo de algas más cercano
    const pi = s.nearestPatch(s.px, s.py);
    const p = s.patches[pi];
    let tx = p.x + Math.sin(s.t * 0.4) * 120;
    let ty = p.y - 260;
    if (s.dState === 'emerge' || s.dState === 'swipe') {
      // Huir hacia arriba mientras se le lanza la red
      tx = s.px + (s.px - s.dx);
      ty = s.py - 200;
    }
    Object.assign(o, steer(s, tx, ty));
    // Burbujas cerca: reventarlas con la red
    const bub = s.shots.find((b: any) => Math.hypot(b.x - s.px, b.y - s.py) < 220);
    if (s.netCd <= 0) {
      if (vis && this.react > BOT.react) {
        const d = Math.hypot(s.dx - s.px, s.dy - s.py);
        const lead = d / 560;
        const vx = s.dState === 'emerge' ? Math.cos(s.dAngle) * 460 : 0;
        const vy = s.dState === 'emerge' ? Math.sin(s.dAngle) * 460 : 0;
        o.fire = { x: s.dx + vx * lead + gauss() * 25, y: s.dy + vy * lead - 90 * lead * lead * 0.5 + gauss() * 25 };
      } else if (bub) o.fire = { x: bub.x + gauss() * 10, y: bub.y + gauss() * 10 };
    }
    if (s.oxygen / s.maxO2 < 0.35 && s.air?.length && !vis) {
      const a = s.air.reduce((q: any, r: any) => (Math.hypot(r.x - s.px, r.y - s.py) < Math.hypot(q.x - s.px, q.y - s.py) ? r : q));
      if (Math.hypot(a.x - s.px, a.y - s.py) < 500) Object.assign(o, steer(s, a.x, a.y));
    }
    return o;
  }
}

/** Acorazado: esperar fuera del alcance, apartarse del sector rojo y caer sobre la cara cuando queda al descubierto. */
export class BoxCrabBot {
  private react = 0;
  private dodgeReact = 0;
  think(s: any, dt: number): ArenaOut {
    const o: ArenaOut = { ix: 0, iy: 0, fire: null };
    if (!s.hasWeapon) {
      const p = s.pedestal();
      Object.assign(o, steer(s, p.x, p.y - 30));
      return o;
    }
    if (!s.fighting || s.camTarget) return o;
    const f = s.face();
    const exposed = s.exposed();
    this.react = exposed ? this.react + dt : 0;
    const R = 240 + 124 + 40;
    // Espera: a un lado y por encima, fuera del alcance
    const side = s.px >= s.cx ? 1 : -1;
    let tx = s.cx + side * 230;
    let ty = s.cy() - R + 40;
    if (s.cState === 'windup' || s.cState === 'sweep' || s.cState === 'jab') {
      this.dodgeReact += dt;
      if (this.dodgeReact > BOT.react) {
        // Salir del alcance: alejarse de los hombros activos
        let ax = 0;
        let ay = 0;
        for (let i = 0; i < 2; i++) {
          if (!s.arms[i].active) continue;
          const sh = { x: s.cx + (i === 0 ? 1 : -1) * 104, y: s.base() - 64 };
          const dx = s.px - sh.x;
          const dy = s.py - sh.y;
          const l = Math.hypot(dx, dy) || 1;
          ax += dx / l;
          ay += dy / l;
        }
        const l = Math.hypot(ax, ay) || 1;
        tx = s.px + (ax / l) * 200;
        ty = s.py + Math.min(-0.3, ay / l) * 200;
      }
    } else this.dodgeReact = 0;
    if (exposed && this.react > BOT.react) {
      const d = Math.hypot(f.x - s.px, f.y - s.py);
      if (d < 330 && s.diveCd <= 0 && !s.dive && s.dazed <= 0) o.fire = { x: f.x + gauss() * 18, y: f.y + gauss() * 18 };
      else {
        tx = f.x;
        ty = f.y - 220;
      }
    }
    Object.assign(o, steer(s, tx, ty));
    if (s.oxygen / s.maxO2 < 0.35 && s.air?.length && !exposed) {
      const a = s.air.reduce((q: any, r: any) => (Math.hypot(r.x - s.px, r.y - s.py) < Math.hypot(q.x - s.px, q.y - s.py) ? r : q));
      if (Math.hypot(a.x - s.px, a.y - s.py) < 500) Object.assign(o, steer(s, a.x, a.y));
    }
    return o;
  }
}

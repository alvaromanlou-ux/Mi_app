// Decoración fija de las cuevas, pintada con Canvas 2D (degradados y sombras) dentro de las baldosas.
import type { StaticDecor } from './cave';
import type { Biome } from './config';
import { Rng } from './rng';

const hex = (c: number, a = 1) => `rgba(${(c >> 16) & 255},${(c >> 8) & 255},${c & 255},${a})`;
const shade = (c: number, f: number) => {
  const r = Math.min(255, Math.round(((c >> 16) & 255) * f));
  const g = Math.min(255, Math.round(((c >> 8) & 255) * f));
  const b = Math.min(255, Math.round((c & 255) * f));
  return (r << 16) | (g << 8) | b;
};

export function paintDecorItem(ctx: CanvasRenderingContext2D, d: StaticDecor, bm: Biome): void {
  const rng = new Rng(d.seed);
  const ang = Math.atan2(d.ny, d.nx); // hacia el agua
  ctx.save();
  ctx.translate(d.x, d.y);
  switch (d.kind) {
    case 'starfish': {
      const c = rng.pick([0xff7a4a, 0xffb23f, 0xe85a8a, 0xb05aff]);
      const r = rng.range(7, 11);
      ctx.rotate(rng.range(0, 6));
      ctx.scale(1, 0.65);
      ctx.beginPath();
      for (let k = 0; k < 10; k++) {
        const rr = k % 2 ? r * 0.42 : r;
        const a = (k / 10) * Math.PI * 2;
        ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
      }
      ctx.closePath();
      const g = ctx.createRadialGradient(-2, -2, 1, 0, 0, r);
      g.addColorStop(0, hex(shade(c, 1.35)));
      g.addColorStop(1, hex(shade(c, 0.8)));
      ctx.fillStyle = g;
      ctx.fill();
      ctx.fillStyle = hex(0xffffff, 0.5);
      for (let k = 0; k < 5; k++) {
        const a = (k / 5) * Math.PI * 2;
        ctx.beginPath();
        ctx.arc(Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5, 1, 0, 6.3);
        ctx.fill();
      }
      break;
    }
    case 'shell': {
      const r = rng.range(5, 8);
      ctx.translate(0, -2);
      const g = ctx.createLinearGradient(0, -r, 0, 0);
      g.addColorStop(0, '#fff3e0');
      g.addColorStop(1, '#d9a87a');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(150,100,60,0.6)';
      ctx.lineWidth = 1;
      for (let k = 1; k < 5; k++) {
        const a = Math.PI + (k * Math.PI) / 5;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        ctx.stroke();
      }
      break;
    }
    case 'pebbles': {
      for (let k = 0; k < 4; k++) {
        const x = rng.range(-12, 12);
        const r = rng.range(2.5, 5);
        const g = ctx.createRadialGradient(x - 1, -r - 1, 0.5, x, -r * 0.6, r);
        g.addColorStop(0, hex(shade(bm.rockLight, 1.05)));
        g.addColorStop(1, hex(bm.rockDark));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.ellipse(x, -r * 0.6, r, r * 0.7, 0, 0, 6.3);
        ctx.fill();
      }
      break;
    }
    case 'coral': {
      const c = rng.pick([0xff6fa8, 0xffc94d, 0xb57bff, 0xff8a5c, 0x5ce1c4]);
      ctx.lineCap = 'round';
      const branch = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
        const ex = x + Math.cos(a) * len;
        const ey = y + Math.sin(a) * len;
        const g = ctx.createLinearGradient(x, y, ex, ey);
        g.addColorStop(0, hex(shade(c, 0.75)));
        g.addColorStop(1, hex(shade(c, 1.25)));
        ctx.strokeStyle = g;
        ctx.lineWidth = w;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo((x + ex) / 2 + rng.range(-3, 3), (y + ey) / 2, ex, ey);
        ctx.stroke();
        if (depth > 0) {
          branch(ex, ey, a - rng.range(0.3, 0.7), len * 0.72, w * 0.72, depth - 1);
          branch(ex, ey, a + rng.range(0.3, 0.7), len * 0.72, w * 0.72, depth - 1);
        } else {
          ctx.fillStyle = hex(shade(c, 1.45));
          ctx.beginPath();
          ctx.arc(ex, ey, w * 0.6, 0, 6.3);
          ctx.fill();
        }
      };
      branch(0, 2, ang + rng.range(-0.2, 0.2), rng.range(14, 22), 7, 3);
      break;
    }
    case 'brain': {
      const r = rng.range(10, 17);
      const c = rng.pick([0xe0a35c, 0xc77bd6, 0x8fd16a, 0xf08a7a]);
      ctx.rotate(ang + Math.PI / 2);
      const g = ctx.createRadialGradient(-r * 0.3, -r * 0.6, 2, 0, -r * 0.3, r * 1.1);
      g.addColorStop(0, hex(shade(c, 1.35)));
      g.addColorStop(1, hex(shade(c, 0.7)));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 0, r, r * 0.85, 0, Math.PI, 0);
      ctx.fill();
      ctx.strokeStyle = hex(shade(c, 0.6), 0.8);
      ctx.lineWidth = 1.4;
      for (let k = 1; k < 5; k++) {
        ctx.beginPath();
        for (let a = Math.PI; a <= Math.PI * 2; a += 0.15) {
          const rr = (r * k) / 5 + Math.sin(a * 9 + k) * 1.2;
          ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr * 0.85);
        }
        ctx.stroke();
      }
      break;
    }
    case 'fan': {
      const c = rng.pick([0xff5a8a, 0xb57bff, 0xffa53a]);
      const r = rng.range(18, 30);
      ctx.rotate(ang + Math.PI / 2);
      const g = ctx.createRadialGradient(0, 0, 2, 0, 0, r);
      g.addColorStop(0, hex(shade(c, 0.8), 0.95));
      g.addColorStop(1, hex(shade(c, 1.3), 0.75));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, r, Math.PI + 0.35, -0.35);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = hex(shade(c, 0.6), 0.7);
      ctx.lineWidth = 1;
      for (let k = 0; k < 9; k++) {
        const a = Math.PI + 0.35 + (k / 8) * (Math.PI - 0.7);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        ctx.stroke();
      }
      break;
    }
    case 'urchinRock': {
      ctx.translate(d.nx * 8, d.ny * 8);
      ctx.strokeStyle = '#2a1838';
      ctx.lineWidth = 1.5;
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * 15, Math.sin(a) * 15);
        ctx.stroke();
      }
      const g = ctx.createRadialGradient(-3, -3, 1, 0, 0, 9);
      g.addColorStop(0, '#9a6ac0');
      g.addColorStop(1, '#3a1a50');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, 6.3);
      ctx.fill();
      break;
    }
    case 'icicle':
    case 'stalactite': {
      const ice = d.kind === 'icicle';
      const n = rng.int(1, 3);
      for (let k = 0; k < n; k++) {
        const ox = rng.range(-10, 10);
        const len = rng.range(16, ice ? 46 : 34);
        const w = rng.range(4, 9);
        const g = ctx.createLinearGradient(ox - w, 0, ox + w, 0);
        if (ice) {
          g.addColorStop(0, 'rgba(200,240,255,0.95)');
          g.addColorStop(0.5, 'rgba(255,255,255,0.95)');
          g.addColorStop(1, 'rgba(120,190,230,0.9)');
        } else {
          g.addColorStop(0, hex(bm.rockLight));
          g.addColorStop(1, hex(bm.rockDark));
        }
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(ox - w, -2);
        ctx.lineTo(ox + w, -2);
        ctx.lineTo(ox + rng.range(-1.5, 1.5), len);
        ctx.closePath();
        ctx.fill();
      }
      break;
    }
    case 'iceCrystal':
    case 'crystal': {
      const c = d.kind === 'iceCrystal' ? 0xcff4ff : rng.pick([0xb57bff, 0x5ce1ff, 0xff7ad8]);
      for (let k = 0; k < 4; k++) {
        const a = ang + rng.range(-0.7, 0.7);
        const len = rng.range(12, 28);
        const w = rng.range(3.5, 6);
        ctx.save();
        ctx.rotate(a);
        const g = ctx.createLinearGradient(0, -w, 0, w);
        g.addColorStop(0, hex(shade(c, 1.4), 0.95));
        g.addColorStop(0.5, hex(c, 0.85));
        g.addColorStop(1, hex(shade(c, 0.6), 0.9));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(0, -w);
        ctx.lineTo(len * 0.8, -w * 0.8);
        ctx.lineTo(len, 0);
        ctx.lineTo(len * 0.8, w * 0.8);
        ctx.lineTo(0, w);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      if (d.kind === 'crystal') {
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 30);
        g.addColorStop(0, hex(c, 0.35));
        g.addColorStop(1, hex(c, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(0, 0, 30, 0, 6.3);
        ctx.fill();
      }
      break;
    }
    case 'snowMound': {
      const r = rng.range(10, 18);
      const g = ctx.createLinearGradient(0, -r, 0, 2);
      g.addColorStop(0, '#ffffff');
      g.addColorStop(1, '#bfe2f5');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 1, r, r * 0.45, 0, Math.PI, 0);
      ctx.fill();
      break;
    }
    case 'chimney': {
      const h = rng.range(26, 52);
      const w = rng.range(9, 14);
      const g = ctx.createLinearGradient(-w, 0, w, 0);
      g.addColorStop(0, hex(shade(bm.rockLight, 0.9)));
      g.addColorStop(0.6, hex(bm.rock));
      g.addColorStop(1, hex(bm.rockDark));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-w, 2);
      ctx.lineTo(-w * 0.55, -h);
      ctx.lineTo(w * 0.55, -h);
      ctx.lineTo(w, 2);
      ctx.closePath();
      ctx.fill();
      const lava = ctx.createRadialGradient(0, -h, 0, 0, -h, 16);
      lava.addColorStop(0, 'rgba(255,220,120,1)');
      lava.addColorStop(0.4, 'rgba(255,110,30,0.8)');
      lava.addColorStop(1, 'rgba(255,60,0,0)');
      ctx.fillStyle = lava;
      ctx.beginPath();
      ctx.arc(0, -h, 16, 0, 6.3);
      ctx.fill();
      break;
    }
    case 'mushroom': {
      const c = rng.pick([0x5ce1ff, 0x7affd0, 0xd08aff]);
      ctx.rotate(ang + Math.PI / 2);
      for (let k = 0; k < 3; k++) {
        const ox = rng.range(-10, 10);
        const h = rng.range(8, 18);
        const r = rng.range(5, 9);
        ctx.strokeStyle = '#d8e8f0';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.moveTo(ox, 0);
        ctx.lineTo(ox, -h);
        ctx.stroke();
        const g = ctx.createRadialGradient(ox, -h - r * 0.4, 0, ox, -h, r * 2.2);
        g.addColorStop(0, hex(0xffffff, 1));
        g.addColorStop(0.3, hex(c, 0.95));
        g.addColorStop(1, hex(c, 0));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ox, -h, r * 2.2, 0, 6.3);
        ctx.fill();
        ctx.fillStyle = hex(c);
        ctx.beginPath();
        ctx.ellipse(ox, -h, r, r * 0.6, 0, Math.PI, 0);
        ctx.fill();
      }
      break;
    }
    case 'glassSponge': {
      // Esponja de cristal: jarrón translúcido con una trama de celosía, mirando hacia el agua
      ctx.rotate(ang + Math.PI / 2);
      const h = rng.range(34, 70);
      const w = h * rng.range(0.32, 0.45);
      const lean = rng.range(-0.15, 0.15);
      ctx.rotate(lean);
      const body = new Path2D();
      body.moveTo(-w * 0.35, 4);
      body.quadraticCurveTo(-w * 0.8, -h * 0.5, -w * 0.55, -h);
      body.lineTo(w * 0.55, -h);
      body.quadraticCurveTo(w * 0.8, -h * 0.5, w * 0.35, 4);
      body.closePath();
      const g = ctx.createLinearGradient(-w, 0, w, 0);
      g.addColorStop(0, 'rgba(210,235,250,0.55)');
      g.addColorStop(0.5, 'rgba(250,253,255,0.8)');
      g.addColorStop(1, 'rgba(170,205,230,0.5)');
      ctx.fillStyle = g;
      ctx.fill(body);
      ctx.save();
      ctx.clip(body);
      ctx.strokeStyle = 'rgba(120,160,190,0.45)';
      ctx.lineWidth = 1;
      for (let k = -6; k <= 6; k++) {
        ctx.beginPath();
        ctx.moveTo(k * 7, 6);
        ctx.lineTo(k * 7 + h * 0.5, -h);
        ctx.moveTo(k * 7, 6);
        ctx.lineTo(k * 7 - h * 0.5, -h);
        ctx.stroke();
      }
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 2;
      ctx.stroke(body);
      // Boca del jarrón (oscura por dentro)
      ctx.fillStyle = 'rgba(40,70,100,0.55)';
      ctx.beginPath();
      ctx.ellipse(0, -h, w * 0.55, w * 0.16, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.stroke();
      break;
    }
  }
  ctx.restore();
}

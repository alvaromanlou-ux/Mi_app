// Web Worker: pinta las baldosas de roca sin bloquear el juego.
import { RockSource, paintRock } from './rockPaint';

let src: RockSource | null = null;

interface InitMsg { type: 'init'; src: RockSource }
interface TileMsg { type: 'tile'; id: number; x0: number; y0: number; w: number; h: number; scale: number }

const post = (self as unknown as { postMessage: (m: unknown, t: Transferable[]) => void }).postMessage.bind(self);

self.onmessage = (ev: MessageEvent<InitMsg | TileMsg>) => {
  const m = ev.data;
  if (m.type === 'init') {
    src = m.src;
    return;
  }
  if (!src) return;
  const out = new Uint8ClampedArray(m.w * m.h * 4);
  paintRock(src, out, m.w, m.h, m.x0, m.y0, m.scale);
  post({ id: m.id, buf: out }, [out.buffer]);
};

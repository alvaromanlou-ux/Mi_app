import Phaser from 'phaser';
import { FISH_POOLS, OCEANS } from './config';
import { drawFish } from './draw';
import { oceanBg } from './kit';

/** Fondo de los menús: el océano indicado, con sus peces nadando. Devuelve la animación de los peces. */
export function menuOcean(scene: Phaser.Scene, ocean: number, fish = true): (dt: number) => void {
  const oc = OCEANS[Math.max(0, Math.min(OCEANS.length - 1, ocean))];
  const pool = fish ? FISH_POOLS[OCEANS.indexOf(oc)] : [];
  return oceanBg(scene, oc.biomes[0], oc.biomes[1].deep, pool.map((def) => ({ def, draw: (g, x, y, a, ph) => drawFish(g, def, x, y, a, ph, 1.4) })));
}

// Disposición de los controles táctiles: joystick fijo y botones de habilidad, ajustables en Ajustes.
import { GAME_H, GAME_W } from './config';
import { getSettings } from './save';

export interface Controls {
  joyX: number; // centro del joystick (coordenadas de pantalla del juego)
  joyY: number;
  joyR: number; // radio del aro
  abX: number; // botón de habilidad de abajo (los demás se apilan hacia arriba)
  abY: number;
  abS: number; // escala de los botones
}

export const CONTROLS_DEFAULT: Controls = { joyX: 118, joyY: GAME_H - 200, joyR: 64, abX: GAME_W - 66, abY: GAME_H - 100, abS: 1 };
export const JOY_R = { min: 44, max: 100 };
export const AB_S = { min: 0.7, max: 1.45 };

export function controls(): Controls {
  return { ...CONTROLS_DEFAULT, ...(getSettings().controls ?? {}) };
}

export function setControls(c: Partial<Controls>): void {
  const s = getSettings();
  s.controls = { ...controls(), ...c };
}

/** ¿El toque cae en la zona del joystick? (algo más grande que el aro, para no fallar) */
export function inJoyZone(x: number, y: number): boolean {
  const c = controls();
  return Math.hypot(x - c.joyX, y - c.joyY) < c.joyR * 1.9;
}

/** Posición y radio del botón de habilidad i (0 = el de abajo). */
export function abilPos(i: number): { x: number; y: number; r: number } {
  const c = controls();
  return { x: c.abX, y: c.abY - i * 84 * c.abS, r: 34 * c.abS };
}

/** Botón del arma especial en las salas de jefe (en el sitio de las habilidades, algo mayor). */
export function arenaBtn(): { x: number; y: number; r: number } {
  const c = controls();
  return { x: c.abX - 8 * c.abS, y: c.abY - 6 * c.abS, r: 50 * c.abS };
}

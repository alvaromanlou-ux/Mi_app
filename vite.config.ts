import { defineConfig } from 'vite';

// Rutas relativas: el juego también se sirve desde una subcarpeta (p. ej. la página publicada),
// donde las rutas absolutas /assets/... no encuentran los archivos (como el worker que pinta la roca).
export default defineConfig({
  base: './',
});

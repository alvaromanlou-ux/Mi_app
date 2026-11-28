# Hasta el Fondo

Juego móvil de buceo: te lanzas desde un barco e intentas llegar lo más hondo posible antes de quedarte sin oxígeno. Con lo que pescas mejoras tu equipo entre partidas.

## Cómo jugar
- **Salto:** toca la pantalla cuando el indicador esté en la zona amarilla para conseguir el máximo impulso.
- **Bajo el agua:** mantén el dedo pulsado y arrástralo para moverte a izquierda o derecha (en ordenador también valen las flechas).
- Los peces que entran en tu **red** se pescan solos. La red tiene capacidad infinita.
- Las **medusas** te quitan 3 s de oxígeno.
- Las **corrientes ascendentes** te frenan: si no vas lo bastante rápido, no pasas. Las **laterales** te desvían.
- Llega a la **meta** (el cofre del fondo) para desbloquear el siguiente mar.

## Mejoras
| Mejora | Efecto |
|--------|--------|
| Traje | Velocidad de buceo |
| Oxígeno | Tiempo bajo el agua |
| Lanzador | Impulso inicial: trampolín (cada vez más alto) → tirachinas → catapulta → cañón |
| Red | Radio de captura |

Todos los valores de balance están en `src/config.ts`.

## Desarrollo
```bash
npm install
npm run dev      # servidor local (abre la URL en el móvil si está en la misma red)
npm run build    # compilación de producción en dist/
```

Tecnología: Phaser 3 + TypeScript + Vite. Para publicar en Android/iOS se empaquetará con Capacitor.

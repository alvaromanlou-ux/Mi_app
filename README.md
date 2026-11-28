# Hasta el Fondo

Juego móvil de buceo: te lanzas desde un barco e intentas llegar lo más hondo posible antes de quedarte sin oxígeno. Con lo que pescas mejoras tu equipo entre partidas.

## Cómo jugar
- **Salto:** toca la pantalla cuando el indicador esté en la zona amarilla para conseguir el máximo impulso.
- **Bajo el agua:** mantén el dedo pulsado y arrástralo para moverte a izquierda o derecha (en ordenador también valen las flechas).
- Los peces que entran en tu **red** se pescan solos. La red tiene capacidad infinita.
- Las **corrientes ascendentes** te frenan: si no vas lo bastante rápido, no pasas. Las **laterales** te desvían.
- Llega a la **meta** (el cofre del fondo) para desbloquear el siguiente mar.
- Cada nivel es **siempre igual** (se genera con una semilla fija por nivel).

## Niveles
| Nivel | Meta | Qué hay |
|-------|------|---------|
| 1. Bahía Tranquila | 100 m | Solo peces y corrientes suaves |
| 2. Arrecife de Coral | 220 m | Medusas, corrientes laterales, peces dorados, burbujas de O₂ |
| 3. Mar Abierto | 400 m | Rocas, coral de fuego, erizos, tiburones, peces espada y arpones |
| 4. Fosa Oscura | 650 m | Oscuridad, tiburones martillo, gran tiburón blanco (te persigue) |
| 5. El Abismo | 1000 m | Casi a oscuras, plesiosaurios |

## Peligros y objetos
- **Medusas** −3 s de O₂ · **Coral de fuego** y **erizos** −2 s · **Rocas**: no se atraviesan.
- **Tiburón** (1 vida), **martillo** (2), **pez espada** (1, muy rápido), **gran blanco** (3, persigue), **plesiosaurio** (5, persigue). Al morder quitan entre 4 y 12 s de O₂.
- **Arpón** 🔱: da 3 disparos que se lanzan solos contra el enemigo más cercano. Derrotar enemigos da monedas.
- **Burbuja de oxígeno**: +5 s.

## Modo creador
En la tienda, el botón **🛠 Creador** permite desbloquear todo, poner las mejoras al máximo o a cero, sumar monedas o borrar el progreso.

## Sonido
Todos los efectos y la música se sintetizan en tiempo real (Web Audio), sin archivos. Botón 🔊 en la tienda para silenciar.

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

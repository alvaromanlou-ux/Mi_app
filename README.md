# Hasta el Fondo

Juego móvil de buceo: te lanzas desde un barco y exploras cuevas submarinas para llegar al cofre del fondo antes de quedarte sin oxígeno. Con lo que pescas y los tesoros que encuentras mejoras tu equipo entre partidas.

## Cómo jugar
- **Salto:** toca la pantalla cuando el indicador esté en la zona amarilla para conseguir el máximo impulso.
- **Nadar:** arrastra el dedo en cualquier dirección (joystick virtual). Puedes subir, bajar y explorar. En ordenador: flechas o WASD.
- **Impulso:** el lanzador te da un empujón fuerte al entrar al agua que puedes dirigir con el joystick.
- **Pesca:** los peces que entran en tu red se pescan solos (capacidad infinita).
- **Minimapa** arriba a la derecha, con flecha hacia la meta, cofres (amarillo) y armas (verde).
- Cada nivel es **siempre igual** (semilla fija por nivel).

## Mapas
Cuevas más anchas que la pantalla, generadas a partir de un campo de densidad:
pozo de entrada vertical, camino principal en zigzag, **callejones sin salida** con tesoros o armas al final,
**grietas** estrechas que sirven de atajo y cámaras amplias.

## Niveles (20)
| Niveles | Bioma | Novedades |
|---------|-------|-----------|
| 1–3 | Bahía Soleada | Agua abierta, corrientes suaves |
| 4–7 | Arrecife de Coral | Medusas, tiburones, pez espada, primeras armas |
| 8–10 | Bosque de Kelp | Morenas escondidas en grietas, tiburón martillo |
| 11–13 | Cuevas Sumergidas | Laberintos oscuros, arpón triple |
| 14–16 | Mar Profundo | Gran tiburón blanco, tridente eléctrico |
| 17–20 | Fosa Abisal | Casi a oscuras, rape gigante, plesiosaurio |

## Armas
Se ven en las manos del buceador y apuntan solas al enemigo más cercano.
- **Cuchillo** (siempre): cuchillada a corta distancia.
- **Fusil de arpones** (6 disparos), **arpón triple** (4 ráfagas en abanico), **tridente eléctrico** (rayo en cadena, 4 cargas).

## Enemigos
Cada uno patrulla, te persigue al verte, se prepara (se encoge y gruñe) y embiste con la boca abierta.
Tiburón, tiburón martillo, pez espada (embestida larga), morena (sale de su grieta), gran tiburón blanco,
rape gigante (con señuelo luminoso) y plesiosaurio (ataca estirando el cuello).

## Mejoras
Traje (velocidad), oxígeno, lanzador (impulso: trampolín → tirachinas → catapulta → cañón), red y linterna (más luz en zonas oscuras).

## Modo creador
En la tienda, **🛠 Creador**: desbloquear todo, mejoras al máximo o a cero, +10.000 monedas o borrar el progreso.

## Técnica
- Phaser 3 + TypeScript + Vite. Todo se dibuja por código: no hay imágenes ni archivos de audio.
- Criaturas animadas de forma procedural: el cuerpo ondula sobre una "columna vertebral", con aletas, mandíbulas y patadas.
- Se dibuja al doble de resolución en pantallas de alta densidad.
- Balance en `src/config.ts`; generador de cuevas en `src/cave.ts`; dibujo en `src/draw.ts`.

```bash
npm install
npm run dev      # servidor local
npm run build    # compilación de producción en dist/
```

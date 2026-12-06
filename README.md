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

## Océanos (4 × 12 niveles = 48, por ahora)
Biomas reales, uno tras otro. Cada océano tiene su paleta, peces, enemigos, armas y peligros, dos **guardianes**
(niveles 4 y 8) y un **jefe de arena** tras una puerta en el nivel 12.
Vamos océano a océano, ajustando la progresión según se juega.

| Océano | Enemigos | Armas | Peligros | Jefe |
|--------|----------|-------|----------|------|
| 🐠 Mar Turquesa | Barracuda, pez león, tiburón, morena | Arpón, burbujas | Medusas | Tiburón tigre colosal |
| 🌿 Océano Esmeralda (bosques de kelp) | Morena, cangrejo gigante, raya eléctrica, martillo, pez espada | Arpón, triple, ballesta | Medusas | Fronda, el dragón de mar foliáceo |
| 💠 Mar de Cristal (arrecifes de esponjas de cristal) | Cangrejo real, quimera, pez lobo, pulpo camuflado, tiburón de seis branquias | Arpón, hielo, ballesta, triple | Oscuridad | Acorazado, el cangrejo de caja |
| 🧊 Mar de Hielo (el Ártico, bajo la banquisa) | Foca barbuda, tiburón de Groenlandia, pez lobo, orca | Arpón, hielo, ballesta, triple | Carámbanos, oscuridad | Nanuk, el oso polar |

**Océanos retirados** (de momento solo queda la idea del jefe, por si se recuperan):
🌋 Océano Volcánico, con la serpiente de magma *Magmora*;
🦑 Abismo Eterno, con el kraken *Abisario*. Están en `RETIRED_OCEANS` (`src/config.ts`).

### Pausa, ajustes y tutorial
- **⏸ Pausa** durante la inmersión (botón arriba a la izquierda, o automática al salir de la app):
  continuar, ajustes, reiniciar o salir al menú.
- **⚙️ Ajustes** (menú principal y pausa): volumen de música y de efectos por separado, silenciar todo,
  vibración, sensibilidad del joystick, joystick **flotante** (aparece donde tocas) o **fijo** (abajo a la
  izquierda), calidad gráfica y repetir el tutorial.
- **Tutorial guiado** en el nivel 1: nadar, pescar, vigilar el oxígeno, usar el acelerón y buscar la pieza escondida.

### Sensación de juego
- **Vibración** al recibir golpes, disparar, abrir cofres, encontrar piezas, explotar minas y derrotar jefes.
- **Pausa de impacto:** el mundo se congela un instante en los golpes fuertes y al derrotar enemigos.
- **Presentación de jefes:** bandas de cine, la cámara se acerca al jefe y aparece su nombre épico
  (*Colmillo, el tigre de los arrecifes*; *Abisario, el kraken de las profundidades*…). También los minijefes.
- **Música por océano** (escala, ritmo y timbre propios; cantos de ballena en el abismo) y **música de jefe**
  con batería mientras luchas contra él.

### Interfaz
El menú principal tiene el océano elegido de fondo, con sus peces nadando, y la cuadrícula de 12 niveles
como siempre. Los botones, tarjetas y letra (Nunito) siguen el estilo de las apps del estudio: botones en
píldora blancos, tarjetas translúcidas redondeadas, casillas de nivel con degradado y modales con borde
brillante en la pausa y los resultados. Taller, Armería y Álbum usan el mismo fondo de océano.

### Taller visual
El taller muestra el barco con su lanzador y **el mismo buceador 3D del juego** girando como en un
expositor, con el equipo que llevará al bucear. Cada etapa cambia piezas de verdad, no solo el color:
- **Traje:** rayas de competición → cresta hidrodinámica → líneas que brillan → hombreras de titanio → propulsores → acabado dorado.
- **Oxígeno:** botella pequeña → grande → doble → rebreather con tubos → triple de carbono → branquias brillantes → cúpula de cristal.
- **Linterna:** foco de casco → foco doble (y el haz se vuelve más blanco y amplio).
- **Armadura:** chaleco de cuero → placas de coral → coraza de titanio con rejilla en el visor.
- **Red:** aro fino → con flotadores → malla → anillo magnético con chispas → red gigante dorada.
- **Dron:** básico → explorador (antena, cámara y dos hélices) → guardián (con anillo escudo). Cada mejora tiene **etapas cada 10 niveles** (p. ej. Neopreno básico →
Traje de competición, o Trampolín → Tirachinas → Catapulta → Cañón) con una barra de 10 casillas hasta la
siguiente. Al cambiar de etapa, el objeto crece, gira, destella y se transforma en el nuevo.

### Habilidades y dron compañero
Durante la inmersión aparecen botones a la derecha (o teclas **Z**, **X**, **C**), cada uno con su recarga:
- **💨 Acelerón:** empujón muy rápido en la dirección del joystick; durante él esquivas los golpes.
- **📡 Sonar** (desde el nivel 5 / 200 m en infinito): una onda que muestra enemigos, minas y cofres en el
  minimapa durante unos segundos y deja ver a los depredadores camuflados.
- **🫧 Escudo de burbujas** (desde el nivel 10 / 500 m): absorbe el siguiente golpe.

En el taller, **⚡ Habilidades** reduce la recarga y alarga los efectos, y **🛸 Dron compañero** compra y
mejora un pequeño dron que te sigue: ilumina la oscuridad, pesca los peces cercanos y, desde el nivel 3,
lanza rayos que aturden al enemigo más próximo.

### Estrellas, colecciones y álbum
- **Tres estrellas por nivel:** llegar a la meta, pescar un número de peces y encontrar la **pieza escondida**
  (en el callejón más apartado del camino). Se ven en la cuadrícula de niveles.
- **Colecciones:** perlas, fósiles y restos del naufragio (20 de cada). No son moneda: completan la colección
  y desbloquean aspectos. En el modo infinito aparece una pieza cada 400 m.
- **📒 Álbum** (desde el menú): **logros** con recompensas en monedas y aspectos, **bestiario** con fichas
  de cada criatura descubierta (y cuántas has derrotado), **colecciones** y **aspecto** del buceador
  (trajes, cascos y aletas). Estrellas, colecciones, bestiario y aspectos se comparten entre los dos modos;
  las monedas de los logros van al modo en el que los recoges.

### Apuntado manual
Las armas a distancia ya no disparan solas: **toca la pantalla** (con un segundo dedo mientras nadas, o con un
toque rápido) y se dispara hacia ese punto. Hay una pequeña ayuda de puntería (unos 12°) solo hacia enemigos
**visibles**: los camuflados y el pulpo invisible no la reciben. El cuchillo sigue siendo automático de cerca.
En las arenas, la cadena de Colmillo y la red de Fronda también van hacia donde tocas (la red ya no se dirige sola).

### Progresión y retos de los niveles
- **Mejoras más caras y graduales:** cada nivel cuesta más que el anterior (crecimiento del 14–22 % por nivel)
  y el traje da 0,2 m/s por nivel (antes 0,3). Las armas de la armería también cuestan más.
- **Retos en los niveles normales** (los de guardián y jefe no llevan, ahí el reto es el jefe):
  - **Muralla de corriente** antes de la meta: corriente hacia arriba de lado a lado que pide la velocidad de
    traje esperada para ese nivel (se indica en metros por segundo). El acelerón ayuda, pero no basta.
  - **Remolinos** cerrando el camino hacia la meta.
  - **Guardia de élite:** el enemigo más duro del océano, más grande, con brillo dorado y mucha más vida.
  - **Laberinto:** más callejones y grietas, y la meta más escondida.

### Perder contra un jefe también cuenta
Si te quedas sin oxígeno contra un guardián o un jefe después de hacerle daño, cobras parte de su recompensa
según el daño hecho y el resultado muestra cuánta vida le quedaba («Guijarro: le queda un 30 % de vida»).

### Guardianes y zona final tranquila
- En los niveles **4 y 8 del Mar Turquesa** un **guardián** espera junto a la meta y la cierra hasta derrotarlo
  (con su presentación y barra de vida). Son del tamaño del buceador, más o menos:
  - **Azulete, el pulpo de los anillos:** sus anillos azules se encienden al atacar, suelta **nubes de veneno**
    que quitan oxígeno si te quedas dentro y se vuelve **invisible** unos segundos (el sonar lo delata).
  - **Puñotrueno, el camarón mantis:** si se te acerca, recoge los mazos y suelta un **puñetazo con muchísimo
    empuje**; si te estampa contra la roca, pierdes más oxígeno.
- **Océano Esmeralda:**
  - **Guijarro, la nutria lanzapiedras** (nivel 4): se mantiene a distancia y te lanza piedras en parábola, sin puntería perfecta (unas veces adonde estás, otras adonde vas);
    tras tres lanzamientos baja al fondo a por más, y ahí es lenta y recibe más daño.
  - **Tintaoscura, el pulpo del kelp** (nivel 8): ataca con un tentáculo de largo alcance y suelta nubes de
    tinta; si entras en una, te quedas casi a ciegas unos segundos.
- **Mar de Cristal:**
  - **Pedrusco, el pez roca** (nivel 4): junto a la meta hay varias rocas iguales, con esponjas encima.
    Al llegar parece que no hay nadie, pero el cofre no se abre: una de las rocas tiembla, suelta polvo, abre
    unos ojos amarillos, la boca y las aletas, y se levanta. Lento, con muchísima vida y poco daño, un tanque.
  - **Centella, el camarón moteado** (nivel 8): modelo propio de camarón (lomo arqueado, rostro dentado, antenas
    larguísimas y las motas blancas de la especie). Muy rápido; dispara **chorros de agua** que te empujan y
    a él lo lanzan hacia atrás con un coletazo (el abdomen se cierra en C). Con poca vida baja a **enterrarse
    en la arena** y se cura un poco (dos veces como mucho). Si le das mientras está enterrado, sale de golpe.
- **Cerca del fondo** de cada nivel ya no aparecen criaturas hostiles nuevas (ni medusas), para que el final
  sea casi siempre un uno contra uno. Lo que ya te venía persiguiendo sigue haciéndolo.

### Jefe de arena: Colmillo (prueba)
En el nivel 12 del Mar Turquesa, al fondo hay una **puerta tallada en la roca**, con una mandíbula de tiburón,
cadenas y un cartel de **«PELIGRO · TIBURONES»**. Al cruzarla:
- **Antesala:** un pedestal con el **arpón de cadena**. Al cogerlo solo se explica qué hace el arma
  (se engancha al coral al que apuntas y tira de ti; su punta se clava en lo que encuentra). Qué hacer con
  ella contra Colmillo lo descubre el jugador. Después se abre la reja y Colmillo se presenta.
- **Guarida:** una sala grande (unas 3 × 1,6 pantallas) con cámara que te sigue, corales que salen del suelo
  y cuelgan del techo, respiraderos con burbujas de aire y una flecha que indica dónde está Colmillo si no lo ves.
- **Corales:** ramas blandas (a las que también se engancha la cadena) que Colmillo atraviesa y rompe al
  embestir, y un **núcleo de roca dura** gris incrustado en cada uno.
- **Colmillo** te busca por la sala, ronda a tu alrededor, marca una línea roja y embiste. Si te pierde de vista
  (solo le tapan la roca y los núcleos), va adonde te vio y olfatea alrededor.
- Tres fases (embestidas encadenadas y rémoras que te delatan; luego los núcleos se agrietan y se rompen).
- Si te quedas sin oxígeno, reintentas desde la puerta con la botella llena.

### Jefe de arena: Fronda, el dragón de las algas
Nivel 12 del Océano Esmeralda. Puerta cubierta de algas con un cartel de **«CUIDADO · ALGAS VIVAS»**.
- **Arma:** **red lastrada** (🕸️). Se lanza adonde tocas; lo que atrapa queda enredado
  unos segundos y no puede escapar. También revienta burbujas.
- **Guarida:** un arrecife del sur de Australia, su hábitat real: bosque de kelp gigante, pradera de fanerógamas
  en el fondo y sargazo colgando de la roca. Fronda (verde amarillento con hojas en pala, como un trozo de alga más)
  se esconde a tres alturas: **entre la pradera del fondo, en las matas densas de kelp a media agua y en las cortinas
  de algas del techo**. Camuflado no se le ve; **solo se le ve, y se le puede dar, mientras ataca**. Antes de salir,
  las algas de su escondite se agitan y sueltan burbujitas.
- **Ataques:** si estás cerca de unas algas, sale disparado y da un **coletazo** que te lanza contra la roca;
  si estás lejos, asoma y **escupe burbujas** que te persiguen.
- Tres fases: en la 2 otras algas se agitan para despistar; en la 3 escupe más burbujas y se esconde menos.

### Jefe de arena: Acorazado, el cangrejo de caja
Nivel 12 del Mar de Cristal. Puerta enmarcada por esponjas de cristal, con arañazos de pinza en la roca y un
cartel de **«CUIDADO · PINZAS»**.
- **Arma:** **lanza de picado** (🔱). Al tocar, el buceador se lanza en picado hacia ese punto con la lanza por
  delante; lo que es duro le devuelve hacia arriba.
- **Guarida:** una sala amplia con un bosque de esponjas de cristal al fondo. Acorazado es enorme y **mira a cámara**:
  caparazón abombado lleno de tubérculos y, en su **postura defensiva**, las dos pinzas planas con cresta
  plegadas delante de la cara como un escudo, con los ojos asomando por encima. Avanza de lado, despacio.
  Bajar en picado contra el caparazón o el escudo solo da un «¡Clonk!».
- **Barrido frontal:** un sector rojo marca por dónde pasará la pinza; la saca y la **barre de frente**, de abajo
  a un lado hasta arriba al otro. Si te pilla, te lanza lejos y pierdes oxígeno. Al atacar se le abre la guardia:
  si lo esquivas, se queda unos instantes con la pinza apoyada en la arena y **la cara al descubierto**
  (brilla): ese es el momento de caer en picado sobre ella.
- **Si te quedas encima de él** (fases 2 y 3), cierra las dos pinzas por encima de su cabeza (aviso con dos franjas rojas).
- Tres fases (3 golpes cada una): en la 2 barre dos veces seguidas (una pinza y luego la otra); en la 3 a veces
  hace **tijera** con las dos a la vez, avisa menos, anda más deprisa y se queda menos tiempo expuesto.

### Mar de Hielo: guardianes y jefe
- **Taladro, el narval** (nivel 4): ronda a media distancia; de pronto empieza a girar sobre sí mismo con un efecto de
  taladro y embiste en línea recta. Si te ensarta, te lleva consigo hasta chocar contra el hielo (con el acelerón te
  sueltas). Si se estrella, el colmillo se queda clavado unos segundos y recibe el doble de daño.
- **Melena, la medusa melena de león** (nivel 8): modelo propio basado en el animal real: campana enorme de ocho
  lóbulos (granate en el centro, ámbar en el borde), una cortina de brazos orales con volantes y ocho racimos de
  tentáculos finísimos y larguísimos, con física: cuelgan, se arrastran detrás cuando se mueve y **te buscan** si estás
  a su alcance (si te pegas a la campana, se cierran todos sobre ti). Deriva intentando quedarse encima de ti y, de
  vez en cuando, contrae la campana y se impulsa.
  Su picadura envenena (sigue quitando oxígeno un rato). Los disparos cortan los tentáculos (el trozo cae) y así se
  llega a la campana; vuelven a crecer poco a poco.
- **Nanuk, el oso polar** (nivel 12, tras la puerta de hielo con el cartel «CUIDADO · OSO POLAR»): caza en los
  **agujeros de respiración**, como los osos de verdad.
  - **Sala:** bajo una capa fina de hielo con cinco agujeros de respiración (solo aberturas en la placa, no túneles).
    Por encima del hielo no se ve nada: es justo donde está el oso. Solo entra luz (y solo hay aire) por los agujeros. El agua está helada: en esta sala la botella dura unos 15-20 segundos, sea cual sea la
    mejora de oxígeno, así que hay que subir a respirar constantemente.
  - **El oso no se ve:** camina por encima del hielo y solo lo delatan una zona difusa más oscura en el hielo, los trocitos
    de hielo que caen a cada pisada (y una leve vibración) y la luz del pozo, que se oscurece cuando se aposta encima.
    Si subes por ese pozo, el agua tiembla, caen más trocitos y **irrumpe** de golpe: rugido, espuma, sacudida y la
    cabeza con las fauces abiertas asomando por el agujero, o (desde la fase 2) solo la zarpa, que baja y barre.
    Nunca se mete entero por el agujero.
  - **Momento de atacar:** tras el golpe se queda un momento con la cabeza metida bajo el hielo, buscándote (círculo
    amarillo). Solo entonces le hace daño el arpón. Si te pegas demasiado, muerde. Bajo el agua, su grasa le protege.
  - **Arma: señuelo de foca** (🦭, dos cargas que se recargan). Flota hasta el agujero más cercano; el oso va a por
    él, lo revienta y se queda **aturdido** con la cabeza dentro mucho más tiempo (y recibe más daño).
  - **Fase 2:** si te alejas de los agujeros o pasa un rato, se tira al agua a perseguirte (mordiscos y zarpazos) y
    luego vuelve a salir por un agujero. Si sueltas la foca mientras nada, se queda flotando donde la sueltas; el oso
    va a por ella, la muerde y se queda **aturdido** flotando, con la cabeza al descubierto: ahí sí le hace daño el arpón.
  - **Fase 3:** más rápido, avisa menos, a veces amaga en un agujero y corre a otro, sus golpes sueltan trozos de
    hielo y **dos agujeros se congelan** (menos sitios para respirar).

### Peligros y enemigos especiales
- **Remolinos:** arrastran en espiral hacia el centro; hay que nadar con fuerza para salir.
- **Minas antiguas:** pitan y parpadean en rojo al acercarte y explotan al poco (también dañan a los enemigos).
  Se pueden detonar a distancia con un disparo.
- **Derrumbes:** rocas del techo que caen al pasar por debajo (avisan con polvo) y se quedan como obstáculo.
- **Bancos de pirañas:** cazan en grupo; si una te ve o la atacas, avisa a todo el banco.
- **Depredadores camuflados:** el pez piedra en el suelo y el pulpo camuflado en las paredes son casi
  invisibles hasta que te acercas; entonces atacan por sorpresa y, si te alejas, vuelven a esconderse.

## Modos de juego
En el menú principal se elige **🗺️ Niveles** o **♾️ Infinito**. Cada modo tiene **sus propias monedas, mejoras y progreso**.

- **Niveles:** 3 océanos × 12 niveles con guardianes y jefes de arena.
- **Infinito:** una inmersión sin fin (hasta 4000 m) que cambia de océano cada 300 m: bioma, peces,
  enemigos, armas y peligros de cada océano, con dificultad, oscuridad y recompensas crecientes.
  Se guarda el récord de profundidad. La linterna se desbloquea al llegar a 1200 m.

## Dificultad
La curva es continua: el nivel 1 de cada océano equivale aproximadamente al nivel 10 del anterior
(un pequeño respiro tras el jefe, nunca volver al principio). Las metas van de 70 m a 1150 m,
y en cada océano los enemigos tienen más vida (×1 → ×2,2) y hacen más daño (×1 → ×1,7).
Las monedas se multiplican según la dificultad real del nivel.

## Linterna
En el Mar de Cristal los niveles profundos son oscuros de verdad: solo ves lo que ilumina el haz
de la linterna (en la dirección en que nadas) y lo que brilla por sí mismo. La mejora alarga el haz.
En el taller está bloqueada hasta llegar al Mar de Cristal.

## Armas
Se ven en las manos del buceador. Se apunta tocando la pantalla (con una pequeña ayuda hacia el enemigo visible más cercano). El cuchillo siempre está disponible.
- **Fusil de arpones**, **arpón triple** (abanico), **ballesta perforante** (atraviesa enemigos),
  **pistola de burbujas** (aturde y empuja), **cañón de hielo** (congela), **tridente eléctrico** (rayo en cadena),
  **torpedo** (teledirigido, explota en área).

## Mejoras (taller)
Traje (velocidad, 60 niveles), oxígeno (60), lanzador (40: trampolín → tirachinas → catapulta → cañón),
red (40), linterna (30), **armadura** (30, reduce el daño) y **cargador** (30, más munición).

## Gráficos
- Roca pintada con iluminación por píxel: bisel en los bordes, oclusión, textura, capa superior (arena, musgo, nieve, ceniza) y vetas de lava o cristal.
- Fondo con degradado de agua, siluetas en parallax propias de cada océano, cáusticas y rayos de luz animados.
- Criaturas con sombreado degradado por vértices (lomo oscuro, flanco iluminado, vientre claro).

## Calidad gráfica
En el menú principal, **⚙️ Alta / Media / Baja** (recarga el juego):
- **Alta:** resolución doble y todos los efectos.
- **Media** (por defecto): resolución ×1,5, sin destellos en primer plano y menos rayos de luz.
- **Baja:** resolución normal, roca a media resolución y sin cáusticas, rayos ni viñeta.

La roca se pinta en un **Web Worker**, así que no congela el juego al bajar rápido.

## Modo creador
En la tienda, **🛠 Creador**: desbloquear todo, mejoras al máximo o a cero, +100.000 monedas o borrar el progreso.
También **Teletransporte al fondo** (SÍ/NO): con él activado, la pausa de cada nivel muestra **🛠 Ir al fondo**, que te
lleva al instante justo encima de los guardianes, el jefe o la puerta (con el aire lleno).

## Técnica
- Phaser 3 + Three.js + TypeScript + Vite. Todo se genera por código: no hay imágenes, modelos ni archivos de audio.
- **3D híbrido:** el buceador, los peces y la familia de los tiburones (tiburones, barracuda, orca, foca, narval,
  serpiente marina) son modelos 3D estilizados generados por código, con sombreado tipo dibujo animado.
  Se dibujan con Three.js en el mismo lienzo que Phaser (objeto Extern), dentro de su capa.
  Los cuerpos ondulan en la GPU, las mandíbulas se abren y los giros son rotaciones 3D reales.
  El resto de criaturas aún es 2D (siguiente fase).
- Criaturas animadas de forma procedural: el cuerpo ondula sobre una "columna vertebral", con aletas, mandíbulas y patadas.
- Se dibuja al doble de resolución en pantallas de alta densidad.
- Balance, océanos y niveles en `src/config.ts`; cuevas y roca en `src/cave.ts`; decoración en `src/decor.ts`; criaturas en `src/draw.ts`.

```bash
npm install
npm run dev      # servidor local
npm run build    # compilación de producción en dist/
```

## Bot de pruebas
Con `?bot` en la dirección se carga un bot que juega solo (`window.__campaign.run()`), para medir la dificultad y la
economía: sigue el camino de la cueva, dispara con error humano, esquiva peligros, coge aire y cofres cercanos,
se salta los jefes al llegar a ellos y solo compra mejoras cuando falla (según el motivo del fallo).
`window.__campaign.turbo()` ejecuta la lógica unas 30 veces más rápido sin pintar. Código en `src/bot/`.

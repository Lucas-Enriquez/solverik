<h1>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/logo-dark.svg">
    <img src="docs/logo.svg" alt="Solverik" width="320">
  </picture>
</h1>

Mostrale un cubo de Rubik 3x3 o un Mirror a la webcam y te marca cada giro con flechas sobre el cubo
mismo, en vivo: cuando ve que lo hiciste pasa al siguiente, y si te equivocás te dice cómo volver. Todo
corre en el navegador; el video no sale de la máquina.

**Probalo en https://lucas-enriquez.github.io/solverik/**, también desde el celular.

```sh
pnpm install
pnpm dev          # http://localhost:5173
pnpm test         # modelo, detector, decodificador y solver
pnpm test:e2e     # app completa en Chrome, con una webcam sintética
pnpm check        # tipos y lint
pnpm build        # sitio estático en dist/
```

La cámara solo funciona en `localhost` o por `https`. Cada push a `main` pasa los chequeos y los
tests y publica `dist/` en GitHub Pages (`.github/workflows/pages.yml`).

## Cómo funciona

1. **Detectar** (`src/vision/detect.ts`). Busca regiones lisas con forma de paralelogramo que se
   ordenen en una grilla de 3x3. Usa solo geometría, así que no depende de la luz ni de la marca.
2. **Decodificar** (`src/vision/decode.ts`). No clasifica stickers sueltos: entre los cubos que
   existen busca el que mejor explica los 54 colores, probando las 4096 formas de girar las caras.
   Por eso se pueden mostrar en cualquier orden y orientación. Los colores de fábrica solo sirven de
   pista para saber qué centro es cuál: si así las lecturas no cierran, prueba otros repartos. Marca
   lo que no le quedó claro.
3. **Resolver** (`src/cube/solve.ts`). Método de Kociemba de cubing.js, 21 giros o menos.
4. **Guiar en vivo** (`src/live`, `src/ui/LiveStage.svelte`). En cada cuadro compara la cara que ve
   con todo lo que podría estar viendo: el cubo sin cambios, después del giro indicado o de
   cualquiera de los otros 17, desde las 24 maneras de tenerlo en la mano. Si una explicación gana
   con margen tres cuadros seguidos, la da por buena: avanza, retrocede o corrige la solución. La
   flecha se dibuja con la transformación de la grilla detectada, así queda pintada sobre la cara.
   Sin cámara, o con «Ver en 3D», guía sobre un cubo 3D (`src/scene/CubeScene.ts`).

### Mirror

El Mirror (*Mirror Blocks*) es un 3x3 por dentro: mismas piezas, mismos giros, mismo solver. Pero es de un
solo color, y lo que distingue a una pieza es cuánto sobresale. El estado se guarda igual que en el 3x3
(54 casillas de 0 a 5); el número, en vez de un color, dice de qué capa viene, y cada capa tiene su
grosor (`src/cube/mirror.ts`). Todo lo que no es mirar el cubo (validación, solución, corrección de
errores, mezclas) es código compartido.

- **Detectar** (`src/vision/blocks.ts`). De frente, cada pieza se ve como un rectángulo. Mide el ancho y
  el alto de los nueve en unidades de la pieza del medio, que es igual en todas las caras.
- **Decodificar** (`src/vision/decode-mirror.ts`). El ancho de una esquina dice de qué capa viene su
  costado, así que cada pieza queda medida desde varias caras. Busca el cubo posible que mejor explica
  todas las medidas y, a la vez, el grosor de las capas de ese cubo: cambia según la marca y hay
  versiones que son la imagen en el espejo de otras.
- **Los centros no se pueden medir.** De frente son todos iguales; por eso la app pide empezar con el más
  salido arriba y el segundo hacia la cámara, y con una flecha indica el orden de las caras. Si se
  empezó por el tercero en vez del segundo lo nota, lo corrige y pide confirmar.
- **Guiar en vivo.** El mismo seguidor del 3x3; lo que cambia, qué se espera ver en cada celda y cuánto
  se aparta lo leído, está en `src/live/optics.ts`.

A mano se carga por alturas, de 1 (la capa más hundida) a 6 (la más salida).

### Sumar otro cubo

Si es un 3x3 con otra forma o con otros stickers: su entrada en `src/cube/puzzles.ts`, un detector que
devuelva una medida por celda, un decodificador que devuelva los 54 valores y una `Optics`. Para otros
tamaños (2x2, 4x4) hace falta además generalizar el modelo de `src/cube/cube.ts`, que supone tres capas.

### Mezcla para competir

Para correr una carrera con alguien, los dos cubos tienen que arrancar iguales
(`src/cube/scramble.ts`). Como en las competencias oficiales, la mezcla sale de un estado elegido
al azar entre todos los posibles, con el generador criptográfico del navegador; los giros son su
solución al revés. Viaja en el link (`?mezcla=R+U'+F2…`), así que el otro la abre en su celular.

Con la cámara no hace falta que el cubo esté armado: la app lo lee y calcula los giros que lo
llevan directo al estado de la mezcla (compone «deshacer la mezcla» con el estado leído y resuelve
eso). Desde un cubo armado, los giros son exactamente los del link. Se guía en vivo igual que una
solución, con «Mezclar otro cubo igual» para el segundo. Si se arma para un Mirror, el link lleva
`&cubo=mirror`.

## Estructura

| Carpeta | Qué hay | Depende de |
| --- | --- | --- |
| `src/cube` | Modelo del cubo, tipos de cubo, forma del Mirror, poses, validación, solver, textos | cubing.js |
| `src/vision` | Detección, color y decodificación, en un worker | `cube` |
| `src/live` | Seguimiento de los giros frente a la cámara y cómo se dibujan | `cube`, `vision` |
| `src/scene` | Cubo 3D; dibuja un estado, no guarda ninguno | `cube`, Three.js |
| `src/app` | Cámara y estado de la sesión | `cube`, `vision` |
| `src/ui` | Componentes Svelte | todo lo anterior |

## Límites conocidos

- Asume el esquema de color occidental (blanco opuesto a amarillo, verde al frente, rojo a la derecha).
- Alrededor de 1 de cada 50 mezclas (21 de 1000 medidas) admite dos lecturas válidas con las mismas seis caras. En ese
  caso la app muestra ambas y pide comparar.
- En cubos pastel con la imagen quemada (mucha luz o reflejos), algunos colores llegan iguales a la
  cámara y la lectura puede no cerrar. Ahí ayuda menos luz directa, no más.
- En cubos con stickers redondos la detección puede no enganchar. Para encontrar una cara nueva
  tiene que ver 8 de los 9 stickers; una vez que la sigue, le alcanzan 4, así que aguanta dedos
  encima y la fila que está girando.
- Los stickers tapados no cuentan para nada: un dedo puede tener el color de un sticker. Si los dedos
  tapan justo la fila que gira, el giro no se confirma y, si dura, la app pide correrlos. Un giro
  equivocado tiene que verse en al menos dos stickers para avisarlo.
- La cámara ve una sola cara. Un giro de la capa opuesta no la cambia: la app lo avisa y espera a
  que le muestres otra.
- Girar la cara que mira a la cámara se ve exactamente igual que rotar el cubo entero sobre ese eje:
  los nueve stickers rotan juntos. Ese giro no se confirma desde esa cara; cuando la cara queda como
  si se hubiera hecho, la app pide ver cualquier otra, que sí cambia distinto en un caso y en el
  otro. También se puede inclinar el cubo antes de girar: desde una vecina, el giro es una fila que
  se desliza y se ve en vivo.
- Con la cámara frontal (laptop, selfie) la imagen va espejada y lo que se ve es el lado lejano del
  cubo: las flechas y los textos describen la pantalla, como en un espejo.
- Los umbrales del seguimiento están calibrados con imágenes sintéticas (`tests/live.test.ts`,
  `e2e/live.spec.ts`); falta medirlos con cámaras y luces reales.

Del Mirror, además:

- Hay que mostrar cada cara bien de frente. Con imágenes sintéticas lee las nueve piezas hasta unos 10° de
  inclinación; más allá, una pieza alta tapa a la de al lado y la app pide enderezarlo.
- Se probó con imágenes sintéticas y con pocas fotos reales, nunca con un cubo en mano: de las fotos casi de
  frente leyó bien dos, con el cubo armado o con una cara girada, y no enganchó una de un cubo mezclado
  inclinado unos 20°. Los acabados muy pulidos, que reflejan la habitación, están sin probar.
- Si se lo agarra patas para arriba (el centro más hundido arriba) no lo puede notar: la solución sale mal.
  Conviene mirar que el dibujo coincida con el cubo.
- Con un dedo sobre la cara confirma casi todos los giros; con dos, alrededor de dos de cada tres, y espera
  a que se corran. En las pruebas no dio por hecho ningún giro que no fuera.

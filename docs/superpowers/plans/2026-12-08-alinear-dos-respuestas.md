# Alinear, entrega 3: revisar con dos respuestas

Trabajo de Idiomas Puentes (repo `idiomaspuentes/taller`). Diseño de referencia: `INFORME.md` y
`boceto-alineacion-v2.html` de la carpeta de notas `alineacion-diseno/` (pantallas 3, 7 y 8). Parte de lo que dejó el
#268 (PR #276, `2026-12-07-alinear-ya-alineado.md`): la barra de dos respuestas y la hoja «No del todo…» ya existen
para los versículos que llegan alineados. Aquí se amplía la condición que las muestra.

## Decidido (Abel)

- 3-12 y 4-12: en cada versículo hay una sola pregunta, y las respuestas son siempre «✓ Sí, está bien» y «No del
  todo…». Revisar es la misma pantalla que comprobar, con una línea de quién lo alineó (boceto, pantalla 7).
- La revisión no dice qué respondió quien alineó ni los demás antes de responder: empujaba a copiar el «Sí».
- El versículo que alinea alguien en Taller conserva su autora (quien toca «Terminé») y `minAgree − 1` revisiones.
  Nadie revisa lo suyo y nadie responde dos veces (ya es así desde la entrega 2: `dealNext` y la barra).

## Alcance

Solo el **paso compartido** (`shared`, la herramienta que reparte con «Siguiente»). Los pasos de revisión de una sola
persona, que todavía se abren en planes viejos, siguen con «De acuerdo / Propongo un cambio / Tengo una objeción»:
cambian con la entrega 4 (la conversación en el versículo), que reemplaza la subtarea «Decidir».

## Qué cambia para la persona

1. **La pregunta es el título**, arriba de las cajas, en todo versículo para revisar o comprobar que no es suyo:
   «¿Cada palabra de Tito 1:2 está con la palabra del griego que traduce?» (o del hebreo; la clave
   `al.questionArrived` que ya existe). Va debajo de la línea de turno («Le toca revisar lo que alineó Ana»), como
   `h2`, y sale de la tarjeta de respuesta. Si el versículo es suyo o ya está acordado, no hay pregunta.
2. **Las cajas**: la cuadrícula compacta de hoy (`AlignmentBoxes`), todas a la vista. Sin cambios.
3. **Dos respuestas** en todo versículo listo del paso compartido: «✓ Sí, está bien» (verde, `data-kind="save"`) y «No
   del todo…». La condición pasa de `checking` (llegó alineado) a `shared` (cualquier versículo listo).
4. **«No del todo…»** abre la hoja de siempre: «Creo que va de otra manera» (mueve las palabras primero; el porqué es
   opcional; se envía como propuesta) o «Tengo una duda» (nota obligatoria; se envía como objeción).
5. **Lo que dice al responder «Sí»**: lo que ya dice el #268, ahora también para un versículo con autora: «Su
   respuesta quedó guardada. Ahora lo revisan N personas más.» o «Con ella, Tito 1:2 ya está listo.». N sale de
   `leftToAgree`, que ya cuenta el «Terminé» de la autora como un acuerdo (`counted`). Y «Siguiente».
6. **La línea de arriba** si vuelve a un versículo que ya respondió: la misma del #268 («Ya respondió sobre Tito 1:2.
   Ahora lo revisan N personas más del equipo.»), también con autora.
7. **Las respuestas de los demás** no se ven antes de la propia, en cualquier versículo del paso compartido (antes solo
   en el que llegó alineado).
8. **La respuesta propia** se dice «Sí, está bien» en el paso compartido (antes «De acuerdo» fuera de comprobar).
9. **La guía** de revisar nombra los dos botones nuevos en el paso compartido: «Toque ✓ Sí, está bien…» y, debajo,
   «Si algo no va, toque No del todo…». En los otros pasos sigue como está.
10. **#275, la cabecera**: en el paso compartido dice siempre «N de 16 acordados». Antes cambiaba según el versículo
    a la vista («terminados» al alinear, que contaba los que llegaron alineados; «acordados» al revisar). Es una
    línea, en la misma pantalla.

## Cómo se guarda

Nada nuevo. Un «Sí» es la respuesta `al:c:v` `approved` con la huella de la alineación. «Creo que va de otra manera»
es la propuesta del #268 (`openAlignmentDecision`, `kind: "proposal"`, `note` puede ser `""`), ahora también en un
versículo con autora: `aligners` lleva a la autora (`authorsAt`), como hoy con «Propongo un cambio». «Tengo una duda»
es la objeción de siempre (nota obligatoria). `alignmentDecisionStore.ts` ya acepta la propuesta sin nota.

## Código

- `src/components/AlineacionView.tsx`:
  - `twoAnswers = shared && readyToReview` en la barra (en lugar de `checking`);
  - la pregunta como `h2.al-ask` tras `.al-where`, con `data-guide="al-question"`, y fuera de la tarjeta en el paso
    compartido;
  - `stanceLabel`, `others`, lo dicho al responder y `turnOf` (rama de «ya respondió») usan `shared` en lugar de
    `checking`/`arrivedHere`;
  - la cabecera: `shared` → `al.metaAgreed`;
  - **`linksOf(v)`** (hallazgo de la prueba en el mock): mientras una propuesta mueve palabras, la huella del versículo
    (`hashOf`, `counted`, `summary`) se toma de lo guardado (`proposing.base`), no de lo que se está moviendo. Antes,
    al mover una palabra en un versículo con autora, la marca «Terminé» dejaba de coincidir: el versículo dejaba de
    estar listo, la línea decía «Lo está alineando Ana» y la pregunta desaparecía. El #276 ya lo hacía así para
    `arrivedAligned`; ahora vale para todo.
- `src/components/tuningGuides.tsx`: `AligningState.twoAnswers`; el paso «answer» nombra «Sí, está bien» / «No del
  todo…». Textos nuevos `guide.alAgreeTwo`, `guide.alAgreeTwoSub` en `es.json` y `pt.json`.
- `src/styles` (donde está `.af-question`): estilo de `.al-ask` (título, 20 px, peso 600; aire 24 px antes de las
  cajas).

## Pruebas

- `npx tsc --noEmit -p .`; `verify:verse-deal`, `verify:review-round`, `verify:alignment-decision-store`,
  `verify:alignment-decision`, `verify:card-situation`, `verify:config`, `verify:decoupling`, `verify:templates`,
  `verify:guide`, `verify:touch-targets`, `verify:screen-height`, `verify:my-work`.
- Mock con Tito sembrado y tres personas (Ana, Bea, Carla) a 375 y 1280 px: Ana alinea un versículo y toca «Terminé»;
  Bea lo recibe con «Siguiente», ve la pregunta como título y dos respuestas, dice «Sí» (queda «una persona más»);
  Carla dice «No del todo…» → «Creo que va de otra manera», mueve una palabra y la envía sin porqué. Ana no recibe su
  propio versículo para revisar; Bea no lo recibe de nuevo.

## Fuera del alcance

- La conversación en el versículo y el aviso al instante (entrega 4), que también cambia los pasos de una sola persona.
- Las alineaciones en el orden del español y «Ver el versículo completo» (pantalla 3 del boceto): alinear en teléfono
  y escritorio.
- #269, #270, #273, #274.

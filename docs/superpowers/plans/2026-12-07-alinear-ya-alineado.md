# Alinear, entrega 3a: un versículo que ya viene alineado se comprueba sin autora (#268)

Trabajo de Idiomas Puentes (repo `idiomaspuentes/taller`). Diseño de referencia: `INFORME.md` y
`boceto-alineacion-v2.html` de la carpeta de notas `alineacion-diseno/` (pantallas 3 y 8), y la entrega 2
(`2026-12-07-alinear-siguiente.md`, PR #271).

## Decidido (Abel)

- 4-12: decir «✓ Sí, está bien» en un versículo que llegó alineado cuenta como una revisión.
- 7-12 (#268): ese versículo se cierra con `minAgree` «Sí» de personas distintas (hoy 3), **sin autora**.
- El versículo que alinea alguien en Taller no cambia: su autora (quien toca «Terminé») y `minAgree − 1` revisiones.

## Alcance de este PR

Solo el #268. «Revisar con dos respuestas» para los versículos alineados en Taller (la cuadrícula compacta y las dos
respuestas también allí) queda para la entrega siguiente: aquí ese camino sigue con «De acuerdo / Propongo un cambio /
Tengo una objeción». Separarlos no obliga a hacer el trabajo dos veces: la barra de dos respuestas y la hoja de «No del
todo…» se escriben una vez, y la entrega siguiente solo amplía la condición que las muestra.

## Qué cambia para la persona

1. **Taller le da a comprobar** un versículo que ya viene alineado, como da uno para revisar: en orden, nunca uno que ya
   respondió. Varias personas pueden comprobar el mismo a la vez (hacen falta tres «Sí» distintos). Nadie lo reserva.
2. **La línea de arriba**: «Le toca comprobar Tito 1:4: ya viene alineado.»
3. **La pregunta**, sobre las cajas: «¿Cada palabra de Tito 1:4 está con la palabra del griego que traduce?» (o del
   hebreo).
4. **Dos respuestas**: «✓ Sí, está bien» (verde, una respuesta guardada) y «No del todo…».
5. **«No del todo…»** abre la hoja «¿Qué le gustaría decir?» (boceto, pantalla 8):
   - «Creo que va de otra manera» — mueve las palabras; el porqué es opcional. Se envía como propuesta.
   - «Tengo una duda» — la escribe (obligatoria). Se envía como objeción.
   - «Volver a la pregunta».
6. **Después de responder «Sí»**: «Su respuesta quedó guardada. Ahora lo revisan N personas más.» (N = `minAgree` menos
   los «Sí» que ya cuentan; «una persona más» con 1; «Con su respuesta, Tito 1:4 ya está listo.» con 0), y «Siguiente».
   La línea de arriba, si vuelve a él: «Ya respondió sobre Tito 1:4. Ahora lo revisan N personas más.»
7. **La tarjeta**: «Le toca comprobar 12 versículos que ya vienen alineados.» con el botón «Comprobar». Si también tiene
   versículos alineados en Taller por revisar: «Le toca revisar 14 versículos.» con «Revisar».

## Qué es «ya viene alineado» (puro, `src/domain/verseDeal.ts`: `arrivedAligned`)

Un versículo del paso compartido que cumple todo esto:

- todas sus palabras del borrador están alineadas (`verseComplete`);
- **nadie lo marcó nunca con «Terminé»** (ninguna marca `al-done:c:v`, con cualquier huella): si alguna vez se terminó,
  lo que tiene es trabajo de alguien en Taller (y un texto que cambió después sigue el camino de alinear);
- ninguna propuesta aceptada lo dejó como está (eso ya lo hace «terminado», con su autora);
- **nadie guardó alineación en él desde Taller** (ninguna marca `al-work:c:v`, ver abajo);
- nadie pidió volver a alinearlo (`realinear` pendiente) ni hay una corrección de su borrador abierta (`fixOf`). Una
  decisión abierta (un «No del todo…» enviado) no lo saca de «comprobar»: sigue para revisar mientras se conversa, como
  un versículo terminado en Taller, y nadie puede tomarlo para alinear;
- nadie lo tiene reservado ahora (una reserva viva es de quien lo está alineando).

**La marca `al-work:c:v`** (hallazgo de la revisión del plan): guardar no dejaba rastro en las decisiones. Si Ana movía
palabras de un versículo que llegó alineado, guardaba sin «Terminé» y su reserva caducaba (o la soltaba), el versículo
parecía «ya alineado» y su «Sí» contaba como independiente. Ahora, en el paso compartido, el primer guardado de una
persona en un versículo escribe, antes de las cajas, en su archivo de decisiones `al-work:c:v` (`status: approved`, con la huella de las cajas que va a guardar). Una
vez por persona y versículo, no en cada guardado. Si la marca no se puede escribir, no se guarda nada (revisión del
código: escrita después, un fallo la perdía sin aviso). Al revés no es atómico: si la marca se escribe y luego falla el guardado de las cajas (red, o choque con otra persona), la marca se queda; el versículo pasa al camino de siempre (alinear y «Terminé» con autora). Se pierde el atajo de los tres «Sí», no trabajo; se acepta (revisión del código, segunda vuelta). Desde entonces ese versículo es trabajo de alguien en Taller: se
alinea y se termina con autora, como cualquier otro. Lo guardado antes de este cambio no tiene marca; el TPL de Esdras
llegó hoy y nadie lo ha alineado en Taller, así que no hay casos viejos que se clasifiquen mal.

Un «Sí» que no cuenta (de alguien cuyo nivel no suma al mínimo, `countsForMinimum`) se guarda y no resta: N se calcula
con los «Sí» que cuentan (`tally.agree`). Un versículo acordado sigue abierto el tiempo de la ventana (`openUntil`),
como los demás; «ya está listo» es lo que ya dice hoy la línea (`al.turnAgreed`).

Una corrección del borrador (`redoAfter`) trae alineaciones viejas con palabras nuevas: el versículo no está completo y
sigue el camino de alinear, como pide el relevo.

## Cómo se guarda un «Sí» sin autora

**Igual que cualquier respuesta de revisión**, y nada más: una decisión `al:c:v`, `status: "approved"`, con la huella
de la alineación (`textHash`) en el archivo de decisiones de quien responde. No se escribe ninguna marca `al-done`.

Por qué alcanza: `reviewRound.tallyItem` cuenta las respuestas `approved` de la huella actual, una por persona, de
quienes `countsForMinimum`. Como el versículo no tiene `al-done`, `authorsOf` está vacío: ningún «Sí» es de autora, todos
cuentan como independientes, y el versículo queda acordado con `minAgree` «Sí» (`minIndependent` ≤ `minAgree` siempre).
`reviewRound.ts` no cambia. Lo que cambia es la vista: un versículo `arrivedAligned` cuenta como «listo para revisar»
(`ready = isDone || arrived`) para el modo, el reparto, la lista y la tarjeta.

Si la alineación cambia (una propuesta aceptada), la huella cambia: los «Sí» anteriores quedan viejos, y la versión
nueva tiene autora (quien la propuso) y sigue el camino normal.

## Qué guarda «No del todo…» sin nota

- **«Creo que va de otra manera» sin porqué**: una propuesta como las de hoy (`openAlignmentDecision`, `kind:
  "proposal"`) con `note: ""`. El archivo `checkings/proposals/…` guarda `note: ""`; la respuesta de quien propone
  (`al:c:v`, `status: "revise"`, `proposalId`) va sin `note`. La subtarea «Decidir» se abre igual; su texto y su tarjeta
  omiten la cita cuando no hay porqué. Solo la objeción sigue exigiendo nota (una duda sin escribir no dice nada).
  `editProposal` no cambia: solo edita propuestas que cambian el texto (de otras herramientas), que llevan porqué.
- La propuesta bloquea el acuerdo mientras el equipo decide (su respuesta `revise` está abierta), como hoy. Si se
  acepta, la nueva versión tiene autora; si se rechaza, la respuesta deja de contar (`settledProposalIds`) y el
  versículo vuelve a comprobarse.
- `aligners` de la decisión: vacío (nadie alineó en Taller). La decisión la ve el equipo, como hoy.

## Código

- `src/domain/verseDeal.ts`: `arrivedAligned(input)`; `DealVerse.arrived?`; `turnsOf` suma `check` por persona.
- `src/domain/taskProgress.ts`: `StepWork.turns[login].check` (opcional; los marcadores viejos siguen leyéndose).
- `src/domain/cardSituation.ts` (`dealtTurn`) y `src/components/cardWords.ts`: la línea y el botón de comprobar.
- `src/dcs/alignmentDecisionStore.ts`: nota opcional en propuestas.
- `src/components/AlineacionView.tsx`: `arrivedHere`, `ready`, la pregunta, las dos respuestas, la hoja, la línea de
  arriba, lo dicho al responder.
- `es.json` / `pt.json`: textos nuevos con `useT()`.

## Pruebas

- `npx tsc --noEmit -p .`; `verify:verse-deal` (nuevas: qué es «ya viene alineado», reparto, `check`),
  `verify:review-round` (nueva: tres «Sí» sin autora acuerdan; dos no), `verify:alignment-decision-store` (propuesta
  sin nota; objeción sin nota rechazada), `verify:card-situation` (la línea de comprobar), y las de siempre: `config`,
  `decoupling`, `templates`, `guide`, `touch-targets`, `screen-height`, `alignment-decision`, `my-work`.
- Mock con tres personas a 375 px y 1280 px: TIT sembrado ya alineado (las tres comprueban; el tercer «Sí» lo deja
  listo; «No del todo…» sin porqué se envía), y un versículo que alinea una de ellas sigue con autora y dos revisiones.

## Fuera del alcance

- La pantalla compacta y las dos respuestas para los versículos alineados en Taller (entrega siguiente).
- La conversación en el versículo y el aviso al instante (entrega 4).
- #269, #270.

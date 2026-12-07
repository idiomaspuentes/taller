# Alinear, entrega 2: «Taller le da el siguiente»

Trabajo de Idiomas Puentes (repo `idiomaspuentes/taller`). Diseño de referencia: `INFORME.md` de la carpeta de notas
`alineacion-diseno/` (plan de acción, punto 2, y decisiones 1–6). La entrega 1 (PR #254, #235) y «El borrador tiene un
error» (PR #262) ya están en `main`.

## Qué cambia para la persona

Hoy, en el paso compartido «Alinear y revisar» (`claimMode: pool`, `closing: consensus`), la persona ve dos pestañas
(«Alinear» / «Revisar»), 16 pestañas de versículos, y tiene que «Tomar este versículo», «Terminé» y «Soltar». Eso es lo
que confundió al equipo (3-12). Después de esta entrega:

1. **Al entrar, Taller le da un versículo** (solo a quien entra; nunca por adelantado ni a nombre de nadie):
   1. si tiene uno reservado a medio alinear, ese (es su trabajo empezado);
   2. si no, uno que terminó otra persona y le toca revisar (nunca uno que alineó ella);
   3. si no, uno libre para alinear, que queda reservado para ella al dárselo.
2. **Una línea arriba dice qué toca**: «Le toca alinear Tito 1:4», «Le toca comprobar Tito 1:4: ya viene alineado»,
   «Le toca revisar lo que alineó Ana», «Usted alineó Tito 1:4; ahora lo revisan otras personas», «Lo está alineando
   Bea», «Tito 1:4 ya está listo».
3. **Sin pestañas de modo ni «Tomar / Soltar»** en el camino normal. El modo sale del versículo: sin terminar →
   alinear; terminado → revisar.
4. **Sin salto solo.** Al tocar «Terminé» o responder, el versículo dice lo que pasó y aparece **«Siguiente»** (lleno).
   «Siguiente» pide el próximo, con la misma regla del punto 1, leyendo antes lo último de Door43 para no dar dos veces
   el mismo.
5. **Fin**, en lugar del versículo:
   - «Por ahora no hay versículos para usted. Cuando otra persona termine uno, Taller se lo dará para revisar.»
   - «Todos los versículos de Tito 1 están listos.» (todo acordado)
   - Con «Volver a Mis tareas».
6. **Escoger sigue siendo posible**, fuera del camino: la fila de 16 pestañas pasa a una línea «Versículo 4 de 16» que
   abre la lista con el estado de cada uno. Desde allí, un versículo libre ofrece «Alinear este versículo» y uno ajeno
   «Tomarlo yo» (como hoy). Tomar uno suelta el que tenía reservado.
7. **La reserva caduca a las 24 h** sin abrirlo. Cada vez que Taller se lo vuelve a dar, la reserva se renueva.
   Una persona tiene un solo versículo reservado a la vez.
8. **«Fuera por unos días»**: la coordinación (quien puede cerrar la ronda, `canConfirmForTeam`) lo marca desde «Más»
   en la herramienta, para cada persona sentada en el paso. Mientras tanto Taller no le da versículos, y su reserva
   queda libre al momento. Si entra, lo ve dicho, con «Ya estoy de vuelta». El mínimo de acuerdo (3) no cambia.
9. **La ventana de entrada** (`TaskIntro`), en este paso, explica en dos frases: «Su equipo se reparte los versículos
   del capítulo. Taller le da uno a la vez: unos para alinear y otros para revisar lo que alineó otra persona.»
10. **La tarjeta dice qué le toca** a cada persona: «Le toca revisar 3 versículos que alinearon otras personas»
    (botón «Revisar»), «Tiene un versículo a medio alinear» («Seguir alineando»), «Quedan 13 versículos por alinear»
    («Alinear»), o «Por ahora no hay versículos para usted» (pasa a «Esperando», sin botón lleno).

Un paso que es de una sola persona (no compartido) no cambia.

## Datos (nada nuevo en Door43, salvo marcas en los mismos archivos)

Todo va en los archivos de decisiones de cada persona (`checkings/…/<LIBRO>.<login>.decisions.json`, en la rama del
borrador), que ya guardan «Lo tomo» (`al-take:c:v`, `domain/verseTake.ts`).

- **Reserva**: la misma marca `al-take:c:v` con `took-from:<quien la tenía>`. Nuevo: `verseOwner(decisions, id, now)`
  deja de contar a la dueña cuya última toma tiene más de 24 h (también al ordenar tomas: una toma posterior a la
  caducidad vale aunque no diga de quién la tomó). Sin `now`, como hoy (las pruebas viejas no cambian).
- **Renovar**: Taller escribe otra toma de la misma persona (`took-from:<ella>`) cuando le vuelve a dar su versículo y
  la anterior tiene más de 1 h (no una escritura por cada visita).
- **Soltar al tomar otro**: antes de tomar uno nuevo, se escribe `released` en el que tenía, en la misma escritura
  (`appendMyDecisions`).
- **Fuera**: `al-away:<login>` con nota `until:<ISO>` (fuera) o `back` (de vuelta). Vale la última por fecha escrita
  por alguien que puede cerrar la ronda o, solo para `back`, por la persona misma. Por libro (es el archivo de
  decisiones del libro).
- **Tarjeta**: `StepWork` (en la marca de la subtarea) suma `free` (versículos libres por alinear) y
  `turns: { [login]: { review, own } }` de cada persona sentada. Lo escribe quien tiene la herramienta abierta (como
  hoy `done/total`), para todas las personas sentadas: todo lo que cambia esos números pasa en la herramienta.

## Código

Puro y probado (`scripts/verify-verse-deal.mts`, `npm run verify:verse-deal`):

- `src/domain/verseTake.ts`: `TAKE_HOURS`, `verseOwner(…, now?)`, `takenAt(…)` (desde cuándo es de su dueña).
- `src/domain/verseDeal.ts` (nuevo):
  - `dealNext(input)`: el índice y el tipo («resume» | «review» | «align») o la razón de no dar nada («away»,
    «nothing», «chapterDone»). Recibe funciones por versículo (`done`, `agreed`, `owner`, `authors`, `answeredBy`) para
    no depender de la vista.
  - `awayUntil(decisions, login, now, canMark)`.
  - `turnsOf(…)`: `free` y `turns` por persona.
- `src/domain/taskProgress.ts`: `StepWork.free`, `StepWork.turns`, y su lectura en `normalizeWork`.
- `src/domain/cardSituation.ts` + `src/components/cardWords.ts`: el estado «group» lee `turns`/`free`. Estado nuevo
  `groupWaits` (sección «waiting») cuando a la persona no le queda nada.
- `src/domain/verseDeal.ts`: `dealsVerses(step, catalog)`: paso compartido cuyo instrumento es la alineación
  (`launchUrl` con `step=alineacion`). Sin ids del proceso.

Vista (`AlineacionView.tsx`, solo con `shared`):

- `mode` sale del versículo; se quitan las pestañas de modo.
- La línea «qué toca» (`al-turn`), «Versículo N de M» con la lista (`Dialog`), «Siguiente», el fin, «Fuera por unos
  días» en «Más», «Ya estoy de vuelta».
- `placed` (el efecto de llegada) pasa a `deal()`.
- Ni `moveOnAfterAction` ni `saveAndNext` saltan solos en el paso compartido.
- `useStepWork` informa `free` y `turns` (las personas sentadas se leen con `stepSeated`).

Otros:

- `TaskIntro.tsx`: en un paso `dealsVerses`, «Cómo se hace» dice las dos frases.
- `processes/fcr.json`: `description` y `howTo` de los dos pasos «alinear» (TPL y TPS), es y pt, sin «Lo tomo».
- Textos en `es.json` y `pt.json` con `useT()`.

## Pruebas

- `npx tsc --noEmit -p .`, `verify:verse-deal` (nuevo), `verify:alignment-clash`, `verify:alignment-decision`,
  `verify:alignment-keep`, `verify:verse-correction`, `verify:card-situation`, `verify:config`, `verify:decoupling`,
  `verify:templates`, `verify:guide`, `verify:my-work`.
- Navegador contra el mock (puerto propio si el 8787 está ocupado), Tito 1 sembrado, tres personas a la vez (Ana, Bea,
  Carla) en puertos distintos, a 375 px y 1280 px:
  - las tres entran: cada una recibe un versículo distinto;
  - Ana termina el suyo; Bea toca «Siguiente» y recibe el de Ana para revisar; Ana, con «Siguiente», nunca recibe el
    suyo para revisar;
  - Carla no entra: no tiene nada reservado (nada a su nombre en los archivos);
  - una reserva de hace 25 h (fecha cambiada en el archivo del mock) queda libre;
  - la coordinación marca a Bea fuera: su reserva se libera y Bea, al entrar, lo ve.

## Fuera del alcance (van a issues)

- La decisión 1 (el «Sí» sobre un versículo que llegó alineado cuenta como revisión): es la entrega 3.
- Avisos al instante y presencia (entregas 4 y 6).
- Sumar a alguien de otro equipo cuando no quedan tres.

## Decisiones y aclaraciones (7-12, tras la revisión del plan)

**Abel:**
- «Fuera por unos días»: la coordinación elige 3 días, 1 semana o 2 semanas. Vence sola. Si la persona entra antes,
  ve «Ya estoy de vuelta».
- Al volver con un versículo a medio alinear, Taller le da ese primero.

**Mías:**
- **Autora** de un versículo, como hoy (`authorsOf`): quien marcó «Terminé» sobre la versión actual, o quien hizo la
  propuesta aceptada. Nadie revisa un versículo del que es autora.
- **«Le toca comprobar»** es el mismo alinear (no un cuarto tipo): la línea cambia cuando el versículo trae todas sus
  palabras alineadas y nadie lo marcó. «Terminé» funciona como hoy. Que el «Sí» cuente como revisión es la entrega 3.
- **Reserva**: solo cuenta en un versículo sin terminar. Un versículo terminado no reserva nada.
- **Reloj**: la vista toma `now` al leer de Door43 (al entrar, al pedir «Siguiente», al volver a leer). Así la reserva
  no caduca en medio del trabajo. Volver a entrar la renueva (si tiene más de 1 h).
- **Dos personas piden «Siguiente» a la vez**: se toma, se vuelve a leer, y si ganó otra persona se intenta con el
  siguiente candidato (hasta 3 veces). Si no se logra, «Otra persona tomó ese versículo; toque «Siguiente» otra vez».
- **Orden**: el versículo de número más bajo que cumpla. Entre los libres, primero el que la persona tenía (caducado y
  libre).
- **Fuera**: la marca la escribe quien coordina en su propio archivo de decisiones. Se cuenta si `canConfirmForTeam`
  dice que esa persona puede cerrar la ronda. La coordinación no se marca a sí misma.
- **Constantes**: 24 h de reserva, 1 h para renovar.
- **Personas sentadas**: la vista las lee con `stepSeated`. Solo quien está sentado informa la tarjeta (`reportStepWork`
  ya lo exige). Los números de los demás se actualizan cuando alguien abre la herramienta.

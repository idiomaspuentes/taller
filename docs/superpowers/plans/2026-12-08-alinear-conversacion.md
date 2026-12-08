# Alinear, entrega 4: la conversación en el versículo, con aviso al instante

Trabajo de Idiomas Puentes (repo `idiomaspuentes/taller`), sobre `main` con el #277 fusionado. Diseño de referencia:
`INFORME.md` («Decidido (Abel, 4-12)», punto 2; «Plan de acción», 4; «Trabajar juntos en línea», avisos) y
`boceto-alineacion-v2.html`, pantallas 9 y 16, de la carpeta de notas `alineacion-diseno/`.

## Decidido (Abel, 3-12 y 4-12)

- Un desacuerdo de alineación se conversa **en el versículo**, sin la subtarea «Decidir» con votos. El plazo queda solo
  como último recurso.
- **Decide primero quien alineó.**
  - Si toca «✓ Estoy de acuerdo con Bea», el cambio se aplica, y la tercera persona lo revisa como cualquier otro.
  - Si toca «Dejarlo como está», el versículo le llega primero a la tercera persona, que ve las dos formas y responde
    «Estoy de acuerdo con Ana / con Bea». Cuando dos de las tres coinciden, queda esa.
- **Al vencer el plazo, la coordinación no decide sola**: el versículo le llega primero, y su respuesta cuenta como la de
  una persona más.
- **El aviso llega al instante** a quien está en la app, con un evento de presencia, y por mención a quien no está. Sin
  el servidor de presencia, todo funciona igual.
- «Proponer la mía» (#235) lleva a la conversación.

## Decisiones consultadas a la encargada (8-12)

Las respuestas se anotan aquí antes de construir. Mi recomendación va entre paréntesis.

1. **Gana una forma con dos de tres** (por ejemplo, Ana la deja y Carla coincide con Ana). ¿El versículo queda acordado
   así, o hace falta el «Sí» de Bea? (Que quede acordado.)
2. **«Tengo una duda»**, sin otra alineación.
   - Quien alineó responde «Lo cambio yo», «Dejarlo como está» o «Escribirle a Bea».
   - La tercera persona responde «Pienso lo mismo que Bea» o «Estoy de acuerdo con Ana».
3. **Pasos de una sola persona**, en los planes viejos. (Siguen con la subtarea, y se abre un issue.)
4. **Versículo que ya viene alineado.** Nadie decide primero. Si gana la sugerencia, la revisa una persona más.

**Decidido (Abel, 8-12): «Sí, las cuatro».** Las cuatro recomendaciones quedan como están arriba. La 1 también resultó
necesaria en la prueba con el mock: si la minoría tuviera que volver a decir «Sí», el versículo le llegaba de nuevo y
podía reabrir la conversación sin fin. Por eso, cuando dos de tres deciden, quien quedó del otro lado cuenta como
acuerdo (`tallyTalk`, `agreed`). En la 4 queda la forma en la que coincidan dos personas.

## Lo que la sesión de afinación dejó abierto

- No hay PRs abiertos en el repo: no hay un «PR C» que choque.
- Las subtareas «Decidir» que ya están abiertas se cierran donde están; su código no cambia.
- Las otras herramientas no cambian y siguen abriendo su subtarea: la lectura grupal, la afinación, las sugerencias de
  fuera y «Corregir o comentar».

## Alcance

- Solo el **paso compartido** de alinear (`shared`). Allí, «No del todo…» y «Proponer la mía» abren la conversación en
  lugar de `openAlignmentDecision`.
- No se toca la mecánica de alinear ni el `usfm-relay-server`. El servidor ya reenvía cualquier mensaje `relay`, así que
  el evento nuevo vive solo en el cliente.
- El #274 (un versículo en conversación se sigue repartiendo) cae aquí y se cierra.

## Cómo se guarda (sin subtarea)

Se sigue el modelo de «El borrador tiene un error» (`verseCorrection.ts`).

- **La conversación** es un `ProposalFile` en `checkings/proposals/`, con `via: "talk"` y sin `issue`.
  - `kind: "proposal"` lleva `proposed`; `kind: "objection"` lleva `note`.
  - Lleva un campo nuevo, `aligners`: quién alineó la versión sobre la que se hizo. Esa persona decide primero; sin
    nadie, no decide nadie primero.
  - `isVerseCorrection` sigue mirando `via === "verse"`, así que no las confunde.
- **Las respuestas** van en el archivo de decisiones de cada persona, con `itemId: "al-talk:c:v"` y el `proposalId`:
  - `approved`: con quien sugirió («Estoy de acuerdo con Bea», «Pienso lo mismo»);
  - `rejected`: con lo que hay («Dejarlo como está», «Estoy de acuerdo con Ana»);
  - `revise` con `note`: solo un mensaje («Escribirle a…»). No es una postura.
  - Cuenta la última postura de cada persona. Quien sugirió está con lo suyo; si después elige lo que hay, la retira.
- **La respuesta abierta de quien sugirió** (`al:c:v`, `revise` o `rejected`, con `proposalId`) se guarda como hoy y
  bloquea el acuerdo mientras se conversa.
- **El resultado** es un `ResultFile` de siempre, escrito una sola vez, con `how: "conversacion"` y `agreed` (quienes
  coincidieron).
  - Si gana la sugerencia: `aceptada`, con `newHash`. Se aplica con `saveVerseAlignment` si el versículo sigue como
    estaba (`baseHash`); si cambió, queda `caducada`.
  - Si gana lo que hay: `mantenida`.
  - Si gana la duda: `realinear`. El versículo vuelve a alinearse, y se le da primero a quien lo tenía.
  - `settledProposalIds` y `realignFor`, que ya existen, hacen el resto.
- **Quién cierra:** la app de quien da la respuesta que hace coincidir a dos personas, justo después de guardarla. Un
  barrido al abrir termina un cierre que se cortó, como hace la corrección.
- **Lo acordado cuenta:** quienes coincidieron cuentan como «Sí» de la forma que quedó (`counted`).

## Lo puro: `src/domain/alignmentTalk.ts`

- `talkItemId`, `isTalk`, `openTalks` y `firstOpenTalk`.
- `talkStances(decisions, talk)`: la última postura de cada persona, con los mensajes aparte.
- `tallyTalk({ talk, decisions, levels, now })` devuelve:
  - `withTheirs` y `withCurrent`;
  - `decided: "theirs" | "current" | undefined`, que se da con dos personas que cuentan (`countsForMinimum`) del mismo
    lado, o cuando quien sugirió la retira;
  - `late`, al pasar `DECISION_DAYS` desde `createdAt`.
- `waitsOn(tally, login, { coordinators })` dice si la conversación le toca a esa persona:
  - nunca a quien sugirió, ni a quien ya tomó postura;
  - mientras quien alineó no responda, solo a esa persona;
  - después, a cualquiera del equipo;
  - con el plazo vencido, también a la coordinación.
- `alignmentChanges(before, proposed, draft, original)`: lo que cambia, en palabras, por palabra del borrador. Por
  ejemplo, «a» va con πίστιν en lo que hay y con κατὰ en la sugerencia.
- Pruebas: `scripts/verify-alignment-talk.mts` → `npm run verify:alignment-talk`.

## Reparto (`verseDeal.ts`)

- Se agrega `DealVerse.talk?: (login) => boolean`: la conversación espera a esa persona.
- `dealNext` da primero la conversación que la espera, antes que su propio versículo a medias: «antes que cualquier
  otro» (pantalla 9).
- **#274:** `toReviewBy` no da un versículo con la conversación abierta (`inTalk`) a quien no espera. `isFree` ya lo
  excluía.
- `turnsOf` cuenta `talk` por persona. La tarjeta lo dice primero: «Le espera una conversación en Tito 1» o «en N
  versículos», con el botón «Verla».

## Pantalla (`AlineacionView.tsx`)

1. **El versículo en conversación** (pantalla 9). Va en lugar de la pregunta y de las dos respuestas, en cualquier
   versículo con una conversación abierta del paso compartido:
   - **Título**, según quién mira:
     - quien alineó: «Bea sugiere otra alineación en Tito 1:1, que usted alineó»;
     - la tercera persona: «Bea sugiere otra alineación en Tito 1:1, que alineó Ana»;
     - quien sugirió: «Usted sugirió otra alineación en Tito 1:1»;
     - en una duda: «Bea tiene una duda sobre Tito 1:1».
   - **Lo que cambia, en palabras:** «Así está: «a» con πίστιν» / «Bea sugiere: «a» con κατὰ».
   - **Los mensajes**, con la inicial y el nombre.
   - **Debajo, una línea de quién decide ahora**: «Ana decide primero», o «Ahora lo decide la siguiente persona del
     equipo».
   - **Las respuestas, según quién mira:**

     | Quién mira | Lleno | Contorno | Enlace |
     |---|---|---|---|
     | Quien alineó (sugerencia) | «✓ Estoy de acuerdo con Bea» | «Dejarlo como está» | «Escribirle a Bea» |
     | Quien alineó (duda) | «Lo cambio yo» | «Dejarlo como está» | «Escribirle a Bea» |
     | La tercera persona (sugerencia) | «Estoy de acuerdo con Bea» | «Estoy de acuerdo con Ana» | «Escribir» |
     | La tercera persona (duda) | «Pienso lo mismo que Bea» | «Estoy de acuerdo con Ana» | «Escribir» |
     | Quien sugirió | — | «Dejarlo como está» (la retira) | «Escribir» |

     Las respuestas no se le muestran a quien la conversación todavía no espera. Esa persona ve la línea de quién decide
     ahora, y «Escribir».
   - **«Escribir…»** abre un campo y «Enviar». El mensaje se guarda en el versículo y avisa a los demás.
   - **Después de responder:** una línea con lo que pasó («Quedó la de Bea. Ahora lo revisa una persona más.») y
     «Siguiente».
2. **«No del todo…» → «Creo que va de otra manera» o «Tengo una duda»**, y «Proponer la mía», van a `openVerseTalk` en
   lugar de `openAlignmentDecision`. La línea de después dice: «Su sugerencia quedó en Tito 1:2. Ana la verá primero.»
3. **El aviso que no interrumpe** (pantalla 16). Hay una conversación que espera a esta persona en otro versículo, o un
   mensaje nuevo en una suya:
   - arriba de las cajas sale una línea: «Bea sugiere otra alineación en Tito 1:1. Taller se la muestra al terminar este
     versículo.», con «Verla»;
   - sale de lo que la pantalla ya leyó, así que funciona igual sin presencia (al abrir y con «Siguiente»);
   - con presencia, llega en segundos.
4. **La lista de versículos** dice «En conversación», como hoy (`openFor`).

## El aviso al instante

- `PresenceEvent` suma `{ type: "taller:talk"; item: "al-talk:c:v" }`, y `connectPresence` lo deja pasar.
- `AlineacionView` usa `usePresence`:
  - la sala es `presenceRoom` del repositorio del texto, con la clave `al:<paso>:<libro>.<capítulo>`;
  - el foco es el versículo, con «alineando» o «revisando».
- **Se anuncia** al abrir una conversación, al tomar postura, al escribir un mensaje y al cerrarla. También se anuncia
  `taller:answered` tras «Terminé» y tras un «Sí», para que «Siguiente» tenga lo último.
- **Al recibirlo**, la pantalla vuelve a leer las decisiones y las propuestas, sin recargar el borrador. Si un cierre
  cambió la alineación, recarga todo, salvo que haya algo sin guardar.
- **Por mención:** un comentario en la subtarea del paso (`commentOnIssue` + `refComment`). El texto está en es y pt, y
  se escribe en el idioma de quien lo envía, como ya hace `al.doneAgainSaid`. Se manda:
  - **al abrir:** a quien alineó (o, si no hay nadie, a quienes están en el paso, menos quien sugirió);
  - **al dejarlo como está:** a quienes están en el paso y no han tomado postura;
  - **con un mensaje:** a quienes ya tomaron parte;
  - **al cerrarse:** a quienes tomaron parte. Si queda aceptada o como está, también, en otro comentario, a quienes
    están en el paso y ahora tienen que revisar el versículo: no tomaron parte ni cuentan como acuerdo, y, si quedó
    como está, no le habían dicho «Sí» a esa forma (#280);
  - **al vencer el plazo:** una vez, a la coordinación. Lo manda solo la app que crea el archivo
    `checkings/proposals/<LIBRO>.<c>-<v>.<id>.late.json`, que nadie más puede crear (#280). Esa app deja también la
    marca `al-talk-late:c:v` en su archivo.

## Textos

Las claves nuevas `al.talk*` van en `es.json` y `pt.json`. «Escribirle a …» es la misma fórmula en todas partes.

## Pruebas

- `npx tsc --noEmit -p .`
- Los `verify:*`:
  - nuevos: `alignment-talk`;
  - con casos nuevos: `verse-deal` (la conversación primero y el #274) y `card-situation`;
  - los demás: `alignment-decision`, `alignment-decision-store`, `review-round`, `config`, `decoupling`, `templates`,
    `guide`, `touch-targets`, `screen-height`.
- En el mock, con Tito sembrado y Ana, Bea y Carla, a 375 px y a 1280 px:
  1. Ana alinea un versículo y toca «Terminé».
  2. Bea dice «No del todo…» → «Creo que va de otra manera» y mueve una palabra.
  3. Ana recibe ese versículo primero con «Siguiente».
  4. Primero toca «Dejarlo como está»: a Carla le llega primero, toca «Estoy de acuerdo con Bea», y la sugerencia se
     aplica.
  5. En otro versículo, Ana acepta, y Carla lo revisa.
  6. Se repite con dos pestañas y el relay local: Ana ve la línea de la pantalla 16 sin recargar.
  7. Se repite sin `VITE_PRESENCE_URL`: llega al tocar «Siguiente».
  8. Un versículo vencido (`?mockHoursAhead=80`) le llega a quien coordina.

## Fuera de alcance (va a issues)

- Los pasos de una sola persona, si se confirma la pregunta 3.
- La conversación en las otras herramientas.
- «Mirar en vivo» (su propia entrega).

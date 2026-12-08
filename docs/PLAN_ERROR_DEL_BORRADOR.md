# Plan: «El borrador tiene un error», primer PR

*Diseño aprobado por Abel el 4-12-2026 y completado el 7-12 (`DISENO-error-borrador.md` y su boceto, en las notas de la
sesión de diseño de la alineación). Issue de los renglones y las notas: idiomaspuentes/taller#259. Trabajo de Idiomas
Puentes: lo escribe, lo prueba y lo revisa Claude.*

## Qué entra en este PR

- **E1, la puerta.** «El borrador tiene un error» al pie del banco, en lugar de «Corregir o comentar». Cuando el banco
  está vacío y queda una caja del original sin palabra, la línea de ayuda lo dice y nombra la puerta. Al revisar, la
  misma puerta es un enlace discreto debajo de las respuestas.
- **E2–E3, la hoja.** El original arriba, con la palabra de la caja vacía marcada, y el ULT (o UST) a un toque. Debajo
  está el campo del versículo de la fase 1:
  - un campo por renglón en un poema (`VerseLines`), donde Enter parte el renglón y hay «Añadir renglón»;
  - las notas al pie se ven debajo y se conservan;
  - debajo, lo que Taller encuentra (`HelpChecksHint` en modo `quiet`) y las pistas del versículo (`Hints`).

  Al cambiar el texto aparecen lo que cambia (lo añadido subrayado, lo quitado tachado), cuántas palabras habrá que
  alinear, el motivo y «Explicar más (opcional)». Debajo se dice quién lo verá y qué regla la cierra. Hay un solo botón
  lleno, «Guardar la corrección».
- **E4, de vuelta a alinear.** El versículo se alinea sobre el texto corregido. Las palabras nuevas llegan marcadas al
  banco y lo ya alineado se conserva. Una línea tranquila dice «Usted corrigió el borrador. Añadió «de Dios». El equipo
  lo verá aquí. Ver o cambiar».
- **E5, primer paso de la revisión de hoy.** Quien revisa un versículo con una corrección abierta responde primero
  sobre el borrador. Ve antes, ahora, el original y el porqué, y responde «✓ Estoy de acuerdo» o «No del todo…». Abajo
  se nombra a quienes ya están de acuerdo. Después revisa la alineación como siempre.
- **La regla de cierre** y **rehacer al aceptar** (abajo).
- **La marca «corrección abierta»** en las tareas que se rehacen al aceptar (Frases con nota y Palabras clave, en
  `AfinacionView`). La tarea no se bloquea: la marca solo avisa que el texto del versículo puede cambiar.

## Qué no entra (llega con las entregas 2–4 o en otro PR)

- E6 tal como está en el boceto, con la pregunta de la alineación en dos pasos numerados («2 de 2»), llega con la
  entrega 3. Aquí, después de E5, se ve la revisión de hoy, con «2 de 2 · La alineación» como encabezado.
- E7 completo. «Tengo una duda» supone la conversación en el versículo (entrega 4) y aquí no aparece. «No del todo…»
  ofrece dos cosas:
  - «Lo corregiría de otra manera»: abre la misma hoja con el texto de la corrección;
  - «Prefiero el texto de antes»: pide el porqué y lo guarda como respuesta.
- E8 (la línea de arriba para todo el que entra a la herramienta) llega con la entrega 2. Aquí la corrección se ve en
  el versículo, para quien lo abre, y en la marca de su pestaña.
- E9 (la pantalla al cerrarse). Aquí se avisa con un mensaje (`announce`) a quien la cierra. La pantalla para quien
  corrigió queda para otro PR.
- La coordinación ve en su tarea las correcciones vencidas sin 3 de acuerdo (en «Mis tareas»): queda para otro PR.
  Aquí, quien coordina las ve como cualquiera que entra a la herramienta, y su respuesta cuenta igual.
- El editor de la fase 1 no se toca. El campo nuevo (`VerseField`) se arma con las mismas piezas (`VerseLines`,
  `verseNotes`, `HelpChecksHint`, `Hints`) y con las mismas reglas de forma (`verseShape`). Pasar el editor de la fase 1
  a `VerseField` queda en #259.
- La lectura en grupo y las listas de comprobación siguen con `CorrectionSheet`, como dice el diseño. (8-12: ninguna pantalla la usaba ya y se borró; las correcciones de Frases con nota y Palabras clave usan `VerseField`, #259.)

## Datos (cambia el formato; lo revisan dos peces dorados)

Todo vive en el repositorio del texto (`es-419_glt`/`…_gst`, la rama del borrador grupal) y no se abre ninguna
subtarea.

1. **La corrección** es un `ProposalFile` (`checkings/proposals/<LIB>.<c>-<v>.<id>.proposal.json`). Sus campos nuevos
   son opcionales, así que los archivos viejos se leen igual:
   - `via: "verse"`: vive en el versículo. No tiene `issue`.
   - `resource`: `tpl` o `tps`, para pedir que se rehaga lo que dependía del texto.
   - `lines: true`: `oldText` y `newText` van en renglones (`\n`), tal como los dejó la persona.
   - `reasons`: los motivos tocados (`CorrectionReason[]`). `note` es lo que escribió; puede quedar vacío.
   - `versions`: los ajustes, `[{ by, at, newText, reasons, note, oldText? }]`, del más viejo al más nuevo. La
     **versión vigente** es el último ajuste o, si no hay ajustes, la corrección tal como se guardó (`by`, `newText`,
     `reasons`, `note` del archivo). Su autor es el `by` de esa versión. `newText`, `reasons` y `note` del archivo
     **siempre repiten la versión vigente**, para que quien lea el archivo sin saber de ajustes lea lo vigente.
     `oldText` en un ajuste: el ajuste se hizo sobre otro texto del borrador (cambió mientras tanto), y desde ahí es lo
     que la corrección cambia.
   - `proposed`: la alineación sobre `newText`. Mientras la corrección está abierta, quien alinea el versículo guarda
     aquí sus enlaces y no en el borrador. La regla de choque es la del borrador: se guarda con la huella de los
     enlaces tal como se abrieron, y si el archivo tiene otros, no se escribe y se ofrece lo mismo que hoy
     (`AlignmentClash`). El archivo se escribe con su `sha`, y si cambió solo por otra cosa (una respuesta no lo toca;
     un ajuste sí), se lee y se vuelve a intentar. Un ajuste del texto pasa los enlaces a las palabras que siguen
     (`groupsAfterTextEdit`).
   - `oldText`: el texto del versículo cuando se guardó la corrección. **Sirve para saber si el borrador cambió por
     otro lado**: se compara con el texto de ahora (`sameText`). `baseHash` (la huella de la alineación) se guarda como
     hoy, como registro, y no se usa para eso.
   - El plazo no se guarda: se deriva de `createdAt` (`correctionDeadline`). Se mide con el reloj de quien abre la
     herramienta, como las decisiones de hoy.
2. **Las respuestas** van en el archivo de decisiones de cada persona (`checkings/decisions/<LIB>.<login>.decisions.json`,
   `appendMyDecision`), así que dos personas nunca escriben el mismo archivo:
   - `itemId: "fx:<c>:<v>"` y `proposalId: <id>`;
   - `status: "approved"` (Estoy de acuerdo) o `"rejected"` (Prefiero el texto de antes, con `note`);
   - `textHash`: la huella de la versión respondida (`correctionVersionHash(newText)`). Un acuerdo con una versión
     anterior ya no cuenta, y esa persona vuelve a ver la pregunta. Un «Prefiero el texto de antes» no se compara con
     la versión: cuenta hasta que su autora lo cambie, aunque la corrección se ajuste (decisión 8 del diseño).
   - Estas respuestas no se mezclan con las de la alineación: `tallyItem` y `summarizeRound` cuentan solo los
     `itemId` `al:`, así que no ven los `fx:`.
3. **El cierre** es un `ResultFile` (`….result.json`), escrito una sola vez por el primero que lo cierra:
   - `outcome: "aceptada"` y `how: "consenso"` (o `"plazo"`, si se cerró al vencer);
   - `outcome: "rechazada"` y `how: "retirada"`, cuando quien la hizo la retira;
   - `agreed`: quiénes estuvieron de acuerdo;
   - `newHash`, como hoy.

## La regla de cierre (`tallyVerseCorrection`, en `src/domain/verseCorrection.ts`, pura)

- **De acuerdo:** quien escribió la versión vigente, más quienes respondieron «Estoy de acuerdo» a esa versión. Cuentan
  solo las personas con un nivel que cuenta para el mínimo (`countsForMinimum`), con los niveles del equipo de la tarea.
- **Independientes:** las que están de acuerdo, menos el autor de la versión vigente y quienes alinearon el versículo.
- **En contra:** la última respuesta de cada persona a esta corrección, si es «Prefiero el texto de antes».
- **Se cierra enseguida** cuando hay al menos `minAgree` de acuerdo y `minIndependent` independientes, y nadie está en
  contra.
- **Al vencer el plazo** (`DECISION_DAYS` = 3 días desde que se guardó; el plazo no se reinicia con un ajuste) se cierra
  con `minAgree` y `minIndependent`, aunque alguien esté en contra. Esta es la parte nueva de Abel: `tallyDecision` no
  la tiene.
- Si al vencer no se llega, sigue abierta (`state: "plazo"`) y la ve cualquiera que entra. Nunca la decide una sola
  persona.
- Antes del plazo, un solo «Prefiero el texto de antes» impide el cierre hasta que venza o su autora cambie su
  respuesta. Es lo que dice la regla («si todos están de acuerdo»).
- `minAgree` y `minIndependent` son los del paso, como hoy (3 y 2 en el FCR). Un equipo con menos de tres personas
  que cuenten no llega solo, como hoy. Ahí la coordinación suma a alguien (decisión 4 del informe), y esa persona entra
  y responde.
- **Quienes alinearon** son los mismos de hoy (`authorsAt`), es decir, quienes marcaron «Terminé» sobre la huella del
  versículo tal como se ve. Mientras la corrección está abierta esa huella se calcula sobre `newText` y `proposed`.
- Puede ajustar cualquiera del equipo, desde «No del todo… → Lo corregiría de otra manera» (o quien la hizo, desde
  «Ver o cambiar»). **Retirarla solo puede quien la hizo** (el `by` del archivo).

**Quién la cierra.** El primero que abre la herramienta (o responde) después de cumplirse la regla. Antes de escribir
nada se lee si ya hay un `ResultFile`; si lo hay, no se escribe otra vez. Si el texto del versículo en el borrador ya no
es `oldText`:
- si ya es `newText`, alguien la aplicó: se escribe el resultado y nada más;
- si es otro, la corrección no se aplica. Quien la hizo ve «El texto cambió mientras tanto; revise su corrección», y la
  puede cambiar (el ajuste toma el texto de ahora como `oldText`) o retirar. Los demás no la responden mientras tanto.

## Aplicar al aceptar, y rehacer

`closeVerseCorrection` (`src/dcs/verseCorrectionStore.ts`). Se puede repetir sin daño: si una escritura falla a mitad,
el siguiente que entra la termina. Cada paso mira primero si ya está hecho.

0. Si ya hay `ResultFile`, no hace nada.
1. `saveCorrection` con `lines: true` (nuevo), solo si el texto del versículo todavía no es `newText`. Los `leads`
   del texto fuente (`verseLeads` del ULT/UST) dan la marca de un renglón que el versículo no tenía; los calcula la
   herramienta y van en la corrección al guardarla (`leads`). El texto se escribe en los renglones que la persona dejó, con las marcas
   del versículo y las del texto fuente para los renglones nuevos (`leads`), y conserva las notas al pie. Sin `lines` se
   reparte como hoy (`flat`). Se guarda en el registro de correcciones con los motivos y `from` de quien la hizo.
2. `saveVerseAlignment` con `proposed`, si hay enlaces y el borrador no los tiene ya.
3. El `ResultFile` (`writeNewFile`: si otro lo escribió primero, queda el suyo).

La huella del versículo en el borrador después de aceptar debería ser la que tenía abierto (`newText` con
`proposed`), y entonces el «Terminé» y las respuestas sobre la alineación siguen valiendo. La prueba lo comprueba. Si
algún día no coincide, el versículo vuelve a pedir «Terminé», que es lo que pasa hoy tras cualquier corrección: no se
pierde nada.
4. `askRedoAfterCorrection` con `{ resource, chapter, from, to, by, changedBy, changedIn, decided: true }`: pide de
   nuevo las tareas con `redoAfter` del paquete (Frases con nota, Palabras clave, Alinear, armonizar y Validar) que ya
   habían entregado ese versículo. Va al final y sin deshacer nada si falla: el texto ya está en el borrador, y lo que
   no se pudo pedir se dice con un aviso. Nunca se pide al guardar la corrección, solo al aceptarse (Abel, 7-12).

**Retirar** (solo quien la hizo, o quien escribió la versión vigente): el texto del borrador no cambió. Los enlaces
que se hicieron mientras tanto sobre las palabras que siguen se pasan al texto de antes
(`groupsAfterTextEdit(proposed, newText, oldText)`) y se guardan en el borrador. Las palabras nuevas pierden los suyos.
Se escribe el `ResultFile` con `how: "retirada"`. La huella del versículo cambia, así que el «Terminé» que se hizo sobre
el texto corregido ya no vale: el versículo vuelve a contarse como por alinear o por marcar (`textChanged`, «↺»),
como pide el diseño.

**Las decisiones con subtarea que ya están abiertas** siguen igual: `closeAlignmentDecision`, su conversación y sus
votos no cambian. Solo dejan de abrirse nuevas desde la alineación por el camino del texto.

## La herramienta de alinear (`AlineacionView`)

- Al cargar se leen las correcciones abiertas (`loadProposalFiles` ya lo hace) y las respuestas (`fx:` en los archivos
  de decisiones). Un versículo con una corrección abierta y vigente se muestra con `newText`:
  - sus palabras (`tokensFromText`) y sus enlaces (`proposed`);
  - guardar sus enlaces escribe `proposed` en el archivo de la corrección, no en el borrador;
  - «Terminé» marca la huella de ese texto con esos enlaces, que es la misma que tendrá el borrador al aceptarse.
- La pestaña del versículo dice «Corrección abierta» (✎).
- **Quien corrigió**, en «Alinear», ve E4.
- **Quien revisa**, en «Revisar», ve E5 antes que la pregunta de la alineación, si no respondió la versión vigente y
  no es su autor.
- Quien alinea y no hizo la corrección ve una línea tranquila, «Ana corrigió el borrador de este versículo. Verla», que
  abre E5.
- «Propongo un cambio» pierde su campo de texto: se mueven las cajas, y el texto se corrige por la puerta.
- `CorrectionSheet` sale de esta herramienta, y con él «Pedir al grupo» (no se abren más subtareas desde la
  alineación). Las decisiones abiertas de antes se siguen mostrando como hoy.
- **Auto-cierre:** después de cargar, y después de cada respuesta, las correcciones que cumplen la regla se cierran
  (una sola vez por carga) y se vuelve a leer el capítulo.

## Lo que decidí yo (Abel no lo decidió)

Visibles:
1. «No del todo…» ofrece solo dos opciones mientras no hay conversación: «Lo corregiría de otra manera» y «Prefiero el
   texto de antes» (con su porqué). «Tengo una duda» llega con la entrega 4.
2. Desde la alineación ya no se puede dejar un comentario sin texto nuevo («Pedir al grupo»). El diseño lo manda a
   «Tengo una duda», que todavía no existe. Durante ese tiempo, quien alinea y tiene una duda sin cambio de texto usa
   la conversación de la tarea.
3. La corrección se retira con «Retirar la corrección», dentro de «Ver o cambiar», y solo puede hacerlo quien la
   escribió. Es la única forma de que no se acepte. El diseño dice «si no se acepta» pero no dice cuándo.
4. La señal de E1 sale solo cuando el banco está vacío y queda alguna caja sin palabra, y nombra la primera de esas
   cajas. Un artículo griego sin traducción también la enciende: por eso es una línea de ayuda y no un aviso.
5. La marca en las otras herramientas es una línea bajo la referencia del punto: «Hay una corrección abierta de este
   versículo; el texto puede cambiar». No bloquea nada.
6. El motivo «Falta o sobra algo» se agrega a los motivos (`missing`). La hoja nueva no ofrece «Gramática». Las otras
   hojas siguen igual, y los registros viejos con `grammar` se leen como siempre.

Sin efecto visible:
7. El cierre al vencer también pide `minIndependent`, igual que antes del plazo («solo cambia el cierre al vencer»).
8. La versión vigente cuenta como acuerdo de su autor. Si otra persona la ajusta, quien corrigió primero vuelve a ver
   la pregunta.
9. Si dos personas cierran a la vez, el resultado se escribe una sola vez (`writeNewFile`), y aplicar el mismo texto dos
   veces no cambia nada (`saveCorrection` no escribe si el libro queda igual).

Tras la revisión de los peces dorados:
10. Si dos personas guardan a la vez una corrección del mismo versículo, gana la más antigua (`firstOpenCorrection`):
    todas las pantallas muestran la misma, y la otra se ve como ajuste al volver a guardar.
11. Los acuerdos valen para una redacción **con sus renglones** (`correctionVersionHash`). Una corrección que solo
    mueve un renglón es una corrección, y al aceptarse el versículo queda en los renglones que dejó la persona.
12. Se cierra solo la redacción que el equipo aceptó: si alguien la ajustó mientras tanto, no se aplica nada
    (`ajustada`) y la pregunta vuelve con el texto nuevo.
13. Una corrección que ya está en el borrador (un cierre que se cortó a medias) no se puede retirar: se termina en la
    siguiente visita. Una corrección cerrada no se ajusta ni se realinea desde una pantalla abierta antes del cierre.
14. Si el borrador del versículo cambió por otro lado, la corrección deja de mostrarse en la herramienta y cualquiera
    puede corregir de nuevo desde el texto como está; quien la escribió ve «Ver o cambiar» para rehacerla.
15. Una corrección del borrador aceptada cambia el texto, no quién lo alineó: por sí sola no da por terminado el
    versículo. Sí lo termina el «Terminé» que alguien dio sobre la corrección, con su texto y sus enlaces.

## Pruebas

- `npm run verify:verse-correction` (nueva), con un Door43 falso en memoria como `verify:alignment-decision-store`:
  - la regla: enseguida, con alguien en contra, al vencer con y sin 3, independientes, ajuste que deja viejos los
    acuerdos, «en contra» que se conserva, niveles que no cuentan;
  - abrir, alinear sobre `proposed`, responder, cerrar: un versículo de poema (`\q1`/`\q2`) alineado, cambiando una
    palabra y un salto de renglón; un versículo con una nota al pie, alineado. Después de las dos escrituras, los
    renglones son los que dejó la persona, la nota sigue, las palabras que no cambiaron siguen alineadas, y el resto
    del libro queda igual byte a byte (#259);
  - el `ResultFile` se escribe una vez, y rehacer se pide una vez y solo al aceptar;
  - retirar: el borrador no cambia de texto y los enlaces de las palabras que siguen pasan al texto de antes;
  - texto cambiado por otro lado: no se aplica; un ajuste sobre el texto nuevo sí;
  - un cierre que se cortó tras escribir el texto se termina en la siguiente visita sin escribir dos veces;
  - la huella después de aceptar es la del versículo abierto;
  - un `ProposalFile` viejo (con `issue`, sin `via`) no se toma como corrección en el versículo.
- `verify:config`, `verify:decoupling`, `verify:alignment-decision`, `verify:alignment-decision-store`,
  `verify:usfm-poetry`, `verify:usfm-notes`, `verify:redo-after-correction`, `verify:ui-copy` y `npx tsc --noEmit -p .`.
- **En el navegador**, contra un mock propio (puerto libre, `MOCK_SEED_BOOK=TIT`), a 375 px y en escritorio, con tres
  personas (ana, bea, carla):
  1. Ana corrige Tito 1:1 (E1–E4).
  2. Bea responde (E5) y revisa.
  3. Carla responde, y la corrección se acepta.
  4. Se mira el borrador y lo que se pidió de nuevo.

  Además, un versículo de poema y uno con nota al pie (Jonás 2, `MOCK_SEED_BOOK=JON`). Al final, la lista de
  `FILOSOFIA_DE_DISENO.md`.

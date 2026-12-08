# Trabajar juntos en línea (entrega 6 de alinear)

Encargo: que el equipo vea quién más está en el capítulo, pueda mirar en vivo a quien alinea, y reciba el siguiente
versículo sin recargar. Es para la reunión semanal en línea, pero vale cualquier día: si dos personas están en el mismo
capítulo a la vez, se ven. Fuentes: `alineacion-diseno/INFORME.md` («Trabajar juntos en línea», «Que se entienda sin
guía») y el boceto v2, pantallas 12 a 16.

## Lo que no cambia

- **Las reglas del paso.** Cada versículo lo alinea una persona y lo revisan otras dos. Mirar no cuenta como revisar.
- **Lo que vale es lo guardado en Door43.** El servidor de presencia no guarda nada: solo dice quién está y reenvía
  avisos. Sin él (sin `VITE_PRESENCE_URL`, sin señal, o si rechaza la conexión), la herramienta funciona como hoy, y
  la línea de personas no aparece.
- **El `usfm-relay-server` publicado no cambia.** Reenvía cualquier mensaje `relay` a los demás de la sala, y tira los
  de más de 4096 bytes (`MAX_MESSAGE_BYTES`). Lo que se manda está pensado para caber.
- **La mecánica de alinear** y el reparto de «Siguiente» (`verseDeal.ts`), salvo el punto 5.

## Qué se hace

1. **Dónde está cada persona (foco).** Con `usePresence` y `presenceRoom`, como ya lo hace la entrega 4: la sala es la
   del paso de alinear del capítulo (`al:<paso>:<libro>.<capítulo>`). El foco es el versículo:
   - «alineando» (`writing`): alinea un versículo que tiene reservado;
   - «revisando» (`viewing`): comprueba o revisa, también mientras mueve palabras para sugerir otra alineación (hoy
     eso contaba como `writing`; así nadie lo mira ni lo cuenta como «alineando»);
   - «mirando» (`watching`, nuevo): mira en vivo el versículo de otra persona. A quién mira se deduce de quién está
     «alineando» ese versículo; si ya nadie lo está, la hoja dice «Está mirando Tito 1:3»;
   - sin foco: está en la pantalla «Por ahora no hay versículos para usted» o en «capítulo listo».
   `PresenceFocus.doing` suma `watching`. Un cliente viejo no lo reconoce y lo toma como «sin foco»: no se rompe nada.
2. **Pantalla 12: una sola línea.** Arriba del versículo, y también en la pantalla de «nada por ahora»: «Ana y Bea
   también están en Tito 1», con sus iniciales y «Ver qué hacen». Aparece solo si hay alguien más en la sala.
   Con tres o más: «Ana, Bea y Carla…»; con más de tres, «Ana, Bea y 2 más…».
3. **Pantalla 13: «Ahora en Tito 1».** Al tocar la línea se abre una hoja con una fila por persona: su nombre y qué
   hace («Está alineando Tito 1:3», «Está revisando Tito 1:1», «Está mirando a Ana», «Está esperando un versículo»).
   Solo quien alinea tiene «Mirar»: mirar a quien revisa no enseña nada que no esté ya guardado. Debajo, «Desde aquí
   solo se mira; su trabajo sigue en Tito 1:4» y «Volver a Tito 1:4», discreto.
4. **Pantalla 14: mirar en vivo, solo para leer.**
   - Título «Mirando a Ana alinear Tito 1:3», y «Lo que Ana alinea aparece aquí al momento».
   - Las cajas de Ana con `AlignmentBoxes` (las mismas de revisar), sin nada que tocar salvo el léxico. Las que acaban
     de cambiar, en verde.
   - Abajo, «Volver a Tito 1:4» (lleno) y «Escribirle a Ana».
   - Mientras mira, su propio versículo queda como estaba, también lo no guardado. Mirar no guarda nada.
   - Si Ana termina, sale «Ana terminó Tito 1:3»; si se va o cambia de versículo, «Ana ya no está alineando Tito 1:3».
     En los dos casos queda solo «Volver a Tito 1:4».
   - **Cómo llega lo que Ana hace.** Un evento nuevo, `taller:boxes`, con el versículo, una firma corta del texto del
     borrador y las cajas como índices (`"0.1-3;2-4.5"`: palabras del original, guion, palabras del borrador). Ana lo
     manda solo si alguien la mira: al aparecer alguien mirando su versículo y con cada cambio (agrupados cada 250 ms).
     Quien mira lo dibuja con su propia copia del versículo, sin guardarlo. Ana se entera de que la miran por la
     presencia (alguien con foco `watching` en su versículo); como el servidor no guarda nada, Ana vuelve a mandar
     las cajas al aparecer alguien nuevo mirando y cada 20 s mientras la miren, así llega también quien entra tarde.
   - **Formato.** `sig`: FNV-1a de 32 bits (hex) de las palabras del borrador unidas por espacio, más el número de
     palabras del original. `links`: un grupo por `;`, y en cada grupo los índices del original separados por `.`,
     un `-`, y los del borrador (`"4.5-"` es una caja unida sin palabras). Al recibir se descarta el mensaje entero si
     algún índice no es un entero dentro del versículo. `seq`: la hora de quien manda; se ignora uno más viejo que el
     último recibido de esa persona. `big: true`: no cupo y va sin `links`. El servidor no devuelve el mensaje a
     quien lo manda.
   - **`taller:boxes` no lanza lecturas de Door43.** Hoy cualquier evento llama a `readSoon()`; solo lo harán
     `taller:answered` y `taller:talk`. «Ana terminó Tito 1:3» se queda hasta que se toque «Volver». Si la firma del texto no coincide (Ana
     cambia el texto al sugerir), se queda con lo guardado y lo dice. Un versículo hebreo largo cabe de sobra: unas 40
     cajas son unos 400 bytes. Si alguna vez no cabe, se manda sin cajas y quien mira ve lo guardado.
   - Antes del primer evento se ven las cajas guardadas en Door43.
5. **Nunca dos alineando el mismo versículo.** La reserva de Door43 ya lo asegura (`verseTake`: gana la que se escribió
   primero). Se suma, con presencia: «Siguiente» no da para alinear un versículo en el que otra persona está ahora
   «alineando», aunque su reserva haya caducado (24 h con la pantalla abierta). Tras reservar se avisa a la sala
   (`taller:answered`), para que los demás lo sepan sin esperar a su próximo «Siguiente».
6. **Pantalla 15: el siguiente llega solo.** En «Por ahora no hay versículos para usted», cuando llega un aviso (Ana
   tocó «Terminé», alguien soltó un versículo) se vuelve a leer, y si ahora hay algo para esta persona la pantalla
   cambia sola: «Tito 1:3 está listo para revisar · Ana acaba de terminarlo», con «Revisar Tito 1:3». Para alinear:
   «Tito 1:5 está libre para alinear», con «Alinear Tito 1:5». No salta sola al versículo (regla de la lista «se
   entiende sin guía»): el botón pide el siguiente como «Siguiente», con lo recién leído. Sin presencia, llega igual
   con «Buscar de nuevo».
   - Con cada aviso se leen también las alineaciones guardadas por los demás (un archivo del borrador), no solo
     mientras se espera: antes, un versículo que Ana terminó seguía «Lo está alineando Ana» en la lista de Bea hasta
     recargar la página. No se tocan los versículos con trabajo sin guardar aquí, el de una propuesta o una objeción
     abierta, ni el que muestra su corrección.
7. **Pantalla 16** ya está desde la entrega 4 (la sugerencia como una línea que no interrumpe).
8. **«Escribirle a Ana» desde mirar** (pregunta abierta, ver abajo). Propuesta: una hoja con un campo, «Enviar».
   - Se guarda en Door43, en el archivo de decisiones de quien escribe (`al-say:<c>:<v>`, con el texto en `note`).
   - Se avisa por la sala (`taller:talk`), y a Ana le llega en segundos como una línea sobre sus cajas, como la de la
     pantalla 16: «Bea le escribe sobre Tito 1:3: «…»», con «Entendido» para quitarla de su vista.
   - Se ve mientras Ana no haya tocado «Terminé» después del mensaje. Sin presencia, la ve al abrir o al tocar
     «Siguiente».
   - No abre una conversación de la entrega 4: esa se abre sobre un versículo terminado (su firma es la de lo
     guardado), y uno que Ana sigue moviendo la dejaría caducada al primer cambio. Si, ya terminado, Bea sigue viendo
     algo, lo revisa y toca «No del todo…», que sí abre la conversación.

## Pregunta para Abel (con las capturas 12–14)

- **«Escribirle a Ana»:** ¿un mensaje que le llega al momento sobre sus cajas (lo propuesto arriba), o esperar a que
  termine y abrir ahí la conversación de la entrega 4? Recomendación: el mensaje. La conversación ya llega por
  «No del todo…» al revisar.

## Archivos

- `src/domain/presence.ts`: `watching` en `PresenceFocus`.
- `src/dcs/presence.ts`: `PresenceEvent` suma `taller:boxes` (con `links`, `sig`, `seq`, `big`), y se valida al recibir.
- `src/domain/alignLive.ts` (nuevo, puro): codificar y decodificar cajas, la firma del texto, qué cajas cambiaron,
  quién está y qué hace (texto de la línea y de la hoja), y la regla de «Siguiente» con quien está alineando.
- `src/components/AlignTogether.tsx` (nuevo): la línea (12), la hoja (13), la vista de mirar (14), la hoja de escribir.
- `src/components/AlineacionView.tsx`: el foco, mandar las cajas, el estado `watching`, la pantalla 15, el mensaje.
- `src/components/AlignmentBoxes.tsx`: el tono `fresh` (verde) y `quietLoose` (lo que falta, en una línea tranquila).
- `src/dcs/alignmentStore.ts`: `storedChapterLinks`, las alineaciones guardadas del capítulo, sin volver a analizar
  el archivo si su sha no cambió.
- `src/i18n/locales/es.json` y `pt.json`: claves `al.live*`.
- `src/styles/…`: estilos con `html[data-text]` para cada texto nuevo.
- `scripts/verify-align-live.mts` (nuevo, `verify:align-live`) y casos nuevos en `verify-presence.mts`.

## Pruebas

- `npx tsc --noEmit -p .`
- `verify:` `align-live` (nuevo), `presence`, `verse-deal`, `alignment-talk`, `alignment-decision`,
  `alignment-decision-store`, `review-round`, `card-situation`, `config`, `scope`, `decoupling`, `templates`, `guide`,
  `touch-targets`, `screen-height`, `text-size`.
- Mock propio con Tito sembrado, el `usfm-relay-server` de `origin/main` corriendo en local con `wrangler dev`
  (`AUTH_MODE=door43`, `ALLOWED_HOSTS=localhost:<mock>`, `MAX_MESSAGE_BYTES=4096`), y Ana, Bea y Carla en tres
  servidores de Vite, a 375 y 1280 px:
  1. Se ven: la línea aparece solo con alguien más, y la hoja dice qué hace cada una.
  2. Bea mira a Ana: cada caja aparece al momento, en verde; «Volver» la deja en su versículo como estaba.
  3. Ana toca «Terminé»: la pantalla de Carla («nada por ahora») cambia sola a «Tito 1:x está listo para revisar».
  4. Ana, Bea y Carla tocan «Siguiente» casi a la vez: cada una recibe un versículo distinto.
  5. Bea le escribe a Ana desde mirar: la línea le llega a Ana sin recargar.
  6. Sin `VITE_PRESENCE_URL` (un cuarto servidor de Vite): no hay línea, y todo funciona como hoy.
- Revisión Elephant Goldfish con dos subagentes Sonnet por separado, hasta que salga limpia.

## Fuera de alcance (va a un issue)

- Mirar en las otras herramientas (notas, preguntas, palabras).
- Que quien coordina vea en «Mis tareas» quién está en línea.

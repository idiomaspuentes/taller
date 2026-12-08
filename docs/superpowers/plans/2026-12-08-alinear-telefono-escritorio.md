# Alinear en el teléfono y en escritorio (entrega 5 de alinear)

Encargo: pulir la pantalla de alinear, que es la menos urgente de las entregas. La coordinación (quién alinea y quién revisa) quedó resuelta en las entregas 1–4. Las fuentes son el informe de diseño (`alineacion-diseno/INFORME.md`, «Plan de acción», entrega 5 y la 6 vieja) y los issues #278, #282, #253 y #252.

## Qué se hace

1. **La palabra en la mano.** Se toca una palabra y después su caja.
   - La palabra puede venir del banco o de una caja.
   - Lo que hay en la mano se dice en la barra de abajo, que no se va de la vista al desplazar: «primer» en la mano: toque la caja donde va.
   - Antes, esa línea estaba entre el banco y las cajas, y se perdía al bajar a la caja de destino.
   - La barra también ofrece «Dejar» y, si la palabra vino de una caja, «Devolver al banco».
   - Unir, separar y vaciar cajas pasan a la misma barra.
   - Arrastrar sigue funcionando igual.
2. **Sin ×.**
   - La ficha de una palabra puesta es un solo botón de 44 px. Un toque la toma en la mano para moverla a otra caja o devolverla al banco.
   - Antes había dos blancos de 32 px por palabra y dos maneras de hacer lo mismo.
   - No se pierde ninguna función.
3. **#278, la barra al proponer.**
   - Ocupa una fila: Deshacer, Rehacer y «Enviar al equipo». Abajo queda un enlace para cancelar.
   - El porqué se pide al tocar «Enviar», en una hoja aparte, y sigue siendo opcional.
   - El título dice «Mueva las palabras como cree que van».
   - Medido en Esdras 1:1 a 375 px: la barra pasó de 328 a 113 px.
4. **Empezar de nuevo.**
   - Antes estaban «Limpiar versículo» al proponer y la goma sin nombre al alinear.
   - Ahora hay una sola entrada en «Más → Empezar de nuevo», que pregunta antes de vaciar (problema 8 del informe).
   - Deshacer y Rehacer llevan su nombre. En un teléfono angosto, «Rehacer» lo conserva solo para el lector de pantalla.
5. **Escritorio (1024 px o más).**
   - Dos columnas con 1120 px como máximo: a la izquierda el banco, a la derecha las cajas.
   - Los botones tienen ancho normal y van al final de la línea.
6. **Letra y contraste.**
   - Ningún texto de la pantalla mide menos de 14 px, y el gris es `gray-700`.
   - Las palabras del banco, las del original y las pestañas del banco miden 44 px.
   - Cada texto nuevo tiene su regla `html[data-text]`, y `verify:text-size` los vigila.
   - El hebreo en las cajas pasa a 22 px.
   - En un teléfono, el banco mide 15rem: con palabras de 44 px se veían fila y media.
7. **Sin glosas en inglés** (decisión de Abel del 4-12).
   - Al alinear, el original se toca para ver su significado, como antes.
   - En comprobar y revisar ahora también se puede tocar y abre la misma hoja (`WordSheet`). Así no se pierde el significado que daba la glosa.
8. **#282, la conversación en el versículo.**
   - Con más de 5 cambios, la lista se pliega con «Ver los N cambios».
   - «Así está» y «Bea sugiere» son etiquetas de 16 px en negrita.
   - El verde sale de las variables del tema.
   - El aviso dice «Le espera una conversación en …».
   - La línea «Su respuesta quedó guardada» ya no queda debajo de una conversación que se abrió en vivo.
9. **#253.** El original se nombra en el idioma de la interfaz («hebraico», «grego»): en la pregunta, en la etiqueta, en la caminata y en la hoja del error del borrador.
10. **#252.** El paquete del FCR dice «Alinee / Alinhe cada palabra» y «alinea cada palabra».
    - Los planes que guardaron su propia copia del paquete (Esdras, Nehemías) no cambian solos. Por eso «En esta tarea» sigue diciendo «Una» en el mock, que guarda el plan de antes.
11. **El mock** siembra un libro que todavía no está publicado desde el borrador del equipo (`borrador/<libro>/tpl`). Con eso funciona `MOCK_SEED_BOOK=EZR`.

## Lo que no cambia

- Lo que se guarda en Door43, el reparto con «Siguiente», la revisión y la conversación. Cambia solo cómo se ve y cómo se toca.
- Se mantiene la regla de la entrega 1: la mecánica de alinear no cambia (tocar y tocar, arrastrar, unir y separar).
- Las cajas siguen en filas que se acomodan al ancho, en el orden del original, y el hebreo va de derecha a izquierda (boceto v2, pantallas 4 y 4e). No se pasó a «una caja por fila»: con 24 cajas serían casi dos pantallas más.

## Pruebas

- `tsc`.
- `verify:` `touch-targets`, `screen-height`, `guide`, `config`, `decoupling`, `templates`, `text-size`, `alignment-talk`, `alignment-decision`, `alignment-decision-store`, `review-round`, `verse-deal` y `card-situation`.
- Mock propio (puerto 8811) con Esdras en hebreo. Ana, Bea y Carla, a 375 y 1280 px, en español y en portugués:
  - Bea propone en 1:1 moviendo «primer» con la mano y escribe el porqué en la hoja.
  - Carla ve la conversación y está de acuerdo.
  - Carla empieza de nuevo 1:2 y propone. Ana ve la lista plegada («Ver as 20 mudanças»).
  - Ana toca una palabra hebrea en comprobar y se abre el léxico.
- Medido en la página con un guion (`.claude/al5h1.js`): controles, menos de 44 px, botones llenos, letra de menos de 14 px y desplazamiento lateral.

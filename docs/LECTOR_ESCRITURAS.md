# Lector de Escrituras

Para mostrar una fuente en una tarea, use `ScriptureVerse` de [StudyPassage.tsx](../src/components/StudyPassage.tsx). Para un pasaje con una sola consulta abierta, use `StudyReading`. Ambos comparten el mismo versículo y la misma ficha.

- Pase el libro, el capítulo y el versículo con la fuente. Si hay una segunda versión, pase también `other`. En el editor y en Estudiar, `chapterReadingSource` conserva los saltos de renglón del USFM. Si solo queda el texto en caché, conserva sus renglones y omite los datos de alineación que falten.
- Para marcar el versículo y el renglón que se están traduciendo use `current` y `currentLine`. Los índices cuentan palabras desde cero, sin reiniciarse al cambiar de renglón. `marked` permite señalar además una cita y `only` limita el fragmento visible.
- El borrador y su revisión ocultan el hebreo. En la tarea que lo necesita, pase `showHebrew` para mostrarlo en segundo plano y añada `emphasizeHebrew` para darle más peso.
- La ficha compara frases por las alineaciones de ambas versiones. La palabra subrayada es la elegida en la versión de partida. Una cita discontinua lleva puntos suspensivos.
- Las ayudas se pueden pasar como `notes` y `keywords`. En una lectura integrada que no las tenga, se solicitan al tocar una palabra. En la revisión se anticipan las del versículo activo. Si falta la nota local de un versículo, se busca la inglesa aunque haya notas locales en otros versículos.
- La ficha de referentes separa participantes conjuntos de posibles referentes. Una glosa procede del léxico. Una cita de ULT requiere una coincidencia única en la alineación. El lector no redacta explicaciones sobre el pasaje.

## Qué comprobar al integrar otra pantalla

1. En Nehemías 2:18, abra la segunda nota y cambie de ULT a UST. Deben quedar la misma nota y su cita en la nueva fuente, con llaves y renglones.
2. Toque «me», abra las notas, consulte la Academia y vuelva de un artículo relacionado. Debe seguir abierta la nota. En Palabras, las dos apariciones de «good» comparten artículo.
3. Compruebe el cambio de renglón del editor, la selección del glosario, los comentarios, las preguntas y los apuntes. El editor usa `onInspect` para abrir la consulta sin perder el renglón. Los selectores de citas y la herramienta de alineación conservan sus gestos de selección.
4. Compruebe las dos disposiciones con letra ampliada. El ancho disponible en la ficha determina si las frases caben lado a lado.

Pruebas enfocadas en `npm run verify:passage-helps`, `npm run verify:usfm-poetry`, `npm run verify:ref-card` y `npm run verify:referents`.

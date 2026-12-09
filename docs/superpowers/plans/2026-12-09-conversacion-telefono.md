# Conversación en teléfono: consultar las cajas cuando hacen falta

Alcance: tercer punto de #285. #281 sigue en espera. Los otros puntos de #285 corresponden a #297, #299 y #243.

La conversación ya compara las propuestas y pliega las listas largas. Debajo siguen las cajas completas de lectura, que alargan la pantalla. Se agruparán bajo «Consultar la alineación actual», cerrado al entrar a una conversación, tanto en teléfono como en escritorio. Se podrá abrir y cerrar con teclado o dedo sin perder lo escrito ni las respuestas. Al cambiar de conversación volverá a cerrarse.

Solo se pliegan las cajas de lectura durante una conversación. La edición, la selección de palabras para una objeción, las correcciones y la revisión normal conservan su presentación. No cambia el guardado, el conteo ni el reparto.

Validación: mock local, 375 y 1280 px, español y portugués; abrir/cerrar, teclado y regreso a la revisión normal. Tipos y comprobaciones de configuración, tamaño de texto, objetivos táctiles, altura de pantalla y conversación. Revisión independiente antes de entregar. Sin fusión ni publicación.

## Resultado de la comprobación (9 de diciembre)

- Mock local de Tito 1, conversación abierta por Ana y respuesta escrita por Bea; nada contra Door43 real.
- 375 × 812 y 1280 × 900, español y portugués, capturas en `out/conversacion-*.png` del checkout.
- En la vista de Bea con el mensaje en edición, las cajas abiertas ocupan 1308 px de alto; cerradas, 812 px. Es una medición de ese caso, no un límite para conversaciones largas.
- El control mide 44 px; funciona con clic, Espacio y Enter. Abrir/cerrar conserva el mensaje; se envió y apareció en la conversación.
- «Siguiente» muestra Tito 1:2 con las cajas normales. Volver a la conversación deja la referencia cerrada.
- La guía tiene un único objetivo visible `al-read`, incluso con las cajas plegadas. Se corrigió este hallazgo de la revisión independiente; segunda lectura sin hallazgos nuevos.
- Pasan `tsc --noEmit`, `verify:config`, `verify:guide`, `verify:touch-targets`, `verify:screen-height`, `verify:text-size` y `verify:alignment-talk` (32 pruebas).

Se entrega solo el tercer punto de #285. #281 sigue en espera. No se modifican los datos ni las decisiones de la conversación. No se fusiona ni se publica.

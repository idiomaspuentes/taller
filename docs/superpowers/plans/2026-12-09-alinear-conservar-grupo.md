# Conservar las palabras restantes de un grupo (#289)

Trabajo de Idiomas Puentes, limitado a Taller. #281 queda en espera.

1. Reproducir Esdras 1:3: quitar «el» de un grupo «Él es el» y comprobar la vista previa, la propuesta guardada y el resultado aplicado.
2. Comprobar la dependencia fijada para producción: ya existe una prueba de eliminación parcial que pasa. No cambiar la biblioteca compartida ni introducir un arreglo si el fallo ya está resuelto.
3. Añadir cobertura del caso exacto y, si se reproduce, corregir el camino de Taller responsable. Probar ocurrencias repetidas y eliminación completa.
4. Verificar en el mock a 375 y 1280 px, ejecutar las pruebas afectadas y pedir revisión independiente de los cambios de Taller.
5. Documentar el resultado y dejar los cambios locales preparados para revisión. La autorización actual no incluye subir una rama o publicar una versión nueva.

Los issues #241, #270, #273 y #284 se cerraron con referencia a los PR publicados #297 y #299.

## Resultado de la comprobación

No se reproduce #289 en main a749457 con la dependencia fijada bb77cb1. No se modificó código de producto ni la biblioteca compartida.

- Mock Door43 local con Esdras: tomé 1:3, moví el segundo «el» a la caja de «Él es» y guardé. La lectura del USFM confirmó el grupo «Él / es / el» con la fuente ה֥וּא (H1931).
- Desde «El borrador tiene un error» quité «el». «Así quedaría» muestra solo esa eliminación. Al guardar, la propuesta mantiene «Él / es» con la misma fuente y el borrador aún conserva las tres palabras.
- Las cajas de la propuesta se comprobaron a 375 × 812 y 1280 × 900; «Él / es» siguen juntos. Tras recargar la app se conservan. La propuesta se leyó de nuevo mediante loadProposalFiles.
- Capturas locales: out/289-previa-375.png, out/289-grupo-375.png y out/289-grupo-1280.png.
- Siete regresiones nuevas: tres de dominio y cuatro de persistencia/aplicación. Cubren eliminación parcial, ocurrencias repetidas, eliminación de un grupo conservando otro y eliminación del único grupo (proposed vacío). La aplicación se comprueba extrayendo las alineaciones del USFM y comparando el resto del libro.
- Pasan tipos, verify:verse-edit-view (9), verify:verse-correction (47) y verify:alignment-decision-store (22).
- Revisión independiente: sin fallos en las regresiones. Se añadió el caso de proposed vacío que señaló y se completó la comprobación visual que faltaba.

Límite: las comprobaciones se hicieron contra datos ficticios; no se escribió en Door43 de producción. No se afirma qué cambio histórico corrigió el reporte original. #289 queda abierto hasta acordar el cierre y subir estas regresiones. No hace falta desplegar un cambio de lógica para el caso comprobado.

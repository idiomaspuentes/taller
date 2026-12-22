# Alineación en Taller

## Auditoría del boceto

En el ejemplo de Esdras 1 se recorrieron 11 versículos, con perfiles simulados. En móvil, el primer pendiente de 1:3 quedaba por debajo del área visible del banco. Al abrir un versículo o volver de Lectura, el banco busca la primera palabra disponible. Las palabras ya usadas conservan su posición y su número de aparición.

En 1:10 se compararon diez propuestas con el original y el borrador completos. En móvil se alterna entre las dos opciones elegidas y la flecha de cada nombre cambia a la persona. En escritorio se ven en paralelo. El resaltado marca diferencias en Cajas y en Lectura. Cuando hay una corrección del borrador pendiente, se puede apoyar una alineación independiente y consultar por qué se detiene la que se solapa.

## Recorrido de aceptación

1. Elija un versículo desde el resumen. Abrir la lista no debe reservar trabajo. Compruebe que la selección distingue versículos libres, iniciados, en conversación y acordados.
2. Alinee en Cajas, mueva varias palabras juntas y devuélvalas al banco. Deshaga el movimiento. Cambie a Lectura y compruebe que se conserva cada aparición. Cada palabra del original y del borrador pertenece como máximo a un grupo.
3. Consulte el original en Cajas o mantenga pulsada una palabra de Lectura. Pruebe también el clic derecho. En contexto, compare versiones por versículo, navegue entre capítulos y vuelva al versículo activo.
4. En un paso compartido, Miguel alinea y Ana propone otra agrupación. Bea propone una tercera. Un apoyo por alternativa deja la conversación abierta. Dos apoyos habilitados bastan si nadie ha pedido cambios en esa opción. Pedir cambios requiere una explicación y retira el apoyo previo. Elegir otra opción retira la solicitud anterior.
5. Antes de cerrar el paso, reabra un versículo acordado. Cancelar mantiene el acuerdo. Enviar una duda inicia otra conversación y conserva la alineación mientras se decide.
6. Interrumpa el guardado de una alineación en curso. Recargue y recupere la copia del dispositivo. Si cambió la base, descargue la copia para consultarla. La recuperación no se extiende a propuestas en preparación ni a comentarios pendientes de envío.

7. Al señalar una duda, seleccione dos grupos. Consulte una palabra del original y vuelva a la selección. Repita la consulta desde el editor de correcciones y pulse Escape. El editor debe mantener el texto escrito.
8. Simule un error al cargar las propuestas. Compruebe que se puede reintentar antes de trabajar con los datos. Al quedar todo acordado, vuelva al resumen y compruebe el plazo y los permisos de cierre.

## Verificación local

En Edge a 375 × 700 y 1280 × 800, en español y portugués, el resumen mostró 6 controles de navegación y filtrado. A 375 px, Cajas y Lectura mostraron 10 controles generales cada una, la unión de cajas 8 y la comparación 9. Ninguno de esos controles generales medía menos de 44 px. Se contaron por separado las filas, las palabras, las casillas de los grupos y el tirador de la ficha, que tienen sus propias áreas de interacción. El documento ocupó una altura de pantalla sin desbordamiento horizontal. Los versículos largos y la lista del capítulo se desplazan dentro de sus paneles.

El resumen conserva la posición al regresar a una tarea en curso. Una nueva opción de cierre se muestra al principio. Al plantear una duda, el editor y la acción de envío quedan visibles mientras se recorre la alineación. Se probó la conservación de la selección y del texto al cerrar la consulta del original.


Se recorrieron 23 pantallas a 412 y 1280 px. Los cuatro estados finales se simularon con un versículo acordado y distintos permisos y plazos. Se comprobó la presentación y la transición al estado cerrado. El cierre en Door43 no se ejecutó.

Las pruebas de navegador del componente real se hicieron con datos de prueba en Edge a 375 × 812 y 1280 × 800. Los perfiles del boceto y los guardados simulados no comprueban la sincronización entre tres cuentas reales. La consulta de versiones se probó con datos USFM locales. El acceso a recursos remotos depende de la disponibilidad y los permisos del proyecto.

La base de comparación es la versión de producción `b05b02a`. Ejecute `npm run verify:alignment-compat` para reproducir 729 combinaciones de respuestas anteriores y 6.318 secuencias simuladas de tres turnos. Las conversaciones ya abiertas y las dudas conservan las dos opciones originales (`talk`). Las propuestas nuevas usan `talk-v2` y una clave de respuestas separada. El cliente anterior conserva el pendiente y lo excluye del cierre automático. Para participar en esas alternativas desde una pestaña antigua, hay que cargar la versión nueva.

Para comprobar la recuperación, los acuerdos y la revisión del borrador, ejecute también `npm run verify:alignment-draft`, `npm run verify:alignment-talk`, `npm run verify:align-live`, `npm run verify:verse-correction` y `npm run verify:redo-after-correction`. La simulación local no verifica la entrega de avisos ni los permisos de Door43 con cuentas reales.

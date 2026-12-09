# Cabecera legible de las herramientas (#285, cuarto punto)

El léxico y los textos del paquete ya tienen implementación en los PR abiertos #297 y #299. La conversación se publicó con #301. Queda la línea pequeña bajo el título, que comparte #243.

Se cambia una vez en ToolHeader: el paso y el avance usan al menos 14 px, el color de texto normal y una fila con todo el ancho disponible, que permite saltos de línea en lugar de cortar el avance. La línea crece con el tamaño de lectura elegido. Título y controles conservan su fila. Sin metadatos no aparece una fila vacía.

No se cambian los nombres ni el comportamiento de Volver, Guía, Más o la barra inferior: son las demás decisiones de #243. #281 sigue en espera. No se fusionan #297 ni #299 ni se publica sin confirmación.

Verificación: tipos y pruebas existentes de tamaños, altura, toque, configuración y guía; navegador con el mock a 375 y 1280 px, español y portugués, texto normal y grande. Comprobar alineación y otras cabeceras reales, menús, ausencia de desbordamiento y espacio para el contenido. Revisión con un subagente antes de entregar.

## Validado

- Tipos y `verify:config` (32), `verify:text-size` (3), `verify:screen-height` (2), `verify:touch-targets` (8) y `verify:guide` (36), sin errores.
- Alinear a 375 × 812 y 1280 × 900, español y portugués: avance completo; 14 px normal y 18,2 px en el tamaño mayor; sin desbordamiento horizontal. El menú Más permanece dentro del ancho del teléfono.
- Estudiar a 375 y 1280, y Glosario a 375: la cabecera y el contenido quedan accesibles. Capturas locales en `out/cabecera-*.png`.
- Estudiar con portugués, letra grande y viewport de 375 × 450: el campo de apuntes recibe texto, el panel desplaza y «Guardar para mim» guarda la nota en el mock. Esto simula altura reducida; no es una prueba de teclado virtual en un teléfono físico.
- Revisión independiente de los doce consumidores: sin hallazgos concretos. No cambian datos ni decisiones.

Pendiente de incorporar los PR #297 y #299 para los otros dos puntos de #285. Este cambio no cierra #243: siguen allí las decisiones de navegación y barra inferior. #281 sigue en espera.

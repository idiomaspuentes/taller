# Mapas y familias en el lector

Taller carga un índice local al consultar una palabra. El índice se genera para todos los libros del paquete, aunque el equipo aún no haya empezado a traducirlos. No hay que registrar referencias al empezar otro libro.

La búsqueda cruza los candidatos del versículo con el nombre seleccionado y el identificador Strong del original alineado. Una misma frase puede contener varios nombres. Si la identidad sigue siendo ambigua o falta la alineación, no se muestra la ficha. Para un pronombre se exige un referente único de MACULA y la clave principal de la persona en la referencia de destino. Los parentescos muestran su referencia de origen.

## Actualización

Con Bun, una copia del cliente de paquetes y el directorio local del paquete es-419 con sus segmentos firmados, desde la raíz de Taller:

```sh
bun scripts/build-study-atlas.mjs /ruta/al/language-pack-client/src/index.ts /ruta/al/paquete/es-419
npx tsx scripts/verify-study-atlas.mts
```

El generador valida los catálogos y usa las apariciones por libro de xtopics, placeQuery, people y family. Comprueba el recuento y revisa los cambios de entities.json antes de publicarlos. Cambiar de paquete requiere regenerar el archivo. El mapa base y los recursos de relieve son independientes. Solo se muestran elevaciones y recorridos cuando hay datos específicos para ellos.

## Atribución de los datos

El índice adaptado en `src/components/studyAtlas/entities.json` se distribuye bajo [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Se extrajeron nombres, referencias, identificadores, parentescos y ubicaciones, y se reorganizaron para la consulta por versículo.

- [STEPBible Data, TIPNR](https://github.com/STEPBible/STEPBible-Data), revisión be4191f0, CC BY 4.0.
- [ACAI](https://github.com/BibleAquifer/ACAI), © 2024 BiblioNexus, revisión 5375d0d3, CC BY-SA 4.0.
- [OpenBible.info, Bible Geocoding Data](https://www.openbible.info/geo/), CC BY 4.0. Punto seleccionado, redondeado y con nivel de certeza. El punto de una región es representativo.
- [Natural Earth](https://www.naturalearthdata.com/), dominio público. El fondo local incluye un recorte simplificado de tierras, lagos y ríos. El relieve y las etiquetas de montañas incluyen los créditos en el mapa.

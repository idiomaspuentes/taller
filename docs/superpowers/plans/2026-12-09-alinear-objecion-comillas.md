# Objeciones junto a comillas (#264)

Trabajo de Idiomas Puentes. #281 sigue en espera.

- Reproducir el fallo con una segunda ocurrencia de «Yo» junto a comillas; comprobar que solo se marca su caja.
- Comparar las palabras con la normalización que usa la alineación, conservando el número de ocurrencia. Admitir claves guardadas con puntuación y mantener el texto mostrado intacto.
- Probar comillas de apertura/cierre, puntuación, palabras repetidas y claves sin coincidencia; comprobar también la tarjeta de decisión.
- Verificar el componente real en navegador a 375 y 1280 px, tipos y pruebas afectadas; revisión independiente.
- Guardar localmente el cambio probado. Subir, abrir PR y publicar requieren autorización posterior.

## Resultado

- El caso con `Yo#2` y la superficie `"Yo` falló antes del arreglo (ninguna caja marcada) y pasa después (solo la segunda).
- `objectedBoxKeys` conserva las coincidencias exactas de vistas antiguas y normaliza las claves restantes con la regla de palabras de la alineación. No cambia superficies, ocurrencias ni archivos guardados.
- Cobertura: comillas rectas y angulares, coma, dos ocurrencias, ocurrencias inexistentes, clave puntuada contra palabra limpia, vistas antiguas que numeraban por separado, y tarjeta de objeción guardada/recargada en el fake de Door43.
- Navegador: fixture local con los componentes reales `AlignmentBoxes` y `DecisionCustomPanel` a 375 × 812 y 1280 × 900. Solo la segunda caja queda resaltada; selección y deselección funcionan; no hay desbordamiento. Repetido tras la protección de compatibilidad. No se recorrió una sesión completa de Door43.
- Capturas locales: `out/264-comillas-375.png` y `out/264-comillas-1280.png`.
- Pruebas: `verify:verse-edit-view` (11), `verify:alignment-decision-store` (22), `verify:alignment-decision` (28), y tipos.
- #281 permanece en espera. No se publica ni se escribe en Door43 real.
- Revisión independiente final sin hallazgos bloqueantes; atendidos los casos de compatibilidad señalados.

# «Equipo hoy» y «Panorama»: diseño

*3 de diciembre de 2026. Aprobado por Abel el mismo día. Trabajo de Idiomas Puentes. Bocetos de la propuesta:
`side-session-notes/…/boceto-panorama/index.html` (copia en `.claude/boceto-panorama/`, sin versionar).*

## Para qué

Abel: «rediseñar el área de Equipo hoy, y separar un área para administradores que no asignan tareas sino que quieren
ver un status del proyecto con reportes de cómo va cada equipo y las personas que trabajan en cada equipo y estimados
de cuándo terminaría cada fase y el proyecto (libro) en general».

Hoy «Equipo hoy» mezcla dos preguntas: «¿qué necesita mi mano hoy?» (grupos con botones) y «¿cómo va el libro?»
(Libros, seis contadores, Personas). A 375 px lo que hay que hacer queda debajo. Y quien solo acompaña el proyecto no
tiene lugar: o administra (y ve botones que no usa) o no ve nada.

## Objetivos

- **«Equipo hoy»**: una sola pregunta, «¿qué necesita mi mano hoy?». Para quien administra o coordina.
- **«Panorama»** (pantalla nueva): «¿cómo va cada libro y cuándo termina?». Para el rol nuevo **Acompañamiento**
  (pt **Acompanhamento**), y también para quien administra y quien coordina (sus equipos).
- Estimados honestos: rango de meses, con cuán firme es, y sin fecha cuando no hay datos.

## No objetivos

- Resúmenes que lleguen por correo o aviso (pregunta 2 sin respuesta: se queda en la app; se puede agregar después).
- Fecha meta por libro y «a tiempo / atrasado» (pregunta 4 sin respuesta: entrega opcional al final, solo si Abel la pide).
- Métricas que piden datos nuevos (vueltas de revisión, tiempo hasta empezar una revisión).

## Anti-objetivos

- Rankings, puestos, «la que más», barras de personas una contra otra, equipos comparados entre sí («El motivo es
  servir, no rachas»). Cada equipo se compara solo consigo mismo; las personas van en orden alfabético.
- Una fecha exacta que suene a promesa.
- Ids o nombres de fases, tareas o equipos del FCR en `src/` (`verify:decoupling`).

## Enfoques considerados

1. **Dos pantallas con un propósito cada una (elegido).** «Equipo hoy» se queda con lo que se hace; «Panorama» con lo
   que se mira. El rol nuevo ve solo Panorama.
2. **Una sola pantalla con un interruptor «Hoy / Panorama».** Menos rutas, pero un estado escondido y dos propósitos
   en la misma pantalla; quien acompaña vería un interruptor que no le sirve.
3. **Panorama dentro de «Proyectos».** Ya existe «Avance» por proyecto, pero es por proyecto y es de quien administra;
   quien acompaña no tiene «Proyectos».

## Diseño

### Nombres

Rol: «Acompañamiento» / «Acompanhamento». Pantalla y pestaña: «Panorama» (igual en los dos idiomas). La ruta:
`panorama`.

### «Equipo hoy»

De arriba abajo:

1. Título, una línea («Lo que necesita su mano hoy.»), «Actualizar», y un enlace discreto «Ver el panorama ›».
2. **«Necesita su mano» · N**: en una sola lista, las decisiones abiertas y lo detenido (que incluye lo libre que nadie
   tomó en 3 días), cada fila con su único botón (Recordar a quien falta / Recordar / Asignar o Pasar a otra persona).
   Orden: decisiones que vencen antes, luego lo más quieto, juntando todos los libros. Lo libre de menos de 3 días no
   entra: un libro recién repartido llenaría la lista el primer día (decisión del constructor, 3-12).
3. La línea de sugerencias de fuera (solo quien administra), como hoy.
4. **«Todo lo demás»**, plegado, con su resumen en una línea («En marcha 12 · Libres 3 · Esperando 8 · Terminadas
   esta semana 5»). Al abrirlo, esos cuatro grupos como hoy, con los botones que ya tienen (Asignar en lo libre).
5. Vacío: «Hoy nada necesita su mano.» y cuántas tareas avanzan.

Se quitan: los seis contadores, el panel de Libros y el de Personas (pasan a Panorama). La interfaz trata de «usted»
en todo lo que se toque (hoy `td.*` trata de «tú»).

### «Panorama»

Nada se hace aquí: nada va lleno.

1. **Libros**, en el orden de `orderBooks` (el de «Proyectos»): nombre, %, barra (lo de antes de Taller dicho aparte),
   «Terminaría entre marzo y abril de 2027» y la firmeza («Firme», «Aproximado», «Aún no») con su razón en una línea.
   Pausados: «En pausa», sin fecha. Terminados al final.
2. **Por fases** (al tocar un libro; abierto el primero): cada fase con % y su rango o «Terminó el 14 de noviembre» o
   «Empieza al terminar la anterior». Un pliegue «¿Cómo se calcula?» en dos o tres frases.
3. **Equipos**: los equipos de Door43 que tienen tareas en los planes. Cada uno: «N personas», en qué está (libro,
   fase, capítulos), pasos cerrados esta semana y sus últimas 8 semanas como barritas (contra sí mismo). Al abrirlo,
   sus personas en orden alfabético: qué tiene en mano, cuántos pasos cerró en 4 semanas, o «Sin tarea desde hace N
   días».
4. **Lo quieto**, solo como número («3 cosas llevan más de 5 días quietas»), con enlace a «Equipo hoy» para quien
   puede actuar.

En escritorio: dos columnas, libros y fases a la izquierda, equipos a la derecha.

Quien coordina (sin administrar) ve Panorama filtrado a sus equipos, como hoy ve los libros.

### Estimados

- **Unidad**: parte de la fase (y del libro) cerrada por semana, con los pesos de `bookStanding` (cada tarea igual;
  dentro, cada capítulo). Se reconstruye por semana desde `StepDone.at` de cada paso y `closed_at` de cada subtarea.
  Lo traído (`brought`) y lo de `fuera-de-taller.json` cuentan como hecho, nunca como ritmo.
- **Ritmo**: las últimas 6 semanas (o las que tenga la fase, si empezó después).
- **Rango**: lo que falta ÷ la media de la mitad rápida de las semanas = lo más temprano; ÷ la media de la mitad lenta =
  lo más tarde. Si la mitad lenta da 0: «no antes de …». Se dice en meses.
- **Fase sin empezar**: el ritmo de esa misma fase (mismo id de fase en el plan) en el libro anterior del espacio,
  ajustado a los capítulos; dicho «según lo que tardó en Esdras». Sin historia: «Sin estimar hasta que empiece».
  Ninguna fase termina antes que la anterior; el libro termina con su última fase.
- **Firmeza**: Firme = 4+ semanas con trabajo y la mitad lenta al menos la mitad de la rápida. Aproximado = menos
  semanas, semanas muy desparejas, o ritmo tomado de otro libro. Aún no = menos de 2 semanas con trabajo cerrado.
- Supone que el equipo sigue igual; «¿Cómo se calcula?» lo dice.
- Reemplaza la línea de `pace.ts` en Panorama; `pace.ts` sigue para «Avance» del proyecto.

### El rol

- `config.json` del espacio gana `followTeam` (por omisión `acompanamiento`), como `managerTeam`.
- `roles.ts`: `canFollowOrg(teams, org, config)` como `canManageOrg`. La sesión gana `canFollow`.
- Barra del teléfono para quien solo acompaña: Panorama · Avisos · Perfil. Si además está en un equipo de trabajo:
  Mis tareas · Mi trabajo · Panorama · Avisos · Perfil. Quien administra o coordina: sin pestaña nueva en el teléfono
  (llega por el enlace de «Equipo hoy»); en escritorio, «Panorama» en la barra de arriba.
- El equipo de Door43 necesita leer el repositorio `taller`. Lo crea Abel (acción pública); `docs/CONFIGURACION.md`
  dice cómo.

## Entregas

1. «Equipo hoy» rediseñado. Sin datos nuevos.
2. Rol Acompañamiento, ruta y pestaña «Panorama», con libros y fases (lo que ya existe, movido).
3. Estimados por fase y libro, con `verify:` propio.
4. Equipos y personas en Panorama.
5. *(Solo si Abel la pide)* fecha meta por libro.

Cada una: su PR, mock, navegador a 375 y 1280 px en es y pt, la lista de `docs/FILOSOFIA_DE_DISENO.md`, revisión
Elephant Goldfish y el OK de Abel para subir.

## Lo que queda al constructor

Nombres de claves `i18n`, estructura de componentes, estilos con las clases existentes (`today-*`, `book-*`), el texto
exacto de las líneas (siempre de «usted», breve).

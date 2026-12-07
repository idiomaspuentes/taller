# Cuenta de la fase en «Mi trabajo» (7 de diciembre de 2026)

## Lo que se pidió

Abel, 7-12-2026: «Los equipos de las fases quieren ver una cuenta de cuantas tareas estan pendientes cuantas en
proceso y cuantas terminadas en la fase a la que estan asignadas de los libros actuales.»

## Lo que decidió Abel (7-12, en la sesión)

1. **Dónde:** en «Mi trabajo», una sección arriba de las listas personales (y del filtro de fechas, que no la toca).
   «Mis tareas» no cambia: sigue con una sola cosa obvia que hacer.
2. **Estados, tres números:**
   - **Pendiente:** abierta y sin empezar, aunque espere a otra tarea o fase, o esté libre para tomar.
   - **En proceso:** abierta, y alguien la tomó (tiene asignado o alguien sentado en un paso) o tiene algo hecho
     (fracción mayor que 0 según `workProgress.ts`).
   - **Terminada:** cerrada con todos sus pasos hechos. Las que el plan retiró (cerradas con pasos sin hacer) no
     cuentan.
   Se decide en este orden: cerrada → terminada; abierta y tomada o con algo hecho → en proceso (aunque además espere
   a otra tarea); el resto → pendiente. Una subtarea abierta con todos sus pasos hechos (falta entregarla), o un
   capítulo abierto cuyas porciones ya se cerraron, está **en proceso**: terminada es solo cerrada.
3. **Unidad:** subtareas (las tarjetas de «Mis tareas», por porción o capítulo), contadas como las cuenta «Avance»
   (`countedWork`: sin decisiones, sin las porciones ya reunidas en su capítulo, sin el registro de porciones).
   Las correcciones y el trabajo rehecho cuentan: son tarjetas como las demás. Una subtarea de una tarea que el plan
   ya no tiene no tiene fase y no se cuenta.
4. **Alcance:** solo las tareas que hacen los equipos de la persona (o en las que figura por nombre, `memberIds`), y
   un bloque por fase: quien está en varios equipos o fases ve un bloque por cada fase en cada libro.

   Por tarea: una tarea es de la persona si su `orgTeamName` es uno de sus equipos de `pmOrg` (de `session.teams`) o
   si su `memberIds` la nombra (`myTaskIds`). Quien gestiona ve lo mismo que cualquiera: lo de sus equipos (no se usa
   `userOnTaskTeam`, que da todo a quien gestiona).

## Qué es un «libro actual»

Un proyecto del espacio (de `listPmProjects`) que:
- no está en `paused` de `loadPmConfig` (`paused.has(projectId) || paused.has(libro)`, como `bookStanding.ts`); el
  libro es `board.books[0]` si el proyecto tiene uno solo, si no `board.book` o el id del proyecto;
- tiene alguna tarea de los equipos de la persona (`userInvolvedInProject`);
- entre sus subtareas contadas (`countedWork`, de todos los equipos) alguna sigue abierta: un libro con todo cerrado
  está terminado y no se muestra;
- la persona tiene en él al menos una subtarea contada (si no, no hay nada que mostrar).

En el orden de «Proyectos» (`projectOrder`), y los demás en el orden de la Biblia.

## Piezas

1. `src/domain/phaseCounts.ts` (puro, sin red):
   - `subtaskState(issue, fraction) → "pending" | "doing" | "done"`.
   - `phaseCounts({ board, issues, teams, login }) → { phaseId, pending, doing, done }[]`, en el orden de las fases,
     sin las fases sin subtareas de la persona.
   - `isCurrentBook(...)` y el orden de los libros.
   - Ningún id de fase o tarea escrito en el código (`verify:decoupling`).
2. `src/dcs/phaseCounts.ts`: `loadPhaseCounts({ session, pmOrg, lang, contentOrg })`. Lee la configuración, los
   proyectos, el plan de cada uno (como `loadTeamToday`) y sus subtareas con `listProjectIssues` (ya guardadas en el
   aparato y pedidas solo con lo que cambió; ya respetan el espacio de trabajo, `scope.ts`). Solo lee los proyectos no
   pausados en los que la persona tiene tareas.
3. `src/components/PhaseCounts.tsx`: la sección. Título «Su fase» (es: «Su fase», pt: «Sua fase»), el mismo con una
   o varias fases. Por cada libro y fase: el libro en negrita con la
   fase al lado, y tres números grandes con su etiqueta debajo (Pendientes, En proceso, Terminadas). Sin botones ni
   colores de acción: nada se hace ahí. Mientras lee no muestra nada; si falla, una línea con «Reintentar». Sin
   libros actuales, no se muestra.
4. `MyWorkView.tsx`: la sección entre el título y las listas; «Reintentar» de la pantalla también la vuelve a leer.
5. Textos en `es.json` y `pt.json` (`pf.*`), CSS en `components.css` con su regla de tamaño de letra
   (`html[data-text]`). 375 px primero: 24–32 px entre libros, 8–12 dentro.
6. Prueba `scripts/verify-phase-counts.mts` (`npm run verify:phase-counts`): estados (libre, tomada sin empezar,
   con trabajo, cerrada, retirada, esperando), filtro por equipo y por `memberIds`, porciones reunidas en su
   capítulo contadas una vez, decisiones fuera, fases vacías fuera, libro pausado y terminado fuera, orden.

## Pruebas

- `npx tsc --noEmit -p .`, `verify:phase-counts`, `verify:config`, `verify:decoupling`, `verify:my-work`,
  `verify:work-progress`, `verify:scope`.
- Navegador contra el mock (otro puerto si el 8787 está ocupado), con un libro sembrado y una persona del equipo:
  375 px y escritorio, en español y en portugués.

## Fuera de alcance

- No se cuenta lo hecho antes de Taller (`fuera-de-taller.json`): eso es «Panorama».
- No cambia «Mis tareas», «Panorama» ni «Equipo hoy».

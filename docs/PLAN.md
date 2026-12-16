# Taller: estado y plan

*Actualizado el 10 de octubre de 2026.* Este documento es el punto de partida para quien continúe el trabajo (una persona o una sesión de Claude en la nube). Las decisiones de diseño están en los demás documentos de `docs/`; aquí se resume dónde estamos y qué sigue.

## Qué es Taller

La app del equipo FCR de Idiomas Puentes para el trabajo de traducción: lo que te toca hoy, las revisiones entre varias personas, las decisiones de alineación sin reuniones y los avisos en el teléfono. Es una PWA (React + Vite + TypeScript), pensada primero para el móvil, en español y portugués, sobre **Door43** (los repositorios y las incidencias son los datos). Es de código abierto (MIT) y se adapta a otra organización editando `taller.config.ts` ([CONFIGURACION.md](CONFIGURACION.md)).

- Publicada en https://taller.idiomaspuentes.org (Cloudflare Pages, proyecto `taller`). Arranca contra **producción** (`git.door43.org`); para QA se abre con `?server=qa`.
- Lo que falta y lo que está por decidir se lleva en las incidencias de GitHub: https://github.com/idiomaspuentes/taller/issues
- Avisos con la app cerrada: Worker `tas-push` en Cloudflare ([push-worker/README.md](../push-worker/README.md)).
- Repositorio de datos en Door43: `{pmOrg}/taller` (`pmRepo` en `taller.config.ts`; antes `gateway-tasks`). En QA queda un `es-419_gl/gateway-tasks` viejo, de pruebas, que se puede borrar.

## Dónde estamos

**Hecho y publicado**
- Flujo FCR completo: plantillas, niveles y esperas entre tareas, avisos por audiencia, revisión por consenso.
- **Afinación** con tres herramientas (notas, palabras, alineación): alinear con cajas y banco de palabras, revisar, proponer y objetar; las propuestas son decisiones del equipo con votación, consenso y confirmación, con recordatorios automáticos.
- Equipo hoy (con «Asignar a otra persona»), Mis tareas, Ahora y Avisos, con menciones de Door43 y contadores.
- **Avisos push** (Cloudflare Workers gratis): menciones, asignaciones y solicitudes de cambios; se agrupan y se cierran al verlos en la app.
- **Primera pantalla** de bienvenida y tarjeta de primeros pasos; estados vacíos que distinguen «sin tareas todavía» de «al día».
- **Configuración en un archivo** y **espacios de trabajo**: varios equipos (por idioma o no) en la misma organización o en organizaciones distintas, sin mezclarse (`scope`).
- **Español y portugués**: bienvenida, inicio de sesión, menús, Ahora, Mis tareas, Equipo hoy, Avisos (incluidos mensajes y nombres de las plantillas de flujo).
- **Proyectos y plantillas con un solo editor** (2 de octubre): borrador antes de crear, vista previa de subtareas, unir o partir porciones, subtareas a mano, y cambios a un proyecto en marcha con aviso de a qué afectan. Ver [`PROYECTOS.md`](PROYECTOS.md).
- **Tiempo abierto tras el acuerdo** (6 de noviembre, publicado el mismo día): un ítem acordado queda abierto 72 horas (`openHours`) y el paso se cierra cuando ningún ítem tiene plazo abierto. Cada proyecto lo recibe con «Traer lo nuevo» (versión 54 del proceso). Ver [`PLANTILLA_FCR.md`](PLANTILLA_FCR.md), sección 4.
- Puentes: diseño visual, PWA instalable, acceso por LAN para probar en el teléfono, mock de Door43 para pruebas con varias personas.

**Hecho y publicado entre el 2 y el 10 de octubre**
- **Los editores conservan el formato original**: alinear guarda solo su versículo; las tablas de ayudas se escriben fila por fila, sin comillas añadidas; un artículo se guarda en sus mismas líneas; los saltos de línea duros se conservan. Ver [`PLATAFORMA.md`](PLATAFORMA.md) («Cómo se escribe el texto bíblico», «Cómo se escriben las ayudas»).
- **Un borrador se guarda bajo aquello para lo que se escribió** (servidor, persona, libro y pasaje), no bajo un número de subtarea que se repite.
- **Recorrido de prueba**: fuera de producción, cada plantilla se ofrece también en una versión que una sola persona puede recorrer entera, sobre un capítulo. Ver [`PROYECTOS.md`](PROYECTOS.md) («Recorrido de prueba»).
- **La bienvenida** cabe en la pantalla con el botón de entrar siempre a la vista.
- **Ficha de palabra del original** también en desafíos, términos clave y «Leer el capítulo».
- **Recursos abiertos** (UBS y MACULA), todos desde la ficha de palabra o junto al versículo: campo de significado, pasajes paralelos con las palabras compartidas, a quién se refiere un pronombre, quién hace qué a quién, y la oración dibujada como árbol sintáctico o como cajas, que el equipo puede corregir o armar. Ver [`RECURSOS_ABIERTOS.md`](RECURSOS_ABIERTOS.md).

**Probado de verdad:** lo de la alineación y las decisiones con tres usuarios en el mock; los avisos push de punta a punta con un teléfono real; la bienvenida, los primeros pasos y las pantallas en portugués en el navegador (móvil y escritorio).

**Solo probado con pruebas automáticas o el mock:** el aislamiento entre espacios (6 + 5 comprobaciones), el cambio de espacio en la interfaz con dos espacios en una organización, las traducciones al portugués (sin revisión de una persona nativa).

## Cómo trabajar

```bash
node scripts/setup-workspace.mjs   # una vez: clona usfm-ast al lado, lo construye e instala todo
npm run dev                        # http://localhost:5175 (QA por defecto en desarrollo)
npm run build                      # la versión publicada
npm run verify:config              # y los demás verify:* (ver package.json); verify:prep falla desde antes
```

- **Pruebas:** `scripts/verify-*.mts`, una por tema, con salida legible. `npm run mock:door43` levanta un Door43 en memoria (puerto 8787, `MOCK_PM_ORG` elige la organización) y `?mockUser=ana|bea|carla` inicia sesión como cada una. `npm run verify:scope-mock` prueba el aislamiento de espacios contra ese mock.
- **Variables de compilación** (en `.env.production.local`, no se sube): `VITE_PUSH_URL` (dirección del Worker de avisos), `VITE_PRESENCE_URL` (dirección del servidor de presencia, `wss://…`; vacía, no se ve quién está en una subtarea) y, solo para una versión de pruebas, `VITE_DEFAULT_HOST=qa`. La versión publicada arranca en **producción** (`git.door43.org`); para probar contra QA se abre con `?server=qa` (y `?server=production` para volver).
- **Dependencia de usfm-ast:** repositorio aparte, esperado en `../usfm-ast` (el script lo clona fijado en un commit conocido). `packages/dcs-client` es una copia del cliente de Door43 del monorepo `idiomas-puentes-lms`.

## Publicar

Desde una máquina con sesión de Cloudflare (`wrangler login`); una sesión en la nube **no** puede publicar.

```bash
npm run deploy                # solo dice si se puede publicar
npm run deploy -- --dry-run   # además compila, y no publica nada
npm run deploy -- --publish   # publica (los dos guiones sueltos hacen falta)
```

Ambos modos de compilación ejecutan `npm run verify:release-safety` en un navegador local antes de publicar. La prueba usa Edge en Windows o Chrome en otros sistemas. Para elegir otro ejecutable de Chromium, define `CHROME_PATH`. Usa el editor de propuestas con datos de prueba, simula cuatro publicaciones y comprueba que el texto siga editable aunque falle una consulta.

Cada publicación conserva los archivos estáticos de hasta tres versiones anteriores. El manifiesto `release.json` identifica los archivos por nombre y SHA-256. Solo se reutilizan los recursos compilados. La aplicación guarda los de su versión en caché cuando hay espacio y conexión. En «Mis tareas» se puede aplazar el aviso de actualización hasta la próxima versión o hasta cerrar la pestaña. Guarda el trabajo antes de confirmar una recarga.

**Siempre se publica `origin/main`**, desde cualquier carpeta o rama. En una carpeta temporal el comando trae ese commit, clona `usfm-ast` en el commit fijado en `scripts/setup-workspace.mjs`, instala y compila: nada de lo que haya sin guardar en esta máquina llega al sitio. Tarda unos minutos y necesita Bun. Para publicar algo, primero se fusiona. No uses `wrangler pages deploy` a mano: Cloudflare sirve la última carpeta que se sube, y el 12 de noviembre una publicación desde una rama atrasada sacó de producción dos PR ya fusionados.

El comando no sigue, y dice por qué, si:

- lo publicado ahora no está en `main`, o el sitio no sirve la última publicación (un Rollback): publicar lo desharía o volvería a poner lo que se quitó;
- no puede saber qué hay publicado;
- se corre desde una copia vieja del propio comando;
- a `.env.production.local` le faltan `VITE_PUSH_URL`, `VITE_PRESENCE_URL` o `CLOUDFLARE_ACCOUNT_ID`, tiene direcciones de prueba o tiene `VITE_DEFAULT_HOST`.

Si lo publicado no está en `main` y se decide reemplazarlo de todos modos, el mensaje da el comando exacto: `--publish --replace <commit>`, que obliga a nombrar lo que se va a quitar.

**Para volver atrás con urgencia:** «Rollback» en el panel de Cloudflare Pages. Después se revierte en `main` lo que falló y se publica con el `--replace <commit>` que da el mensaje: sin revertir, la siguiente publicación lo vuelve a poner.

El Worker se publica con `npx wrangler deploy` dentro de `push-worker/`. Los secretos del Worker (`VAPID_*`, `WEBHOOK_SECRET`) viven en Cloudflare, nunca en el repositorio.

## Entrar con Door43 (29 de noviembre)

Diseño y plan: [`superpowers/specs/2026-11-23-entrar-con-door43-design.md`](superpowers/specs/2026-11-23-entrar-con-door43-design.md) y [`superpowers/plans/2026-11-23-entrar-con-door43.md`](superpowers/plans/2026-11-23-entrar-con-door43.md). Quien entra con Door43 no usa las llaves por dispositivo ni tiene el límite de tres sesiones que se describen más abajo: eso vale para la contraseña.

**Aplicación de producción.** Pertenece a la organización `es-419_gl` (`git.door43.org/org/es-419_gl/settings/applications`): nombre «Taller», cliente público, «saltar la autorización» activado y solo dos direcciones de retorno, las dos publicadas. La primera vez cada persona ve la pantalla «Autorizar»; después se salta. Su identificador está en `taller.config.ts` y no es un secreto. Por no registrar puertos locales, producción está en `publishedOnly`.

**Prueba única en producción (29 de noviembre), solo leer y renovar:** el acceso dura 1 hora y la renovación unos 30 días; la renovación entrega un token nuevo y **el ya usado sigue sirviendo**; dos renovaciones a la vez funcionan. Dos consecuencias: una copia del token de renovación sirve unos 30 días, y no se puede deducir de un token usado que otra pestaña renovó.

**Publicado el 29 de noviembre** desde `main` `a86a27c`. El mismo día Abel entró en producción desde su teléfono.

**Pruebas en teléfonos.** En QA solo se comprobó entrar y volver a la app instalada (no era un iPhone; no se anotó el modelo). Abel decidió publicar sin esperar las demás filas de la Tarea 12 del plan. iPhone: no hay quien lo pruebe por ahora. La contraseña sigue en «Otra forma de entrar».

**Sin comprobar todavía** (se propone mirarlo durante la semana con el equipo, Tarea 14):
- que al entrar en producción se vuelva a la pantalla donde se estaba (Tarea 13, paso 8);
- que pasada más de una hora se guarde sin pedir entrar (Taller renovando el acceso solo, nunca visto en un teléfono);
- avisos y presencia después de esa hora;
- la primera autorización de una cuenta que nunca autorizó a «Taller»;
- salir de Door43 sin terminar: debe verse la entrada con su aviso;
- un corte de internet al renovar: la sesión sigue;
- la misma cuenta un día en teléfono y computadora: ninguno saca al otro;
- iPhone;
- qué responde producción cuando la renovación ya no sirve (más de 30 días sin usar, o autorización quitada en Door43). Taller solo da la sesión por perdida con los errores medidos en QA o leídos en el código de Door43 (diseño, «Renovar en un solo lugar»); con una respuesta que no reconoce, mostraría «sin conexión» sin pedir entrar otra vez.

**Semana con el equipo:** tres personas en sus teléfonos. Aquí se anota quién probó, en qué teléfono, y si alguien quedó fuera o perdió texto. Se da por buena una semana sin que nadie quede fuera. Retirar la contraseña es una decisión aparte.

**Limpieza pendiente** (Tarea 13, paso 9): borrar el proyecto de Cloudflare `taller-oauth-prueba` y quitar de la aplicación de QA la dirección de la página de prueba.

## Ahora (11 de octubre): beta en producción

Abel recorre la app en su teléfono contra QA (`?server=qa`) con los proyectos de prueba de Jonás 2 y Tito 2, y lo que encuentra se arregla primero. Lo demás está en las incidencias de GitHub:

- **Compuertas para producción**: [#24](https://github.com/idiomaspuentes/taller/issues/24). El 11 de octubre Abel decidió no hacer antes una corrida real de punta a punta: la beta se prueba directamente en producción, con el equipo.
- **Lo que solo se comprobó en el panel del navegador** y falta ver en un teléfono: [#19](https://github.com/idiomaspuentes/taller/issues/19). De las 14 herramientas del recorrido, tras el último arreglo solo se abrieron tres.
- **Decisiones tomadas el 11 de octubre**: un diagrama de oración lo corrige cualquiera del equipo, sin revisión (#12); los datos de los recursos se quedan en este repositorio (#13); se retiró `fcr-prueba.json` (#14); el árbol se dibuja girado en el teléfono y no en pantalla ancha (#15); la regla de las correcciones conserva su excepción, quien coordina aplica de una vez lo que el equipo ya decidió (#25); los títulos de los salmos no se alinean, los versículos unidos sí (#23).
- **Para después de producción**: las fases de recursos abiertos sin hacer, plantas y animales con imagen, rutas y dudas del texto hebreo ([#16](https://github.com/idiomaspuentes/taller/issues/16)).

**Lo que conviene saber antes de tocar nada**
- Cada dispositivo tiene su propia llave de Door43 (`taller-{dispositivo}-…`), y una cuenta puede tener hasta tres sesiones de Taller abiertas. Entrar otra vez en el mismo navegador reemplaza su propia llave. Una cuarta sesión cierra la que lleva más tiempo sin usarse (Door43 da esa fecha, `last_used_at`), así que una ventana privada olvidada se va antes que el teléfono de cada día. Cerrar sesión no borra la llave en Door43: sigue ocupando lugar hasta que ese navegador vuelva a entrar o una sesión nueva la desplace. La llave antigua (`tas-…`) cuenta como una sesión más. Antes del 17 de octubre, cada inicio de sesión borraba todas las llaves de Taller de esa cuenta, y algunas sesiones caídas que se atribuyeron a la copia de producción en QA pudieron ser esto. `npm run verify:sign-in` lo comprueba.
- El despliegue a Cloudflare lo hace Abel, o se hace con su visto bueno cada vez; desde una sesión de Claude el comando puede quedar bloqueado.
- Los datos de los recursos abiertos pesan unos 17 MB en `public/` y se rehacen con `npm run parallels:build`, `referents:build` y `trees:build`.

## Antes (2 de octubre): pruebas de la persona dueña

Orden acordado para lo que sigue; Abel prueba la app y va diciendo qué cambiar, y los cambios se anotan aquí o en incidencias.

1. **Probar de punta a punta con una cuenta real en producción** (`?server=production`): que la app cree `taller` limpio, que el webhook de producción entregue avisos (Recent Deliveries) y que el teléfono los reciba.
2. **Alineación y revisión en portugués con datos reales de QA**: cajas, banco de palabras, votos y propuestas; hasta ahora solo se vieron con un enlace inválido.
3. **Avisos**: urgencia alta, subtareas libres para un equipo, recordatorios sin abrir la app; borrar el Worker sobrante `taller`.
4. **CI en GitHub** (tipos y `verify:*` en cada cambio, publicación automática) y arreglar o retirar `verify:prep`.
5. **Producto**: pendientes de la alineación, dos espacios en una organización y el webhook de `pt-br_gl`.

**Entorno de pruebas local:** `npm run mock:door43` (con `MOCK_PM_ORG=es-419_gl`) y `npm run dev:lan`; entrar con `?mockUser=ana|bea|carla` (ver [scripts/mock-door43/README.md](../scripts/mock-door43/README.md)). Para QA real, abrir la app publicada con `?server=qa`.

**Cambios pedidos tras probar** *(se añaden aquí a medida que lleguen)*:
- **Menú de quien coordina** (2 de octubre): demasiados elementos. Proyectos, Organización y Plantillas pasan a un desplegable «Gestión»; queda Ahora · Mis tareas · Avisos · Equipo hoy · Gestión. En el teléfono el menú sigue plano. El Laboratorio solo existe en desarrollo.
- **Navegación por rol y menú de la persona** (2 de octubre), tras una revisión de diseño: la barra muestra solo lo diario de cada rol (equipo: Ahora · Mis tareas · Avisos; coordinación: Equipo hoy · Mis tareas · Avisos · Proyectos), igual en la barra inferior del teléfono (equipo con «Yo»). Todo lo personal pasa a un menú en el avatar (perfil, equipo, idioma, avisos, ajustes del equipo, cerrar sesión); desaparecen el chip de la cabecera, el menú «···» y la vista de rol (queda como «Ver como persona del equipo» solo en desarrollo y en QA). Quien coordina entra a «Equipo hoy» y ve su siguiente paso arriba de «Mis tareas». Se descartó el desplegable «Gestión» del cambio anterior.
- **«Mis tareas» para personas no técnicas** (2 de octubre): plan escrito en [PLAN_MIS_TAREAS.md](PLAN_MIS_TAREAS.md) (lista plana de tarjetas por lo que toca hacer, un botón por tarjeta, «Entregar» con confirmación, herramientas en la misma pestaña, sin jerga, «Ahora» dentro de «Mis tareas»). Pendiente de visto bueno antes de tocar código.
- **Fallo corregido** (2 de octubre): «Mis tareas» y «Ahora» se caían con una subtarea en espera (se usaba el idioma antes de declararlo). Venía del commit que tradujo las razones de espera y estaba publicado.

## Armonización por capítulo (26 de octubre)

Plan y estado: [`PLAN_ARMONIZACION_POR_CAPITULO.md`](PLAN_ARMONIZACION_POR_CAPITULO.md). Unido a `main` y probado en el mock con dos personas: una subtarea por capítulo para cada tipo de armonización (un proyecto que ya existe conserva cómo se cortan sus tareas: **no cambies un plan que ya tiene subtareas de armonización por sección a «por capítulo»**, porque al publicarlo se cerrarían con sus respuestas. Ester y Esdras no lo necesitan: el 26 de octubre, leído en producción, sus seis tareas de armonización ya tenían una subtarea por capítulo, diez por libro), la lista del capítulo por secciones, la presencia en vivo y «Seguir donde hace falta». El servidor de presencia mejorado está en `main` de `usfm-ast` (`packages/usfm-relay-server`). **Falta publicar** (lo hace Abel): el servidor de presencia en Cloudflare y `VITE_PRESENCE_URL` en la versión publicada; sin esa variable Taller funciona como antes.

## Qué sigue (por prioridad)

### 1. Terminar la experiencia en portugués
1. **Hecho:** Equipo hoy, encabezado y menús, Proyectos, tablero de equipo, Organización y los nombres de los libros (tabla aparte, solo para mostrar: `bookLabel`; `bookName` sigue en español porque se escribe en Door43). Probado en el mock en móvil y escritorio (Organización y Proyectos con datos mínimos). «Plantillas» se muestra como «Modelos» en portugués: que lo confirme la persona que revise.
   También hecho: `TeamsView` (fases y tareas, editor de tarea), `StepNav` y los campos de espera, quién puede tomarla y nivel mínimo. Las etiquetas y ayudas que construye el dominio en español (`types.ts`, `stepClaim.ts`) se traducen al mostrarlas con `src/domain/scopeNames.ts` (`localizeScope`); `verify:config` falla si aparece una frase nueva sin traducir. Probado en el mock en móvil y escritorio (crear una tarea y ver la lista). Dos decisiones para quien revise: «Avance» se muestra «Andamento» y «Plantillas» «Modelos».
   También hecho: `HelpsEditorView` y `PortionReviewView` (probados sin sesión en el navegador, en móvil; con Door43 real no se han visto). `ScriptureEditorView` (editor de versículos; probado sin sesión en el navegador con un contexto armado a mano; guardar, abrir la revisión y rehacer el borrador contra Door43 no se han visto) y los mensajes de error al guardar (`explainRepoFileError`: se traduce la frase y se deja tal cual el «Detalle técnico» que viene de Door43; esto cubre en parte el punto 1.5). `AfinacionView` (revisar notas y palabras clave) y `AlineacionView` (alinear y revisar la alineación), con los nombres de las categorías de notas (`src/domain/afinacionNames.ts`). **Solo se vieron en el navegador (móvil) con un enlace inválido**: el mock no trae el borrador, el original ni las notas, así que las pantallas con datos (cajas, banco de palabras, votos, propuestas) no se han visto en portugués; hay que recorrerlas con datos reales de QA. `ConversationView`, `DecisionCard` y las tarjetas de decisión (alineación y conflicto de versículos), los votos, el consenso y los cierres, y las vistas previas de Avisos/Mis tareas. Esas frases las construye el dominio en español (y el `summary` del evento se guarda así en el comentario de Door43); se traducen al mostrarlas con `src/domain/threadNames.ts` y `verify:config` comprueba cada frase con los constructores reales. Probado en el mock con la conversación de prueba (`#/mis-tareas/prueba`, solo en desarrollo): se vio el conflicto de versículos y sus opciones; las tarjetas de alineación (voto, consenso, cierre) solo con la prueba automática. Lo que escribe una persona nunca se traduce. `PublishView` (crear subtareas; probado en el mock hasta el diálogo de confirmación, sin confirmar la publicación, así que el aviso de éxito y el progreso solo están cubiertos por tipos y por lectura del código), `BookStepView` y su explorador de inventario (probado en el mock con un JSON de 3 porciones; «Inventariar» desde Door43 no se pudo probar sin el servidor real), el botón «Cerrar» de todos los diálogos, `AssignView` (asignar personas; probado en el mock cargando un inventario JSON de 3 porciones, sin llegar a asignar a nadie), `WorkflowsView` (modelos de flujo; probado en el mock creando uno desde el FCR). Los nombres de pasos y tareas dentro de un campo editable se muestran tal como están guardados (no se traducen para no cambiar lo que la persona escribe).
   También hecho: `FamiliarizeView`, `ReviewTaskControl`, `ReleaseVersionControl`, `PrincipalPassControl` y las pantallas de entrada (aviso de sesión, `WorkspaceDialog`, `SetupGate`, avisos push y del navegador, selector de idioma, errores de `push.ts`). Probado en el navegador: bienvenida y entrada en móvil y escritorio; las demás solo con `verify:config` y tipos (el mock no trae sus datos).
   **Falta**: las de gestión o laboratorio `QaAdminDialog`, `QaTestScenarioSection`, `SolverLabView`. Lo demás que muestra `grep -c "[áéíóúñ¿¡]" src/components/*.tsx` son puntos medios («·») y comentarios. Los motivos de error de `parseReviewRef` (`domain/reviewTask.ts`) siguen en español.
2. Editor, conversación y decisiones de alineación (ver lo que falta arriba).
3. ~~Nombres de los libros en portugués~~ (hecho; falta usarlos en `BookStepView` y `TeamsView`, que se traducen con sus pantallas).
4. Que una persona del equipo brasileño **revise** las traducciones: herramienta lista (`npm run translations:review` genera `docs/traduccion/revisar-portugues.html`; ver [TRADUCCION.md](TRADUCCION.md)). **Hecho (provisional):** la persona de Brasil la aprobó tal cual; el resto lo corregirá usando la app. Cuando devuelva correcciones sueltas, se aplican con `translations:apply` (ver [TRADUCCION.md](TRADUCCION.md)). Hasta entonces `pt.review.json` sigue vacío: nada está marcado como revisado.
5. Mensajes que llegan de Door43 tal cual (errores del servidor): decidir si se envuelven.

### 2. Espacios de trabajo, con datos reales
1. Recorrer en la interfaz un caso con **dos espacios en una organización** (elegir, cambiar, recargar limpio).
2. Crear el webhook de avisos en `pt-br_gl` (hoy solo existe en `es-419_gl`) y probar los avisos del espacio en portugués.
3. Decidir qué hacer con quien está en dos espacios de una organización y recibe avisos de ambos.

### 3. Avisos
1. Urgencia alta para menciones y asignaciones (hoy pueden tardar minutos con el teléfono en reposo).
2. Subtareas **libres para un equipo** (hoy no avisan) y recordatorios de plazo sin que nadie abra la app (necesita una cuenta de servicio de Door43). Hecho el 18 de octubre: el **recordatorio diario**, a la hora que cada persona elige, con un cron del Worker y lo que la app le cuenta al leer «Mis tareas», sin cuenta de servicio (`push-worker/README.md`).
3. Borrar el Worker sobrante `taller` en Cloudflare (se creó por error).

### 4. Alineación y revisión
Pendientes de [AFINACION_PROXIMOS_PASOS.md](AFINACION_PROXIMOS_PASOS.md): ocultar o plegar, atajos, accesibilidad, sugerencia automática de alineación (puntos 8, 9, 13, 16 a 20), y probar el arrastre largo en un teléfono real.

### 5. Técnico
- **CI** en GitHub: type-check + los `verify:*` en cada cambio; y despliegue automático a Pages (necesita un token de Cloudflare como secreto del repositorio).
- `verify:prep` falla desde antes y no está relacionado: arreglarlo o retirarlo.
- `packages/dcs-client`: copia del monorepo del LMS; decidir quién es la fuente (o publicarlo como paquete). Sus pruebas (`vitest`) no corren aquí.
- `usfm-ast` fijado en un commit: avisar cuando se mueva.
- Revisar el aviso de «Probar un conflicto» y otras herramientas de desarrollo que solo deben verse con `import.meta.env.DEV`.
- **«Mis tareas» con muchas fases abiertas: pedir a Door43 solo las tareas de cada persona** (Abel, 17 de octubre). Hoy Door43 filtra solo por organización, etiqueta `pm`, libro y abiertas; equipo, tarea y esperas se filtran en la app. Desde el 17 de octubre la lista se guarda en el aparato y al abrir se piden solo los cambios (`since`), así que una lista grande pesa la primera vez y no las siguientes. **Cuándo retomarlo:** cuando un libro tenga más de unas 500 subtareas abiertas (varias fases a la vez), o la primera carga de alguien que no es gestor pase de 5 s. **Qué es:** para quien no gestiona, una petición por etiqueta `pm/tarea:<id>` (las tareas de su equipo y las que esas esperan, según `waitsFor`), todas a la vez. **Lo que hoy lee la lista entera y hay que adaptar, cada uno con su prueba:** las tarjetas de su equipo (`buildBoard`), las esperas (`waitBlocks`), los pasos de revisión que puede tomar (`listStepClaimOffers`), los conteos de las listas de propuestas (`proposalListNumbers`, `proposalCount`), los pasos que se hacen una vez por capítulo (`withOnceSteps`) y las correcciones pedidas a otros equipos (`openItemsOf` en `myTasksBoard.ts`). Medido el 17 de octubre con Esdras: de 227 abiertas, 161 eran del propio equipo de un afinador TPS, así que entonces no valía la pena.
- **Libros y lo hecho fuera de Taller** (12 de noviembre): «Equipo hoy» muestra todos los libros del espacio, con
  lo hecho antes de Taller leído de `es-419/fuera-de-taller.json`. Quien coordina un equipo ve lo de su equipo. Ver
  [`PLATAFORMA.md`](PLATAFORMA.md) («Libros y lo hecho fuera de Taller»). **Falta** guardar el registro en producción
  (borrador con Tito, Rut, Jonás, 3 Juan y Efesios), con el visto bueno de Abel.
- **Las subtareas como incidencias de Door43 no escalan** (9 de noviembre): medido con un Nehemías de 1.157 subtareas, «Equipo hoy» baja 53 páginas (9 MB) y «Mis tareas» 37 la primera vez. Medidas, qué necesita de verdad ser una incidencia y la propuesta (pedir menos ahora; un índice de cada libro en un Worker después): [`ISSUES_Y_RENDIMIENTO.md`](ISSUES_Y_RENDIMIENTO.md). El mismo día se hizo «pedir menos» (cada libro guardado en el aparato, en IndexedDB; abrir un proyecto con lo ya leído; «Equipo hoy» con los libros a la vez): al volver a abrir la app, «Equipo hoy» pide 9 páginas en vez de 53. El 12 de noviembre se agregaron las páginas de 500 que Door43 permite (la primera vez, «Equipo hoy» pide 8 páginas en vez de 53). **Siguiente:** medirlo una o dos semanas en producción y después estudiar una alternativa a las incidencias. Ese estudio también tiene que resolver que el progreso de una subtarea se reescribe entero y el último que guarda pisa al otro. Criterios en [`ISSUES_Y_RENDIMIENTO.md`](ISSUES_Y_RENDIMIENTO.md).

### 6. Para el lanzamiento
1. (Hecho el 1 de octubre) La app publicada arranca en producción; QA solo con `?server=qa`.
2. Avisos en producción: el Worker ya acepta `git.door43.org` (1 de octubre); **falta crear el webhook** en la organización de producción (`es-419_gl`, con el mismo secreto que el de QA) y probarlo con un teléfono.
3. (Hecho el 1 de octubre) El repositorio creado por error en producción (`es-419_gl/gateway-tasks`) se borró, y el nombre pasó a `taller` antes del primer inicio de sesión real.
4. Revisar las políticas de datos (el Worker guarda las direcciones de push de cada dispositivo; ver su README).

## Reglas de trabajo acordadas
- La interfaz es para personas del equipo, no técnicas: lenguaje claro y cálido, móvil primero.
- Nada se publica ni se sube sin confirmar antes con quien lo pide; los secretos no entran al repositorio.
- Cada cambio visible se prueba en el navegador (móvil y escritorio) y lleva su prueba automática cuando tiene lógica.
- Commits en inglés, con una línea de título y un cuerpo que explique el porqué.

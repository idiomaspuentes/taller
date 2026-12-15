# Avisos push de TAS (Cloudflare Workers, plan gratuito)

Un Worker pequeño que hace llegar al teléfono un aviso cuando alguien te menciona o te asigna una subtarea, **aunque no tengas TAS abierto**.

```
Door43 ──(webhook firmado)──▶ Worker ──(Web Push cifrado)──▶ servicio de push del navegador ──▶ tu teléfono
                               ▲
   la app ──(suscribir, con tu token de Door43)──┘     KV: un registro por dispositivo
```

- El Worker **no guarda tu token**: lo usa una vez para preguntarle a Door43 quién eres.
- Guarda, por persona, la dirección que el navegador le da a cada dispositivo (hasta 5 por persona). Es un dato personal mínimo; se borra al desactivar los avisos o cuando el dispositivo deja de existir.
- Solo Door43 puede anunciar avisos: cada anuncio trae una firma con un secreto que solo conocen Door43 y el Worker.

## Qué avisa (y qué no)

Lo que **Door43 anuncia** (por el webhook):
- un comentario te **menciona** con `@tuusuario`;
- alguien comenta una subtarea que **tienes asignada**;
- te **asignan** una subtarea (otra persona; si la tomas tú, no);
- una tarjeta pide **una decisión** en una subtarea tuya o te menciona: «Hace falta tu decisión».

Un comentario que escribió la app (una entrega, un paso, un cierre) se cuenta como «Novedad en …», sin el nombre de
nadie delante. Lo que escribió una persona sigue siendo «ana: …».

Lo que **Door43 no anuncia** y la app pide (`POST /notify`), en el momento en que alguien lo causa:
- una subtarea quedó **libre para tu equipo**: porque se cerró lo que esperaba, porque alguien la devolvió, o porque
  se crearon las de un libro (una sola vez por persona: «12 subtareas libres para tu equipo»);
- **ya puedes empezar**: se cerró lo que esperaba una subtarea que tienes;
- **es tu turno** en un paso, o hay **un paso libre** para tu equipo, cuando se completa el paso anterior;
- se abrió **una decisión** para tu equipo.

A quién se le dice sale del plan (`memberIds` de cada tarea): es la gente que el proyecto tiene anotada en la tarea,
no la lista del equipo en Door43. Quien causa el aviso nunca lo recibe.

`/notify` pide el token de Door43 de quien lo llama y que esa persona pueda leer la subtarea. Quien llama dice de qué
subtarea se trata y a quién se avisa; **nunca el texto**: lo redacta el Worker a partir de la subtarea.

**El nombre y el idioma.** Todos los avisos nombran la subtarea igual: «3 Juan 1:5–8 · Alinear TPL · Afinación» (el
libro en palabras, el pasaje, la tarea y la fase). Cada dispositivo dice su idioma al suscribirse (y cada vez que la
persona lo cambia) y recibe los avisos en él. Las frases son las de la interfaz (`nt.*` en `src/i18n/locales/`) y
el código que las arma es el mismo de la app (`src/domain/noticeText.ts`): el Worker lo importa tal cual.

**El recordatorio diario** (`src/reminders.ts`, `src/domain/reminder.ts`): un día que la persona no entra a Taller,
a la hora que eligió (las 19:00 si no eligió), le llega un aviso con cuántas tareas la esperan («Tienes 3 tareas
esperando en Taller») y para quién es el trabajo («Hay pueblos que esperan estos recursos para traducir la Biblia a
su idioma.»). No cuenta días seguidos ni compara a nadie: el motivo no es una racha. Solo de lunes a viernes: el
sábado y el domingo, en la zona de cada persona, no hay recordatorio. Uno por día como mucho; nada si
no tiene tareas, si ya entró ese día o si lo apagó (menú → Notificaciones → Recordatorio diario). Viene encendido.
- El Worker no lee las tareas de nadie (no tiene cuenta de Door43). Cada vez que «Mis tareas» se lee, la app le dice
  (`POST /remind`, con el token de la persona) cuántas tareas son suyas y cuántas están libres para su equipo, la
  zona horaria del dispositivo y la hora elegida. Solo lo dice si hay algo nuevo (otro día, otras cuentas, otra
  hora): cada vez es una escritura.
- Un cron (`[triggers]` en `wrangler.toml`, cada media hora) recorre a quienes dejaron esos datos y avisa a los
  que les toca, tres avisos por vez como mucho (uno por dispositivo). Lo que hace falta saber de cada persona va como
  metadatos de su clave, así que la lista sola dice a quién le toca. El plan gratuito le da a una ejecución 50
  llamadas y 10 ms de procesador, y cifrar un aviso gasta unos 3 ms: así cada ejecución queda dentro, y los que no
  entran esperan la siguiente, aunque ya haya pasado su hora, el mismo día: de las 19:00 a la medianoche, unos 30
  dispositivos a la misma hora. 48 listas de claves al día (de 1 000; cada dos minutos eran 720, y Cloudflare avisaba
  todas las tardes de la mitad del límite) y, por recordatorio, una lectura, una escritura y un aviso por dispositivo.
- Lo que dice es lo último que vio la app. Una tarea asignada después ya llegó con su propio aviso; datos de hace más
  de dos semanas no se usan.

**«Continúa donde lo dejaste»** (`src/seguir.ts`, `src/domain/continueTask.ts`, desde el 2-12-2026): si la persona
dejó una tarea a medias, el recordatorio de ese día la nombra («Continúa donde lo dejaste» / «Nehemías 1:6–7 ·
Traducir notas: se abre justo donde quedó.») y abre `#/seguir`, que abre esa tarea en el punto donde quedó.
- Door43 no guarda quién abrió qué. Cada vez que se abre la herramienta de una subtarea, la app se lo dice al Worker
  (`POST /seguir`, con el token de la persona, desde cualquier aparato aunque no reciba avisos). El Worker lee la
  subtarea en Door43 con ese token para nombrarla y la guarda en `s:<servidor>:<persona>`. `GET /seguir` la devuelve.
- Al leer «Mis tareas», la app comprueba que esa tarea siga siendo de la persona y, si ya no lo es (la entregó, se
  cerró), le dice al Worker la que sigue a medias o que no hay ninguna (`issue: 0`).
- La hora: con «A la hora en que suelo entrar» (lo de siempre si nunca se eligió una hora), el aparato anota en qué
  media hora de cada día entre semana se abre Taller (solo en el aparato, tres semanas) y le dice al Worker la que más
  se repite, cuando ya hay cinco días. Mientras tanto, la hora elegida.
- Cuesta, por recordatorio, una lectura más; por tarea abierta (cuando cambia), una escritura.

**Desacuerdos de afinación** (#242). Al guardar respuestas o abrir un paso pendiente, la app registra en
`POST /coordinacion` la referencia al trabajo, los puntos, las huellas del texto y los vencimientos. El Worker
comprueba la pertenencia a la organización. En las claves `coord:` de KV no guarda el token de la persona,
el texto bíblico ni una lista de destinatarios. Un desacuerdo anterior a esta versión se registra al volver a
abrir su paso.

Cada cinco minutos, en una ejecución independiente del recordatorio diario, el Worker comprueba la tarea
más antigua que ya venció y agrupa hasta cuatro lotes compatibles. Son 288 consultas diarias a la lista de KV.
La cola y los reintentos pueden retrasar el aviso. La cuenta Taller necesita leer el plan, la configuración y
la rama del borrador, y poder comentar en la subtarea. El Worker comprueba las respuestas guardadas antes de
avisar, recalcula el plazo desde la última respuesta y descarta los puntos resueltos. Si falla una lectura o
el envío, vuelve a intentarlo con esperas crecientes. Si hay más de 25 archivos de decisiones de un libro,
la lectura se considera incompleta para respetar el límite de llamadas.

Cada comentario de Taller contiene una huella por punto y versión del texto. Si se pierde la respuesta de
Door43 después de publicar, esa huella permite reconocer el aviso. Sin servicio configurado o sin cuenta,
la app conserva el aviso al abrir la tarea y escribe la marca después de comentar. Para probarlo con datos
simulados, ejecuta `npm run verify:coordination-queue` desde la raíz.

No avisa todavía de:
- el recordatorio de plazo de una decisión **cuando nadie abre la app** (hoy lo hace la app misma; con el Worker se
  podría hacer con una cuenta de servicio de Door43).

## Poner en marcha (una vez)

Necesitas una cuenta gratuita de Cloudflare y Node. Todo se hace en esta carpeta (`push-worker/`).

1. `npm install`
2. `npx wrangler login` (abre el navegador para entrar a tu cuenta de Cloudflare).
3. Crear el almacén: `npx wrangler kv namespace create SUBSCRIPTIONS`. Copia el `id` que imprime en `wrangler.toml` (reemplaza `CAMBIAR-por-el-id…`).
4. Claves del servicio de push: `npm run keys` imprime `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY`. Guárdalas como secretos (te pide el valor):
   - `npx wrangler secret put VAPID_PUBLIC_KEY`
   - `npx wrangler secret put VAPID_PRIVATE_KEY`
5. Un secreto para las firmas de Door43 (invéntalo largo y al azar, por ejemplo con `node -e "console.log(crypto.randomUUID()+crypto.randomUUID())"`):
   - `npx wrangler secret put WEBHOOK_SECRET`
6. Revisa los valores de `wrangler.toml`:
   - `ALLOWED_HOSTS`: los servidores de Door43 cuya gente puede suscribirse (producción y QA; quita QA al lanzar si ya no se prueba).
   - `APP_URL` y `ALLOWED_ORIGINS`: la dirección donde se sirve la app (con HTTPS), sin barra final.
   - `VAPID_SUBJECT`: un correo de contacto, como `mailto:equipo@tudominio.org`.
7. `npx wrangler deploy`. Imprime la dirección del Worker, por ejemplo `https://tas-push.tucuenta.workers.dev`.

## Conectar Door43

En Door43 (QA), en la organización del equipo (`BSOJ`), ve a **Configuración → Webhooks → Añadir webhook → Gitea**:
- URL de destino: `https://tas-push.tucuenta.workers.dev/webhook`
- Tipo de contenido: `application/json`
- Secreto: el mismo `WEBHOOK_SECRET` del paso 5
- Eventos: **Incidencias** y **Comentarios de incidencias** (es lo que Door43 llama a las subtareas)
- Activo.

## Conectar la app

La app tiene que servirse por **HTTPS** (los avisos push no funcionan por `http://` en el teléfono). La forma gratuita es Cloudflare Pages:

1. En la raíz del proyecto, crea `.env.production.local` con `VITE_PUSH_URL=https://tas-push.tucuenta.workers.dev`.
2. `npm run build`
3. `npx wrangler pages deploy dist --project-name tas` (la primera vez crea el proyecto y da una dirección `https://tas.pages.dev`).
4. Pon esa dirección en `APP_URL` y `ALLOWED_ORIGINS` de `wrangler.toml` y vuelve a hacer `npx wrangler deploy`.

## Probar en el teléfono

1. Abre la dirección de Pages en el teléfono, entra a QA, y **instala la app** (menú del navegador → «Instalar» / «Añadir a pantalla de inicio»). En iPhone, los avisos solo funcionan con la app instalada.
2. En el menú de la app: **Avisos con la app cerrada → Activar en este dispositivo** y acepta el permiso.
3. Pide a otra persona que te mencione en un comentario de una subtarea. Debe llegarte el aviso con la app cerrada; al tocarlo abre la subtarea.

## Si algo no llega

- `npx wrangler tail` muestra en vivo lo que recibe el Worker.
- Cada envío deja una línea: `push` (`sent`, `failed` o `gone`), el `status` con que respondió el servicio de avisos (Google, Mozilla, Apple), el aparato (los últimos 8 caracteres de su dirección, la misma que guarda la clave `u:`) y, si lo rechazó, su `reason`. Cada vuelta del recordatorio deja otra con `round`. Se guardan unos días en Workers Logs (panel de Cloudflare → el Worker → Logs), así que se pueden mirar después.
- Si el envío salió `sent` y el aviso no se vio, el fallo está en el aparato: permisos del navegador o de la app instalada, ahorro de batería, «No molestar».
- En Door43, el webhook tiene una lista de entregas con la respuesta del Worker (debe ser 200; 401 = el secreto no coincide).
- Un dispositivo que dejó de existir se borra solo la próxima vez que se le intenta avisar.

## Límites del plan gratuito

Cloudflare Workers gratis: 100 000 peticiones al día; KV: 100 000 lecturas y 1 000 escrituras al día. Para un equipo pequeño sobra con mucho margen. Web Push no cuesta nada.

## Pruebas

Desde la raíz del proyecto: `npm run verify:push-worker` (primero los tipos del Worker, `tsc -p push-worker`, que incluyen el código de `src/` que importa; luego el Worker: suscripción, firma del webhook, a quién se avisa, cifrado y firma reales, y el recordatorio diario: la hora de cada zona, uno por día) y `npm run verify:push-client` (la app, también qué le dice al recordatorio y cuándo).

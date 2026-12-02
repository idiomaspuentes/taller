# Door43 de mentira

Un Door43 en memoria para probar TAS con varias personas sin tocar ningún servidor real.

```
npm run mock:door43        # http://localhost:8787
npm run dev -- --port 5177 # persona 1
npm run dev -- --port 5178 # persona 2
```

Cada puerto es un origen distinto, así que cada pestaña guarda su propia sesión.

## Qué contiene

- El plan y las subtareas del proyecto NEH (`BSOJ/taller`) y el borrador en español (`es-419_gl/es-419_glt`, rama `neh`). Todo se escribe aquí, en memoria.
- Los textos públicos de unfoldingWord (hebreo, notas, palabras, artículos) se leen de `qa.door43.org`, sin credenciales y solo lectura, y se guardan en caché.
- Los léxicos del idioma (`es-419_uhl`, `es-419_ugl`) también, salvo que una prueba haya puesto el suyo: sin ellos ninguna palabra del original tenía entrada.
- Personas de prueba: `ana` (coordina), `bea`, `carla`. Sus tokens son `token-ana`, `token-bea` y `token-carla`.
- También se entra por la pantalla de inicio de sesión, con la contraseña de prueba `clave-<usuario>` (`clave-ana`): como en Door43, cada inicio crea una llave, y la app borra antes la anterior de ese mismo dispositivo (`GET /__mock/log` lo muestra). Sirve para probar una misma persona en dos pestañas de puertos distintos. La pantalla usa el servidor de la sesión guardada, así que antes se pone una sesión con `host` del mock (la de abajo con cualquier token); al no valer, la app pide entrar.

## Entrar como una persona

En la consola de cada pestaña (cambia el usuario) y **recarga la página** (cambiar solo el `#` no recarga):

```js
localStorage.clear();
const scopes = ["read:user","read:organization","write:repository","write:issue","write:organization","read:notification"];
localStorage.setItem("gt-dcs-session", JSON.stringify({ host: "http://localhost:8787", username: "ana", token: "token-ana", scopes, scopesVersion: 2, canManage: true, teams: [] }));
localStorage.setItem("gt-context", JSON.stringify({ book: "NEH", contentOrg: "es-419_gl", host: "http://localhost:8787", lang: "es-419", pmOrg: "BSOJ" }));
localStorage.setItem("gt-context-confirmed", "1");
location.reload();
```

## Con un libro de verdad

`MOCK_ROSTER=<archivo.json>` cambia las cinco personas de prueba y su único equipo por las personas y los equipos
de una organización, para probar quién ve qué: `{ "owners": ["login"], "teams": [{ "name": "pm-afinadores-tpl",
"description": "Afinadores TPL", "members": ["login"] }] }`. Cada persona entra con `token-<login>`, y los equipos se
pueden crear y cambiar desde «Organización», como en Door43.

`MOCK_PM_ORG=es-419_gl MOCK_SEED_BOOK=TIT npm run mock:door43` empieza con lo publicado de ese libro (los dos
textos, las notas y las preguntas), leído una vez de Door43, sin credenciales. `MOCK_PORT=8797` lo pone en otro
puerto cuando el 8787 está ocupado.

Con un libro también siembra unos artículos que el libro cita: los primeros términos de su lista de palabras en
`es-419_tw` y los primeros artículos que sus notas nombran en `es-419_ta` (cuatro de cada uno;
`MOCK_SEED_ARTICLES=n` cambia cuántos, `0` ninguno; si la organización no tiene uno, se salta). Se leen de Door43
publicado, como el resto de lo sembrado; si el libro no tiene lista de palabras propia, se toman los términos de la de
unfoldingWord. Las fuentes en inglés de los artículos (`en_tw`, `en_ta`) se leen del QA, como los demás textos de
unfoldingWord.

### Una subtarea de un artículo (Palabras o Academia)

Con el mock sembrado (`MOCK_PM_ORG=es-419_gl MOCK_SEED_BOOK=EST`, en el 8787), en una pestaña de la app en desarrollo
(con otro puerto o libro, antes de cargarlo: `window.__mockHost = "http://localhost:8797"`, `window.__mockBook = "TIT"`):

```js
await import("/scripts/mock-door43/articles-setup.js?v=" + Date.now());
await window.__article("palabras");                  // la subtarea de Ana sin empezar: devuelve la URL de su editor
await window.__article("academia", { review: true }); // el borrador de Ana con un párrafo cambiado, en revisión: la URL de Bea
window.__as("bea"); location.href = url;             // con la sesión de quien abre
await window.__stepUrl("ana", "borrador");           // después, la URL de otro paso de esa subtarea, para otra persona
```

Publica un plan del proceso FCR para el libro (Ester, salvo `__mockBook`), con un pasaje que cita el primer artículo sembrado de cada recurso, y la subtarea pedida
asignada a Ana. Con `{ review: true }` deja hechos los pasos antes de la revisión en pares, abre la revisión (el PR) y
cambia el primer párrafo del artículo en la rama de Ana. Así se recorre la revisión en pares de un artículo: proponer
otras palabras, que Ana las use en el editor de ayudas, y la segunda vuelta con solo ese párrafo marcado.

`npm run verify:proposals-mock` (con `MOCK_HOST=http://localhost:8797` si no está en el 8787), con el mock sembrado
con `TIT`, recorre la lista de armonización de notas: una persona propone un cambio, lo que otra escribe encima es un
ajuste que quien propuso acepta o no, otras dos lo apoyan y la nota queda abierta 72 horas para quien falta opinar; al
cerrar la lista se escribe en el borrador del equipo (y lo acordado sobre el texto se pide a quien lo mantiene), y la
subtarea se entrega. Publica su propio plan del libro. Pide un mock recién arrancado: con trabajo ya hecho sobre sus
notas, o sin un mock con ese libro, no se ejecuta (`POST /__mock/reset` también borra lo sembrado: hay que arrancarlo
de nuevo). El mock empieza a atender antes de terminar de sembrar; espere a la línea de los artículos.

## Como Door43, donde las pruebas se apoyan

`npm run verify:mock-door43` lo comprueba con un mock propio en un puerto libre:

- Agregar etiquetas a un issue (`POST …/issues/{n}/labels`, por id o por nombre) las agrega; `PUT` las reemplaza.
- El `merge_base` de un PR es donde se cortó la rama de trabajo, no la punta de la base al abrirlo: un cambio del
  borrador del equipo hecho después de cortar la rama se ve como conflicto, como en Door43.
- `GET …/raw/{archivo}` (con `?ref=`) da el archivo tal cual.

## Para mirar y reiniciar

- `GET /__mock/log`: escrituras hechas y peticiones que el servidor no implementa.
- `GET /__mock/files?repo=es-419_gl/es-419_glt&branch=neh` (añade `&path=16-NEH.usfm` para ver un archivo).
- `POST /__mock/reset`: vuelve al estado inicial.

## Medir cuánto pide una pantalla

- `GET /__mock/stats`: peticiones y bytes por tipo de petición desde el último `POST /__mock/stats/reset`, y cuánto
  tiempo estuvo ocupado el servidor (`busyMs`). Las búsquedas de subtareas se paginan y respetan `since` como en Door43.
- `MOCK_FULL_ISSUES=1`: cada subtarea viene completa, como la manda Door43 (unos 2,5 KB además de su texto).
- `MOCK_LATENCY_MS` y `MOCK_LIST_LATENCY_MS`: lo que tarda cada respuesta, y cada página de subtareas.
- `MOCK_MAX_ITEMS`: cuántas subtareas caben en una página (500, como en Door43; 50 es un Gitea sin cambiar). Se lee en
  `GET /api/v1/settings/api`, como en el servidor real.
- `npx tsx --tsconfig tsconfig.scripts.json scripts/mock-door43/seed-big-book.mts NEH:6:0 EZR:6:0.9`: siembra libros
  del tamaño de los reales con el plan FCR (libro:porciones por capítulo:parte cerrada). Mejor con `MOCK_NO_SAMPLE=1`.

Lo medido así y la propuesta que sale de ahí: [`docs/ISSUES_Y_RENDIMIENTO.md`](../../docs/ISSUES_Y_RENDIMIENTO.md).

/**
 * What a person reads when Door43 refuses something: its own words for the common refusals, never the raw request.
 *
 *   npm run verify:user-error
 */
import assert from "node:assert/strict";
import { DcsApiError } from "@ip-lms/dcs-client";
import { explainError, isNetworkError } from "../src/dcs/userError";
import { BootstrapError, explainRepoFileError, type BootstrapStep } from "../src/dcs/repoFile";
import { getUiLanguage, setUiLanguage } from "../src/i18n/language";
import { Door43UnreachableError } from "../src/dcs/sessionExpiry";
import { translate, type MessageKey } from "../src/i18n/messages";

const raw = "DCS request failed: GET /repos/issues/search -> 403";
let passed = 0;
function check(name: string, run: () => void) {
  run();
  passed += 1;
  console.log(`  ok  ${name}`);
}

check("an account that is not activated is told to activate it", () => {
  const said = explainError(new DcsApiError(raw, 403, { message: "This account is not activated." }));
  assert.match(said, /no está activada/);
  assert.doesNotMatch(said, /DCS request failed/);
});
check("another refusal speaks of permissions, not of the request", () => {
  const said = explainError(new DcsApiError(raw, 403, { message: "forbidden" }));
  assert.match(said, /permisos/);
  assert.doesNotMatch(said, /GET/);
});
check("a server failure asks to try again later", () => {
  assert.match(explainError(new DcsApiError("DCS request failed: GET /x -> 502", 502)), /unos minutos/);
});
check("no answer at all speaks of the connection", () => {
  assert.match(explainError(new TypeError("Failed to fetch")), /conexión/);
});
check("an expired session keeps its own sentence", () => {
  assert.match(explainError(new DcsApiError("DCS request failed: GET /user -> 401", 401)), /sesión/);
});
check("a message already written for people is left alone", () => {
  assert.equal(explainError(new Error("El equipo no tiene todos los repos de esta tarea.")), "El equipo no tiene todos los repos de esta tarea.");
});
check("a draft that changed in Door43 says what to do, with no branch, repository nor code", () => {
  // Fase 1, C8: Notas saved after the draft's branch was deleted showed the branch next to «Todo guardado».
  const refused = new DcsApiError("DCS request failed: PUT /repos/es-419_gl/es-419_tn/contents/tn_EST.tsv -> 422", 422, { message: "sha does not match" });
  const said = explainError(new Error(explainRepoFileError(refused, { owner: "es-419_gl", repo: "es-419_tn", filepath: "tn_EST.tsv", branch: "trabajo/est/notas-ayuda/ana/5" })));
  assert.match(said, /vuelva a entrar/);
  assert.doesNotMatch(said, /trabajo\/|es-419|tn_EST|HTTP|sha|Detalle/);
  assert.doesNotMatch(said, /abriste|escribiste|\bsal\b|vuelve/, "trata de usted");
});
check("without a connection the text editor says so in Spanish, not «Failed to fetch» (#97, #94)", () => {
  const offline = new TypeError("Failed to fetch");
  const where = { owner: "es-419_gl", repo: "es-419_glt", filepath: "17-EST.usfm", branch: "trabajo/est/tpl/ana/3" };
  for (const err of [offline, new BootstrapError("Failed to fetch", "task-branch", undefined, offline), new Error("No se pudo guardar", { cause: offline })]) {
    const said = explainRepoFileError(err, where);
    assert.match(said, /No hay conexión con Door43/);
    assert.doesNotMatch(said, /Failed to fetch|es-419_glt/);
    assert.match(explainError(err), /No hay conexión con Door43/);
  }
  assert.equal(isNetworkError(new TypeError("NetworkError when attempting to fetch resource.")), true, "Firefox");
  assert.equal(isNetworkError(new DcsApiError("server", 500)), false);
  assert.match(explainError(offline), /Revise su internet y vuelva a intentarlo/, "trata de usted");
});
const where = { owner: "es-419_gl", repo: "es-419_tn", filepath: "tn_EST.tsv", branch: "trabajo/est/ana/5" };
const detail = "HTTP 500 PUT /repos/es-419_gl/es-419_tn/contents/tn_EST.tsv trabajo/est/ana/5";
const rejected = (status: number) => new DcsApiError(detail, status, { message: detail });
const preparation: Record<BootstrapStep, MessageKey> = {
  repo: "err.openProject",
  "default-branch": "err.mainDraft",
  "book-branch": "err.groupDraft",
  "file-create": "err.createDraft",
  "file-copy": "err.copyDraft",
  "task-branch": "err.taskDraft",
  "pr-close": "err.closeReview",
  "work-branch-delete": "err.removeDraft",
  "trunk-merge": "err.saveGroup",
  "principal-pass": "err.saveMain",
};
const cases: [unknown, MessageKey, boolean?][] = [
  [rejected(401), "signIn.expired"],
  [new BootstrapError(detail, "task-branch", 401), "signIn.expired"],
  [rejected(403), "err.forbidden"],
  [new BootstrapError(detail, "repo", 403, new DcsApiError(detail, 403, { message: "This account is not activated." })), "err.notActivated"],
  [new BootstrapError(detail, "task-branch", 401, new Door43UnreachableError(detail)), "err.network"],
  [rejected(404), "err.missingDraft"],
  [rejected(404), "err.createDraft", true],
  [rejected(409), "err.draftChanged"],
  [new Error(detail, { cause: rejected(422) }), "err.draftChanged"],
  [rejected(429), "err.busy"],
  [rejected(500), "err.server"],
  [rejected(400), "err.saveFailed"],
  [new Error(detail), "err.saveFailed"],
  [new BootstrapError(detail, "repo", 404), "err.missingProject"],
  [new BootstrapError(detail, "book-branch", undefined, new TypeError("Failed to fetch")), "err.network"],
];
for (const step of Object.keys(preparation) as BootstrapStep[]) {
  cases.push([new BootstrapError(detail, step, 500), preparation[step]]);
  cases.push([new BootstrapError(detail, step, 403), "err.forbidden"]);
}
const original = getUiLanguage();
try {
  for (const [error, key, creating] of cases) {
    check(`save error in both languages: ${key} (${error instanceof BootstrapError ? error.step : "write"})`, () => {
      for (const language of ["es", "pt"] as const) {
        setUiLanguage(language);
        const said = explainRepoFileError(error, { ...where, creating });
        assert.equal(said, translate(language, key));
        assert.doesNotMatch(said, /HTTP|es-419|tn_EST|trabajo\/|repositorio|repositório|Detalle técnico|\b(?:rama|sha|PUT)\b/i);
        if (language === "es") assert.doesNotMatch(said, /\b(?:tú|tu|tus|inicia|vuelve|crea|pide|revisa|espera|busca|reintenta)\b/i);
        else assert.notEqual(said, translate("es", key));
      }
    });
  }
  check("a timeout while checking a draft keeps the recovery instructions", () => {
    for (const language of ["es", "pt"] as const) {
      setUiLanguage(language);
      const timeout = translate(language, "se.timeout");
      assert.equal(explainRepoFileError(new Error(timeout), where), timeout);
    }
  });
} finally {
  setUiLanguage(original);
}
console.log(`\nverify-user-error: ${passed} checks passed.`);

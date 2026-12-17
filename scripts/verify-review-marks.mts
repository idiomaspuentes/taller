/**
 * Self-test for the «revisada» marks of a review: the text stamp, and reading and writing them in the progress marker.
 * Run: npx tsx scripts/verify-review-marks.mts
 */
import { noteProgress, isReviewed, textStamp } from "../src/domain/reviewMarks.ts";
import { encodeTaskProgressMarker, emptyTaskProgress, parseTaskProgressMarker, reviewMarksOf, upsertTaskProgressInBody, withReviewMark, withStepApproval, withStepWork } from "../src/domain/taskProgress.ts";

let failed = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : detail ? ` — ${detail}` : ""}`);
  if (!ok) failed++;
}

// The stamp
check("the same text gives the same stamp", textStamp("Nota uno", "Respuesta") === textStamp("Nota uno", "Respuesta"));
check("other words give another stamp", textStamp("Nota uno") !== textStamp("Nota dos"));
check("re-wrapped spaces do not change it", textStamp("Nota  uno\n y dos ") === textStamp("Nota uno y dos"));
check("the answer counts", textStamp("Pregunta", "A") !== textStamp("Pregunta", "B"));
check("a question and its answer are not one text", textStamp("ab", "c") !== textStamp("a", "bc"));
check("the stamp is short and plain", /^[0-9a-f]{8}$/.test(textStamp("áé ñ")));
const marks = { "1:4 tn-ab12": textStamp("Nota uno") };
check("reviewed while the text is the same", isReviewed(marks, "1:4 tn-ab12", textStamp("Nota uno")));
check("not reviewed once the author changed it", !isReviewed(marks, "1:4 tn-ab12", textStamp("Nota uno cambiada")));
check("not reviewed when never marked", !isReviewed(marks, "1:5 tn-cd34", textStamp("Nota uno")));

// The marker
let marker = withReviewMark(emptyTaskProgress(), "review", "Bea", "1:4 tn-ab12", "aaaaaaaa");
check("a mark is kept under the reviewer in lower case", reviewMarksOf(marker, "review", "bea")["1:4 tn-ab12"] === "aaaaaaaa");
check("another reviewer sees none of it", Object.keys(reviewMarksOf(marker, "review", "carla")).length === 0);
check("marking the same again changes nothing", withReviewMark(marker, "review", "bea", "1:4 tn-ab12", "aaaaaaaa") === marker);
marker = withReviewMark(marker, "review", "bea", "1:5 tn-cd34", "bbbbbbbb");
const body = upsertTaskProgressInBody("Texto de la incidencia", marker);
const read = parseTaskProgressMarker(body);
check("what is written is read back", reviewMarksOf(read, "review", "bea")["1:5 tn-cd34"] === "bbbbbbbb" && Object.keys(reviewMarksOf(read, "review", "bea")).length === 2);
check("the text of the issue is kept", body.startsWith("Texto de la incidencia"));
check("seats and approvals written after keep the marks", reviewMarksOf(withStepApproval(read, "review", "bea", true), "review", "bea")["1:4 tn-ab12"] === "aaaaaaaa");
check("the count of work written after keeps the marks", Object.keys(reviewMarksOf(withStepWork(read, "review", { done: 1, total: 3 }), "review", "bea")).length === 2);
const retaken = withReviewMark(read, "review", "bea", "1:4 tn-ab12", null);
check("a mark can be taken back", !("1:4 tn-ab12" in reviewMarksOf(retaken, "review", "bea")) && "1:5 tn-cd34" in reviewMarksOf(retaken, "review", "bea"));
const cleared = withReviewMark(withReviewMark(retaken, "review", "bea", "1:5 tn-cd34", null), "review", "bea", "zz", null);
check("with none left the field goes away", !encodeTaskProgressMarker(cleared).includes("reviewed"));

// Rubbish is dropped when read
const dirty = `<!-- gateway-task-progress ${JSON.stringify({ schema: "gateway-task-progress-2", doneStepIds: [], steps: { review: { assignees: [], approvals: [], reviewed: { Bea: { ok: "11111111", empty: "", num: 5, "": "x" }, "  ": { a: "b" }, ana: "no", carla: [] } } } })} -->`;
const clean = parseTaskProgressMarker(dirty);
check("only well formed marks are kept", JSON.stringify(clean.steps?.review?.reviewed) === JSON.stringify({ bea: { ok: "11111111" } }), JSON.stringify(clean.steps?.review?.reviewed));
check("a marker without them reads as before", parseTaskProgressMarker(encodeTaskProgressMarker(emptyTaskProgress())).steps === undefined);

const summary = noteProgress(["agree", "ask", "missing", "seen", "other"], new Set(["agree", "ask", "missing"]), new Set(["ask", "outside"]), new Set(["missing"]));
check("requests and approvals never count twice", summary.done === 2 && summary.asked.size === 1);
check("viewing or someone else's comment cannot approve a note", summary.pending.join() === "missing,seen,other");
check("sending only marks translated pending notes", [...summary.bulk].join() === "seen,other");

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nAll good");

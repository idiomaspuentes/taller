/**
 * The author takes back a draft she handed in while nobody has opened it (Abel, 1 December 2026), and the review
 * notes when a reviewer opens a draft handed in again. Run: npm run verify:retake-unopened
 */
import { approveStep, askForChanges, canRetakeUnopened, claimStep, reviewOpened, takeBack, withReviewOpened } from "../src/domain/stepClaim.ts";
import { emptyTaskProgress, encodeTaskProgressMarker, parseTaskProgressMarker, withStepApproval, withStepWork, type TaskProgressMarker } from "../src/domain/taskProgress.ts";
import type { TaskStep } from "../src/domain/types.ts";

let failed = 0;
function check(cond: unknown, what: string): void {
  console.log(`${cond ? "ok  " : "FAIL"} ${what}`);
  if (!cond) failed++;
}

const draft: TaskStep = { id: "borrador", name: "Borrador", claimMode: "none" };
const pair: TaskStep = { id: "pares", name: "Pares", claimMode: "exclusive", closing: "approval", includeAuthorInApproval: true, excludePriorStepIds: ["borrador"] };
const steps = [draft, pair];
const at = "2026-12-01T12:00:00.000Z";
const handIn = (p: TaskProgressMarker): TaskProgressMarker => ({ ...p, doneStepIds: [...p.doneStepIds.filter((id) => id !== "borrador"), "borrador"] });
const saved = (p: TaskProgressMarker) => parseTaskProgressMarker(encodeTaskProgressMarker(p));

// First delivery.
const delivered = handIn(emptyTaskProgress());
check(!reviewOpened(steps, delivered, pair), "handed in, nobody took the review: nobody opened it");
check(canRetakeUnopened("elisha", steps, delivered, pair, "elisha"), "the author may take it back from her card");
check(!canRetakeUnopened("abel", steps, delivered, pair, "elisha"), "nobody else may");
const taken = claimStep(delivered, pair, "abel");
check(reviewOpened(steps, taken, pair), "a reviewer took the review: taking it opens it");
check(!canRetakeUnopened("elisha", steps, taken, pair, "elisha"), "so the card no longer offers to take it back");

// Changes asked, handed in again.
const back = askForChanges(taken, steps, pair, "abel", "0123abcd");
check(!canRetakeUnopened("elisha", steps, back, pair, "elisha"), "while it is hers to correct, there is nothing to take back");
const again = saved(handIn(back));
check(!reviewOpened(steps, again, pair), "handed in again, the reviewer keeps his seat but has not opened the new version");
check(canRetakeUnopened("elisha", steps, again, pair, "elisha"), "so she may take it back to change something");

// The reviewer opens it.
check(withReviewOpened(again, steps, pair, "bea", at) === again, "somebody not seated opening it changes nothing");
check(withReviewOpened(again, steps, pair, "elisha", at) === again, "the author opening her own review changes nothing");
const opened = saved(withReviewOpened(again, steps, pair, "Abel", at));
check(opened.steps?.pares?.opened?.by === "Abel" && opened.steps.pares.opened.at === at, "the seated reviewer opening it is noted, and kept when saved");
check(withReviewOpened(opened, steps, pair, "abel", "2026-12-02T00:00:00.000Z") === opened, "noted once: opening it again changes nothing");
check(reviewOpened(steps, opened, pair) && !canRetakeUnopened("elisha", steps, opened, pair, "elisha"), "once he opened it, her card no longer offers to take it back");
check(opened.steps?.pares?.assignees.includes("abel") && opened.doneStepIds.includes("borrador"), "noting it touches neither the seat nor the delivery");
check(withReviewOpened(taken, steps, pair, "abel", at) === taken, "a first delivery is not noted: the seat says it");
check(withReviewOpened(back, steps, pair, "abel", at) === back, "nor a draft that is with its author");

// Other writes on the step carry the note along.
check(saved(withStepApproval(opened, "pares", "elisha", true)).steps?.pares?.opened?.by === "Abel", "an approval saved on the step keeps who opened it");
check(saved(withStepWork(opened, "pares", { done: 1, total: 3 })).steps?.pares?.opened?.by === "Abel", "a count of the review's work keeps it too");
check(saved(approveStep(opened, pair, "abel", "elisha", { withoutAuthor: true })).doneStepIds.includes("pares"), "the reviewer can still approve a version he opened");

// Sent back again: the next version is new.
const backAgain = saved(askForChanges(opened, steps, pair, "abel", "4567cdef"));
check(backAgain.steps?.pares?.opened === undefined, "asking for changes again forgets who opened the last version");
const retaken = saved(takeBack(saved(handIn(backAgain)), steps, pair, "elisha", "elisha"));
check(retaken.steps?.pares?.opened === undefined && !retaken.doneStepIds.includes("borrador"), "taking it back leaves the draft hers, with nothing opened");
const thirdTime = saved(handIn(retaken));
check(canRetakeUnopened("elisha", steps, thirdTime, pair, "elisha"), "handed in once more, she may take it back again until he opens it");

if (failed) {
  console.error(`verify-retake-unopened: ${failed} failed`);
  process.exit(1);
}
console.log("verify-retake-unopened: ok");

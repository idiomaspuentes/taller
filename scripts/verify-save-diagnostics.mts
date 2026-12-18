import assert from "node:assert/strict";
import { DcsApiError } from "@ip-lms/dcs-client";
import { setActiveScope } from "../src/domain/scope";
import { recordSaveFailure, saveFailures, clearSaveFailures } from "../src/dcs/saveDiagnostics";

const values = new Map<string, string>();
let blocked = false;
Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
  setItem(key: string, value: string) {
    if (blocked) throw new Error("quota");
    values.set(key, value);
  },
  getItem: (key: string) => values.get(key),
  removeItem: (key: string) => values.delete(key),
} });

const sensitive = "traduccion-privada token-ficticio https://test.invalid/secret";
for (const [status, reason] of [[409, "conflict"], [422, "rejected"], [401, "session"], [403, "permission"], [503, "server"]] as const) {
  const error = new Error(sensitive, { cause: new DcsApiError(sensitive, status, { secret: sensitive }) });
  recordSaveFailure("tpl", "auto", true, Date.now(), error);
  const row = saveFailures()[0]!;
  assert.equal(row.status, status);
  assert.equal(row.reason, reason);
  assert.equal(row.localCopy, true);
}
recordSaveFailure("notes", "finish", false, Date.now(), new TypeError("Failed to fetch " + sensitive));
assert.equal(saveFailures()[0]?.reason, "network");
recordSaveFailure("helps", "leave", true, Date.now(), new Error(sensitive), true);
assert.equal(saveFailures()[0]?.reason, "conflict");
const [key, raw] = [...values][0]!;
assert(!raw.includes("privada") && !raw.includes("token") && !raw.includes("secret"));
const sample = saveFailures()[0]!;
values.set(key, JSON.stringify([{ ...sample, text: sensitive }, { ...sample, editor: sensitive }, { ...sample, status: sensitive }]));
assert.deepEqual(saveFailures(), [sample]);
values.set(key, "broken");
assert.deepEqual(saveFailures(), []);
for (let i = 0; i < 24; i++) recordSaveFailure("tps", "manual", true, Date.now(), new DcsApiError(sensitive, 500 + i));
assert.equal(saveFailures().length, 20);
assert.equal(saveFailures()[0]?.status, 523);
assert.equal(saveFailures()[19]?.status, 504);
setActiveScope("second");
assert.deepEqual(saveFailures(), []);
blocked = true;
recordSaveFailure("tps", "local", false, Date.now());
assert.equal(saveFailures()[0]?.reason, "storage");
assert(clearSaveFailures());
assert.deepEqual(saveFailures(), []);
setActiveScope("");
assert.equal(saveFailures().length, 20);
blocked = false;
assert(clearSaveFailures());
assert.equal(values.size, 0);
console.log("OK: causas, privacidad, datos dañados, límite, espacios, almacenamiento lleno y borrado.");

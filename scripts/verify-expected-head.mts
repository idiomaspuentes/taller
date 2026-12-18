import assert from "node:assert/strict";
import { encodePortionPrMarker, PORTION_PR_SCHEMA } from "../src/domain/portionPr";
import { mergePortionPrIfOpen, submitPortionPrApproval } from "../src/dcs/portionPr";
import type { GtSession } from "../src/dcs/auth";
import { tNow } from "../src/i18n/messages";

const session = { host: "https://mock.invalid", token: "mock", username: "ana" } as GtSession;
const marker = { schema: PORTION_PR_SCHEMA, owner: "team", repo: "book", number: 1, htmlUrl: "", head: "draft", base: "main", issueNumber: 2 };
const issue = { number: 2, title: "TIT 1:1", body: encodePortionPrMarker(marker) } as Parameters<typeof mergePortionPrIfOpen>[1];
const expectedHead = "a".repeat(40);
const stale = { message: tNow("rv.reviewStale") };
const originalFetch = globalThis.fetch;
try {
  for (const scenario of ["approval", "merge", "tsv", "usfm"]) {
    const usfm = scenario === "usfm";
    let tip = expectedHead;
    let writes = 0;
    const refs: string[] = [];
    const sent: Record<string, string>[] = [];
    globalThis.fetch = async (input, init) => {
      const url = new URL(String(input));
      const path = url.pathname;
      const body = JSON.parse(String(init?.body ?? "{}"));
      if (path.endsWith("/pulls/1")) return Response.json({ state: "open", head: { ref: marker.head, sha: tip }, merge_base: "ancestor" });
      if (path.endsWith("/git/refs/heads/draft")) return Response.json({ ref: "refs/heads/draft", object: { sha: tip } });
      if (path.endsWith("/files")) return Response.json([{ filename: usfm ? "57-TIT.usfm" : "tn.tsv" }]);
      if (path.endsWith("/comments")) return Response.json([]);
      if (path.endsWith("/reviews")) {
        sent.push(body);
        tip = "changed";
        return Response.json({ id: 1, state: "APPROVED", commit_id: expectedHead });
      }
      if (path.endsWith("/merge")) {
        sent.push(body);
        if (scenario === "merge") tip = "changed";
        return Response.json({ message: "conflict" }, { status: 409 });
      }
      if (path.includes("/contents/")) {
        if (init?.method === "PUT") {
          writes++;
          tip = "changed";
          return Response.json({ message: "concurrent write" }, { status: 409 });
        }
        if (!usfm && path.endsWith(".usfm")) return Response.json({}, { status: 404 });
        const ref = url.searchParams.get("ref")!;
        refs.push(ref);
        const word = ref === expectedHead ? "approved" : "old";
        const text = usfm ? "\\id TIT\n\\c 1\n\\p\n\\v 1 " + word + "\n" : "ID\tNote\nabcd\t" + word + "\n";
        return Response.json({ sha: "file", content: Buffer.from(text).toString("base64") });
      }
      throw new Error("Unexpected request " + path);
    };
    if (scenario === "approval") {
      await assert.rejects(submitPortionPrApproval(session, marker, { stepName: "Review", issueNumber: 2, expectedHead }), stale);
      assert.equal(sent[0]?.commit_id, expectedHead);
    } else {
      await assert.rejects(mergePortionPrIfOpen(session, issue, undefined, expectedHead), stale);
      if (!usfm) assert.equal(sent[0]?.head_commit_id, expectedHead);
      else assert.equal(sent.length, 0);
      assert.equal(writes, scenario === "merge" ? 0 : 1);
      assert.ok(!refs.includes(marker.head));
      if (scenario !== "merge") assert.ok(refs.includes(expectedHead));
    }
    console.log("OK - changed head stops " + scenario);
  }
} finally {
  globalThis.fetch = originalFetch;
}

/**
 * Run with node --import tsx scripts/verify-alignment-compat.mts.
 * Requires the production commit in local Git history. No network or DCS client.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { AlignmentGroup } from "@usfm-tools/types";
import * as next from "../src/domain/alignmentTalk";
import { PROPOSAL_SCHEMA, RESULT_SCHEMA, type ProposalFile, type ResultFile } from "../src/domain/alignmentDecision";
import type { ReviewDecision } from "../src/domain/reviewRound";

const base = "b05b02a";
const root = fileURLToPath(new URL("../", import.meta.url));

// Snapshot all runtime imports, including the level rules, so a change in the
// checkout cannot silently change both sides of the comparison.
async function production(): Promise<Pick<typeof next, "openTalks" | "tallyTalk" | "talkOutcome">> {
  const dir = mkdtempSync(join(root, ".alignment-compat-"));
  try {
    for (const file of ["domain/alignmentTalk.ts", "domain/alignmentDecision.ts", "domain/levels.ts", "i18n/locales/glossary.pt.json"]) {
      const path = join(dir, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, execFileSync("git", ["show", `${base}:src/${file}`], { cwd: root }));
    }
    return await import(pathToFileURL(join(dir, "domain/alignmentTalk.ts")).href);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const old = await production();
const people = ["ana", "bea", "carla"] as const;
const levels = { ana: "habilitada", bea: "habilitada", carla: "habilitada" } as const;
const at = (turn: number) => new Date(Date.UTC(2026, 11, 8, 10, turn)).toISOString();
const now = new Date(at(4));
const links = (word: string): AlignmentGroup[] => [{
  sources: [{ content: "πίστιν", lemma: "πίστις", strong: "G4102", occurrence: 1, occurrences: 1 }],
  targets: [{ word, occurrence: 1, occurrences: 1 }],
}];
const legacy: ProposalFile = {
  schema: PROPOSAL_SCHEMA, id: "bea-1", via: "talk", kind: "proposal", book: "TIT", chapter: 1, verse: 1,
  by: "bea", aligners: ["ana"], createdAt: at(0), baseHash: "h0", note: "Una propuesta.", proposed: links("fe"),
};
const modern: ProposalFile = { ...legacy, id: "bea-2", via: "talk-v2" };
const legacyItem = "al-talk:1:1";
const modernItem = "al-talk-v2:1:1";
assert.equal(next.talkAnswerId(legacy), legacyItem);
assert.equal(next.talkAnswerId(modern), modernItem);

function result(talk: ProposalFile): ResultFile {
  return {
    schema: RESULT_SCHEMA, id: talk.id, kind: talk.kind, book: talk.book, chapter: 1, verse: 1,
    outcome: "mantenida", by: "ana", how: "conversacion", at: at(4), proposer: talk.by, baseHash: talk.baseHash,
  };
}

// The old client filters proposals before tallying. Passing v2 straight to
// its binary tally would bypass the very boundary this test needs to check.
for (const closed of [[], [legacy], [modern], [legacy, modern]]) {
  const results = closed.map(result);
  const proposals = [modern, legacy];
  const open = proposals.filter((p) => !closed.includes(p));
  assert.deepEqual(old.openTalks(proposals, results), open.filter((p) => p === legacy));
  assert.deepEqual(next.openTalks(proposals, results), open);
}
assert.deepEqual(old.openTalks([modern], []), []);
console.log(`ok  openTalks de ${base} excluye talk-v2. El cliente nuevo reconoce ambas rutas y sus cierres.`);

type Status = "approved" | "rejected" | "revise";
function answer(reviewer: string, turn: number, status: Status): ReviewDecision {
  return {
    itemId: legacyItem, proposalId: legacy.id, ref: { start: { chapter: 1, verse: 1 } },
    reviewer, status, timestamp: at(turn), sessionId: "1", stageId: "afinacion",
    ...(status === "revise" ? { note: "Un comentario." } : {}),
  };
}

function closure(client: typeof old, decisions: ReviewDecision[]) {
  const { decided, agreed, withdrawn, lastBy } = client.tallyTalk({ talk: legacy, decisions, levels, now });
  return { decided, agreed, withdrawn, lastBy, outcome: decided && client.talkOutcome(legacy, decided) };
}

const statuses = ["approved", "rejected", "revise"] as const;
const binary = people.flatMap((by) => statuses.map((status) => ({ by, status })));
const totals = { current: 0, theirs: 0, open: 0 };
for (const a of binary) for (const b of binary) for (const c of binary) {
  const turns = [a, b, c];
  const decisions = turns.map(({ by, status }, i) => answer(by, i + 1, status));
  const expected = closure(old, decisions);
  assert.deepEqual(closure(next, decisions), expected, JSON.stringify(turns));
  totals[expected.decided ?? "open"]++;
}
assert.equal(totals.current + totals.theirs + totals.open, 729);
console.log(`ok  729/729 cierres antiguos coinciden con ${base}`, totals);

const third = links("confianza");
const currentGroups = links("fidelidad");
const choices = ["current", "theirs", "third"] as const;
type Choice = typeof choices[number];
type Move = { by: string; choice?: Choice; hold?: boolean };

// A small independent oracle: each person owns one stance. The first
// unopposed pair settles the conversation, even if later replies arrive.
function expectedWinner(moves: Move[]) {
  const stances = new Map<string, Move>([["bea", { by: "bea", choice: "theirs" }]]);
  for (const move of moves) {
    if (!move.choice) continue;
    stances.set(move.by, move);
    for (const choice of choices) {
      const side = [...stances.values()].filter((s) => s.choice === choice);
      if (side.length >= 2 && side.every((s) => !s.hold)) return choice;
    }
  }
}

const binaryVotes = [answer("ana", 1, "rejected"), answer("carla", 2, "rejected")];
const expectedOld = closure(old, binaryVotes);
assert.equal(expectedOld.decided, "current");
const winners = { current: 0, theirs: 0, third: 0, open: 0 };
function checkMixed(moves: Move[], hasThird: boolean) {
  if (moves.length < 3) {
    for (const by of people) {
      checkMixed([...moves, { by }], hasThird);
      for (const choice of choices) {
        checkMixed([...moves, { by, choice }], hasThird || choice === "third");
        if (choice !== "third" || hasThird) checkMixed([...moves, { by, choice, hold: true }], hasThird);
      }
    }
    return;
  }
  const decisions = moves.map(({ by, choice, hold }, i): ReviewDecision => {
    const create = choice === "third" && moves.findIndex((m) => m.choice === "third") === i;
    return {
      ...answer(by, i + 1, "revise"), proposalId: modern.id, itemId: modernItem,
      note: hold ? "Cambie la unión." : choice ? undefined : "Un comentario.",
      ...(choice ? { alignmentVote: { choice, hold, ...(create ? { groups: third } : {}) } } : {}),
    };
  });

  // Interleave a binary majority in the same verse. Reuse each proposal id
  // on the wrong route as well, so filtering by proposalId alone cannot pass.
  const mixed = [...decisions, ...binaryVotes].reverse();
  const context = JSON.stringify(moves);
  const v1 = [...mixed, ...decisions.map((d) => ({ ...d, proposalId: legacy.id }))];
  assert.deepEqual(closure(old, v1), expectedOld, context);
  assert.deepEqual(closure(next, v1), expectedOld, context);
  const v2 = [...mixed, ...binaryVotes.map((d) => ({ ...d, proposalId: modern.id }))];
  const tally = next.tallyTalk({ talk: modern, decisions: v2, levels, now, currentGroups });
  assert.deepEqual(tally, next.tallyTalk({ talk: modern, decisions, levels, now, currentGroups }), context);
  const winner = expectedWinner(moves);
  assert.equal(tally.winner, winner, context);
  assert.equal(tally.decided, winner && (winner === "current" ? "current" : "theirs"), context);
  if (winner) {
    const groups = winner === "third" ? third : winner === "current" ? currentGroups : modern.proposed;
    assert.deepEqual(tally.options?.find((o) => o.choice === winner)?.groups, groups, context);
  }
  winners[winner ?? "open"]++;
}

checkMixed([], false);
const count = Object.values(winners).reduce((a, b) => a + b, 0);
// Before the third option exists there are 15 moves that leave it absent
// and 3 that create it. Once created, all 21 moves are available.
assert.equal(count, 15 ** 3 + 3 * (15 ** 2 + 15 * 21 + 21 ** 2));
assert.ok(Object.values(winners).every((n) => n > 0));
console.log(`ok  ${count} secuencias de tres turnos con clientes mixtos`, winners);

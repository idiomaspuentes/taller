/**
 * A tap on «Mis tareas» while the list kept in the device is on screen is done once the list read now is there, not
 * dropped: on a phone that list is up for seconds after every return, and the first tap did nothing (02-12).
 * Nothing is done from the kept list itself: only on the card as read now, if it still offers the same.
 */
import assert from "node:assert/strict";
import { HELD_WINDOW_MS, holdingCards, replayHeldTap, type CardHandlers, type HeldTap } from "../src/components/MyTasksBoard";
import type { Board, BoardCard } from "../src/domain/myTasksBoard";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const step = (id: string) => ({ id, name: id }) as never;
const card = (number: number, kind: string, extra: Partial<BoardCard> = {}) =>
  ({ issue: { number }, action: { kind }, task: { steps: [step("borrador"), step("pares")] }, ...extra }) as unknown as BoardCard;
const board = (...cards: BoardCard[]) => ({ mine: cards, take: [], waiting: [], done: [] }) as unknown as Board;

function recorder(external = false) {
  const ran: string[] = [];
  const handlers: CardHandlers = {
    onPrimary: (c) => ran.push(`primary:${c.issue.number}:${c.action.kind}`),
    onOpenThread: (c) => () => ran.push(`thread:${c.issue.number}`),
    onDeliver: (c) => ran.push(`deliver:${c.issue.number}`),
    onCorrect: (c) => (c.action.kind === "continue" ? () => ran.push(`correct:${c.issue.number}`) : undefined),
    onRelease: (c) => ran.push(`release:${c.issue.number}`),
    onOpenNewTab: (c) => ran.push(`tab:${c.issue.number}`),
    onClaimStep: (c, s) => ran.push(`claim:${c.issue.number}:${s.id}`),
    onApproveStep: (c, s) => ran.push(`approve:${c.issue.number}:${s.id}`),
    onOpenStep: (c, s) => ran.push(`open:${c.issue.number}:${s.id}`),
    onToggleStep: (c, s) => ran.push(`toggle:${c.issue.number}:${s.id}`),
    isExternal: () => external,
    finishesInTool: () => false,
    onTake: (c) => (c.action.kind === "begin" ? () => ran.push(`take:${c.issue.number}`) : undefined),
  };
  return { ran, handlers };
}

/** The kept list's handlers, and the last tap they held. */
function kept(handlers: CardHandlers) {
  const box: { tap: HeldTap | null } = { tap: null };
  return { on: holdingCards(handlers, (tap) => (box.tap = tap)), box };
}

test("un toque en la lista guardada no hace nada todavía, y queda guardado", () => {
  const { ran, handlers } = recorder();
  const { on, box } = kept(handlers);
  on.onPrimary(card(7, "continue"));
  assert.deepEqual(ran, [], "nada se hace desde la lista guardada");
  assert.equal(box.tap?.issue, 7);
  assert.equal(box.tap?.offered, "continue");
});

test("con la lista leída, el toque se hace sobre la tarjeta nueva", () => {
  const { ran, handlers } = recorder();
  const { on, box } = kept(handlers);
  on.onPrimary(card(7, "continue"));
  const fresh = card(7, "continue", { place: "nueva" } as Partial<BoardCard>);
  assert.equal(replayHeldTap(board(card(3, "begin"), fresh), box.tap!, handlers), true);
  assert.deepEqual(ran, ["primary:7:continue"]);
});

test("si la tarjeta ya ofrece otra cosa, o ya no está, no se hace", () => {
  const { ran, handlers } = recorder();
  const { on, box } = kept(handlers);
  on.onPrimary(card(7, "claimStep"));
  assert.equal(replayHeldTap(board(card(7, "none")), box.tap!, handlers), false, "alguien la tomó mientras tanto");
  assert.equal(replayHeldTap(board(card(8, "claimStep")), box.tap!, handlers), false, "la tarea ya no está");
  assert.deepEqual(ran, []);
});

test("los pasos se hacen con el paso de la tarjeta nueva, y no si ya no existe", () => {
  const { ran, handlers } = recorder();
  const { on, box } = kept(handlers);
  on.onClaimStep(card(7, "claimStep"), step("pares"));
  assert.equal(replayHeldTap(board(card(7, "claimStep")), box.tap!, handlers), true);
  on.onOpenStep(card(7, "claimStep"), step("lectura"));
  assert.equal(replayHeldTap(board(card(7, "claimStep")), box.tap!, handlers), false, "un paso que ya no está en la tarea");
  assert.deepEqual(ran, ["claim:7:pares"]);
});

test("entregar y soltar se hacen solo si la tarjeta nueva todavía lo permite", () => {
  const { ran, handlers } = recorder();
  const { on, box } = kept(handlers);
  on.onDeliver(card(7, "deliver", { canDeliver: true }));
  assert.equal(replayHeldTap(board(card(7, "deliver", { canDeliver: false })), box.tap!, handlers), false);
  on.onRelease(card(7, "continue", { canRelease: true }));
  assert.equal(replayHeldTap(board(card(7, "continue", { canRelease: true })), box.tap!, handlers), true);
  assert.deepEqual(ran, ["release:7"]);
});

test("corregir se ofrece como antes, y se hace solo si la tarjeta nueva lo ofrece", () => {
  const { ran, handlers } = recorder();
  const { on, box } = kept(handlers);
  assert.equal(on.onCorrect(card(7, "none")), undefined, "lo que no se ofrece sigue sin ofrecerse");
  on.onCorrect(card(7, "continue"))!();
  assert.deepEqual(ran, [], "ofrecerlo no lo hace");
  assert.equal(replayHeldTap(board(card(7, "continue")), box.tap!, handlers), true);
  assert.deepEqual(ran, ["correct:7"]);
});

test("«Asignármela» en la lista guardada espera, y se hace solo si la tarjeta nueva sigue libre", () => {
  const { ran, handlers } = recorder();
  const { on, box } = kept(handlers);
  assert.equal(on.onTake(card(7, "continue")), undefined, "lo que no está libre no lo ofrece");
  on.onTake(card(7, "begin"))!();
  assert.deepEqual(ran, [], "nada se toma desde la lista guardada");
  assert.equal(replayHeldTap(board(card(7, "none")), box.tap!, handlers), false, "otra persona la tomó mientras tanto");
  on.onTake(card(7, "begin"))!();
  assert.equal(replayHeldTap(board(card(7, "begin")), box.tap!, handlers), true);
  assert.deepEqual(ran, ["take:7"]);
});

test("una conversación o una lista de propuestas se abre sin esperar", () => {
  const { ran, handlers } = recorder();
  const { on, box } = kept(handlers);
  on.onPrimary(card(7, "proposals"));
  on.onPrimary(card(8, "vote"));
  on.onOpenThread(card(9, "continue"))!();
  assert.deepEqual(ran, ["primary:7:proposals", "primary:8:vote", "thread:9"]);
  assert.equal(box.tap, null);
});

test("lo que abre otra ventana se hace solo poco después del toque: más tarde el navegador lo bloquea", () => {
  const { ran, handlers } = recorder(true);
  const { on, box } = kept(handlers);
  on.onPrimary(card(7, "continue"));
  assert.equal(box.tap?.opensWindow, true, "una herramienta de fuera abre otra ventana");
  const late = box.tap!.at + HELD_WINDOW_MS + 1;
  assert.equal(replayHeldTap(board(card(7, "continue")), box.tap!, handlers, late), false);
  assert.equal(replayHeldTap(board(card(7, "continue")), box.tap!, handlers, box.tap!.at + 500), true);
  assert.deepEqual(ran, ["primary:7:continue"]);

  const inside = recorder(false);
  const k = kept(inside.handlers);
  k.on.onOpenNewTab(card(7, "continue"));
  assert.equal(k.box.tap?.opensWindow, true, "abrir en otra pestaña también");
  k.on.onPrimary(card(7, "continue"));
  assert.equal(k.box.tap?.opensWindow, false, "una herramienta de Taller abre en la misma ventana, a cualquier hora");
  assert.equal(replayHeldTap(board(card(7, "continue")), k.box.tap!, inside.handlers, k.box.tap!.at + 60_000), true);
});

console.log(`\n${passed} pruebas pasaron`);

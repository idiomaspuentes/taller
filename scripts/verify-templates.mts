/**
 * Templates are data. This checks, without knowing any process:
 * - the validator says in plain words what is wrong with a template, and nothing when it is fine;
 * - a process that has nothing to do with the shipped one runs through the same engine;
 * - every package listed in `taller.config.ts` is well formed and survives being saved and read back.
 * The last part walks a chapter through the shipped FCR package, read as data like any other.
 */
import assert from "node:assert/strict";
import type { DcsIssue } from "@ip-lms/dcs-client";
import { tallerConfig } from "../taller.config";
import type { ProcessPackage } from "../src/config/types";
import { localized, processGlossary, reviewerHandsIn, shippedWorkflows, stepActionLabel, stepPurpose, stepTextsNow } from "../src/domain/processes";
import { DEFAULT_SOLVERS_CATALOG, normalizeSolversCatalog, toolFinishesItsStep, upgradeShippedTools, withShippedTools } from "../src/domain/solvers";
import { resolveSolverLaunchUrl, type SolverLaunchContext } from "../src/domain/solverLaunch";
import { normalizeTaskSteps, normalizeWorkflowTemplate } from "../src/domain/store";
import { localizeName } from "../src/domain/templateNames";
import type { AssignmentsDoc, ProjectTask, WorkflowTemplate } from "../src/domain/types";
import { newlyEnabled, waitBlocks } from "../src/domain/waits";
import { processProblems, workflowProblems } from "../src/domain/workflowCheck";
import { applyWorkflowToBoard } from "../src/domain/workflows";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const LANGUAGES = tallerConfig.uiLanguages as string[];
const emptyBoard = (): AssignmentsDoc =>
  ({ schema: "gateway-assignments-2", projectId: "TIT", book: "TIT", lang: "es-419", people: [], phases: [], teams: [] }) as unknown as AssignmentsDoc;

// ---------------------------------------------------------------- a process that is not the shipped one
/** Recording a book in audio: nothing of it exists in the app's code. */
const audio: ProcessPackage = {
  id: "audio",
  tools: [{ id: "grabadora", name: "Grabadora", launchUrl: "https://example.org/rec/{book}/{chapter}" }],
  workflows: [
    {
      id: "audio-base",
      name: "Grabación de audio",
      names: { pt: "Gravação de áudio" },
      version: 1,
      phases: [
        { id: "grabar", name: "Grabación", names: { pt: "Gravação" }, order: 0 },
        { id: "escuchar", name: "Escucha", order: 1 },
      ],
      tasks: [
        {
          id: "lectura",
          name: "Leer en voz alta",
          names: { pt: "Ler em voz alta" },
          phaseId: "grabar",
          rules: [{ resource: "tpl", articleFilter: "pending" }],
          steps: [
            { id: "ensayo", name: "Ensayo", closing: "self" },
            { id: "toma", name: "Toma", names: { pt: "Tomada" }, actionLabel: "Grabar", actionLabels: { pt: "Gravar" }, solverAppId: "grabadora", closing: "self" },
          ],
        },
        {
          id: "escucha",
          name: "Escuchar la toma",
          phaseId: "escuchar",
          rules: [{ resource: "tpl", articleFilter: "pending" }],
          waitsFor: [{ taskId: "lectura", scope: "chapter" }],
          steps: [
            {
              id: "oir",
              name: "Escucha en grupo",
              closing: "checklist",
              claimMode: "pool",
              minAssignees: 2,
              maxAssignees: 3,
              checklist: [
                { id: "claro", text: "¿Se entiende cada palabra?", texts: { pt: "Dá para entender cada palavra?" } },
                { id: "ritmo", text: "¿El ritmo es natural?" },
              ],
            },
          ],
        },
      ],
    },
  ],
  glossary: { pt: { "Toma vieja": "Tomada antiga" } },
};
const audioTools = normalizeSolversCatalog({ solvers: audio.tools }).solvers;

test("un proceso que no es el de la app es válido y pasa por el mismo motor", () => {
  assert.deepEqual(processProblems(audio, { tools: audioTools, languages: LANGUAGES }), []);
  const [workflow] = shippedWorkflows([audio]);
  const board = applyWorkflowToBoard(emptyBoard(), workflow!);
  assert.deepEqual(board.phases.map((p) => p.id), ["grabar", "escuchar"]);
  assert.deepEqual(board.teams.map((t) => t.id), ["lectura", "escucha"]);
  const oir = board.teams[1]!.steps![0]!;
  assert.equal(oir.closing, "checklist");
  assert.equal(oir.checklist?.length, 2);
  assert.equal(oir.checklist?.[0]?.texts?.pt, "Dá para entender cada palavra?");

  // Its second task waits for the first, per chapter, like any other.
  let n = 0;
  const issue = (taskId: string): DcsIssue =>
    ({ id: ++n, number: n, title: `TIT 1:1–3 · ${taskId}`, state: "open", body: "", labels: [{ name: `pm/tarea:${taskId}` }, { name: "pm/cap:1" }], assignee: null, assignees: [] }) as unknown as DcsIssue;
  const read = issue("lectura");
  const listen = issue("escucha");
  assert.equal(waitBlocks(listen, board, [read, listen]).length > 0, true);
  assert.equal(waitBlocks(listen, board, [listen]).length, 0);
});

test("los nombres y el botón salen del paquete, en el idioma de la persona", () => {
  const [workflow] = shippedWorkflows([audio]);
  const toma = workflow!.tasks[0]!.steps![1]!;
  assert.equal(localized(toma.name, toma.names, "pt"), "Tomada");
  assert.equal(localized(toma.name, toma.names, "es"), "Toma");
  assert.equal(localized(toma.actionLabel!, toma.actionLabels, "pt"), "Gravar");
  const table = new Map(processGlossary("pt", [audio]));
  assert.equal(table.get("Leer en voz alta"), "Ler em voz alta");
  assert.equal(table.get("Toma vieja"), "Tomada antiga", "el glosario del paquete cubre nombres de planes antiguos");
  assert.equal(table.has("Escucha"), false, "sin nombre en ese idioma, queda el guardado");
});

test("el validador dice qué está mal, en palabras claras", () => {
  const broken = {
    id: "roto",
    name: "Roto",
    phases: [{ id: "a", name: "A" }],
    tasks: [
      {
        id: "uno",
        name: "Uno",
        phaseId: "no-existe",
        rules: [{ resource: "video" }],
        minLevel: "experta",
        solverAppId: "fantasma",
        waitsFor: [{ taskId: "dos", scope: "chapter" }, { taskId: "nadie", scope: "chapter" }],
        steps: [
          { id: "p1", name: "P1", closing: "checklist" },
          { id: "p1", name: "Repetido" },
          { id: "p2", name: "P2", closing: "approval" },
          { id: "p3", name: "P3", claimMode: "pool", minAssignees: 3, maxAssignees: 2, minIndependent: 5, excludePriorStepIds: ["p9"] },
          { id: "p4", name: "P4", names: { xx: "?" }, closing: "magia" },
        ],
      },
      { id: "dos", name: "Dos", phaseId: "a", rules: [{ resource: "tpl" }], waitsFor: [{ taskId: "uno", scope: "chapter" }] },
    ],
  };
  const problems = workflowProblems(broken, { tools: audioTools, languages: LANGUAGES }).join("\n");
  for (const expected of [
    "su fase «no-existe» no existe",
    "el recurso «video» no existe",
    "el nivel «experta» no existe",
    "la herramienta «fantasma» no está en el catálogo",
    "espera a la tarea «nadie», que no existe",
    "sus esperas dan la vuelta",
    "el id «p1» está repetido",
    "no tiene preguntas",
    "alguien tiene que poder tomarlo",
    "el máximo de personas es menor que el mínimo",
    "pide más personas independientes",
    "excluye a quien hizo «p9»",
    "el idioma «xx» no es un idioma de la interfaz",
    "«magia» no es una regla de cierre",
  ]) {
    assert.ok(problems.includes(expected), `falta: ${expected}\n${problems}`);
  }
});

test("una herramienta sirve a dos pasos con parámetros por paso, sin que la pantalla conozca el proceso", () => {
  const [tool] = normalizeSolversCatalog({ solvers: [{ id: "t", name: "T", launchUrl: "/#/x?ctx={context}", stepParams: { repaso: { mode: "revisar" } } }] }).solvers;
  const ctx = { schema: "gateway-solver-launch-1", lang: "es-419", pmOrg: "o", contentOrg: "o", projectId: "TIT", taskId: "t", book: "TIT", chapter: 1, resource: "tpl", ref: "1", portionIds: ["c1"], itemIds: [], issueNumber: 1, username: "ana" } as unknown as SolverLaunchContext;
  assert.ok(resolveSolverLaunchUrl(tool!, { ...ctx, stepId: "repaso" }).endsWith("&mode=revisar"));
  assert.equal(resolveSolverLaunchUrl(tool!, { ...ctx, stepId: "otro" }).includes("mode="), false);
});

test("el catálogo guardado de una organización se pone al día con lo que trae el paquete, sin perder lo suyo", () => {
  const shipped = normalizeSolversCatalog({
    solvers: [
      { id: "editor", name: "Editor", launchUrl: "/#/nuevo?ctx={context}", supersedes: ["/viejo"], stepParams: { repaso: { mode: "revisar" } } },
      { id: "extra", name: "Extra", launchUrl: "/#/extra" },
    ],
  });
  const saved = normalizeSolversCatalog({
    solvers: [
      { id: "editor", name: "Mi editor", launchUrl: "/viejo.html#ctx={context}" },
      { id: "propia", name: "Propia", launchUrl: "https://example.org/x" },
    ],
  });
  const upgraded = upgradeShippedTools(saved, shipped);
  const editor = upgraded.solvers.find((tool) => tool.id === "editor")!;
  assert.equal(editor.launchUrl, "/#/nuevo?ctx={context}");
  assert.equal(editor.name, "Mi editor", "el nombre que puso la organización se conserva");
  assert.deepEqual(editor.stepParams, { repaso: { mode: "revisar" } });
  const later = normalizeSolversCatalog({ solvers: [{ ...shipped.solvers[0]!, stepParams: { repaso: { mode: "revisar" }, otro: { mode: "ambos" } } }] });
  const again = upgradeShippedTools({ ...upgraded, solvers: upgraded.solvers.map((tool) => (tool.id === "editor" ? { ...tool, stepParams: { repaso: { mode: "propio" } } } : tool)) }, later);
  assert.deepEqual(again.solvers.find((tool) => tool.id === "editor")!.stepParams, { repaso: { mode: "propio" }, otro: { mode: "ambos" } }, "llega el parámetro nuevo y se respeta el que la organización cambió");
  assert.ok(upgraded.solvers.some((tool) => tool.id === "propia"));
  assert.equal(upgradeShippedTools(upgraded, shipped), upgraded, "al día: no cambia nada ni se vuelve a guardar");
  assert.deepEqual(withShippedTools(upgraded, shipped).solvers.map((tool) => tool.id), ["editor", "propia", "extra"]);
});

test("un writingCheck con expresión inválida o sin mensaje en un idioma es un problema", () => {
  const rule = { id: "regla", resources: ["notas"], pattern: "x", message: { es: "m", pt: "m" }, why: { es: "w", pt: "w" } };
  const problemsOf = (writingChecks: unknown[]) =>
    processProblems({ id: "p", writingChecks } as unknown as ProcessPackage, { tools: [], languages: LANGUAGES });
  assert.deepEqual(problemsOf([rule]), []);
  assert.match(problemsOf([{ ...rule, pattern: "(" }]).join("\n"), /regla.*expresión/);
  assert.match(problemsOf([{ ...rule, message: { es: "m" } }]).join("\n"), /regla.*«pt»/);
  assert.match(problemsOf([{ ...rule, resources: ["otro"] }]).join("\n"), /regla.*recurso/);
});

// ---------------------------------------------------------------- the packages of taller.config.ts
for (const pack of tallerConfig.processes) {
  test(`paquete «${pack.id}»: sin problemas`, () => {
    assert.deepEqual(processProblems(pack, { tools: DEFAULT_SOLVERS_CATALOG.solvers, languages: LANGUAGES }), []);
  });

  test(`paquete «${pack.id}»: al guardar y volver a leer no se pierde nada`, () => {
    for (const raw of pack.workflows ?? []) {
      const once = normalizeWorkflowTemplate(raw)!;
      const twice = normalizeWorkflowTemplate(JSON.parse(JSON.stringify(once)))!;
      assert.deepEqual(twice, once);
      const source = raw as WorkflowTemplate;
      assert.equal(once.tasks.length, source.tasks.length, "tareas");
      assert.equal(once.phases.length, source.phases.length, "fases");
      assert.equal(once.version, source.version);
      for (const task of source.tasks) {
        const back = once.tasks.find((t) => t.id === task.id)!;
        assert.deepEqual(back.names, task.names, `${task.id}: nombres`);
        assert.deepEqual(back.waitsFor, task.waitsFor, `${task.id}: esperas`);
        assert.equal(back.minLevel, task.minLevel, `${task.id}: nivel`);
        assert.deepEqual(back.steps?.map((s) => s.id), task.steps?.map((s) => s.id), `${task.id}: pasos`);
        for (const step of task.steps ?? []) {
          const stepBack = back.steps!.find((s) => s.id === step.id)!;
          assert.equal(stepBack.closing, step.closing, `${task.id}/${step.id}: cierre`);
          assert.deepEqual(stepBack.checklist, step.checklist, `${task.id}/${step.id}: preguntas`);
          assert.equal(stepBack.actionLabel, step.actionLabel, `${task.id}/${step.id}: botón`);
          assert.equal(stepBack.scope, step.scope, `${task.id}/${step.id}: alcance`);
        }
      }
    }
  });

  test(`paquete «${pack.id}»: todo nombre y todo botón está en cada idioma de la interfaz`, () => {
    const missing: string[] = [];
    const others = LANGUAGES.filter((lang) => lang !== tallerConfig.defaultUiLanguage);
    const need = (where: string, names: Record<string, string | undefined> | undefined) => {
      for (const lang of others) if (!names?.[lang]?.trim()) missing.push(`${where} [${lang}]`);
    };
    for (const workflow of shippedWorkflows([pack])) {
      need(workflow.name, workflow.names);
      for (const phase of workflow.phases) need(`fase ${phase.name}`, phase.names);
      for (const task of workflow.tasks) {
        need(`tarea ${task.name}`, task.names);
        for (const step of task.steps ?? []) {
          need(`${task.name} / ${step.name}`, step.names);
          if (step.actionLabel) need(`${task.name} / ${step.name} (botón)`, step.actionLabels);
          for (const question of step.checklist ?? []) need(`${task.name} / ${step.name} / ${question.id}`, question.texts);
          for (const check of step.checks ?? []) need(`${task.name} / ${step.name} / ${check.id}`, check.texts);
        }
      }
    }
    assert.deepEqual(missing, []);
  });
}

// ---------------------------------------------------------------- a chapter through the shipped FCR, read as data
const fcr = shippedWorkflows().find((workflow) => workflow.id === "fcr-base");
if (fcr) {
  const board = applyWorkflowToBoard(emptyBoard(), fcr);
  const team = (id: string) => board.teams.find((t) => t.id === id) as ProjectTask;
  let n = 0;
  const issue = (taskId: string, chapter: number): DcsIssue =>
    ({ id: ++n, number: n, title: `TIT ${chapter}:1–3 · ${taskId}`, state: "open", body: "", labels: [{ name: `pm/tarea:${taskId}` }, { name: `pm/cap:${chapter}` }], assignee: null, assignees: [] }) as unknown as DcsIssue;

  test("FCR: Traducción se familiariza, hace el borrador y lo revisa en pares; cada texto tiene su revisión grupal, de su capítulo entero", () => {
    assert.deepEqual(team("tpl").steps!.map((s) => s.id), ["familiarizar", "borrador", "pares"]);
    // The TPL and the TPS may be the work of two teams: each reads its own text together, without the other.
    for (const res of ["tpl", "tps"] as const) {
      const reading = team(`revision-grupal-${res}`);
      assert.deepEqual(reading.rules.map((r) => r.resource), [res], "se lee un solo texto");
      assert.deepEqual(reading.steps!.map((s) => [s.id, s.closing, s.claimMode]), [["lectura", "consensus", "pool"]]);
      assert.deepEqual(reading.waitsFor, [{ taskId: res, scope: "chapter", partial: true }, { taskId: `revision-grupal-${res}`, scope: "before" }], "empieza con el primer pasaje de su texto, sin esperar al otro, un capítulo a la vez");
      assert.equal(reading.bundle?.grain, "chapter", "una por capítulo");
    }
    assert.equal(board.teams.some((t) => t.id === "revision-grupal"), false, "ya no hay una revisión de los dos textos juntos");
    assert.deepEqual(team("notas-ayuda").steps!.map((s) => s.id), ["familiarizar", "borrador", "pares"]);
    assert.deepEqual(team("palabras-ayuda").steps!.map((s) => s.id), ["borrador", "pares"]);
    assert.equal(team("tpl").steps![0]!.scope, "chapter-once");
  });

  test("FCR: la Afinación son tres tareas por texto, una subtarea por capítulo cada una, todas del equipo entero", () => {
    for (const res of ["tpl", "tps"]) {
      const challenges = team(`desafios-${res}`), words = team(`palabras-${res}`), align = team(`alinear-${res}`);
      assert.deepEqual([challenges, words, align].map((t) => t.steps!.map((s) => s.id)), [["revisar"], ["revisar"], ["alinear"]]);
      assert.equal(challenges.bundle?.grain, "chapter", "las frases con nota, una subtarea por capítulo (Abel, 13 de noviembre)");
      assert.equal(words.bundle?.grain, "chapter", "las palabras clave se revisan por capítulo, para ver la consistencia");
      assert.equal(align.bundle?.grain, "chapter", "la alineación, una subtarea por capítulo (Abel, 13 de noviembre)");
      // A chapter is too much for one person (Ezra 2 has 70 verses): everybody takes some verses, aligns them and
      // reviews the others'. A verse is ready with whoever aligned it and two more who did not.
      const [shared] = align.steps!;
      assert.deepEqual([shared!.claimMode, shared!.closing, shared!.maxAssignees], ["pool", "consensus", 6], "un paso para todo el equipo del capítulo");
      assert.deepEqual([shared!.minAgree, shared!.minIndependent], [3, 2], "quien alineó y dos más que no alinearon");
      assert.equal(shared!.excludePriorStepIds, undefined, "nadie queda fuera de revisar por haber alineado otros versículos");
      // Challenges and key terms are answers to what is already there: nobody has to be the first on all of them.
      for (const task of [challenges, words]) {
        const [round] = task.steps!;
        assert.equal(round!.claimMode, "pool", `${task.id}: cualquiera del equipo entra, nadie la toma para sí`);
        assert.equal(round!.closing, "consensus");
        assert.equal(round!.minAgree, 3, `${task.id}: tres personas de acuerdo en cada ítem`);
        assert.equal(round!.excludePriorStepIds, undefined, "no hay un primer paso del que quedar fuera");
      }
    }
  });

  test("FCR: la Armonización tiene tres pistas, una subtarea por capítulo, cada una una lista que el equipo decide entre tres", () => {
    const tracks = board.teams.filter((t) => t.phaseId === team("armonizar-notas").phaseId);
    assert.deepEqual(tracks.map((t) => t.id), ["armonizar-notas", "armonizar-palabras", "armonizar-preguntas"]);
    for (const track of tracks) {
      const steps = track.steps!;
      // The agreement is in each item's conversation: no step of agreement after the list (21 October).
      assert.ok(steps.every((step) => step.closing === "checklist"), `${track.id}: sin paso de acuerdo aparte`);
      for (const step of steps) {
        assert.ok(step.checklist!.length > 0);
        assert.equal(step.claimMode, "pool", `${track.id}: compartida`);
        assert.equal(step.minAssignees, 3, `${track.id}: tres personas deciden cada ítem`);
      }
      // One subtask per chapter, its sections inside it (26 October); it was one per portion (21 October).
      assert.deepEqual(track.bundle, { enabled: true, grain: "chapter" }, `${track.id}: el capítulo entero`);
    }
    assert.deepEqual(team("armonizar-notas").rules.map((r) => r.resource), ["notas", "academia"]);
  });

  test("FCR: un capítulo recorre el flujo en orden", () => {
    const tpl1 = issue("tpl", 1), tps1 = issue("tps", 1), tpl2 = issue("tpl", 2), tps2 = issue("tps", 2);
    const notas = issue("notas-ayuda", 1), academia = issue("academia-ayuda", 1);
    const afTpl1 = issue("desafios-tpl", 1), afTps1 = issue("desafios-tps", 1), afTpl2 = issue("desafios-tpl", 2);
    const wordsTpl1 = issue("palabras-tpl", 1), alignTpl1 = issue("alinear-tpl", 1);
    const arm = issue("armonizar-notas", 1), armQ = issue("armonizar-preguntas", 1);
    const val = issue("validar", 1);
    const grupal1 = issue("revision-grupal-tpl", 1), grupal2 = issue("revision-grupal-tpl", 2), grupalTps1 = issue("revision-grupal-tps", 1);
    const all = [tpl1, tps1, tpl2, tps2, notas, academia, grupal1, grupal2, grupalTps1, afTpl1, afTps1, afTpl2, wordsTpl1, alignTpl1, arm, armQ, val];
    const waiting = (i: DcsIssue, open = all) => waitBlocks(i, board, open).length > 0;

    assert.ok(waiting(afTpl1) && waiting(afTps1), "la Afinación espera a su Traducción");
    assert.ok(waiting(grupal1), "sin nada entregado, la revisión grupal espera");
    assert.equal(waiting(grupal1, all.filter((i) => i !== tpl1)), false, "con el TPL del capítulo entregado su equipo ya puede empezar a leer");
    assert.equal(waiting(grupalTps1, all.filter((i) => i !== tpl1)), true, "la revisión grupal del TPS no depende del TPL: espera a su propio texto");
    assert.equal(waiting(grupal2, all.filter((i) => i !== tpl1)), true, "el capítulo 2 espera a lo suyo");
    assert.equal(waiting(afTpl1, all.filter((i) => i !== tpl1)), true, "Afinar TPL espera también a la revisión grupal");
    // Closing the only passage of chapter 1 lets its group reading start, and the TPL of chapter 2 (one chapter at a time).
    assert.deepEqual(newlyEnabled(tpl1, board, all).map((i) => i.number), [tpl2.number, grupal1.number]);
    const afterTpl1 = all.filter((i) => i !== tpl1 && i !== grupal1);
    assert.equal(waiting(afTpl1, afterTpl1), false, "cerrados el TPL y la revisión grupal del capítulo 1 se habilita Afinar TPL");
    assert.equal(waiting(afTps1, afterTpl1), true, "Afinar TPS sigue esperando al TPS");
    assert.equal(waiting(afTpl2, afterTpl1), true, "el capítulo 2 espera a su propio TPL");
    assert.equal(waiting(wordsTpl1, afterTpl1), true, "las palabras clave esperan a los desafíos del capítulo");
    assert.equal(waiting(wordsTpl1, afterTpl1.filter((i) => i !== afTpl1)), false);
    assert.equal(waiting(alignTpl1, afterTpl1.filter((i) => i !== afTpl1)), true, "la alineación espera a las palabras clave");
    assert.equal(waiting(alignTpl1, afterTpl1.filter((i) => i !== afTpl1 && i !== wordsTpl1)), false);

    const tuned = all.filter((i) => ![tpl1, tps1, grupal1, afTpl1, afTps1, wordsTpl1, alignTpl1].includes(i));
    assert.equal(waiting(arm, tuned), true, "Notas y Academia esperan también a sus ayudas");
    const ready = tuned.filter((i) => i !== notas && i !== academia);
    assert.equal(waiting(arm, ready), false, "con los dos textos afinados y sus ayudas, la pista arranca");
    assert.equal(waiting(val, ready), true, "Validación espera a las tres pistas");
    assert.equal(waiting(val, ready.filter((i) => i !== arm && i !== armQ)), false);
  });

  test("FCR: la Armonización va un capítulo a la vez y en orden: notas, palabras, preguntas (Abel, 17 de octubre)", () => {
    // Chapters 1 and 2 with everything before them closed: only the harmonization subtareas are open.
    const n1 = issue("armonizar-notas", 1), w1 = issue("armonizar-palabras", 1), q1 = issue("armonizar-preguntas", 1);
    const n2 = issue("armonizar-notas", 2), w2 = issue("armonizar-palabras", 2), q2 = issue("armonizar-preguntas", 2);
    const open = [n1, w1, q1, n2, w2, q2];
    const waiting = (i: DcsIssue, rest = open) => waitBlocks(i, board, rest).length > 0;
    assert.equal(waiting(n1), false, "las notas del capítulo 1 son lo único que se puede hacer");
    assert.equal(waiting(w1), true, "las palabras del capítulo esperan a sus notas");
    assert.equal(waiting(q1), true, "las preguntas del capítulo esperan a sus palabras");
    for (const i of [n2, w2, q2]) assert.equal(waiting(i), true, `${i.title}: el capítulo 2 espera al 1 entero`);
    const notesDone = open.filter((i) => i !== n1);
    assert.equal(waiting(w1, notesDone), false, "cerradas las notas, siguen las palabras");
    assert.equal(waiting(q1, notesDone), true);
    assert.equal(waiting(n2, notesDone), true, "el capítulo 2 sigue esperando mientras quede algo del 1");
    const wordsDone = notesDone.filter((i) => i !== w1);
    assert.equal(waiting(q1, wordsDone), false, "cerradas las palabras, siguen las preguntas");
    assert.equal(waiting(n2, wordsDone), true);
    const chapter1Done = wordsDone.filter((i) => i !== q1);
    assert.equal(waiting(n2, chapter1Done), false, "cerrado todo el capítulo 1, empiezan las notas del 2");
    assert.equal(waiting(w2, chapter1Done), true);
    // Somebody already working on the notes of chapter 1: they are shared now (21 October), so whoever is free joins
    // them instead of going on to chapter 2 (it was so while one person took them whole, 17 October).
    const n1taken = { ...n1, assignee: { login: "noretsyc" }, assignees: [{ login: "noretsyc" }] } as unknown as DcsIssue;
    const busy = [n1taken, w1, q1, n2, w2, q2];
    assert.equal(waiting(n2, busy), true, "con las notas del 1 empezadas, el capítulo 2 sigue esperando: se trabaja en las del 1");
    assert.equal(waiting(w2, busy), true, "las palabras del 2 siguen esperando a sus notas");
    // The waits of the chapter itself stay: the tuned texts and the translated helps of the chapter.
    assert.equal(waiting(n1, [n1, issue("desafios-tps", 1)]), true, "sin el TPS afinado del capítulo, las notas esperan");
    assert.equal(waiting(n1, [n1, issue("notas-ayuda", 1)]), true, "sin sus ayudas traducidas, también");
  });

  test("FCR: cada tarea de la Traducción va un capítulo a la vez, sin frenar a las de otro equipo; la Validación también", () => {
    for (const id of ["tpl", "tps", "notas-ayuda", "preguntas-ayuda", "palabras-ayuda", "academia-ayuda", "revision-grupal-tpl", "revision-grupal-tps"]) {
      assert.ok(team(id).waitsFor?.some((w) => w.taskId === id && w.scope === "before"), `${id}: espera a sus capítulos anteriores`);
    }
    assert.ok(team("validar").waitsFor?.some((w) => w.phaseId === team("validar").phaseId && w.scope === "before"));
    assert.equal(team("publicar").waitsFor?.some((w) => w.scope === "before") ?? false, false, "cada unidad se publica en cuanto tiene el aval");
    const tpl1 = issue("tpl", 1), tpl2 = issue("tpl", 2), notes1 = issue("notas-ayuda", 1);
    const waiting = (i: DcsIssue, open: DcsIssue[]) => waitBlocks(i, board, open).length > 0;
    assert.equal(waiting(tpl2, [tpl1, tpl2]), true, "un pasaje libre del capítulo 1 frena el 2");
    const tpl1taken = { ...tpl1, assignee: { login: "elisha" }, assignees: [{ login: "elisha" }] } as unknown as DcsIssue;
    assert.equal(waiting(tpl2, [tpl1taken, tpl2]), false, "tomados los pasajes del 1, quien esté libre empieza el 2");
    assert.equal(waiting(tpl2, [notes1, tpl2]), false, "las ayudas del capítulo 1 no frenan el TPL del 2: son de otro equipo");
  });

  test("FCR: quién puede tomar cada cosa", () => {
    assert.equal(team("desafios-tpl").minLevel, "aprendiz");
    assert.equal(team("tpl").minLevel, "practicante");
    for (const id of ["armonizar-notas", "armonizar-preguntas", "armonizar-palabras", "validar"]) assert.equal(team(id).minLevel, "habilitada", id);
  });

  test("FCR: los nombres se muestran en portugués desde el paquete, también los de planes antiguos", () => {
    assert.equal(localizeName("Traducir TPL", "pt"), "Traduzir TPL");
    assert.equal(localizeName("NEH 2 · Revisar la alineación", "pt"), "NEH 2 · Revisar o alinhamento");
    assert.equal(localizeName("Desafíos de traducción", "pt"), "Desafios de tradução");
    assert.equal(localizeName("Cierre independiente", "pt"), "Fechamento independente", "nombre de un plan antiguo");
    assert.equal(localizeName("Traducir TPL", "es"), "Traducir TPL");
  });
}

// ---------------------------------------------------------------- where a step is finished
test("un paso que se marca a mano se termina desde la tarjeta solo si su herramienta no puede hacerlo", () => {
  const screen = (launchUrl: string) => normalizeSolversCatalog({ solvers: [{ id: "x", name: "x", launchUrl }] }).solvers[0];
  // The editors and the study complete their step with the action that saves the work and hands it in.
  for (const url of ["/#/solver/helps?ctx={context}", "/#/solver/scripture?ctx={context}", "/#/solver/familiarize?ctx={context}"]) assert.equal(toolFinishesItsStep(screen(url)), true, url);
  // An outside site cannot, nor the page that only shows the launch, nor a step with no tool: the person says so.
  assert.equal(toolFinishesItsStep(normalizeSolversCatalog({ solvers: audio.tools }).solvers[0]), false);
  assert.equal(toolFinishesItsStep(screen("/solver-stub.html#ctx={context}")), false);
  assert.equal(toolFinishesItsStep(undefined), false);
  // A screen that closes its steps another way (an approval, an agreement) is not counted: the step says how it closes.
  assert.equal(toolFinishesItsStep(screen("/#/solver/review?mode=pair&ctx={context}")), false);

  // In the shipped processes, every step that whoever has the subtarea marks done has a tool that completes it:
  // none of them is left with a «Terminé» on its card that would hand in a draft nobody wrote.
  const byHand: string[] = [];
  for (const workflow of shippedWorkflows()) {
    for (const task of workflow.tasks) {
      for (const step of task.steps ?? []) {
        if (step.closing !== "self" || step.claimMode === "exclusive" || step.claimMode === "pool" || !step.solverAppId) continue;
        if (!toolFinishesItsStep(DEFAULT_SOLVERS_CATALOG.solvers.find((tool) => tool.id === step.solverAppId))) byHand.push(`${workflow.id} · ${task.id} · ${step.id}`);
      }
    }
  }
  assert.deepEqual(byHand, []);
});

test("una regla que el proceso da a un paso después de creado el plan llega también a ese plan", () => {
  // Esther was made with what each step is for and no rule; the harmonization rules came after (16 October).
  const step = { id: "notas-textos", purpose: "Comprueba que cada nota siga diciendo lo correcto." };
  const said = stepPurpose("armonizar-notas", step, "es");
  assert.match(said.criterion ?? "", /sin suavizarlo/, "la regla viene del proceso");
  assert.match(stepPurpose("armonizar-palabras", { id: "palabras-textos" }, "pt").criterion ?? "", /todos os sentidos/);
});

/** A step as the process ships it now. */
function shippedStepOf(taskId: string, stepId: string) {
  return shippedWorkflows().flatMap((workflow) => workflow.tasks.filter((task) => task.id === taskId))[0]!.steps!.find((step) => step.id === stepId)!;
}

test("los textos de un paso se leen del proceso, aunque el plan guarde una copia vieja (#273)", () => {
  // Ezra's alignment step, as its plan has it in Door43: the words of the process of 15 October, in both languages.
  const now = shippedStepOf("alinear-tpl", "alinear");
  const old = {
    id: "alinear",
    purpose: "Una cada palabra del TPL con la palabra del original que traduce, y compruebe que en los versículos de los demás cada palabra esté en la caja que de verdad traduce.",
    description: "Tome los versículos que va a alinear: toque «Lo tomo».\nUna cada palabra del TPL con la palabra del original que traduce y toque «Terminé».",
    descriptions: { pt: "Pegue os versículos que vai alinhar: toque em «Eu pego»." },
    howTo: "Toque «Lo tomo» en un versículo.",
    actionLabel: "Unir palabras",
  };
  const es = stepPurpose("alinear-tpl", old, "es");
  assert.equal(es.purpose, now.purpose, "«En esta tarea» dice lo que el proceso dice hoy");
  assert.equal(es.description, now.description);
  assert.equal(es.howTo, now.howTo);
  assert.doesNotMatch(JSON.stringify(es), /Una cada palabra|Lo tomo/, "nada de la copia vieja");
  assert.equal(stepPurpose("alinear-tpl", old, "pt").description, localized(now.description!, now.descriptions, "pt"), "tampoco en portugués");
  assert.equal(stepActionLabel("alinear-tpl", old, "es"), now.actionLabel, "ni el botón");
  assert.equal(stepActionLabel("alinear-tpl", old, "pt"), localized(now.actionLabel!, now.actionLabels, "pt"));
});

test("lo que el equipo escribió en el editor del plan se queda suyo; lo demás sigue al proceso (#273)", () => {
  const now = shippedStepOf("alinear-tpl", "alinear");
  const ours = { id: "alinear", purpose: "Viejo.", description: "Así lo hacemos nosotros.", actionLabel: "¡A alinear!", ownTexts: ["description" as const, "actionLabel" as const] };
  const said = stepPurpose("alinear-tpl", ours, "es");
  assert.equal(said.description, "Así lo hacemos nosotros.");
  assert.equal(said.purpose, now.purpose, "lo que no tocó sigue al proceso");
  assert.equal(stepActionLabel("alinear-tpl", ours, "es"), "¡A alinear!");
  // A text the team emptied stays empty: a button without words is worded by the engine, as before.
  assert.equal(stepPurpose("alinear-tpl", { id: "alinear", ownTexts: ["description" as const] }, "es").description, undefined);
  assert.equal(stepActionLabel("alinear-tpl", { id: "alinear", actionLabel: "", ownTexts: ["actionLabel" as const] }, "es"), "");
});

test("editar la descripción en portugués no deja el español con la copia vieja (#273)", () => {
  // What the plan's editor writes: the texts as read now in every language, and the language edited changed.
  const now = shippedStepOf("alinear-tpl", "alinear");
  const old = { id: "alinear", description: "Una cada palabra del TPL.", descriptions: { pt: "Una cada palavra do TPL." } };
  const from = stepTextsNow("alinear-tpl", old, "description");
  assert.equal(from.text, now.description, "parte del texto del proceso");
  const edited = { ...old, description: from.text, descriptions: { ...from.many, pt: "Alinhe do nosso jeito." }, ownTexts: ["description" as const] };
  assert.equal(stepPurpose("alinear-tpl", edited, "pt").description, "Alinhe do nosso jeito.");
  assert.equal(stepPurpose("alinear-tpl", edited, "es").description, now.description, "el español sigue diciendo lo del proceso");
  // Once the team's, it goes on from its own text.
  assert.equal(stepTextsNow("alinear-tpl", edited, "description").many?.pt, "Alinhe do nosso jeito.");
  // Emptied in Portuguese while it is edited, it is empty in Portuguese: it does not refill with the Spanish.
  assert.equal(stepPurpose("alinear-tpl", { ...edited, descriptions: { ...edited.descriptions, pt: "" } }, "pt").description, undefined);
  // A step the process does not have starts from the plan's copy.
  assert.equal(stepTextsNow("alinear-tpl", { id: "revisar-alineacion", description: "Lo del plan." }, "description").text, "Lo del plan.");
});

test("un paso que el proceso ya no tiene, o un proceso que no dice un texto, se leen de la copia del plan (#273)", () => {
  // Ezra still has the alignment review step the process merged into «alinear».
  const gone = { id: "revisar-alineacion", description: "Revise lo que alinearon los demás.", actionLabel: "Revisar" };
  assert.equal(stepPurpose("alinear-tpl", gone, "es").description, gone.description);
  assert.equal(stepActionLabel("alinear-tpl", gone, "es"), "Revisar");
  assert.equal(stepActionLabel(undefined, gone, "es"), "Revisar", "sin tarea, la copia del plan");
  assert.equal(stepPurpose("una-tarea-propia", { id: "x", purpose: "Lo nuestro." }, "es").purpose, "Lo nuestro.");
});

test("la marca de los textos propios se guarda con el plan, y solo con nombres que conoce (#273)", () => {
  const [step] = normalizeTaskSteps([{ id: "s", name: "S", ownTexts: ["description", "description", "actionLabel", "otro", 3] }]);
  assert.deepEqual(step!.ownTexts, ["description", "actionLabel"]);
  assert.equal("ownTexts" in normalizeTaskSteps([{ id: "s", name: "S" }])[0]!, false, "un paso sin marca no la gana");
});

test("los vacíos propios en portugués sobreviven al guardado sin recuperar el español", () => {
  const now = shippedStepOf("alinear-tpl", "alinear");
  const raw = {
    ...now,
    ownTexts: ["description", "actionLabel", "purpose", "criterion", "howTo"],
    descriptions: { pt: "", fr: null, invalid_language: "" },
    actionLabels: { pt: "  " },
    purposes: { pt: "" }, criteria: { pt: "" }, howTos: { pt: "" },
  };
  const saved = normalizeTaskSteps(JSON.parse(JSON.stringify(normalizeTaskSteps([raw]))))[0]!;
  assert.deepEqual(saved.descriptions, { pt: "" });
  assert.deepEqual(saved.actionLabels, { pt: "" });
  assert.deepEqual(saved.purposes, { pt: "" });
  assert.deepEqual(saved.criteria, { pt: "" });
  assert.deepEqual(saved.howTos, { pt: "" });
  assert.deepEqual(stepPurpose("alinear-tpl", saved, "pt"), {});
  assert.equal(stepActionLabel("alinear-tpl", saved, "pt"), "");
  assert.equal(stepPurpose("alinear-tpl", saved, "es").description, now.description);
  assert.equal(stepActionLabel("alinear-tpl", saved, "es"), now.actionLabel);
  const unowned = normalizeTaskSteps([{ ...raw, ownTexts: undefined }])[0]!;
  for (const key of ["descriptions", "actionLabels", "purposes", "criteria", "howTos"] as const) {
    assert.equal(unowned[key], undefined, `${key}: los vacíos no propios se siguen descartando`);
  }
});

test("los vacíos propios en español sobreviven al guardado y conservan el portugués", () => {
  const raw = { ...shippedStepOf("alinear-tpl", "alinear"), ownTexts: ["description", "actionLabel"], description: "", actionLabel: "", descriptions: { pt: "Descrição própria." }, actionLabels: { pt: "Continuar" } };
  const saved = normalizeTaskSteps(JSON.parse(JSON.stringify(normalizeTaskSteps([raw]))))[0]!;
  assert.equal(stepPurpose("alinear-tpl", saved, "es").description, undefined);
  assert.equal(stepActionLabel("alinear-tpl", saved, "es"), "");
  assert.equal(stepPurpose("alinear-tpl", saved, "pt").description, "Descrição própria.");
  assert.equal(stepActionLabel("alinear-tpl", saved, "pt"), "Continuar");
});

test("un paso de acuerdo conserva sus horas abiertas, y uno que no es de acuerdo no las tiene", () => {
  const open = (step: object) => normalizeWorkflowTemplate({ id: "x", name: "X", phases: [{ id: "a", name: "A" }], tasks: [{ id: "t", name: "T", phaseId: "a", rules: [{ resource: "tpl" }], steps: [{ id: "s", name: "S", ...step }] }] })!.tasks[0]!.steps![0]!.openHours;
  assert.equal(open({ closing: "consensus", claimMode: "pool", openHours: 72 }), 72);
  assert.equal(open({ closing: "self", openHours: 72 }), undefined);
  assert.equal(open({ closing: "consensus", claimMode: "pool", openHours: 0 }), undefined);
});

test("el validador rechaza horas abiertas que no son un número entero, o en un paso que no es de acuerdo", () => {
  const check = (step: object) =>
    workflowProblems({ id: "x", name: "X", phases: [{ id: "a", name: "A" }], tasks: [{ id: "t", name: "T", phaseId: "a", steps: [{ id: "s", name: "S", ...step }] }] } as never, { languages: LANGUAGES }).join("\n");
  const agreement = { closing: "consensus", claimMode: "pool", minAssignees: 2 };
  assert.match(check({ ...agreement, openHours: -1 }), /«openHours»/);
  assert.match(check({ ...agreement, openHours: 1.5 }), /«openHours»/);
  assert.match(check({ closing: "self", openHours: 72 }), /«openHours»/);
  assert.doesNotMatch(check({ ...agreement, openHours: 72 }), /«openHours»/);
});

test("las lecturas grupales del FCR deciden dentro de su tarjeta, y el validador solo acepta true (#82)", () => {
  const flow = shippedWorkflows().find((workflow) => workflow.id === "fcr-base")!;
  const inside = flow.tasks.flatMap((t) => (t.steps ?? []).filter((s) => s.decisionsInside).map((s) => `${t.id} › ${s.id}`));
  assert.deepEqual(inside, ["revision-grupal-tpl › lectura", "revision-grupal-tps › lectura"]);
  const check = (step: object) =>
    workflowProblems({ id: "x", name: "X", phases: [{ id: "a", name: "A" }], tasks: [{ id: "t", name: "T", phaseId: "a", steps: [{ id: "s", name: "S", ...step }] }] } as never, { languages: LANGUAGES }).join("\n");
  assert.match(check({ decisionsInside: "sí" }), /«decisionsInside»/);
  assert.doesNotMatch(check({ decisionsInside: true }), /«decisionsInside»/);
});

test("en cada revisión en pares del FCR entrega quien revisa, y el validador la pide solo ahí (#85)", () => {
  const flow = shippedWorkflows().find((workflow) => workflow.id === "fcr-base")!;
  const pairs = flow.tasks.flatMap((t) => (t.steps ?? []).filter((s) => s.includeAuthorInApproval).map((s) => [`${t.id} › ${s.id}`, Boolean(s.reviewerHandsIn)] as const));
  assert.equal(pairs.length, 6);
  for (const [at, on] of pairs) assert.equal(on, true, at);
  assert.equal(reviewerHandsIn("tpl", { id: "pares", includeAuthorInApproval: true }), true, "un plan viejo la toma del proceso publicado");
  assert.equal(reviewerHandsIn("tpl", { id: "pares" }), false, "un paso sin acuerdo de la autora no la tiene");
  const check = (step: object) =>
    workflowProblems({ id: "x", name: "X", phases: [{ id: "a", name: "A" }], tasks: [{ id: "t", name: "T", phaseId: "a", steps: [{ id: "s", name: "S", ...step }] }] } as never, { languages: LANGUAGES }).join("\n");
  assert.doesNotMatch(check({ closing: "approval", claimMode: "exclusive", includeAuthorInApproval: true, reviewerHandsIn: true }), /«reviewerHandsIn»/);
  assert.match(check({ closing: "approval", claimMode: "exclusive", reviewerHandsIn: true }), /«reviewerHandsIn»/);
  assert.match(check({ closing: "approval", claimMode: "exclusive", includeAuthorInApproval: true, reviewerHandsIn: "sí" }), /«reviewerHandsIn»/);
});

test("el FCR deja abierto 72 horas cada paso de acuerdo, salvo la validación", () => {
  const flow = shippedWorkflows().find((workflow) => workflow.id === "fcr-base")!;
  const open = (taskId: string, stepId: string) => flow.tasks.find((t) => t.id === taskId)!.steps!.find((s) => s.id === stepId)!.openHours;
  for (const [taskId, stepId] of [
    ["revision-grupal-tpl", "lectura"], ["revision-grupal-tps", "lectura"], ["desafios-tpl", "revisar"], ["desafios-tps", "revisar"],
    ["palabras-tpl", "revisar"], ["palabras-tps", "revisar"], ["alinear-tpl", "alinear"], ["alinear-tps", "alinear"],
    ["armonizar-notas", "notas-textos"], ["armonizar-palabras", "palabras-textos"], ["armonizar-preguntas", "preguntas-textos"],
  ] as const) assert.equal(open(taskId, stepId), 72, taskId + " › " + stepId);
  assert.equal(open("validar", "decision"), undefined);
});

console.log(`\nverify-templates: ${passed} checks passed.`);

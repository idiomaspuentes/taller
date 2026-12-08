import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useT, type MessageKey } from "../i18n/messages";
import { useUiLanguage } from "../i18n/language";
import { DEMO_LEXICON, DEMOS, phraseWords, type AlignGuideId, type AlignScript, type DemoGuide } from "../domain/alignGuide";

/**
 * The guide of «Alinear» (see `domain/alignGuide.ts`): an index «¿Qué quiere aprender?» and, for each guide, a small
 * copy of the tool that plays by itself, with a finger that touches and a line that says each step. It is drawn with
 * the tool's own classes (`al-word`, `al-box`, `al-chip`), so it looks like what the person will touch, works without a
 * connection, and is read in the language of the interface. With «reducir movimiento», each guide shows how it ends and
 * its steps written out.
 */
export type AlignGuideView = { at: "index" } | { at: "guide"; index: number };

type T = (key: MessageKey) => string;
const fill = (text: string, values: Record<string, string | number>) => Object.entries(values).reduce((out, [name, value]) => out.split(`{${name}}`).join(String(value)), text);
const quote = (words: string[], and: string) => {
  // The chips keep the punctuation of the draft; in a sentence «Pablo,» would read as a mistake.
  const quoted = words.map((word) => `«${word.replace(/[\s,.;:!?]+$/u, "")}»`);
  return quoted.length > 1 ? `${quoted.slice(0, -1).join(", ")} ${and} ${quoted.at(-1)}` : (quoted[0] ?? "");
};

export function AlignGuideSheet({
  view,
  onView,
  onClose,
  script,
  res,
  orig,
  seen,
}: {
  /** Null: closed. */
  view: AlignGuideView | null;
  onView: (view: AlignGuideView) => void;
  /** The person closed it: «Cerrar», «Empezar a alinear», Escape. */
  onClose: () => void;
  script: AlignScript;
  res: string;
  /** What the original is called, in a sentence («griego»). */
  orig: string;
  seen: (index: number) => boolean;
}) {
  const t = useT();
  const guides = DEMOS[script];
  const said = (id: AlignGuideId, part: "title" | "kind" | "say") => fill(t(`alg.${id}.${part}` as MessageKey), { orig, button: t(id === "remove" ? "al.separate" : "al.mergeBoxes") });
  const phrase = (guide: DemoGuide, boxId: string) => {
    const box = guide.boxes.find((one) => one.id === boxId)!;
    return t(`alg.${script}.${box.say}` as MessageKey);
  };
  const srcOf = (guide: DemoGuide, ...ids: string[]) => ids.flatMap((id) => guide.boxes.find((one) => one.id === id)?.src ?? []).join(" ");
  const example = (guide: DemoGuide) => {
    if (guide.id === "remove") return fill(t("alg.remove.ex"), { button: t("al.separate") });
    if (guide.id === "lexicon") return fill(t("alg.lexicon.ex"), { o: srcOf(guide, guide.target) });
    return fill(t("alg.exWith"), { w: `«${phrase(guide, guide.target)}»`, o: srcOf(guide, guide.target, ...(guide.second ? [guide.second] : [])) });
  };
  const open = view !== null;
  const index = view?.at === "guide" ? view.index : -1;
  const guide = index >= 0 ? guides[index] : undefined;
  const last = index === guides.length - 1;

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      {/* `role` and `data-state` tell the guide that points at the screen to wait while this is open. */}
      <DialogContent className="fix-sheet alg-sheet" role="dialog" data-state={open ? "open" : "closed"} aria-label={t("alg.title")} showCloseButton={false}>
        <header className="alg-head">
          <div className="alg-head__text">
            <DialogTitle className="alg-head__title">{t("alg.title")}</DialogTitle>
            <span className="alg-head__sub">{fill(t("alg.sub"), { res })}</span>
          </div>
          <Button type="button" variant="outline" className="alg-head__close" onClick={onClose}>
            {t("tv.close")}
          </Button>
        </header>
        {open && !guide ? (
          <div className="alg-index">
            <div>
              <h3 className="alg-index__title">{t("alg.indexTitle")}</h3>
              <p className="alg-index__lead">{fill(t("alg.indexLead"), { button: t("guide.button") })}</p>
            </div>
            <ol className="alg-list" data-count={guides.length}>
              {guides.map((one, i) => (
                <li key={one.id}>
                  <button type="button" className="alg-item" onClick={() => onView({ at: "guide", index: i })}>
                    <span className="alg-item__text">
                      <b className="alg-item__title">{said(one.id, "title")}</b>
                      <span className="alg-item__ex" dir="auto">
                        {said(one.id, "kind")}: {example(one)}
                      </span>
                    </span>
                    <span className="alg-item__see">
                      {seen(i) ? (
                        <span className="alg-item__check" role="img" aria-label={t("alg.seenAria")}>
                          ✓{" "}
                        </span>
                      ) : null}
                      {t("alg.see")}
                    </span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ) : null}
        {open && guide ? (
          <div className="alg-play">
            <div>
              <p className="alg-play__n">{fill(t("alg.counter"), { n: index + 1, total: guides.length, kind: said(guide.id, "kind") })}</p>
              <h3 className="alg-play__title">{said(guide.id, "title")}</h3>
              <p className="alg-play__say">{said(guide.id, "say")}</p>
            </div>
            <DemoStage key={`${script}:${guide.id}`} guide={guide} script={script} orig={orig} t={t} />
            <div className="alg-play__actions">
              <Button type="button" size="lg" className="alg-play__next" onClick={() => (last ? onClose() : onView({ at: "guide", index: index + 1 }))}>
                {last ? t("alg.start") : fill(t("alg.next"), { title: said(guides[index + 1]!.id, "title").toLocaleLowerCase() })}
              </Button>
              <button type="button" className="alg-play__back" onClick={() => onView({ at: "index" })}>
                {t("alg.back")}
              </button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

const ABORT = Symbol("abort");
const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** The small copy of the tool, and the guide playing over it again and again. */
function DemoStage({ guide, script, orig, t }: { guide: DemoGuide; script: AlignScript; orig: string; t: T }) {
  const stage = useRef<HTMLDivElement>(null);
  const language = useUiLanguage();
  const [steps, setSteps] = useState<string[]>([]);
  const still = reducedMotion();
  const latest = useRef({ t, orig });
  latest.current = { t, orig };

  useEffect(() => {
    const root = stage.current;
    if (!root) return;
    let alive = true;
    const said: string[] = [];
    void (async () => {
      for (;;) {
        said.length = 0;
        try {
          await play(root, guide, script, latest.current.orig, latest.current.t, still, () => alive, (line) => said.push(line));
        } catch (error) {
          if (error === ABORT) return;
          throw error;
        }
        if (!alive) return;
        // Without movement, how it ends stays on view, with its steps written out under it.
        if (still) {
          setSteps([...said]);
          return;
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [guide, script, still, language]);

  return (
    <>
      <div className="alg-stage" ref={stage} aria-hidden />
      {still && steps.length ? (
        <ol className="alg-steps" aria-label={t("alg.stepsAria")}>
          {steps.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </ol>
      ) : null}
    </>
  );
}

/** One run of a guide over the stage: draws the tool as the guide starts, then plays it. */
async function play(root: HTMLDivElement, guide: DemoGuide, script: AlignScript, orig: string, t: T, still: boolean, alive: () => boolean, say: (line: string) => void): Promise<void> {
  const rtl = script === "hbo";
  const lang = rtl ? "hbo" : "grc";
  const boxPhrase = (id: string) => phraseWords(t(`alg.${script}.${guide.boxes.find((one) => one.id === id)!.say}` as MessageKey));
  // Each word of the bank, with the box whose phrase it belongs to. Two boxes about to be joined share one phrase:
  // only the first gives its words.
  const words: { id: string; text: string; box: string }[] = [];
  for (const boxId of guide.bank) boxPhrase(boxId).forEach((text, i) => words.push({ id: `${boxId}-${i}`, text, box: boxId }));
  const wordsOf = (boxId: string) => words.filter((word) => word.box === boxId);
  const filled = new Set(guide.boxes.filter((one) => one.filled).map((one) => one.id));
  const esc = (text: string) => text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  const chip = (word: { id: string; text: string }) =>
    `<span class="al-chip" data-c="${word.id}"><span class="al-chip__word">${esc(word.text)}</span></span>`;
  const refs = (src: string[]) => src.map((word) => `<span class="al-ref"><span class="al-ref__word" lang="${lang}">${esc(word)}</span></span>`).join("");
  const boxHtml = (one: { id: string; src: string[] }) => {
    const inside = filled.has(one.id) ? wordsOf(one.id) : [];
    return `<div class="al-box" data-b="${one.id}"${one.src.length > 1 ? ' data-merged="true"' : ""}><div class="al-box__head"><div class="al-box__refs">${refs(one.src)}</div></div><div class="al-box__body">${
      inside.length ? inside.map(chip).join("") : '<span class="al-box__empty">+</span>'
    }</div></div>`;
  };
  const lex = DEMO_LEXICON[script];
  root.innerHTML = `
    <div class="alg-bank al-bank__words">${words.map((word) => `<span class="al-word" data-w="${word.id}"${filled.has(word.box) ? ' data-aligned="true"' : ""}>${esc(word.text)}</span>`).join("")}</div>
    <p class="alg-hint"></p>
    <div class="alg-tools"></div>
    <div class="al-grid alg-grid"${rtl ? ' dir="rtl"' : ""}>${guide.boxes.map(boxHtml).join("")}</div>
    <div class="alg-lex"><p class="alg-lex__word" lang="${lang}" dir="auto">${esc(lex.word)}</p><p class="alg-lex__facts">${esc(t("lx.lemma"))} <span lang="${lang}">${esc(lex.lemma)}</span> · ${esc(t("alg.strong"))} ${lex.strong}</p><p class="alg-lex__gloss">${esc(t(`alg.${script}.lexGloss` as MessageKey))}</p><p class="alg-lex__note">${esc(t(`alg.${script}.lexNote` as MessageKey))}</p></div>
    <div class="alg-finger"></div>`;

  const $ = <E extends Element = HTMLElement>(selector: string) => root.querySelector(selector) as E;
  const W = (id: string) => $(`[data-w="${id}"]`);
  const B = (id: string) => $(`[data-b="${id}"]`);
  const finger = $(".alg-finger");
  const ms = (time: number) => (still ? 0 : time);
  const check = () => {
    if (!alive()) throw ABORT;
  };
  const wait = (time: number) => new Promise<void>((done) => (still ? done() : window.setTimeout(done, time))).then(check);
  const animate = async (element: Element, frames: Keyframe[], options: KeyframeAnimationOptions) => {
    if (still || typeof element.animate !== "function") return;
    await element.animate(frames, { ...options, duration: ms(Number(options.duration ?? 0)) }).finished.catch(() => undefined);
    check();
  };
  const at = { x: root.clientWidth - 40, y: root.clientHeight - 30 };
  const place = (point: { x: number; y: number }) => {
    at.x = point.x;
    at.y = point.y;
    finger.style.transform = `translate(${at.x}px, ${at.y}px)`;
  };
  place(at);
  if (still) finger.style.display = "none";
  const centre = (element: Element) => {
    const r = element.getBoundingClientRect();
    const s = root.getBoundingClientRect();
    return { x: r.left - s.left + r.width / 2, y: r.top - s.top + r.height / 2 };
  };
  const move = async (to: Element | { x: number; y: number }, time = 650) => {
    const point = to instanceof Element ? centre(to) : to;
    await animate(finger, [{ transform: `translate(${at.x}px, ${at.y}px)` }, { transform: `translate(${point.x}px, ${point.y}px)` }], { duration: time, easing: "ease-in-out", fill: "forwards" });
    place(point);
  };
  const press = async () => {
    if (still) return;
    const ripple = document.createElement("span");
    ripple.className = "alg-ripple";
    ripple.style.left = `${at.x}px`;
    ripple.style.top = `${at.y}px`;
    root.appendChild(ripple);
    void ripple.animate([{ transform: "scale(.6)", opacity: 1 }, { transform: "scale(1.8)", opacity: 0 }], { duration: 500 }).finished.then(() => ripple.remove(), () => ripple.remove());
    await animate(finger, [{ transform: `translate(${at.x}px, ${at.y}px) scale(1)` }, { transform: `translate(${at.x}px, ${at.y}px) scale(.75)` }, { transform: `translate(${at.x}px, ${at.y}px) scale(1)` }], { duration: 260 });
  };
  const rest = () => ({ x: root.clientWidth - 40, y: root.clientHeight - 30 });
  const ghostFrom = (from: Element, like: Element) => {
    const s = root.getBoundingClientRect();
    const r = from.getBoundingClientRect();
    const ghost = like.cloneNode(true) as HTMLElement;
    ghost.classList.add("alg-ghost");
    ghost.style.visibility = "visible";
    ghost.style.left = `${r.left - s.left}px`;
    ghost.style.top = `${r.top - s.top}px`;
    root.appendChild(ghost);
    return ghost;
  };
  /** A word of the bank flies into its box, as a chip. */
  const fly = async (word: { id: string; text: string }, boxId: string) => {
    const body = B(boxId).querySelector(".al-box__body")!;
    body.querySelector(".al-box__empty")?.remove();
    body.insertAdjacentHTML("beforeend", chip(word));
    const dest = body.lastElementChild as HTMLElement;
    const from = W(word.id);
    from.removeAttribute("data-selected");
    if (!still) {
      dest.style.visibility = "hidden";
      const ghost = ghostFrom(from, dest);
      const a = from.getBoundingClientRect();
      const b = dest.getBoundingClientRect();
      await animate(ghost, [{ transform: "translate(0,0)" }, { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px)` }], { duration: 550, easing: "ease-in-out", fill: "forwards" }).finally(() => ghost.remove());
      dest.style.visibility = "visible";
    }
    from.setAttribute("data-aligned", "true");
  };

  const hint = async (key: MessageKey, values: Record<string, string | number> = {}) => {
    const line = fill(t(key), { orig, ...values });
    $(".alg-hint").textContent = line;
    say(line);
    await wait(700);
  };
  const tapWord = async (id: string) => {
    await move(W(id));
    await press();
    W(id).setAttribute("data-selected", "true");
    await wait(350);
  };
  const tapBox = async (id: string, choose = false) => {
    await move(B(id).querySelector(".al-ref")!);
    await press();
    if (choose) B(id).setAttribute("data-selected", "true");
    await wait(350);
  };
  const tools = async (labels: string[]) => {
    $(".alg-tools").innerHTML = labels.map((label) => `<span class="btn alg-tool" data-variant="outline" data-size="sm" data-t="${esc(label)}">${esc(label)}</span>`).join("");
    await wait(300);
  };
  const tapTool = async (label: string) => {
    await move($(`[data-t="${esc(label)}"]`));
    await press();
    await wait(200);
    $(".alg-tools").innerHTML = "";
  };
  const placeAll = async (ids: { id: string; text: string }[], boxId: string) => {
    for (const word of ids) await fly(word, boxId);
    B(boxId).removeAttribute("data-selected");
    await move(rest(), 500);
    await wait(400);
  };
  const join = async (a: string, b: string) => {
    const first = B(a);
    const second = B(b);
    await animate(second, [{ opacity: 1, transform: "scale(1)" }, { opacity: 0, transform: "scale(.8)" }], { duration: 350, fill: "forwards" });
    first.querySelector(".al-box__refs")!.insertAdjacentHTML("beforeend", second.querySelector(".al-box__refs")!.innerHTML);
    first.setAttribute("data-merged", "true");
    second.remove();
    first.removeAttribute("data-selected");
    first.classList.add("alg-flash");
    await wait(600);
    first.classList.remove("alg-flash");
  };
  const split = async (id: string) => {
    const box = B(id);
    box.querySelectorAll<HTMLElement>(".al-chip").forEach((one) => W(one.dataset.c!)?.removeAttribute("data-aligned"));
    const parts = [...box.querySelectorAll(".al-ref__word")].map((one) => one.textContent ?? "");
    box.outerHTML = parts.map((part, i) => boxHtml({ id: `${id}-${i}`, src: [part] }).replace('class="al-box"', 'class="al-box alg-flash"')).join("");
    await wait(700);
  };
  const remove = async (word: { id: string; text: string }, boxId: string) => {
    const placed = B(boxId).querySelector<HTMLElement>(`[data-c="${word.id}"]`)!;
    await move(placed);
    await press();
    placed.setAttribute("data-held", "true");
    const back = t("al.giveBack");
    await tools([back]);
    await tapTool(back);
    const ghost = still ? null : ghostFrom(placed, placed);
    const a = placed.getBoundingClientRect();
    const b = W(word.id).getBoundingClientRect();
    placed.remove();
    if (ghost) await animate(ghost, [{ transform: "translate(0,0)" }, { transform: `translate(${b.left - a.left}px, ${b.top - a.top}px)`, opacity: 0.2 }], { duration: 550, easing: "ease-in-out", fill: "forwards" }).finally(() => ghost.remove());
    W(word.id).removeAttribute("data-aligned");
    await wait(400);
  };
  const drag = async (word: { id: string; text: string }, boxId: string) => {
    const from = W(word.id);
    await move(from);
    await wait(450);
    from.setAttribute("data-selected", "true");
    const target = B(boxId);
    const to = centre(target.querySelector(".al-ref")!);
    if (!still) {
      const ghost = ghostFrom(from, from);
      const start = { ...at };
      const options = { duration: 1100, easing: "ease-in-out", fill: "forwards" as const };
      const over = window.setTimeout(() => target.setAttribute("data-over", "true"), 800);
      await Promise.all([
        animate(ghost, [{ transform: "translate(0,0) rotate(0)" }, { transform: `translate(${to.x - start.x}px, ${to.y - start.y}px) rotate(-3deg)` }], options),
        animate(finger, [{ transform: `translate(${start.x}px, ${start.y}px)` }, { transform: `translate(${to.x}px, ${to.y}px)` }], options),
      ]).finally(() => {
        window.clearTimeout(over);
        ghost.remove();
      });
      place(to);
      await wait(350);
    }
    target.removeAttribute("data-over");
    await fly(word, boxId);
    await move(rest(), 500);
    await wait(400);
  };

  const g = guide;
  const target = wordsOf(g.target);
  const srcOf = (...ids: string[]) => ids.flatMap((id) => g.boxes.find((one) => one.id === id)?.src ?? []).join(" ");
  const and = t("alg.and");
  const placed = (list: { text: string }[], o: string) => hint(list.length > 1 ? "alg.h.placedMany" : "alg.h.placedOne", { w: quote(list.map((one) => one.text), and), o });

  await wait(500);
  switch (g.id) {
    case "one":
      await hint("alg.h.tapWord");
      for (const word of target) await tapWord(word.id);
      await hint("alg.h.tapBoxFor", { w: quote(target.map((one) => one.text), and) });
      await tapBox(g.target);
      await placeAll(target, g.target);
      await placed(target, srcOf(g.target));
      break;
    case "drag":
      await hint("alg.h.hold", { w: quote([target[0]!.text], and) });
      await drag(target[0]!, g.target);
      await placed([target[0]!], srcOf(g.target));
      break;
    case "many":
      for (const [i, word] of target.entries()) {
        await hint(i ? "alg.h.tapAlso" : "alg.h.tapThis", { w: quote([word.text], and) });
        await tapWord(word.id);
      }
      await hint("alg.h.tapBoxMany", { n: target.length });
      await tapBox(g.target);
      await placeAll(target, g.target);
      await placed(target, srcOf(g.target));
      break;
    case "join": {
      const second = g.second!;
      await hint("alg.h.tapBoxOf", { o: srcOf(g.target) });
      await tapBox(g.target, true);
      await hint("alg.h.tapBoxAlso", { o: srcOf(second) });
      await tapBox(second, true);
      const button = t("al.mergeBoxes");
      await tools([button]);
      await hint("alg.h.tapButton", { button });
      await tapTool(button);
      await join(g.target, second);
      await hint("alg.h.thenWord", { w: quote(target.map((one) => one.text), and) });
      for (const word of target) await tapWord(word.id);
      await tapBox(g.target);
      await placeAll(target, g.target);
      await placed(target, srcOf(g.target, second));
      break;
    }
    case "manyMany":
      for (const [i, word] of target.entries()) {
        await hint(i ? "alg.h.tapAlso" : "alg.h.joinedFirst", { w: quote([word.text], and), o: srcOf(g.target) });
        await tapWord(word.id);
      }
      await hint("alg.h.tapJoined");
      await tapBox(g.target);
      await placeAll(target, g.target);
      await hint("alg.h.manyDone", { n: target.length, m: g.boxes.find((one) => one.id === g.target)!.src.length });
      break;
    case "remove": {
      const word = target[0]!;
      await hint("alg.h.tapX", { w: quote([word.text], and) });
      await remove(word, g.target);
      await hint("alg.h.backUp", { w: quote([word.text], and) });
      await tapBox(g.target, true);
      const button = t("al.separate");
      await tools([button, t("al.emptyBox")]);
      await hint("alg.h.thenSeparate", { button });
      await tapTool(button);
      await split(g.target);
      await hint("alg.h.separated", { undo: t("al.undo") });
      break;
    }
    case "lexicon": {
      await hint("alg.h.tapOrig", { o: srcOf(g.target) });
      await tapBox(g.target);
      const sheet = $(".alg-lex");
      sheet.setAttribute("data-open", "true");
      await animate(sheet, [{ transform: "translateY(105%)" }, { transform: "translateY(0)" }], { duration: 400, easing: "ease-out" });
      await hint("alg.h.lexOpen");
      await wait(2600);
      // Without movement the sheet stays open: it is what the guide is about.
      if (still) break;
      await move({ x: root.clientWidth / 2, y: 40 }, 600);
      await wait(300);
      await press();
      await animate(sheet, [{ transform: "translateY(0)" }, { transform: "translateY(105%)" }], { duration: 350, easing: "ease-in" });
      sheet.removeAttribute("data-open");
      await hint("alg.h.lexClosed");
      break;
    }
  }
  if (still) return;
  await animate(finger, [{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: "forwards" });
  await wait(2200);
}

type Bounds = Pick<DOMRect, "top" | "bottom">;

/** Leave the verse in view when possible, but never hide the answer below a long verse. */
export function readingShift(view: Bounds, card: Bounds, trigger: Bounds): number {
  const top = view.top + 12;
  const bottom = view.bottom - 16;
  if (bottom <= top) return 0;
  if (card.top < top) return card.top - top;
  const preview = Math.min(208, bottom - top, card.bottom - card.top);
  const needed = Math.max(0, card.top + preview - bottom);
  const room = trigger.top - top;
  if (room >= 0 && bottom - (card.top - room) >= 160) return Math.min(needed, room);
  return needed;
}

export function revealReading(card: HTMLElement, trigger: HTMLElement) {
  const viewport = window.visualViewport;
  const top = viewport?.offsetTop ?? 0;
  const view = { top, bottom: top + (viewport?.height ?? window.innerHeight) };
  // The review footer is outside the scroll pane. On desktop the two columns scroll independently.
  let scroller: HTMLElement | null = null;
  for (let node = card.parentElement; node && node !== document.body; node = node.parentElement) {
    if (!/^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowY)) continue;
    const edge = node.getBoundingClientRect().top + node.clientTop;
    view.top = Math.max(view.top, edge);
    view.bottom = Math.min(view.bottom, edge + node.clientHeight);
    if (!scroller && node.scrollHeight > node.clientHeight) scroller = node;
  }
  const word = trigger.getBoundingClientRect();
  if (card.classList.contains("sp-sheet")) {
    const bottom = Math.min(view.bottom, card.getBoundingClientRect().top) - 12;
    if (bottom - view.top < word.height) return;
    const delta = word.top < view.top ? word.top - view.top - 8 : Math.max(0, word.bottom - bottom);
    if (delta) (scroller ?? window).scrollBy({ top: delta, behavior: "instant" });
    return;
  }
  const shift = readingShift(view, card.getBoundingClientRect(), word);
  if (Math.abs(shift) < 1) return;
  if (word.top - shift < view.top && document.activeElement === trigger) {
    card.querySelector<HTMLButtonElement>(".sp-quiet")?.focus({ preventScroll: true });
  }
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  (scroller ?? window).scrollBy({ top: shift, behavior: reduced ? "instant" : "smooth" });
}

import { useEffect, useRef, useState } from "react";

/** A team edit goes straight to everybody's draft, so leaving must be an explicit choice. */
export function useSharedExit(p: { pending: boolean; save: () => Promise<boolean>; onClose: () => void }) {
  const [asking, setAsking] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const destination = useRef(0);
  const exiting = useRef(false);
  const saving = useRef(false);
  const request = (delta: number) => {
    destination.current = delta;
    setAsking(true);
  };

  const guard = p.pending || asking;
  useEffect(() => {
    if (!guard) return;
    exiting.current = false;
    const editor = window.location.href;
    const nav = (window as Window & { navigation?: { currentEntry?: { index: number } } }).navigation;
    const index = nav?.currentEntry?.index;
    const editorState = window.history.state;
    const back = (event: HashChangeEvent) => {
      if (exiting.current) return;
      // Keep the current editor mounted before the hash router handles the new address.
      event.stopImmediatePropagation();
      if (window.location.href === editor) return;
      // Undo the traversal without replacing either history entry. Replay it only on confirmation.
      const current = nav?.currentEntry?.index;
      if (index == null || current == null || current === index) {
        // Older browsers cannot tell Back from Forward. Keep the target behind the editor.
        window.history.pushState(editorState, "", editor);
        if (!saving.current) request(-1);
        return;
      }
      const delta = current - index;
      window.history.go(-delta);
      if (!saving.current) request(delta);
    };
    const unload = (event: BeforeUnloadEvent) => {
      if (exiting.current) return;
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("hashchange", back, true);
    window.addEventListener("beforeunload", unload);
    return () => {
      window.removeEventListener("hashchange", back, true);
      window.removeEventListener("beforeunload", unload);
    };
  }, [guard]);

  const exit = () => {
    exiting.current = true;
    setAsking(false);
    if (destination.current) window.history.go(destination.current);
    else p.onClose();
  };
  const saveAndExit = async () => {
    if (saving.current) return;
    saving.current = true;
    setWaiting(true);
    try {
      if (!p.pending || await p.save()) exit();
      else setAsking(false);
    } finally {
      saving.current = false;
      setWaiting(false);
    }
  };
  return { asking, waiting, ask: () => request(0), exit, saveAndExit, stay: () => { if (!saving.current) setAsking(false); } };
}

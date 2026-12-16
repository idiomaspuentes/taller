import { lazy, Suspense, useState } from "react";
import { createRoot } from "react-dom/client";
import { VerseProposalEditor } from "../../src/components/VerseProposalEditor";
import { UpdateNotice } from "../../src/components/UpdateNotice";
import { ResourceBoundary } from "../../src/components/ResourceBoundary";
import "../../src/index.css";

const Missing = lazy(() => import("./missing"));
const Cached = lazy(() => import("./cached"));

function Editor() {
  const [draft, setDraft] = useState({ words: { text: "" }, over: { text: "" } });
  const [open, setOpen] = useState(false);
  return <>
    <VerseProposalEditor box="test" draft={draft} onChange={setDraft} busy={false} />
    <button onClick={() => setOpen(true)}>Consultar</button>
    {open && <Suspense fallback={null}>
      <ResourceBoundary><Cached /></ResourceBoundary>
      <ResourceBoundary><Missing /></ResourceBoundary>
    </Suspense>}
  </>;
}

createRoot(document.getElementById("root")!).render(<main className="app-main">
  <UpdateNotice />
  <Editor />
</main>);
void navigator.serviceWorker.register("/sw.js");

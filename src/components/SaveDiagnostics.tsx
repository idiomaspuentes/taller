import { useRef, useState } from "react";
import { useT } from "../i18n/messages";
import { useUiLanguage } from "../i18n/language";
import { clearSaveFailures, recordSaveFailure, saveFailures, type SaveEditor, type SaveFailureRecord } from "../dcs/saveDiagnostics";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";

export function useSaveDiagnostics(editor: SaveEditor) {
  const t = useT();
  const [rows, setRows] = useState<SaveFailureRecord[] | null>(null);
  const [clearFailed, setClearFailed] = useState(false);
  const language = useUiLanguage();
  const localFailed = useRef(false);
  const noteLocal = (kept: boolean) => {
    // One event per interruption, even though the device copy is written on every key.
    if (!kept && !localFailed.current) recordSaveFailure(editor, "local", false, Date.now());
    localFailed.current = !kept;
  };
  const menu = { id: "save-diagnostics", label: t("diag.title"), onSelect: () => {
    setClearFailed(false);
    setRows(saveFailures());
  } };
  const dialog = rows && <Dialog open onOpenChange={open => { if (!open) setRows(null); }}>
    <DialogContent className="flex max-h-[90dvh] flex-col overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{t("diag.title")}</DialogTitle>
        <DialogDescription>{t("diag.detail")}</DialogDescription>
      </DialogHeader>
      {!rows.length ? <div>{t("diag.empty")}</div> : <ol className="m-0 min-h-0 list-none overflow-y-auto p-0">
        {rows.map((row, i) => <li key={i} className="grid gap-1 border-b py-3">
          <strong>{t(`diag.${row.reason}`)}{row.status ? " · HTTP " + row.status : ""}</strong>
          <div>{new Date(row.at).toLocaleString(language)} · {row.elapsedMs} ms</div>
          <div>{t(`diag.${row.editor}`)} · {t(`diag.${row.trigger}`)}</div>
          <div>{t(row.localCopy ? "diag.kept" : "diag.failed")}</div>
          {row.online !== null && <div>{t(row.online ? "diag.online" : "diag.offline")}</div>}
        </li>)}
      </ol>}
      {clearFailed && <div role="alert">{t("diag.clearFailed")}</div>}
      <DialogFooter>
        {!!rows.length && <Button variant="ghost" onClick={() => {
          setClearFailed(!clearSaveFailures());
          setRows(saveFailures());
        }}>{t("diag.clear")}</Button>}
        {!!rows.length && <Button onClick={() => {
          const file = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
          const link = document.createElement("a");
          link.href = URL.createObjectURL(file);
          link.download = "taller-diagnostico.json";
          link.click();
          window.setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        }}>{t("diag.download")}</Button>}
        {!rows.length && <Button onClick={() => setRows(null)}>{t("se.close")}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
  return { menu, dialog, noteLocal, editor };
}

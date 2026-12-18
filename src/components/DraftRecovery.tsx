import { useState } from "react";
import { Button } from "./ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "./ui/dialog";
import { useT } from "../i18n/messages";

type Texts = Record<string, string>;

export function DraftRecovery({ chapter, local, remote, cancel, apply }: {
  chapter: number;
  local: Texts;
  remote: Texts;
  cancel: () => void;
  apply: (texts: Texts) => void;
}) {
  const t = useT();
  const [chosen, setChosen] = useState<Record<string, "local" | "remote">>({});
  const keys = [...new Set([...Object.keys(local), ...Object.keys(remote)])].sort((a, b) => parseInt(a) - parseInt(b));
  const compatible = keys.every(key => key in local && key in remote);
  const changes = keys.filter(key => local[key] !== remote[key]);
  return <Dialog open onOpenChange={open => { if (!open) cancel(); }}>
    <DialogContent className="flex max-h-[90dvh] max-w-2xl flex-col overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{t("se.compareDraft")}</DialogTitle>
        <DialogDescription>{t(!compatible ? "se.differentRows" : changes.length ? "se.chooseVerses" : "se.sameVerses")}</DialogDescription>
      </DialogHeader>
      <div className="space-y-6 overflow-y-auto">
        {changes.map(key => <fieldset key={key} className="m-0 min-w-0 p-0" style={{ border: 0 }}>
          <legend className="text-base font-bold">{chapter}:{key}</legend>
          {(["local", "remote"] as const).map(side => {
            const text = (side === "local" ? local : remote)[key];
            return text === undefined ? null : <label key={side} className={`mt-2 flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-base ${chosen[key] === side ? "border-blue-600 bg-blue-50" : ""}`}>
              {compatible && <input type="radio" name={key} className="mt-1 h-5 w-5 shrink-0" checked={chosen[key] === side}
                onChange={() => setChosen(prev => ({ ...prev, [key]: side }))} />}
              <span className="min-w-0"><strong className="block font-bold">{t(side === "local" ? "se.device" : "se.remoteDraft")}</strong>
                <span className="whitespace-pre-wrap break-words text-lg">{text || t("se.noText")}</span></span>
            </label>;
          })}
        </fieldset>)}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={cancel}>{t("se.cancelCompare")}</Button>
        {compatible && <Button disabled={changes.some(key => !chosen[key])} onClick={() => {
          const next = { ...remote };
          for (const key of changes) if (chosen[key] === "local") next[key] = local[key]!;
          apply(next);
        }}>{t("se.applyDraft")}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

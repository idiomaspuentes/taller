import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import type { KeptDraft } from "../domain/draftCache";
import { recoverableHelp, type HelpsDraftCacheEntry } from "../domain/helpsDraftCache";
import type { HelpsDraftItem } from "../domain/helpsDraft";
import { noteFromTsv } from "../domain/helpMarkup";
import { useT } from "../i18n/messages";
import { useUiLanguage } from "../i18n/language";

export function RecoverHelp({ item, draft, onUse }: {
  item: HelpsDraftItem;
  draft: KeptDraft<HelpsDraftCacheEntry>;
  onUse: (patch: Partial<Pick<HelpsDraftItem, "text" | "secondary">>) => void;
}) {
  const t = useT();
  const language = useUiLanguage();
  const [open, setOpen] = useState(false);
  const patch = recoverableHelp(draft, item);
  if (!patch) return null;
  const fields = (["text", "secondary"] as const).filter((field) => patch[field] != null);
  const show = (value: string) => item.kind === "tsv" ? noteFromTsv(value) : value;
  const parts = (source: typeof patch) => fields.map((field) => (
    <p key={field} className="kd-row__text">{show(source[field] ?? "")}</p>
  ));
  const label = t("he.asideMine");
  return (
    <aside className="he-recover">
      <strong>{label} · {new Date(draft.entry.savedAt).toLocaleString(language)}</strong>
      <div className="he-recover__text">{parts(patch)}</div>
      <Button type="button" variant="outline" onClick={() => setOpen(true)}>{t("he.asideUse")}</Button>
      {open ? (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent className="kd-dialog">
            <DialogHeader>
              <DialogTitle>{t("he.asideTitle")}</DialogTitle>
              <DialogDescription>{t("he.asideBody")}</DialogDescription>
            </DialogHeader>
            <div className="kd-drafts">
              <div><strong>{t("he.asideNow")}</strong>{parts(item)}</div>
              <div><strong>{label}</strong>{parts(patch)}</div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>{t("tb.cancel")}</Button>
              <Button type="button" onClick={() => { setOpen(false); onUse(patch); }}>{t("he.asideUse")}</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      ) : null}
    </aside>
  );
}

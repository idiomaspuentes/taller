import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { HelpEntry } from "../domain/helpTexts";
import { useT } from "../i18n/messages";

/**
 * All the helps of a passage, over the one being written: the screen shows a single help (C6), and this is the way to
 * any other. The one in hand is marked, those still to be translated say so, and touching one goes to it.
 */
export function HelpListSheet({
  footer,
  open,
  entries,
  current,
  pending,
  reviewed,
  group,
  nameOf,
  onPick,
  onClose,
}: {
  footer?: React.ReactNode;
  open: boolean;
  entries: HelpEntry[];
  current: string;
  /** The entries with something still to translate. */
  pending: Set<string>;
  /** In a review: the entries already gone through («✓ Revisada»); the others are not told apart. */
  reviewed?: Set<string>;
  /**
   * The helps with something asked (see `helpReviewGroups`), listed first under their own name; the others follow.
   * `noted`: what is said under one of them that is in the group only because it changed.
   */
  group?: { ids: string[]; label: string; noted: Map<string, string> };
  /** What an entry is called: its verse, or which introduction it is. */
  nameOf: (entry: HelpEntry) => string;
  onPick: (id: string) => void;
  onClose: () => void;
}) {
  const t = useT();
  const left = entries.filter((entry) => pending.has(entry.id)).length;
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? undefined : onClose())}>
      <DialogContent className="fix-sheet hl-sheet" aria-describedby={undefined}>
        <div className="fx-head">
          <DialogTitle className="fx-title">{t("he.listTitle")}</DialogTitle>
          {!footer && left ? <p className="hl-left">{t(left === 1 ? "he.listLeftOne" : "he.listLeftMany").replace("{n}", String(left))}</p> : null}
        </div>
        {(() => {
          const row = (entry: HelpEntry) => {
            const here = entry.id === current;
            const missing = pending.has(entry.id);
            const seen = Boolean(reviewed?.has(entry.id));
            return (
              <li key={entry.id}>
                <button type="button" className="hl-entry" aria-current={here ? "true" : undefined} data-pending={missing ? "true" : undefined} data-reviewed={seen ? "true" : undefined} onClick={() => onPick(entry.id)}>
                  <span className="hl-entry__name">
                    {nameOf(entry)}
                    {here ? <span className="hl-entry__tag">{t("he.listHere")}</span> : seen ? <span className="hl-entry__tag hl-entry__tag--reviewed">{t("rv.listReviewed")}</span> : missing ? <span className="hl-entry__tag hl-entry__tag--pending">{t("he.listPending")}</span> : null}
                    {group?.noted.get(entry.id) ? <span className="hl-entry__tag hl-entry__tag--pending">{group.noted.get(entry.id)}</span> : null}
                  </span>
                  {entry.label ? <span className="hl-entry__text">{entry.label}</span> : null}
                </button>
              </li>
            );
          };
          if (!group || !entries.some((entry) => group.ids.includes(entry.id))) return <ol className="hl-list">{entries.map(row)}</ol>;
          // Coming back to a review: what was asked first, and the rest after it.
          return (
            <div className="hl-groups">
              <h3 className="hl-group">{group.label}</h3>
              <ol className="hl-list">{entries.filter((entry) => group.ids.includes(entry.id)).map(row)}</ol>
              {entries.some((entry) => !group.ids.includes(entry.id)) ? (
                <>
                  <h3 className="hl-group">{t("rv.listRest")}</h3>
                  <ol className="hl-list">{entries.filter((entry) => !group.ids.includes(entry.id)).map(row)}</ol>
                </>
              ) : null}
            </div>
          );
        })()}
        {footer}
      </DialogContent>
    </Dialog>
  );
}

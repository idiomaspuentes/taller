import { useEffect, useState } from "react";
import type { GtSession } from "../dcs/auth";
import { loadCheckAnswers, type CheckTarget } from "../dcs/checkStore";
import type { ArticleOwner } from "../domain/articleHome";
import { proposalsOf, type ProposalView } from "../domain/checkProposal";
import { useT } from "../i18n/messages";
import { ProposalDiff } from "./ProposalSheet";

/** Read the other checklist only on demand. No vote or edit controls belong to this chapter. */
export function ArticleHomeNotice({ session, target, book, stepId, home, path, needed }: {
  session: GtSession; target: CheckTarget; book: string; stepId: string; home: ArticleOwner; path: string; needed: number;
}) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [views, setViews] = useState<ProposalView[] | "error" | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    setViews(null);
    void loadCheckAnswers(session, target, `${book}.${home.issueNumber}.${stepId}`, { strict: true })
      .then(answers => proposalsOf(answers, needed, () => true, { consensus: true })
        .filter(v => v.proposal.resource === "palabras" && v.proposal.path === path && !["withdrawn", "replaced", "rejected"].includes(v.state)))
      .then(found => { if (live) setViews(found); })
      .catch(() => { if (live) setViews("error"); });
    return () => { live = false; };
  }, [open, session, target, book, home.issueNumber, stepId, path, needed]);

  return (
    <section className="ck-versions">
      <p className="ck-versions__lead">{t(home.done ? "ck.homeDone" : "ck.homePending")
        .replace("{chapter}", String(home.chapter)).replace("{issue}", String(home.issueNumber))}</p>
      <p>{t("ck.homeLink")}</p>
      <details className="ck-version__fold" onToggle={e => setOpen(e.currentTarget.open)}>
        <summary>{t("ck.homeProposals")}</summary>
        <div aria-live="polite">
          {views === null ? t("af.loading") : views === "error" ? t("ck.homeFailed") : !views.length ? t("ck.homeEmpty") :
            views.map(({ proposal, reason }) => (
              <div className="ag-diff ck-version__text" key={proposal.id}>
                {proposal.after !== undefined ? <ProposalDiff before={proposal.before ?? ""} after={proposal.after} plain /> : reason}
              </div>
            ))}
        </div>
      </details>
    </section>
  );
}

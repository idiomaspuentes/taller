import { useEffect, useState } from "react";
import { History } from "lucide-react";
import type { GtSession } from "../dcs/auth";
import type { AlineacionData, AlignmentVerse } from "../dcs/alignmentLoad";
import { lastAlignmentSave, loadAlignmentHistory } from "../dcs/alignmentHistory";
import { boxHistory, type AlignmentEdit } from "../domain/alignmentHistory";
import { formatRelativeEs } from "../domain/attention";
import { useT } from "../i18n/messages";
import { useUiLanguage } from "../i18n/language";
import { ConsultBlock } from "./ConsultBlock";
import "./AlignmentHistory.css";

type RecordState = {
  id: string;
  edits: AlignmentEdit[];
  legacy?: { by: string; at: string };
  failed?: boolean;
};

export function useAlignmentHistory(session: GtSession | undefined, data: AlineacionData | null,
  verse: AlignmentVerse | undefined, saved: string | undefined, enabled: boolean) {
  const [record, setRecord] = useState<RecordState>();
  const [attempt, retry] = useState(0);
  const target = data?.draft;
  const key = data && verse ? `${data.book} ${data.chapter}:${verse.verse}${verse.to && verse.to > verse.verse ? "-" + verse.to : ""}` : "";
  const id = JSON.stringify([session?.host, session?.username, target, key, saved, attempt]);
  useEffect(() => {
    if (!enabled || !session || !target || !key) return;
    let live = true;
    void loadAlignmentHistory(session, target, key).then(async edits => {
      if (!live) return;
      const legacy = !edits.length && saved ? await lastAlignmentSave(session, target, key).catch(() => undefined) : undefined;
      if (live) setRecord({ id, edits, legacy });
    }).catch(() => { if (live) setRecord({ id, edits: [], failed: true }); });
    return () => { live = false; };
  }, [session, target, key, id, saved, enabled]);
  const current = record?.id === id ? record : undefined;
  const edits = current?.edits ?? [];
  const last = edits[0]?.result === saved ? edits[0] : undefined;
  return { edits, last, legacy: current?.legacy, pending: !current, failed: current?.failed, retry: () => retry(n => n + 1) };
}

export type VerseHistory = ReturnType<typeof useAlignmentHistory> & { nameOf: (login: string) => string };

export function LastAlignmentChange({ history }: { history: VerseHistory }) {
  const t = useT();
  const language = useUiLanguage();
  const { last, legacy, nameOf } = history;
  const change = last ?? legacy;
  if (!change) return null;
  const at = new Date(change.at);
  const label = last?.proposedBy ? (last.correction ? "ahist.correction" : "ahist.proposal")
    : last ? "ahist.last" : "ahist.save";
  return <div className="al-last-change">
    <History size={16} aria-hidden />
    <span>{t(label).replace("{who}", nameOf(last?.proposedBy || change.by))}</span>
    {Number.isFinite(at.getTime()) && <time dateTime={change.at} title={at.toLocaleString(language)}>
      {formatRelativeEs(at, new Date(), language)}
    </time>}
    {last?.reconstructedFrom === "door43" && <span>{t("ahist.reconstructed")}</span>}
  </div>;
}

export function BoxHistory({ history, words, resource, rtl }: {
  history: VerseHistory; words: AlignmentVerse["original"]; resource: string; rtl: boolean;
}) {
  const t = useT();
  const language = useUiLanguage();
  const rows = boxHistory(history.edits, words);
  function boxes(groups: AlignmentEdit["added"]) {
    return groups.map((box, i) => <div key={i}>
      <div className="al-log-pair">
        <bdi lang={rtl ? "hbo" : "grc"} dir={rtl ? "rtl" : "ltr"}>{box.original.map(([word]) => word).join(" ")}</bdi>
        <span>{box.translation.map(([word]) => word).join(" ")}</span>
      </div>
      {box.alignedBy && <small>{t("al.optionAuthor").replace("{who}", history.nameOf(box.alignedBy))}</small>}
    </div>);
  }
  return <ConsultBlock title={t("ahist.title")} icon={History}>
    <div className="al-log">
      <strong>{t("ahist.saved").replace("{res}", resource.toUpperCase())}</strong>
      {history.pending ? <div role="status">{t("alignCompare.loading")}</div>
        : history.failed ? <div role="status">{t("ahist.error")} <button type="button" onClick={history.retry}>{t("alignCompare.retry")}</button></div>
        : !rows.length ? <div>{t("ahist.empty")}</div>
        : rows.map(({ edit, kind, before, after }) => {
          const who = history.nameOf(edit.proposedBy || edit.by);
          const label = edit.proposedBy ? (edit.correction ? "ahist.correction" : "ahist.proposal") : `ahist.${kind}` as const;
          return <section className="al-log-entry" key={edit.commit}>
            <header><strong>{t(label).replace("{who}", who)}</strong>
              <time dateTime={edit.at}>{new Date(edit.at).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" })}</time>
              {edit.reconstructedFrom === "door43" && <small>{t("ahist.reconstructed")}</small>}
            </header>
            {!!before.length && <div className="al-log-before"><span>{t("ahist.before")}</span>{boxes(before)}</div>}
            {!!after.length && <div>{!!before.length && <span>{t("ahist.after")}</span>}{boxes(after)}</div>}
            {edit.proposedBy && edit.by !== edit.proposedBy && <small>{t("ahist.applied").replace("{who}", history.nameOf(edit.by))}</small>}
          </section>;
        })}
    </div>
  </ConsultBlock>;
}

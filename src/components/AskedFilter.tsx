import { useT } from "../i18n/messages";

/**
 * Over a help read one at a time: the ones with something asked, or all of them. Going back to a review meant going
 * through every help, the ones approved with nothing said included; the ones asked about are now a touch apart.
 */
export function AskedFilter({ label, asked, total, onlyAsked, onChange }: { label: string; asked: number; total: number; onlyAsked: boolean; onChange: (onlyAsked: boolean) => void }) {
  const t = useT();
  return (
    <div className="asked-filter" role="group" aria-label={t("rv.groupAria")}>
      <button type="button" aria-pressed={onlyAsked} onClick={() => onChange(true)}>
        {label}
        <span className="asked-filter__n">{asked}</span>
      </button>
      <button type="button" aria-pressed={!onlyAsked} onClick={() => onChange(false)}>
        {t("rv.groupAll")}
        <span className="asked-filter__n">{total}</span>
      </button>
    </div>
  );
}

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { GtSession } from "../dcs/auth";
import { useHeatmaps } from "../dcs/activity";
import type { HeatSlot, PersonWork } from "../domain/activity";
import { useT } from "../i18n/messages";
import { useDoor43Names } from "../useDoor43Names";
import { ActivityCalendar, ActivityStrip, useWorkLine, WORK_WEEKS } from "./ActivityCalendar";
import { PersonPhoto } from "./PersonPhoto";

/** One person: what they did these weeks in a line, and their calendar when it is asked for. */
function PersonRow({ login, name, slots, plan, open, onToggle }: { login: string; name: string; slots: HeatSlot[] | null | undefined; plan: string; open: boolean; onToggle: () => void }) {
  const line = useWorkLine(slots);
  return (
    <li className="today-person">
      <button type="button" className="today-person__head" aria-expanded={open} onClick={onToggle}>
        <span className="today-person__name">
          <PersonPhoto login={login} size="sm" />
          {name}
          <ChevronRight aria-hidden />
        </span>
        <span className="today-person__line">{line}</span>
        <span className="today-person__line">{plan}</span>
        <ActivityStrip slots={slots} />
      </button>
      {open && slots ? <ActivityCalendar slots={slots} summed={false} /> : null}
    </li>
  );
}

/** «Personas»: what each person of the space (or of the teams shown) did in the last weeks. Folded until opened. */
export function TeamPeople({ session, people }: { session: GtSession; people: PersonWork[] }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [person, setPerson] = useState("");
  const nameOf = useDoor43Names(people.map((row) => row.login));
  // Asked of Door43 only when the list is opened: one small answer per person.
  const heat = useHeatmaps(session, open ? people.map((row) => row.login) : []);
  if (!people.length) return null;
  return (
    <section className="today-group">
      <button type="button" className="today-group__head" aria-expanded={open} onClick={() => setOpen((prev) => !prev)}>
        <span className="today-group__title">{t("td.people")}</span>
        <span className="today-group__count">{people.length}</span>
      </button>
      {open ? (
        <>
          <p className="today-group__empty">{t("td.peopleLede").replace("{weeks}", String(WORK_WEEKS))}</p>
          <ul className="today-list">
            {people.map((row) => (
              <PersonRow
                key={row.login}
                login={row.login}
                name={nameOf(row.login)}
                slots={heat[row.login.toLowerCase()]}
                plan={t("ac.plan").replace("{steps}", String(row.steps)).replace("{finished}", String(row.finished)).replace("{inHand}", String(row.inHand))}
                open={person === row.login}
                onToggle={() => setPerson((prev) => (prev === row.login ? "" : row.login))}
              />
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

import { lazy, Suspense, useEffect, useState, type ComponentType, type ReactElement } from "react";
import { MapPin, Network } from "lucide-react";
import { loadReferents } from "../../dcs/referents";
import { selectedPronoun } from "../../domain/refCard";
import type { ReferentFile } from "../../domain/referents";
import { BOOKS, bookLabel } from "../../domain/books";
import { useUiLanguage } from "../../i18n/language";
import { ConsultBlock } from "../ConsultBlock";
import { useAtlasText } from "./text";
import { atlasMatch, type Atlas, type AtlasProps, type Relation } from "./match";
import raw from "./entities.json?raw";
import LocationMap from "./LocationMap";

const atlas: Atlas = JSON.parse(raw);
const { records } = atlas;
// Keep the regional map with the atlas so it works even if the relief chunk is gone.
const Terrain = lazy<ComponentType<{ place: string; fallback: ReactElement }>>(() =>
  import("./Terrain").catch(() => ({ default: ({ fallback }) => fallback })));
const neighbors = Object.values(records).flatMap(({ names, point }) =>
  point && point.sure === 3 ? [{ name: names[0], lat: point.lat / 100, lon: point.lon / 100 }] : []);

export default function AtlasLookup(props: AtlasProps) {
  const t = useAtlasText();
  const book = props.at.book;
  const pronoun = selectedPronoun(props.word);
  const [refs, setRefs] = useState<{ book: string; file: ReferentFile | null }>();
  useEffect(() => {
    if (!pronoun) return;
    let active = true;
    void loadReferents(book).then(file => { if (active) setRefs({ book, file }); });
    return () => { active = false; };
  }, [book, pronoun]);
  const id = atlasMatch(atlas, props, refs?.book === book ? refs.file : null);
  if (!id) return null;
  const { point, terrain, names, family } = records[id];
  if (point) {
    const name = terrain ? t(terrain) : names[0];
    const regional = <LocationMap name={name} lat={point.lat / 100} lon={point.lon / 100} sure={point.sure} neighbors={neighbors} />;
    return <ConsultBlock key={id} title={t("map") + " · " + name} icon={MapPin} initial>
      <div className="studyAtlas">
        {point.form !== 1 && point.form !== 5 && <p>{t("representative")}</p>}
        <Suspense fallback={<p role="status">{t("loading")}</p>}>
          {terrain ? <Terrain place={terrain} fallback={regional} /> : regional}
        </Suspense>
        <Credits />
      </div>
    </ConsultBlock>;
  }
  if (!family || !Object.keys(family).length) return null;
  return <ConsultBlock key={id} title={t("family") + " · " + names[0]} icon={Network}>
    <Family start={id} />
  </ConsultBlock>;
}

function Credits() {
  const t = useAtlasText();
  return <small className="credits">{t("adaptedFrom")}{" "}
    <a href="https://github.com/STEPBible/STEPBible-Data">STEPBible · TIPNR</a> (CC BY 4.0) ·{" "}
    <a href="https://github.com/BibleAquifer/ACAI">ACAI © 2024 BiblioNexus</a>{" "}
    <a href="https://creativecommons.org/licenses/by-sa/4.0/">CC BY-SA 4.0</a>
  </small>;
}

function Family({ start }: { start: string }) {
  const [id, set] = useState(start);
  const t = useAtlasText();
  const language = useUiLanguage();
  const { family, names } = records[id];
  const roles = {
    parents: ["parents", "father", "mother"],
    children: ["children", "son", "daughter"],
    siblings: ["siblings", "brother", "sister"],
    partners: ["partners", "partners", "partners"],
  };
  const kin = (role: Relation) => family?.[role]?.map(([key, [first, last]], _, links) => {
    const person = records[key];
    if (!person) return null;
    const same = links.filter(([other]) => records[other]?.names[0] === person.names[0]);
    const book = BOOKS[Math.floor(first / 1000000) - 1];
    const chapter = Math.floor(first / 1000) % 1000;
    const end = Math.floor(last / 1000) % 1000;
    return <button type="button" key={role + key} onClick={() => set(key)}
      disabled={!person.family || !Object.keys(person.family).length}>
      <small>{t(roles[role][person.gender ?? 0])}</small>
      <b>{person.names[0]}{same.length > 1 && " (" + (same.findIndex(([other]) => other === key) + 1) + "/" + same.length + ")"}</b>
      {book && <span>{bookLabel(book.code, language)} {chapter}:{first % 1000}
        {last !== first && "–" + (end === chapter ? "" : end + ":") + (last % 1000)}</span>}
    </button>;
  });
  return <div className="studyAtlas">
    <div className="geo">
      <div className="ancestry" aria-live="polite">
        {!!family?.parents?.length && <div>{kin("parents")}</div>}
        <div className={family?.parents?.length ? "linked" : ""}>
          <strong><small>{t("chosen")}</small>{names[0]}</strong>
          {kin("partners")}{kin("siblings")}
        </div>
        {!!family?.children?.length && <div className="linked">{kin("children")}</div>}
      </div>
      <p>{t("tap")}</p>
      <Credits />
    </div>
  </div>;
}

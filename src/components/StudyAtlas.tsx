import { lazy, Suspense, useState } from "react";
import { MapPin, Network } from "lucide-react";
import { ConsultBlock } from "./ConsultBlock";
import { useAtlasText } from "./studyAtlas/text";
import { atlasMatch, isPlace, type AtlasProps } from "./studyAtlas/match";
import data from "./studyAtlas/families.json";

const Terrain = lazy(() => import("./studyAtlas/Terrain"));
type Person = keyof typeof data;
type Relative = { id: string; key: string; verses: number[][] };

export function StudyAtlas(props: AtlasProps) {
  const id = atlasMatch(props);
  const t = useAtlasText();
  if (!id) return null;
  if (isPlace(id))
    return (
      <ConsultBlock key={id} title={t("map") + " · " + t(id)} icon={MapPin} initial>
        <div className="studyAtlas">
          <Suspense fallback={<p role="status">{t("loading")}</p>}>
            <Terrain place={id} />
          </Suspense>
        </div>
      </ConsultBlock>
    );
  return (
    <ConsultBlock
      key={id}
      title={t("family") + " · " + t(data[id].key)}
      icon={Network}
      initial={props.at.chapter === 1}
    >
      <Family start={id} />
    </ConsultBlock>
  );
}

function Family({ start }: { start: Person }) {
  const [id, set] = useState(start);
  const t = useAtlasText();
  const family = data[id];
  const kin = (p: Relative, role: string) => {
    const [first, last] = p.verses[0];
    return (
      <button type="button" key={p.id} onClick={() => set(p.id as Person)} disabled={!(p.id in data)}>
        <small>{t(role)}</small>
        <b>{t(p.key)}</b>
        <span>
          {t("book")} {Math.floor(first / 1000) % 1000}:{first % 1000}
          {last !== first ? "–" + (last % 1000) : ""}
        </span>
      </button>
    );
  };
  return (
    <div className="studyAtlas">
      <div className="geo">
        <div className="ancestry" aria-live="polite">
          {!!family.parents.length && <div>{family.parents.map((p) => kin(p, "father"))}</div>}
          <div className={family.parents.length ? "linked" : ""}>
            <strong>
              <small>{t("chosen")}</small>
              {t(family.key)}
            </strong>
            {family.siblings.map((p) => kin(p, "brother"))}
          </div>
          {!!family.children.length && <div className="linked">{family.children.map((p) => kin(p, "son"))}</div>}
        </div>
        <p>{t("tap")}</p>
        <small>
          <a href="https://github.com/STEPBible/STEPBible-Data">STEPBible · TIPNR</a> (CC BY 4.0) ·{" "}
          <a href="https://github.com/BibleAquifer/ACAI">ACAI © 2024 BiblioNexus</a> (CC BY-SA 4.0)
        </small>
      </div>
    </div>
  );
}

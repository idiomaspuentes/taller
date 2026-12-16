import type { Place } from "./match";
import * as React from "react";
import roads from "./roads.json?raw";
import geo from "./terrain.json";
import { useAtlasText } from "./text";
type City = (typeof geo.cities)[number];
type Layers = { shade: boolean; names: boolean };
type Scale = "history" | "local" | "wide";
type Row = { name: string; height: number };
type Leg = {
  km: number;
  roadKm: number;
  offKm: number;
  onRoad: boolean;
  roadSure?: number;
  path: number[][];
};

// Avoid asking TypeScript to infer a type for every coordinate.
const {
  land,
  paths,
  legs,
}: {
  land: { paths: { layer: number; points: number[][] }[] };
  paths: number[][][];
  legs: Record<string, Leg>;
} = JSON.parse(roads);
const { hypothesis } = geo;

export default function Terrain({ place }: { place: Place }) {
  const t = useAtlasText();
  const cities = React.useMemo(
    () => geo.cities.filter((c) => c.sure).map((c) => ({ ...c, name: t(c.key) })),
    [t("locale")],
  );
  const origin = cities.find((c) => c.key === place);

  const [shade, tint] = React.useState(true),
    [names, label] = React.useState(true);
  const layers = { shade, names };
  const [mode, setMode] = React.useState("history");
  if (!origin) return null;
  return (
    <div className="routeMode">
      {place === "susa" && (
        <label>
          {t("type")}
          <select value={mode} onChange={(e) => setMode(e.target.value)}>
            <option value="history">{t("history")}</option>
            <option value="roman">{t("roman")}</option>
            <option value="direct">{t("direct")}</option>
          </select>
        </label>
      )}
      <div className="layerbar">
        <label>
          <input type="checkbox" checked={shade} onChange={(e) => tint(e.target.checked)} /> {t("shade")}
        </label>
        <label>
          <input type="checkbox" checked={names} onChange={(e) => label(e.target.checked)} /> {t("mountains")}
        </label>
      </div>
      {place !== "susa" || mode === "roman" ? (
        <RegionalMap
          locationOnly={place !== "susa"}
          key={t("locale")}
          cities={cities}
          layers={layers}
          origin={origin}
        />
      ) : (
        <Proposed layers={layers} key={mode} direct={mode === "direct"} />
      )}
      <small className="credits">
        {t("modern")} ·{" "}
        <a href="https://github.com/tilezen/joerd/blob/master/docs/attribution.md" target="_blank" rel="noreferrer">
          Mapzen · SRTM NASA/NGA / USGS
        </a>{" "}
        · {t("adapt")}{" "}
        <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
          GeoNames
        </a>{" "}
        (CC BY 4.0)
      </small>
    </div>
  );
}
function Proposed({ direct, layers }: { direct: boolean; layers: Layers }) {
  const t = useAtlasText();
  const shading = React.useId();
  const [selected, pick] = React.useState(direct ? 1 : Math.max(0, hypothesis.features.length - 2));
  const points = hypothesis.features.map((f) => ({
    coords: f.geometry.coordinates,
    kind: f.properties.kind,
    name: t(f.id),
    height: f.properties.elevacion_m,
    url: f.properties.fuente,
    source:
      f.properties.kind === "proposed" ? t("hypothesis") : t("nehemiah") + " " + f.properties.evidencia.split(" ")[1],
    x: (f.geometry.coordinates[0] - 32) * 17.2,
    y: (38.1 - f.geometry.coordinates[1]) * 20.4,
  }));
  const rows = direct ? [points[0], points.at(-1)!] : points;
  const { reference } = hypothesis;

  const km = rows.reduce((d, p, i) => (i ? d + greatCircle(rows[i - 1].coords, p.coords) : 0), 0);
  const shifts = [
    [0, -16],
    [0, 24],
    [0, -17],
    [4, 25],
    [-12, -15],
    [46, -2],
    [0, 24],
  ];
  const trace = rows.map((p) => p.x + "," + p.y).join(" ");
  return (
    <div className="geo travel proposed">
      <svg viewBox="0 0 320 174" role="img" aria-label={rows.map((p) => p.name).join(" → ")}>
        <Hills id={shading} kind={"history"} />{" "}
        {land.paths.map(({ layer, points }, i) => (
          <path
            key={i}
            d={
              "M" +
              points.map(([a, b]) => (a / 100 - 32) * 17.2 + " " + (38.1 - b / 100) * 20.4).join("L") +
              (layer === 3 ? "" : "Z")
            }
            fill={layer === 1 ? (layers.shade ? `url(#${shading})` : "#faf2de") : layer === 2 ? "#c8e5f6" : "none"}
            stroke="#81bada"
            strokeWidth={layer === 3 ? 1.4 : 1}
          />
        ))}
        <Peaks show={layers.names} kind="history" />
        <polyline points={trace} fill="none" stroke="white" strokeWidth="5" />
        <polyline
          points={trace}
          fill="none"
          stroke={direct ? "#1557ba" : "#9c5111"}
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeDasharray={direct ? "1 6" : "6 5"}
        />
        {rows.map((p, i) => {
          const end = i === 0 || i === rows.length - 1;
          const [dx, dy] = shifts[points.indexOf(p)] || [0, -12];
          return (
            <g
              key={p.name}
              transform={"translate(" + p.x + " " + p.y + ")"}
              style={{ cursor: "pointer" }}
              onClick={() => pick(i)}
            >
              {selected === i && <circle r="12" fill="#095dd9" opacity=".25" />}
              {p.name === t("jericho") && (
                <path d="M1 -1 L12 -6 L25 -6" fill="none" stroke="#94460a" strokeWidth="1.4" />
              )}
              <circle r={end ? 5 : 3.5} fill={end ? "#074abc" : "#aa540d"} stroke="white" strokeWidth="1.5" />
              <text
                x={dx}
                y={dy}
                textAnchor="middle"
                fontSize={end ? 14 : 12}
                fontWeight="750"
                fill={end ? "#083a82" : "#382713"}
                stroke="white"
                strokeWidth="3"
                paintOrder="stroke"
              >
                {p.name}
              </text>
            </g>
          );
        })}
      </svg>
      <Heights rows={rows} index={selected} pick={pick} />
      <div className="keyRoad">
        <span className="bib">{t("bib")}</span>
        <span className={direct ? "dash" : "hyp"}>{direct ? t("direct") : t("hyp")}</span>
      </div>
      <p className="era">{t(direct ? "straight" : "explain")}</p>
      <div className="measure">
        <b>{formatKm(km, t("locale"))} km</b> {t(direct ? "line" : "join")}
      </div>
      {selected !== null && (
        <p aria-live="polite">
          <b>{rows[selected].name}</b> · {rows[selected].source}
        </p>
      )}
      <ol>
        {rows.map((p, i) => (
          <li key={p.name}>
            <span>{i + 1}</span>
            <div>
              <b>{p.name}</b>
              <small>
                <a href={p.url} target="_blank" rel="noreferrer">
                  {p.source}
                </a>
              </small>
            </div>
          </li>
        ))}
      </ol>
      {!direct && hypothesis.advertencia && <p>{t("warning")}</p>}
      <small>
        {!direct && reference && hypothesis.itinerario && (
          <>
            <a href={hypothesis.itinerario} target="_blank" rel="noreferrer">
              {reference.work}, pp. {reference.pages}
            </a>{" "}
            · Wikidata (CC0) ·{" "}
          </>
        )}
        OpenBible.info · {t("coords")} (CC BY 4.0) · Natural Earth ({t("public")})
      </small>
    </div>
  );
}

function RegionalMap({
  origin,
  layers,
  cities,
  locationOnly,
}: {
  locationOnly: boolean;
  origin: City;
  layers: Layers;
  cities: City[];
}) {
  const t = useAtlasText();
  const shading = React.useId();
  const jerusalem = cities.find((c) => c.key === "jerusalem")!;
  const damascus = cities.find((c) => c.key === "damascus")!;
  const [stops, change] = React.useState(locationOnly ? [] : [origin, jerusalem]),
    [roads, show] = React.useState(!locationOnly);
  const [point, focus] = React.useState(origin);
  const active = stops.length > 1;
  const segments = stops.slice(1).map((c, i) => legs[stops[i].key + "-" + c.key]);
  const sum = (k: "km" | "roadKm" | "offKm") => segments.reduce((s, l) => s + l[k], 0);
  const days = (rate: number) => {
    const low = Math.max(1, Math.floor((sum("roadKm") + 1.15 * sum("offKm")) / rate));
    const high = Math.ceil((1.1 * sum("roadKm") + 1.4 * sum("offKm")) / rate);
    return (low === high ? low : low + "–" + high) + " " + t(high === 1 ? "day" : "days");
  };
  const regional = (c: City) => c.lon < 3900;
  const close = (!active || stops.every(regional)) && regional(point);
  const x = (n: number) => (close ? (n - 3340) * 0.72 : (n - 3200) * 0.16);
  const y = (n: number) => (close ? (3410 - n) * 0.84 : (3850 - n) * 0.19);
  const line = (p: number[][], m = 1) =>
    "M" + p.map(([a, b]) => x(a * m).toFixed(1) + " " + y(b * m).toFixed(1)).join("L");
  const network = React.useMemo(() => paths.map((p) => line(p)).join(""), [close]);
  const pick = (arr: City[]) => {
    change(arr);
    focus(arr[arr.length - 1]);
  };
  const selected = (c: City) => (!active && point !== origin ? -1 : stops.findIndex((b) => c.key === b.key));
  const displayed = cities.filter((c) =>
    close ? regional(c) : !regional(c) || c.key === "jerusalem" || c === point || selected(c) >= 0,
  );
  const numbered = active && stops.some((c) => !regional(c)) && stops.filter(regional).length > 1;
  return (
    <div className="geo travel">
      {!locationOnly && (
        <div className="tripbar">
          <b>{t("trip")}</b>
          <label>
            <input type="checkbox" checked={roads} onChange={(e) => show(e.target.checked)} /> {t("roads")}
          </label>
        </div>
      )}
      <svg role="img" aria-label={t("map") + " · " + point.name} viewBox="0 0 320 228">
        <Hills id={shading} kind={close ? "local" : "wide"} />{" "}
        {land.paths.map(({ layer, points }, i) => (
          <path
            key={i}
            d={line(points) + (layer === 3 ? "" : "Z")}
            fill={layer === 1 ? (layers.shade ? `url(#${shading})` : "#faf2de") : layer === 2 ? "#c8e5f6" : "none"}
            stroke="#81bada"
            strokeWidth={layer === 3 ? 1.4 : 1}
          />
        ))}
        {roads && (
          <path d={network} fill="none" stroke="#94572c" strokeWidth={close ? 1 : 0.65} opacity={close ? 0.52 : 0.4} />
        )}
        {segments.map((l, i) => (
          <g key={i} fill="none" strokeLinejoin="round">
            <path d={line(l.path, 100)} stroke="white" strokeWidth="5" />
            <path
              d={line(l.path, 100)}
              stroke="#1154c2"
              strokeWidth="3"
              strokeDasharray={l.onRoad ? undefined : "6 4"}
            />
          </g>
        ))}
        <Peaks show={layers.names} kind={close ? "local" : "wide"} />
        {displayed.map((c) => {
          const n = selected(c),
            lit = c === point;
          const above = ["susa", "nineveh", "damascus", "tyre"].includes(c.key);
          const east = close && c.key === "jericho";
          return (
            <g
              key={c.key}
              onClick={() => focus(c)}
              style={{ cursor: "pointer" }}
              transform={"translate(" + x(c.lon) + " " + y(c.lat) + ")"}
            >
              {lit && <circle r="14" fill="#186afa" opacity=".22" />}
              <circle
                r={n >= 0 ? 9 : 4}
                fill={n >= 0 || lit ? "#074bbc" : "#39465b"}
                stroke="white"
                strokeWidth="1.6"
              />
              {n >= 0 && (
                <text fill="white" textAnchor="middle" y="4" fontSize="11" fontWeight="800">
                  {n + 1}
                </text>
              )}
              {(!numbered || !regional(c) || lit) && (
                <text
                  fill={lit ? "#003998" : "#1e3646"}
                  stroke="#fff"
                  strokeWidth="3"
                  paintOrder="stroke"
                  fontSize="13"
                  fontWeight="750"
                  textAnchor={east ? "start" : "middle"}
                  x={east ? 14 : 0}
                  y={east ? 4 : above ? -14 : 23}
                >
                  {c.name}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {!locationOnly && (
        <>
          <Heights rows={stops} index={stops.lastIndexOf(point)} pick={(i) => focus(stops[i])} />
          <div className="keyRoad">
            {roads && <span>{t("network")}</span>}
            {segments.some((l) => l.onRoad) && <span className="solid">{t("road")}</span>}
            {segments.some((l) => !l.onRoad) && <span className="dash">{t("gap")}</span>}
          </div>
          {active && (
            <p className="era">
              {segments.some((l) => !l.onRoad) && t("missing")} {t("period")}
            </p>
          )}
          {active && (
            <div className="totals" aria-live="polite">
              <div>
                {t("distance")}
                <b>{Math.round(sum("km") + 1e-8).toLocaleString(t("locale"))} km</b>
              </div>
              <div>
                {t("walk")}
                <b>{days(30)}</b>
              </div>
              <div>
                {t("horse")}
                <b>{days(56)}</b>
              </div>
            </div>
          )}
          <ol>
            {stops.map((c, i) => (
              <li key={i}>
                <span>{i + 1}</span>
                <div>
                  <b>{c.name}</b>
                  {i > 0 && (
                    <small>
                      {Math.round(segments[i - 1].km + 1e-8)} km ·{" "}
                      {segments[i - 1].onRoad
                        ? segments[i - 1].roadSure === 3
                          ? t("sure")
                          : t("uncertain")
                        : t("apart")}
                    </small>
                  )}
                </div>
                {active && (
                  <button
                    type="button"
                    aria-label={t("remove") + " " + c.name}
                    onClick={() => pick(stops.filter((_, j) => i !== j).filter((c, j, a) => c !== a[j - 1]))}
                  >
                    ×
                  </button>
                )}
              </li>
            ))}
          </ol>
          <label className="addstop">
            {t("add")}
            <select value="" onChange={(e) => pick([...stops, cities.find((c) => c.key === e.target.value)!])}>
              <option disabled value="">
                {t("choose")}
              </option>
              {cities
                .filter((c) => c !== stops.at(-1))
                .map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.name}
                  </option>
                ))}
            </select>
          </label>
          <div className="actions">
            <button type="button" onClick={() => pick([jerusalem, damascus])}>
              {t("example")}
            </button>
            {(active || stops[0] !== origin) && (
              <button type="button" onClick={() => pick([origin])}>
                {t("reset")}
              </button>
            )}
          </div>
        </>
      )}
      <details open>
        <summary>{t("places")}</summary>
        <div aria-live="polite">
          <b>{point.name}</b> · {point.lat / 100}° N, {point.lon / 100}° E<br />
          {locationOnly && (
            <p>
              {t(point.height < 0 ? "below" : "above")
                .replace("{name}", point.name)
                .replace("{meters}", String(Math.abs(point.height)))}
            </p>
          )}
          {t("certainty")} {t(["", "low", "medium", "high"][point.sure])}
        </div>
        <div className="cities">
          {cities.map((c) => (
            <button type="button" key={c.key} aria-pressed={point === c} onClick={() => focus(c)}>
              {c.name}
            </button>
          ))}
        </div>
      </details>
      <small>
        Itiner-e 1.3 · Brughmans, Pažout, de Soto, Bjerregaard Vahlstrup · OpenBible.info · {t("data")} (CC BY 4.0) ·
        Natural Earth ({t("public")})
      </small>
    </div>
  );
}

function Hills({ kind, id }: { kind: Scale; id: string }) {
  const local = kind === "local",
    hist = kind === "history";
  return (
    <defs>
      <pattern id={id} patternUnits="userSpaceOnUse" width={hist ? 344 : 320} height={hist ? 244.8 : 228}>
        <image
          href={geo.shade[local ? 1 : 0]}
          y={hist ? -8.16 : 0}
          width={hist ? 344 : 320}
          height={hist ? 244.8 : 228}
          preserveAspectRatio="none"
        />
      </pattern>
    </defs>
  );
}
function Peaks({ kind, show }: { kind: Scale; show: boolean }) {
  const t = useAtlasText();
  if (!show) return null;
  const local = kind === "local",
    hist = kind === "history";
  const list = geo.mountains.filter(({ lon: x, lat: y, zoom }) =>
    local ? x >= 33.4 && x <= 37.84 && y >= 31.39 && y <= 34.1 : zoom <= 1,
  );
  return (
    <g pointerEvents="none">
      {list.map(({ key: name, lon, lat, dy }) => {
        const x = local ? (lon - 33.4) * 72 : (lon - 32) * (hist ? 17.2 : 16),
          y = local ? (34.1 - lat) * 84 : hist ? (38.1 - lat) * 20.4 : (38.5 - lat) * 19;
        const left = name === "hermon" || name === "carmel";
        return (
          <g key={name} transform={"translate(" + x + " " + y + ")"}>
            <path d="M-4 3L0 -4L4 3Z" fill="#345348" stroke="white" strokeWidth="1" />
            <text
              x={local && name === "hermon" ? 0 : left ? -6 : name === "zagros" ? 0 : 6}
              y={local && name === "hermon" ? 15 : left ? 3 : dy}
              textAnchor={local && name === "hermon" ? "middle" : left ? "end" : name === "zagros" ? "middle" : "start"}
              fontSize="10.5"
              fontWeight="700"
              fill="#284840"
              stroke="#fffdf7"
              strokeWidth="2.8"
              paintOrder="stroke"
            >
              {t(name)}
            </text>
          </g>
        );
      })}
    </g>
  );
}
function Heights({ rows, index, pick }: { rows: Row[]; index: number; pick: (i: number) => void }) {
  const t = useAtlasText();
  const describe = (key: string, name: string, h: number) =>
    t(key)
      .replace("{name}", name)
      .replace("{meters}", formatKm(Math.abs(h), t("locale")));
  const el = (p: Row) => p.height,
    p = rows[index];
  const other = rows[index === rows.length - 1 ? index - 1 : index + 1];
  const diff = p && other ? el(other) - el(p) : NaN;
  if (rows.some((r) => !Number.isFinite(el(r)))) return null;
  return (
    <div className="heights">
      <div className="altTitle">
        <b>{t("height")}</b>
        <strong aria-live="polite">{p ? p.name + " · " + el(p) + " m" : t("stop")}</strong>
      </div>
      <div className="bars">
        {rows.map((r, i) => {
          const h = el(r),
            negative = h < 0;
          return (
            <button
              type="button"
              key={i}
              aria-pressed={index === i}
              aria-label={r.name + ", " + h + " m"}
              onClick={() => pick(i)}
              onFocus={() => pick(i)}
              title={r.name + " · " + h + " m"}
            >
              <i
                style={{ height: Math.max(2, Math.abs(h) * 0.075), top: negative ? 80 : 80 - Math.max(2, h * 0.075) }}
              />
              <span style={{ top: negative ? 82 + Math.abs(h) * 0.075 : 61 - h * 0.075 }}>{h}</span>
              <b>{r.name.slice(0, r.name.startsWith("Jer") ? 4 : 3)}</b>
            </button>
          );
        })}
      </div>
      <div className="insight" aria-live="polite">
        {p && (
          <>
            {describe(el(p) < 0 ? "below" : "above", p.name, el(p))}{" "}
            {Number.isFinite(diff) && diff !== 0 && describe(diff > 0 ? "higher" : "lower", other.name, diff)}
          </>
        )}
      </div>
      <small>{t("bars")}</small>
    </div>
  );
}

function formatKm(n: number, locale: string) {
  return Math.round(n).toLocaleString(locale);
}
function greatCircle([x, y]: number[], [a, b]: number[]) {
  const rad = Math.PI / 180;
  const t =
    Math.sin(((b - y) * rad) / 2) ** 2 + Math.cos(y * rad) * Math.cos(b * rad) * Math.sin(((a - x) * rad) / 2) ** 2;
  return 12742.0176 * Math.asin(Math.sqrt(Math.min(1, t)));
}

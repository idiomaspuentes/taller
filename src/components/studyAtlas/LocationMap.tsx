import { useState } from "react";
import { Minus, Plus } from "lucide-react";
import { useAtlasText } from "./text";
import roads from "./roads.json?raw";
import landmarks from "./landmarks.json";
import earth from "./naturalEarth.json";

type Neighbor = { name: string; lat: number; lon: number };
type Props = Neighbor & { sure: number; neighbors?: readonly Neighbor[] };
type Land = { bbox: number[]; paths: { layer: number; points: number[][] }[] };

// The offline basemap uses hundredths of a degree. Keep its native paths across zoom levels.
const { land }: { land: Land } = JSON.parse(roads);
// Regional subset of Natural Earth 1:50m land, lakes and rivers_lake_centerlines,
// simplified to 0.015 degrees and rounded to the native basemap units.
const [west, south, east, north] = earth.bbox;
const extended = [
  { d: earth.land, fill: "#f6efd9", river: false },
  { d: earth.lakes, fill: "#b7dbf2", river: false },
  { d: earth.rivers_lake_centerlines, fill: "none", river: true },
];
const shapes = land.paths.map(({ layer, points }) => ({
  river: layer === 3,
  fill: layer === 1 ? "#f6efd9" : layer === 2 ? "#b7dbf2" : "none",
  d: "M" + points.map(([x, y]) => x + " " + y).join("L") + (layer === 3 ? "" : "Z"),
}));

function labels(points: readonly (Neighbor & { peak?: boolean })[], lat: number, lon: number, sx: number, sy: number) {
  const visible = points
    .map((p) => ({
      ...p,
      x: (p.lon - lon) * sx,
      y: (lat - p.lat) * sy,
      half: Math.min(68, Array.from(p.name).length * 4.6 + 4),
    }))
    .filter(
      (p) =>
        p.name.trim() &&
        Math.abs(p.x) + p.half < 156 &&
        p.y > -84 &&
        p.y < 100 &&
        (p.x - p.half > -65 || p.y > -48) &&
        (Math.abs(p.x) > p.half + 18 || p.y < -18 || p.y > 38),
    );
  visible.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
  const chosen: typeof visible = [];
  for (const p of visible) {
    if (
      chosen.every((q) => p.name !== q.name && (Math.abs(p.x - q.x) > p.half + q.half + 6 || Math.abs(p.y - q.y) > 32))
    )
      chosen.push(p);
    if (chosen.length === 5) break;
  }
  return chosen;
}

export default function LocationMap({ name, lat, lon, sure, neighbors }: Props) {
  const t = useAtlasText();
  const [zoom, setZoom] = useState(0);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const covered = lon >= west / 100 && lon <= east / 100 && lat >= south / 100 && lat <= north / 100;
  // Local equirectangular projection with equal horizontal and vertical ground scale at the pin.
  const km = 200 / 2 ** zoom;
  const sy = (111.195 * 64) / km;
  const sx = sy * Math.cos((lat * Math.PI) / 180);
  const [w, s, e, n] = land.bbox;
  const local =
    lon - 160 / sx >= w / 100 && lon + 160 / sx <= e / 100 && lat - 110 / sy >= s / 100 && lat + 110 / sy <= n / 100;
  const nearby = labels(
    (neighbors ?? []).filter((p) => p.name !== name),
    lat,
    lon,
    sx,
    sy,
  );
  const references = nearby.length
    ? nearby
    : labels(
        landmarks.map((p) => ({ ...p, name: t(p.key) })),
        lat,
        lon,
        sx,
        sy,
      );
  const fmt = new Intl.NumberFormat(t("locale"), { maximumFractionDigits: 4 });
  const title = t("map") + " · " + name;
  return (
    <div className="atlas-location">
      {covered ? (
        <>
          <svg className="atlas-location__map" viewBox="-160 -110 320 220" role="img" aria-label={title}>
            <g transform={`scale(${sx / 100} ${-sy / 100}) translate(${-lon * 100} ${-lat * 100})`}>
              <rect x={west} y={south} width={east - west} height={north - south} fill="#b7dbf2" />
              {(local ? shapes : extended).map(({ d, fill, river }, i) => (
                <path
                  key={i}
                  d={d}
                  fill={fill}
                  stroke={river ? "#579dc8" : "#73acc8"}
                  strokeWidth={river ? 1.4 : 0.8}
                  fillRule="evenodd"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </g>
            {references.map((p) => (
              <g key={p.name} transform={`translate(${p.x} ${p.y})`} fill={p.peak ? "#305746" : "#25425c"}>
                {p.peak ? <path d="M-5 3L0 -5L5 3Z" stroke="white" /> : <circle r="3.5" stroke="white" />}
                <text
                  y="-9"
                  textLength={Array.from(p.name).length > 14 ? 128 : undefined}
                  lengthAdjust="spacingAndGlyphs"
                  textAnchor="middle"
                  fontSize="13"
                  fontWeight="650"
                  stroke="white"
                  strokeWidth="3"
                  paintOrder="stroke"
                >
                  {p.name}
                </text>
              </g>
            ))}
            <circle r="14" fill="#095ad9" opacity=".2" />
            <circle r="7" fill="#034fc6" stroke="white" strokeWidth="2.5" />
            <g fill="#153246">
              <rect x="-154" y="-104" width="84" height="30" rx="5" fill="white" opacity=".92" />
              <text x="-112" y="-89" fontSize="12" fontWeight="700" textAnchor="middle">
                {fmt.format(km)} km
              </text>
              <path d="M-144 -85v5h64v-5" fill="none" stroke="currentColor" strokeWidth="2" />
            </g>
          </svg>
          <div className="atlas-location__bar">
            <strong>{name}</strong>
            <button type="button" aria-label={t("zoomOut")} disabled={zoom <= -2} onClick={() => setZoom(zoom - 1)}>
              <Minus size={20} />
            </button>
            <button type="button" aria-label={t("zoomIn")} disabled={zoom >= 3} onClick={() => setZoom(zoom + 1)}>
              <Plus size={20} />
            </button>
          </div>
        </>
      ) : (
        <p>
          <strong>{name}</strong> · {t("outside")}
        </p>
      )}
      <div>
        {fmt.format(Math.abs(lat))}° {lat < 0 ? "S" : "N"} · {fmt.format(Math.abs(lon))}° {lon < 0 ? "O" : "E"}
      </div>
      <div>
        {t("certainty")} · {t(["", "low", "medium", "high"][sure])}
      </div>
      <small>
        <a href="https://www.openbible.info/geo/" target="_blank" rel="noreferrer">
          OpenBible.info
        </a>{" "}
        · {t("coords")} (CC BY 4.0)
        {covered && (
          <>
            {" "}
            ·{" "}
            <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">
              Natural Earth
            </a>{" "}
            ({t("public")})
            {references.some((p) => p.peak) && (
              <>
                {" "}
                · {t("adapt")}{" "}
                <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
                  GeoNames
                </a>{" "}
                (CC BY 4.0)
              </>
            )}
          </>
        )}
      </small>
    </div>
  );
}

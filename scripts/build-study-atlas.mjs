// Bun reads the client directly. Pass the client entry and a verified es-419 language pack directory.
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
const [, , client, root] = process.argv;
const { openFromSegments, verifyCatalogFile, placeQuery } = await import(pathToFileURL(client).href);
const get = id => fs.readFile(path.join(root, "seg", id.slice(0, 2), id));
const published = JSON.parse(await fs.readFile(path.join(root, "state.json"), "utf8")).published;
const trustedKeys = { "78d2e6299a2de4d0": Buffer.from("c2057cec32b948452849e7fcba6af323961a091ea82645eb297bb368e1c8d911", "hex") };
const catalogs = await Promise.all(Object.values(published).map(async ({ id }) =>
  verifyCatalogFile(await get(id), { trustedKeys }, { from: "store", expectedId: id })));
const reader = openFromSegments({ lang: "es-419", catalogs, get });
const { topics, xtopics } = await reader.mapsOf(["topics", "xtopics"]);
const x = xtopics.core;
const people = (await reader.people()).data;
const terrain = JSON.parse(await fs.readFile("src/components/studyAtlas/terrain.json", "utf8"));
const records = {};
const persons = new Set(people.map(p => p.id));
const byBook = {};
const aliases = {};
for (const table of [topics.core.places, topics.core.people]) {
  for (const [alias, ids] of Object.entries(table.aliases)) {
    for (const id of ids) (aliases[id] ??= []).push(alias);
  }
}
const names = (id, name, extra = []) => [...new Set([name, x.topics.get(id)?.title, ...extra, ...(aliases[id] ?? [])].filter(Boolean))];
for (const [id, point] of Object.entries(x.geo)) {
  if (!point.sure || !Number.isFinite(point.lat) || !Number.isFinite(point.lon)) continue;
  const detailed = terrain.cities.find(c => "lug:" + c.key === id && c.lat === point.lat && c.lon === point.lon);
  const { data } = await placeQuery(reader, id);
  const name = data?.name || detailed?.name || x.topics.get(id)?.title;
  if (name) records[id] = { names: names(id, name, [detailed?.name]), strong: x.strongs[id] ?? [], point, terrain: detailed?.key };
}
for (const person of people) {
  const { id, name, gender } = person;
  const { data } = await reader.family(id);
  if (!data) continue;
  const family = {};
  for (const role of ["parents", "children", "siblings", "partners"]) {
    const links = data[role].filter(p => persons.has(p.id)).map(p => [p.id, p.verses?.[0]]).filter(([, ref]) => ref);
    if (links.length) family[role] = links;
  }
  const collective = data.tw?.filter(key => /kingdom|nation|peoplegroup|tribe/.test(key)) ?? [];
  const otherNames = collective.length ? data.tw.filter(key => !collective.includes(key)).map(key => key.split("/").pop()) : undefined;
  records[id] = { names: names(id, name, person.names), strong: x.strongs[id] ?? [],
    primary: x.topics.get(id)?.ustrong, personalNames: otherNames, gender, family };
}
for (const [book, part] of xtopics.parts) {
  const verses = {};
  for (const [id, refs] of part.occurrences) {
    if (!records[id]) continue;
    for (const ref of refs) (verses[ref % 1000000] ??= []).push(id);
  }
  byBook[book.toUpperCase()] = verses;
}
if (Object.keys(byBook).length < 66 || !people.length) throw Error("Incomplete atlas");
console.log({ books: Object.keys(byBook).length, places: Object.values(records).filter(v=>v.point).length,
  people: people.length, withKin: Object.values(records).filter(v=>v.family && Object.keys(v.family).length).length });
await fs.writeFile("src/components/studyAtlas/entities.json", JSON.stringify({ records, byBook }) + "\n");

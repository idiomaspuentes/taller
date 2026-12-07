/**
 * «Avance» (Abel, 7 December 2026): «Mi trabajo», «Mi equipo» and «Panorama» became one tab with three levels. Who
 * has which level, who sees the people in «Todo», which level opens, the addresses old and new, and the bottom bar of
 * each role.
 */
import assert from "node:assert/strict";
import { itemsFor } from "../src/components/BottomNav";
import { avanceLevels, avanceSeesPeople, parseAvanceLevel, pickAvanceLevel } from "../src/domain/avance";
import type { NavRole } from "../src/domain/roles";
import { landingRoute, parseHash, routeToHash } from "../src/router";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const ROLES: NavRole[] = ["team", "follow-team", "coordinate", "follow", "manage"];

test("whoever only follows has only «Todo»; everybody else the three levels, in order", () => {
  for (const role of ROLES) assert.deepEqual(avanceLevels(role), role === "follow" ? ["todo"] : ["mio", "equipo", "todo"], role);
});

test("the people in «Todo» only for whoever manages, coordinates or follows; never between colleagues", () => {
  assert.equal(avanceSeesPeople({ manage: false, coordinate: false, follow: false }), false, "a person of a team");
  assert.equal(avanceSeesPeople({ manage: true, coordinate: false, follow: false }), true, "manages");
  assert.equal(avanceSeesPeople({ manage: false, coordinate: true, follow: false }), true, "coordinates");
  assert.equal(avanceSeesPeople({ manage: false, coordinate: false, follow: true }), true, "follows (with or without a team)");
});

test("the level asked for, else the one last looked at, else the first the person has", () => {
  const all = avanceLevels("team");
  assert.equal(pickAvanceLevel("equipo", "todo", all), "equipo", "asked wins");
  assert.equal(pickAvanceLevel(undefined, "todo", all), "todo", "kept when nothing is asked");
  assert.equal(pickAvanceLevel(undefined, undefined, all), "mio", "first level otherwise");
  const follow = avanceLevels("follow");
  assert.equal(pickAvanceLevel("mio", "equipo", follow), "todo", "a level one does not have gives way");
});

test("levels read from an address: only the three names", () => {
  assert.equal(parseAvanceLevel("todo"), "todo");
  assert.equal(parseAvanceLevel("xyz"), undefined);
  assert.equal(parseAvanceLevel(null), undefined);
});

test("«#/avance» with and without a level; an unknown level opens the kept one", () => {
  assert.deepEqual(parseHash("#/avance"), { name: "avance" });
  assert.deepEqual(parseHash("#/avance/"), { name: "avance" });
  assert.deepEqual(parseHash("#/avance/equipo"), { name: "avance", level: "equipo" });
  assert.deepEqual(parseHash("#/avance/xyz"), { name: "avance" });
});

test("the old addresses (notices, kept links, the guide) land on their level", () => {
  assert.deepEqual(parseHash("#/mi-trabajo"), { name: "avance", level: "mio" });
  assert.deepEqual(parseHash("#/mi-equipo"), { name: "avance", level: "equipo" });
  assert.deepEqual(parseHash("#/panorama"), { name: "avance", level: "todo" });
});

test("there and back: every level has its own address", () => {
  for (const level of ["mio", "equipo", "todo"] as const) {
    const hash = routeToHash({ name: "avance", level });
    assert.equal(hash, `#/avance/${level}`);
    assert.deepEqual(parseHash(hash), { name: "avance", level });
  }
  assert.equal(routeToHash({ name: "avance" }), "#/avance");
});

test("the bottom bar of each role, as Abel decided it", () => {
  assert.deepEqual(itemsFor("team"), ["mis-tareas", "avance", "avisos", "perfil"]);
  assert.deepEqual(itemsFor("follow-team"), ["mis-tareas", "avance", "avisos", "perfil"]);
  assert.deepEqual(itemsFor("coordinate"), ["mis-tareas", "avance", "hoy", "avisos", "perfil"]);
  assert.deepEqual(itemsFor("follow"), ["avance", "avisos", "perfil"]);
  assert.deepEqual(itemsFor("manage"), ["hoy", "mis-tareas", "avance", "avisos", "proyectos"]);
  for (const role of ROLES) assert.ok(itemsFor(role).length <= 5, `${role}: five at most on a phone`);
});

test("whoever only follows opens on «Todo»; whoever manages on «Equipo hoy»; the rest on «Mis tareas»", () => {
  assert.deepEqual(landingRoute(false, true), { name: "avance", level: "todo" });
  assert.deepEqual(landingRoute(true), { name: "hoy" });
  assert.deepEqual(landingRoute(false), { name: "mis-tareas" });
});

console.log(`\n${passed} checks passed`);

/**
 * Who sees what: whoever follows the books («Acompañamiento»), whoever works in a team, and which bar each one gets.
 *
 *   npm run verify:roles
 */
import assert from "node:assert/strict";
import type { DcsTeam } from "@ip-lms/dcs-client";
import { canFollowOrg, inWorkTeam, navRoleOf, normalizePmConfig } from "../src/domain/roles";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`ok  ${name}`);
}

const team = (name: string, org = "es-419_gl", permission = "read") => ({ name, permission, organization: { name: org } }) as unknown as DcsTeam;

test("acompaña quien está en el equipo de Acompañamiento de la organización, se escriba como se escriba", () => {
  assert.equal(canFollowOrg([team("Acompanamiento")], "es-419_gl"), true);
  assert.equal(canFollowOrg([team("acompanamiento", "pt-br_gl")], "es-419_gl"), false, "otra organización");
  assert.equal(canFollowOrg([], "es-419_gl"), false);
  assert.equal(canFollowOrg([team("direccion")], "es-419_gl", "Direccion"), true, "el equipo que nombra config.json");
});

test("sin «followTeam» en config.json, el equipo es «acompanamiento»", () => {
  assert.equal(normalizePmConfig({}).followTeam, "acompanamiento");
  assert.equal(normalizePmConfig({ followTeam: "  direccion " }).followTeam, "direccion");
  assert.equal(normalizePmConfig({ followTeam: "  " }).followTeam, "acompanamiento");
});

test("trabaja en un equipo quien está en uno de la app; Acompañamiento, managers o translators no cuentan", () => {
  const config = normalizePmConfig({ teamLevels: { equipo: { ana: "habilitada" } } });
  assert.equal(inWorkTeam([team("acompanamiento"), team("translators")], "es-419_gl", config), false);
  assert.equal(inWorkTeam([team("acompanamiento"), team("managers")], "es-419_gl", config), false);
  assert.equal(inWorkTeam([team("acompanamiento"), team("pm-tpl")], "es-419_gl", config), true);
  assert.equal(inWorkTeam([team("Equipo")], "es-419_gl", config), true, "un equipo que nombra la configuración");
  assert.equal(inWorkTeam([team("pm-tpl", "pt-br_gl")], "es-419_gl", config), false, "de otra organización");
});

test("la barra de cada quien: administra o coordina gana; quien solo acompaña tiene la suya", () => {
  const role = (manage: boolean, coordinate: boolean, follow: boolean, works: boolean) => navRoleOf({ manage, coordinate, follow, works });
  assert.equal(role(true, false, true, false), "manage");
  assert.equal(role(false, true, true, true), "coordinate");
  assert.equal(role(false, false, true, false), "follow");
  assert.equal(role(false, false, true, true), "follow-team");
  assert.equal(role(false, false, false, true), "team");
  assert.equal(role(false, false, false, false), "team");
});

console.log(`\nverify-roles: ${passed} checks passed.`);

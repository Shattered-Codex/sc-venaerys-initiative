import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { defaultPlan } from "../scripts/constants/default-phases.js";
import CombatSorter from "../scripts/services/CombatSorter.js";
import ErrorGuard from "../scripts/services/ErrorGuard.js";
import { installGame } from "./helpers/fake-combat.js";

const MODULE = "sc-venaerys-initiative";

describe("CombatSorter", () => {
  const { error } = console;
  let calls;
  let failure;
  let logged;
  let recorded;
  let sort;
  beforeEach(() => {
    recorded = installGame();
    ErrorGuard.reset();
    calls = [];
    failure = null;
    logged = [];
    console.error = (...args) => logged.push(args);
    const original = (a, b) => {
      calls.push([a.id, b.id]);
      if (failure) throw failure;
      return b.init - a.init;
    };
    globalThis.CONFIG.Combat.documentClass = { prototype: { _sortCombatants: original } };
    CombatSorter.install();
    sort = CONFIG.Combat.documentClass.prototype._sortCombatants;
  });

  afterEach(() => {
    console.error = error;
  });

  const combat = (enabled) => ({ flags: { [MODULE]: { enabled, plan: defaultPlan() } } });
  const member = (parent, id, phase, init) => ({ id, parent, init, flags: { [MODULE]: { phase } } });

  it("keeps the original order when the combat has no phases", () => {
    const off = combat(false);
    const list = [member(off, "slow", "slow", 20), member(off, "boss", "boss", 5)];
    assert.deepEqual(list.sort(sort).map((c) => c.id), ["slow", "boss"]);
  });

  it("orders by phase when on, the original deciding only a tie", () => {
    const on = combat(true);
    const list = [member(on, "slow", "slow", 20), member(on, "boss", "boss", 5), member(on, "a", "fast", 10), member(on, "b", "fast", 12)];
    assert.deepEqual(list.sort(sort).map((c) => c.id), ["boss", "b", "a", "slow"]);
  });

  it("asks the original even when the phase decides, so no other module's wrapper is skipped", () => {
    const on = combat(true);
    assert.ok(sort(member(on, "slow", "slow", 20), member(on, "boss", "boss", 5)) > 0);
    assert.deepEqual(calls, [["slow", "boss"]]);
  });

  it("keeps the phase order when the original fails, asking it once and reporting it", () => {
    const on = combat(true);
    failure = new Error("boom");
    assert.deepEqual([member(on, "enemy", "enemies", 20), member(on, "fast", "fast", 5)].sort(sort).map((c) => c.id), ["fast", "enemy"]);
    assert.equal(calls.length, 1);
    assert.equal(logged.length, 1);
    assert.equal(logged[0].at(-1), failure);
    assert.equal(recorded.warnings.length, 1);
  });

  it("lets the original's failure through when the phases do not decide, asking it once", () => {
    failure = new Error("boom");
    for (const parent of [combat(true), combat(false)]) {
      calls.length = 0;
      assert.throws(() => sort(member(parent, "a", "fast", 10), member(parent, "b", "fast", 12)), (thrown) => thrown === failure);
      assert.equal(calls.length, 1);
    }
    assert.deepEqual(logged, []);
  });

  it("keeps the original order, asked once, when reading the phases fails", () => {
    const parent = { get flags() { throw new Error("unreadable"); } };
    assert.ok(sort(member(parent, "a", "slow", 10), member(parent, "b", "boss", 12)) > 0);
    assert.equal(calls.length, 1);
    assert.equal(logged.length, 1);
  });

  it("re-sorts the turns only when the enabled flag is in the change", () => {
    let setups = 0;
    const doc = { setupTurns: () => setups++ };
    CombatSorter.onUpdateCombat(doc, { flags: { [MODULE]: { enabled: true } } });
    CombatSorter.onUpdateCombat(doc, { flags: { [MODULE]: { dc: { value: 3 } } } });
    CombatSorter.onUpdateCombat(doc, { round: 2 });
    assert.equal(setups, 1);
  });
});

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { MODULE_ID } from "../scripts/constants/module-constants.js";
import CombatSorter from "../scripts/services/CombatSorter.js";
import CombatStartGuard from "../scripts/services/CombatStartGuard.js";
import ErrorGuard from "../scripts/services/ErrorGuard.js";
import MethodWrapper from "../scripts/services/MethodWrapper.js";
import PhaseSoundGuard from "../scripts/services/PhaseSoundGuard.js";
import PhaseTurnMarkers from "../scripts/services/PhaseTurnMarkers.js";
import TurnInterceptor from "../scripts/services/TurnInterceptor.js";
import Dnd5eAdapter from "../scripts/services/adapters/Dnd5eAdapter.js";
import { installGame } from "./helpers/fake-combat.js";

const TARGET = "CONFIG.Combat.documentClass.prototype.greet";

class Core {
  name = "Ana";

  greet(word) {
    return `${word} ${this.name}`;
  }
}

/** Passes another argument on and adds to the result. */
function louder(wrapped, word) {
  return `${wrapped(word.toUpperCase())}! (${this.name})`;
}

function install({ register = null, active = true, ignore = () => {} } = {}) {
  installGame();
  globalThis.CONFIG.Combat.documentClass = class extends Core {};
  if (!register) return CONFIG.Combat.documentClass;
  game.modules.set("lib-wrapper", { active });
  globalThis.libWrapper = { register, ignore_conflicts: ignore };
  return CONFIG.Combat.documentClass;
}

describe("MethodWrapper", () => {
  const { error, warn } = console;
  beforeEach(() => {
    ErrorGuard.reset();
    console.error = () => {};
    console.warn = () => {};
  });
  afterEach(() => {
    Object.assign(console, { error, warn });
    delete globalThis.libWrapper;
  });

  it("replaces the method without libWrapper, on the instance and with its arguments", () => {
    const Combat = install();
    assert.equal(MethodWrapper.always(TARGET, louder), true);
    assert.equal(new Combat().greet("hi"), "HI Ana! (Ana)");
    assert.equal(new Core().greet("hi"), "hi Ana");
  });

  it("replaces the method when libWrapper is installed but not active", () => {
    const Combat = install({ active: false, register: () => assert.fail("must not register") });
    MethodWrapper.sometimes(TARGET, louder);
    assert.equal(new Combat().greet("hi"), "HI Ana! (Ana)");
  });

  it("registers with an active libWrapper and leaves the prototype alone", () => {
    const registered = [];
    const ignored = [];
    const Combat = install({ register: (...args) => registered.push(args), ignore: (...args) => ignored.push(args) });
    MethodWrapper.always(TARGET, louder);
    MethodWrapper.sometimes(TARGET, louder);
    assert.deepEqual(registered, [[MODULE_ID, TARGET, louder, "WRAPPER"], [MODULE_ID, TARGET, louder, "MIXED"]]);
    assert.equal(Object.hasOwn(Combat.prototype, "greet"), false);
    const compatible = ["monks-combat-details", "niks-dnd5e-tweaks", "sc-combat-wheel"];
    assert.deepEqual(ignored, [[MODULE_ID, compatible, TARGET], [MODULE_ID, compatible, TARGET]]);
  });

  it("registers with a libWrapper too old to ignore conflicts", () => {
    const registered = [];
    install({ register: (...args) => registered.push(args) });
    delete globalThis.libWrapper.ignore_conflicts;
    MethodWrapper.sometimes(TARGET, louder);
    assert.equal(registered.length, 1);
  });

  it("replaces the method when libWrapper refuses", () => {
    const Combat = install({ register: () => { throw new Error("refused"); } });
    assert.equal(MethodWrapper.sometimes(TARGET, louder), true);
    assert.equal(new Combat().greet("hi"), "HI Ana! (Ana)");
  });

  it("answers false for a method that is not there", () => {
    install({ register: () => assert.fail("must not register") });
    assert.equal(MethodWrapper.always("CONFIG.Combat.documentClass.prototype.missing", louder), false);
    assert.equal(MethodWrapper.always("CONFIG.Token.objectClass.prototype.missing", louder), false);
  });

  it("runs the wrapped method when a labelled wrapper fails, with or without libWrapper", () => {
    const broken = () => { throw new Error("boom"); };
    const Combat = install();
    MethodWrapper.always(TARGET, broken, { label: "x" });
    assert.equal(new Combat().greet("hi"), "hi Ana");
    let wrapper;
    install({ register: (_id, _target, fn) => (wrapper = fn) });
    MethodWrapper.always(TARGET, broken, { label: "x" });
    assert.equal(wrapper.call({}, (word) => `native ${word}`, "hi"), "native hi");
  });

  it("lets an unlabelled wrapper's failure reach the caller", () => {
    const Combat = install();
    MethodWrapper.always(TARGET, () => { throw new Error("boom"); });
    assert.throws(() => new Combat().greet("hi"), /boom/);
  });

  it("takes every wrapper of the module, so none replaces a method under another module's", () => {
    const registered = [];
    install({ register: (_id, target, _fn, type) => registered.push(`${type} ${target}`) });
    const methods = (...names) => class { static { for (const name of names) this.prototype[name] = () => {}; } };
    CONFIG.Combat.documentClass = methods("_sortCombatants", "startCombat", "nextTurn", "nextRound", "previousTurn", "previousRound", "_playCombatSound", "_updateTurnMarkers", "rollInitiative");
    CONFIG.Combatant = { documentClass: methods("getGroupingKey", "getInitiativeGroupingKey") };
    CONFIG.Token = { objectClass: methods("_refreshTurnMarker") };
    const classes = [CONFIG.Combat.documentClass, CONFIG.Combatant.documentClass, CONFIG.Token.objectClass];
    const before = classes.map((c) => Object.getOwnPropertyDescriptors(c.prototype));
    CombatSorter.install();
    for (const service of [new CombatStartGuard({}), new PhaseSoundGuard({}), new PhaseTurnMarkers({}), new TurnInterceptor({})]) service.install();
    new Dnd5eAdapter().guardEventMarkers(() => false);
    assert.deepEqual(classes.map((c) => Object.getOwnPropertyDescriptors(c.prototype)), before);
    const on = (path) => `${path}.prototype`;
    assert.deepEqual(registered.sort(), [
      ...["getGroupingKey", "getInitiativeGroupingKey"].map((m) => `MIXED ${on("CONFIG.Combatant.documentClass")}.${m}`),
      ...["_playCombatSound", "nextRound", "nextTurn", "previousRound", "previousTurn", "startCombat"].map((m) => `MIXED ${on("CONFIG.Combat.documentClass")}.${m}`),
      `MIXED ${on("CONFIG.Token.objectClass")}._refreshTurnMarker`,
      ...["_sortCombatants", "_updateTurnMarkers", "rollInitiative"].map((m) => `WRAPPER ${on("CONFIG.Combat.documentClass")}.${m}`),
    ].sort());
  });
});

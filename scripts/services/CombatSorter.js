import { COMBATANT_FLAGS, COMBAT_FLAGS, MODULE_ID } from "../constants/module-constants.js";
import { compareByPhase } from "../helpers/phase-order.js";
import CombatSnapshot from "./CombatSnapshot.js";
import ErrorGuard from "./ErrorGuard.js";
import MethodWrapper from "./MethodWrapper.js";

const ENABLED_PATH = `flags.${MODULE_ID}.${COMBAT_FLAGS.enabled}`;

/**
 * Puts `combat.turns` in phase order on every client by wrapping the core's
 * documented extension point, `Combat#_sortCombatants`. Installed at `init`,
 * after the system has set its Combat class and before world documents are
 * built. A combat without phases keeps the original order. The original is
 * asked once every time, even when the phase decides, so no other module's
 * wrapper is ever skipped; if it fails, the phases still keep their order.
 */
export default class CombatSorter {
  static install() {
    const phaseOrder = ErrorGuard.wrap("sort", CombatSorter.#phaseOrder, () => 0);
    function phasedSort(original, a, b) {
      let order;
      let failure = null;
      try {
        order = original(a, b);
      } catch (error) {
        failure = { error };
      }
      const byPhase = phaseOrder(a, b);
      if (!failure) return byPhase || order;
      // Only the original can settle a tie: its failure reaches the caller, as it would without the module.
      if (!byPhase) throw failure.error;
      ErrorGuard.report("sort-original", failure.error);
      return byPhase;
    }
    // Unguarded: the guard would ask a failed original a second time.
    MethodWrapper.always("CONFIG.Combat.documentClass.prototype._sortCombatants", phasedSort);
  }

  /**
   * The order their phases give two combatants; 0 when the phases do not
   * decide. The core passes the comparator unbound: the combat is reached
   * through the combatant.
   */
  static #phaseOrder(a, b) {
    const plan = CombatSnapshot.planOf(a.parent);
    if (!plan) return 0;
    const phaseOf = (c) => c.flags?.[MODULE_ID]?.[COMBATANT_FLAGS.phase] ?? null;
    return compareByPhase(plan, phaseOf(a), phaseOf(b), () => 0);
  }

  /**
   * Combat flags never re-sort the turns, so turning phases on or off does it
   * here, synchronously: the native tracker render queued by the same update
   * then already sees the new order.
   */
  static onUpdateCombat(combat, changed) {
    if (foundry.utils.hasProperty(changed, ENABLED_PATH)) combat.setupTurns();
  }
}

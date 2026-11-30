import { COMPATIBLE_WRAPPERS, LIB_WRAPPER, MODULE_ID } from "../constants/module-constants.js";
import ErrorGuard from "./ErrorGuard.js";

/**
 * The one way the module wraps a method of the core or the system. With
 * libWrapper active the wrapper is registered there, so it chains with other
 * modules' wrappers instead of replacing the method under them (which
 * libWrapper reports as a conflict). Without it, or if it refuses, the method
 * is replaced on its prototype: the phases need their wrappers either way.
 */
export default class MethodWrapper {
  /** A wrapper that always calls the wrapped method: it runs before every `sometimes` wrapper. */
  static always(target, wrapper, options) {
    return MethodWrapper.#install(target, wrapper, "WRAPPER", options);
  }

  /** A wrapper that may keep the wrapped method from running. */
  static sometimes(target, wrapper, options) {
    return MethodWrapper.#install(target, wrapper, "MIXED", options);
  }

  /**
   * `target` is the method as a path from the global scope, the way libWrapper
   * names it. `wrapper` runs on the instance, with the wrapped method (already
   * bound) and the call's arguments. With a `label`, its failure is reported
   * and the wrapped method runs in its place. Answers whether the method was
   * there to wrap.
   */
  static #install(target, wrapper, type, { label = null } = {}) {
    const path = target.split(".");
    const name = path.pop();
    const owner = path.reduce((node, key) => node?.[key], globalThis);
    if (typeof owner?.[name] !== "function") return false;
    const guarded = label ? ErrorGuard.wrap(label, wrapper, (wrapped, ...args) => wrapped(...args)) : wrapper;
    if (!MethodWrapper.#register(target, guarded, type)) MethodWrapper.#replace(owner, name, guarded);
    return true;
  }

  static #register(target, wrapper, type) {
    const { libWrapper } = globalThis;
    if (!game.modules.get(LIB_WRAPPER)?.active || !libWrapper) return false;
    try {
      libWrapper.register(MODULE_ID, target, wrapper, type);
    } catch (error) {
      console.warn(`${MODULE_ID} | libWrapper could not wrap ${target}; wrapping it directly`, error);
      return false;
    }
    libWrapper.ignore_conflicts?.(MODULE_ID, [...COMPATIBLE_WRAPPERS], target);
    return true;
  }

  static #replace(owner, name, wrapper) {
    const original = owner[name];
    owner[name] = function wrappedMethod(...args) {
      return wrapper.call(this, (...passed) => original.apply(this, passed), ...args);
    };
  }
}

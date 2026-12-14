/** A listener for one event: its arguments are the event's payload. */
export type Listener<Args extends unknown[]> = (...args: Args) => void;

type AnyListener = (...args: unknown[]) => void;

/**
 * A small typed event emitter. `on` returns a function that removes the listener again. A listener
 * that throws does not stop the others or the call: its error is reported to the page (as an
 * uncaught error, so it shows in the console) once the event has been delivered.
 */
export class Emitter<Events extends { [E in keyof Events]: unknown[] }> {
  #listeners = new Map<keyof Events, Set<AnyListener>>();

  /** Calls `listener` every time `event` happens. Returns a function that removes it. */
  on<E extends keyof Events>(event: E, listener: Listener<Events[E]>): () => void {
    let set = this.#listeners.get(event);
    if (!set) {
      set = new Set();
      this.#listeners.set(event, set);
    }
    set.add(listener as AnyListener);
    return () => this.off(event, listener);
  }

  /**
   * Calls `listener` the next time `event` happens, then removes it. To remove it before then,
   * call the function this returns (`off` does not know the wrapper `once` adds).
   */
  once<E extends keyof Events>(event: E, listener: Listener<Events[E]>): () => void {
    const off = this.on(event, ((...args: Events[E]) => {
      off();
      listener(...args);
    }) as Listener<Events[E]>);
    return off;
  }

  /** Removes a listener added with `on`. */
  off<E extends keyof Events>(event: E, listener: Listener<Events[E]>): void {
    const set = this.#listeners.get(event);
    if (!set) return;
    set.delete(listener as AnyListener);
    if (set.size === 0) this.#listeners.delete(event);
  }

  /** @internal */
  protected emit<E extends keyof Events>(event: E, ...args: Events[E]): void {
    const set = this.#listeners.get(event);
    if (!set) return;
    for (const listener of [...set]) {
      try {
        listener(...args);
      } catch (error) {
        reportListenerError(error);
      }
    }
  }
}

function reportListenerError(error: unknown): void {
  const report = (globalThis as { reportError?: (error: unknown) => void }).reportError;
  if (typeof report === "function") {
    report(error);
  } else {
    setTimeout(() => {
      throw error;
    }, 0);
  }
}

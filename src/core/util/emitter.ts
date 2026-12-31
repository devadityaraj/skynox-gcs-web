export type Listener<T> = (v: T) => void

/** Tiny typed event emitter. */
export class Emitter<Events extends Record<string, any>> {
  private map = new Map<keyof Events, Set<Listener<any>>>()
  on<K extends keyof Events>(ev: K, fn: Listener<Events[K]>): () => void {
    let s = this.map.get(ev)
    if (!s) this.map.set(ev, (s = new Set()))
    s.add(fn)
    return () => s!.delete(fn)
  }
  once<K extends keyof Events>(ev: K, fn: Listener<Events[K]>): () => void {
    const off = this.on(ev, (v) => { off(); fn(v) })
    return off
  }
  emit<K extends keyof Events>(ev: K, v: Events[K]) {
    const s = this.map.get(ev)
    if (!s) return
    for (const fn of [...s]) {
      try { fn(v) } catch (e) { console.error(`listener for ${String(ev)} failed`, e) }
    }
  }
  /** Resolve when predicate matches an event, reject on timeout. */
  waitFor<K extends keyof Events>(ev: K, pred: (v: Events[K]) => boolean, timeoutMs: number, signal?: AbortSignal): Promise<Events[K]> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { off(); reject(new Error(`Timeout waiting for ${String(ev)}`)) }, timeoutMs)
      const off = this.on(ev, (v) => {
        if (pred(v)) { clearTimeout(t); off(); resolve(v) }
      })
      signal?.addEventListener('abort', () => { clearTimeout(t); off(); reject(new Error('Cancelled')) })
    })
  }
}

export const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => { clearTimeout(t); reject(new Error('Cancelled')) })
  })

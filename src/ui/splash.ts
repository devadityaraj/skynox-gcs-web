// Boot splash (index.html #boot): fades out once the UI has painted, then the node is removed so it never takes
// input. No minimum display time.

/** Longest wait for the fade's transitionend (reduced motion / data-motion=off have no transition at all). */
export const FADE_MS = 250

/** A failed boot must not leave the animated splash up forever over a blank page: stop the animation and show the error
 *  in place of the progress bar (index.html styles #boot.failed). */
export function splashError(e: unknown, doc: Document = document) {
  const b = doc.getElementById('boot')
  if (!b) return
  b.classList.add('failed')
  const msg = b.lastElementChild
  if (msg) { msg.textContent = `Startup failed: ${(e as Error)?.message ?? String(e)}`; msg.setAttribute('role', 'alert') }
}

export function hideSplash(doc: Document = document, raf: (f: () => void) => void = requestAnimationFrame) {
  const el = doc.getElementById('boot')
  if (!el) return
  let gone = false
  const remove = () => { if (!gone) { gone = true; el.remove() } }
  // two frames: the first React commit has been painted underneath before the fade starts
  raf(() => raf(() => {
    el.classList.add('out')
    el.addEventListener('transitionend', remove, { once: true })
    setTimeout(remove, FADE_MS + 100)
  }))
}

import { useEffect, useRef } from 'react'

/**
 * Reveal the controls when the reader types a word that is not a word.
 *
 * The interface this site shows is one storm on one map, and every control on screen is a
 * control most readers will never touch. Leaving them visible costs a reader a decision
 * they do not have to make, and a reader who opens a settings panel by accident now believes
 * the thing they changed is why the map looks wrong.
 *
 * So the controls are behind a typed word. It is a convention rather than a secret: anyone
 * reading this file knows it, and anyone who guesses "debug" in five tries finds the tuning
 * panel they were already going to ask for. What it buys is an interface that has not asked
 * a question it did not need to.
 *
 * The buffer collects the last few keypresses and compares them to the word, so "debug"
 * typed anywhere is found without capturing the key when the reader is typing into
 * something else. Escape clears it, which matters most on mobile where a stray tap can
 * mistype a letter while the keyboard is up.
 */
export const SECRET = 'debug'

export const useSecretWord = (onMatch: () => void, enabled = true) => {
  const buffer = useRef('')
  const matchRef = useRef(onMatch)

  useEffect(() => {
    // Kept in an effect rather than assigned during render: writing a ref while rendering
    // is a side effect, and React is entitled to discard the render.
    matchRef.current = onMatch
  }, [onMatch])

  useEffect(() => {
    if (!enabled) return undefined
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      // Never steal a keystroke from a field the reader is actually typing in.
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return
      if (target && target.isContentEditable) return

      if (event.key === 'Escape') {
        buffer.current = ''
        return
      }
      if (event.key.length !== 1) return
      buffer.current = (buffer.current + event.key.toLowerCase()).slice(-SECRET.length)
      if (buffer.current === SECRET) {
        buffer.current = ''
        matchRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}

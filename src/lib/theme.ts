
export type Theme = 'light' | 'dark'

const THEME_STORAGE_KEY = 'knowind.theme'

const isTheme = (value: string): value is Theme => value === 'light' || value === 'dark'

const urlTheme = (): Theme | null => {
  if (typeof window === 'undefined') return null
  const requested = new URLSearchParams(window.location.search).get('theme')
  return requested && isTheme(requested) ? requested : null
}

const storedTheme = (): Theme | null => {
  if (typeof window === 'undefined') return null
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY)
    return saved && isTheme(saved) ? saved : null
  } catch {
    return null
  }
}

const prefersDark = (): boolean => {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export const detectTheme = (): Theme =>
  urlTheme() ?? storedTheme() ?? (prefersDark() ? 'dark' : 'light')

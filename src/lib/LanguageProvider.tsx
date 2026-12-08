import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { detectLanguage, translate, type Language } from './i18n'

interface LanguageContextValue {
  language: Language
  setLanguage: (language: Language) => void
  t: (key: string, params?: Record<string, string | number>) => string
  locale: string
}

const LanguageContext = createContext<LanguageContextValue | null>(null)

const LANGUAGE_STORAGE_KEY = 'knowind.lang'

export const LanguageProvider = ({ children }: { children: ReactNode }) => {
  const [language, setLanguageState] = useState<Language>(detectLanguage)

  const setLanguage = (next: Language) => {
    setLanguageState(next)
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next)
    } catch {
      // A blocked storage API only costs persistence, not the switch itself.
    }
  }

  useEffect(() => {
    document.documentElement.lang = language === 'zh-Hant' ? 'zh-Hant' : 'en'
  }, [language])

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      t: (key, params) => translate(language, key, params),
      locale: language === 'zh-Hant' ? 'zh-Hant-TW' : 'en',
    }),
    [language],
  )

  return <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
}

export const useI18n = (): LanguageContextValue => {
  const value = useContext(LanguageContext)
  if (!value) throw new Error('useI18n must be used inside a LanguageProvider')
  return value
}

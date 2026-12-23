/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { en, type TKey } from './dictionaries/en';
import { fa } from './dictionaries/fa';

export type { TKey } from './dictionaries/en';

const dictionaries: Record<Lang, Record<TKey, string>> = { en, fa };

export type Lang = 'fa' | 'en';
export type TFn = (key: TKey, vars?: Record<string, string | number>) => string;

interface I18nValue {
  lang: Lang;
  dir: 'rtl' | 'ltr';
  t: TFn;
  setLang: (lang: Lang) => void;
}

const I18nContext = createContext<I18nValue | null>(null);

function detectLang(): Lang {
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('mz.lang') : null;
  return saved === 'en' || saved === 'fa' ? saved : 'fa';
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(detectLang);
  const dir = lang === 'fa' ? 'rtl' : 'ltr';

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
    try {
      localStorage.setItem('mz.lang', lang);
    } catch {
      /* storage may be unavailable in private mode */
    }
  }, [lang, dir]);

  const value = useMemo<I18nValue>(() => {
    const dict = dictionaries[lang];
    const t: TFn = (key, vars) => {
      let text = dict[key] ?? en[key] ?? key;
      if (vars) {
        for (const [name, val] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(val));
      }
      return text;
    };
    return { lang, dir, t, setLang: setLangState };
  }, [lang, dir]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nValue {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}

export function errorMessage(t: TFn, code: string): string {
  const key = `err.${code}` as TKey;
  return key in en ? t(key) : t('err.unknown');
}

/** Sets the interface language without a provider (used by auth restore). */
export function storeLang(lang: Lang): void {
  try {
    localStorage.setItem('mz.lang', lang);
  } catch {
    /* ignore */
  }
}

export function currentStoreLang(): Lang {
  return detectLang();
}

/** Applies theme + language from stored settings before React paints (called from AuthProvider). */
export function applyDocumentPreferences(lang: Lang, theme: 'dark' | 'light'): void {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'fa' ? 'rtl' : 'ltr';
  document.documentElement.dataset.theme = theme;
  storeLang(lang);
}

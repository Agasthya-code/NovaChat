import { useEffect, useState } from 'react'

export type Theme = 'dark' | 'light'
const THEME_KEY = 'novachat-theme'

/**
 * Remembers the theme in localStorage and writes it to <html data-theme="...">.
 * App.css reads that attribute to choose its colours, so every screen,
 * including sign-in, follows the same theme.
 */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => localStorage.getItem(THEME_KEY) === 'light' ? 'light' : 'dark')

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem(THEME_KEY, theme)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#f3f0fa' : '#101014')
  }, [theme])

  return { theme, toggleTheme: () => setTheme(value => value === 'light' ? 'dark' : 'light') }
}

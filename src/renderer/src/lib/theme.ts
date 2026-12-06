import type { ThemePreference } from '@shared/types'

export function resolveTheme(preference: ThemePreference): 'light' | 'dark' {
  if (preference === 'light' || preference === 'dark') return preference
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyTheme(preference: ThemePreference): void {
  const resolved = resolveTheme(preference)
  const root = document.documentElement

  root.setAttribute('data-theme', resolved)
  root.classList.toggle('dark', resolved === 'dark')
  root.style.colorScheme = resolved

  try {
    localStorage.setItem('docspace.theme', preference)
  } catch {
    /* ignore */
  }

  // Keep body in sync immediately (avoids flash / leftover light backgrounds)
  if (document.body) {
    document.body.style.backgroundColor = resolved === 'dark' ? '#1e1f24' : '#e4e5e8'
    document.body.style.color = resolved === 'dark' ? '#e4e5ea' : '#33343a'
  }
}
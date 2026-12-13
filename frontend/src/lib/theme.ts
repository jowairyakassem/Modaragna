export type ThemeChoice = 'light' | 'dark' | 'system';
export const THEME_COOKIE = 'mod_theme';

export function parseTheme(v: string | undefined): ThemeChoice {
  return v === 'light' || v === 'dark' ? v : 'system';
}

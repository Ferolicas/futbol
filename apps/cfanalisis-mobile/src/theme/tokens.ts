// Sistema visual de PRO, el mismo de cfanalisis.com (app/pro/pro.css).
export const colors = {
  bg: '#05070d',
  surface: '#101725',
  surfaceStrong: '#101725',
  surfaceSolid: '#101725',
  surfaceRaised: '#151e30',
  text: '#f4f7fb',
  textSecondary: '#c3ccdb',
  muted: '#9aa7bd',
  faint: '#5f6c83',
  accent: '#f7b500',
  accentSoft: 'rgba(247,181,0,0.14)',
  accentBorder: 'rgba(247,181,0,0.35)',
  border: 'rgba(255,255,255,0.08)',
  borderStrong: 'rgba(255,255,255,0.16)',
  ok: '#2ee59d',
  okSoft: 'rgba(46,229,157,0.16)',
  error: '#ff4d5e',
  errorSoft: 'rgba(255,77,94,0.16)',
  warning: '#f7b500',
  warningSoft: 'rgba(247,181,0,0.14)',
  live: '#ff3b4e',
  onAccent: '#111111',
  white: '#ffffff',
} as const;

export const fonts = {
  sans: 'Inter_400Regular',
  sansMedium: 'Inter_500Medium',
  sansSemibold: 'Inter_600SemiBold',
  sansBold: 'Inter_700Bold',
  sansExtra: 'Inter_700Bold',
  mono: 'BarlowCondensed_700Bold',
  monoBold: 'BarlowCondensed_800ExtraBold',
  titulo: 'BarlowCondensed_700Bold',
} as const;

export const radius = { sm: 8, md: 12, lg: 16, xl: 20, pill: 999 } as const;

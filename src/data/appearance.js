export const appearancePageTargets = [
  { key: 'home', label: 'Home page' },
  { key: 'about', label: 'About section', parentKey: 'home' },
  { key: 'services', label: 'Services section', parentKey: 'home' },
  { key: 'ledAv', label: 'LED & AV section', parentKey: 'home' },
  { key: 'work', label: 'Our work section', parentKey: 'home' },
  { key: 'clients', label: 'Client logos section', parentKey: 'home' },
  { key: 'testimonials', label: 'Client voices section', parentKey: 'home' },
  { key: 'insights', label: 'Insights section', parentKey: 'home' },
  { key: 'contact', label: 'Contact section', parentKey: 'home' },
  { key: 'privacy', label: 'Privacy policy page' },
]

export const appearanceVisibilityTargets = [
  { key: 'home', label: 'Home' },
  { key: 'about', label: 'About' },
  { key: 'services', label: 'Services' },
  { key: 'work', label: 'Our work' },
  { key: 'ledAv', label: 'LED & AV' },
  { key: 'insights', label: 'Insights' },
  { key: 'contact', label: 'Contact' },
]

export const defaultWebsiteAppearance = {
  defaultTheme: 'night',
  allowThemeToggle: true,
  pages: Object.fromEntries(appearancePageTargets.map(({ key }) => [key, 'inherit'])),
  visibility: Object.fromEntries(appearanceVisibilityTargets.map(({ key }) => [key, true])),
}

export const websiteAppearanceUpdateKey = 'revolution-website-appearance-updated'
export const visitorThemePreferenceKey = 'revolution-visitor-theme'

export function resolvePageVisibility(appearance, key) {
  return appearance.visibility?.[key] !== false
}

export function resolvePageTheme(appearance, key, parentTheme = appearance.defaultTheme) {
  const override = appearance.pages?.[key]
  return override === 'light' || override === 'night' ? override : parentTheme
}

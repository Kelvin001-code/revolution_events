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
  { key: 'project', label: 'Project detail pages' },
  { key: 'privacy', label: 'Privacy policy page' },
]

export const defaultWebsiteAppearance = {
  defaultTheme: 'night',
  pages: Object.fromEntries(appearancePageTargets.map(({ key }) => [key, 'inherit'])),
}

export const websiteAppearanceUpdateKey = 'revolution-website-appearance-updated'

export function resolvePageTheme(appearance, key, parentTheme = appearance.defaultTheme) {
  const override = appearance.pages?.[key]
  return override === 'light' || override === 'night' ? override : parentTheme
}

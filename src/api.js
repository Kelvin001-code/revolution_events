const configuredOrigin = import.meta.env.VITE_API_BASE_URL?.trim().replace(/\/+$/, '')
const frontendBasePath = import.meta.env.BASE_URL.replace(/\/+$/, '')

export const apiBase = configuredOrigin
  ? `${configuredOrigin}/api/v1`
  : `${frontendBasePath}/api/v1`

export function apiFetch(path, options = {}) {
  return fetch(`${apiBase}${path}`, {
    ...options,
    credentials: 'include',
  })
}

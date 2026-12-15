import { useCallback, useEffect, useRef, useState } from 'react'
import {
  defaultOccasionAnimation,
  occasionTitles,
  seasonalAnimations,
  seasonalOccasionTypes,
} from '../data/seasonal.js'
import SeasonalDecorations from '../components/SeasonalDecorations.jsx'
import {
  appearancePageTargets,
  appearanceVisibilityTargets,
  defaultWebsiteAppearance,
  resolvePageVisibility,
  websiteAppearanceUpdateKey,
} from '../data/appearance.js'
import {
  clientLogoCategory,
  mediaCategories,
} from '../data/gallery.js'
import { apiFetch } from '../api.js'
import '../styles/admin.css'

const adminImageUrl = (value) => {
  if (!value) return ''
  if (/^(https?:|data:|blob:)/i.test(value) || value.startsWith('/')) return value
  return `${import.meta.env.BASE_URL}${value.split('/').map(encodeURIComponent).join('/')}`
}

const sections = [
  { key: 'overview', label: 'Overview' },
  { key: 'services', label: 'Services' },
  { key: 'posts', label: 'Insights' },
  { key: 'testimonials', label: 'Testimonials' },
  { key: 'media', label: 'Media library' },
  { key: 'enquiries', label: 'Enquiries' },
  { key: 'appearance', label: 'Website appearance' },
  { key: 'security', label: 'Account security' },
]

const entryTitles = {
  services: 'Service name',
  posts: 'Article title',
  testimonials: 'Testimonial title',
  clients: 'Client name',
}

const entrySingulars = {
  services: 'service',
  posts: 'article',
  testimonials: 'testimonial',
  clients: 'client logo',
}

const addLabels = {
  services: 'Add service',
  posts: 'Add article',
  testimonials: 'Add testimonial',
  clients: 'Add client logo',
}

const entryFields = {
  services: [
    { name: 'number', label: 'Display order', type: 'number' },
    { name: 'alt', label: 'Image description (alt text)' },
    { name: 'description', label: 'Short description', multiline: true },
  ],
  posts: [
    { name: 'category', label: 'Category' },
    { name: 'publishedAt', label: 'Date or display label' },
    { name: 'alt', label: 'Image description (alt text)' },
    { name: 'excerpt', label: 'Short summary', multiline: true },
    { name: 'body', label: 'Article text', multiline: true },
  ],
  testimonials: [
    { name: 'person', label: 'Client name' },
    { name: 'organization', label: 'Organization' },
    { name: 'quote', label: 'Testimonial', multiline: true },
  ],
  clients: [{ name: 'alt', label: 'Logo description (alt text)' }],
}

const passwordRules = [
  { label: 'At least 8 characters', test: (value) => value.length >= 8 },
  { label: 'One uppercase letter (A–Z)', test: (value) => /[A-Z]/.test(value) },
  { label: 'One lowercase letter (a–z)', test: (value) => /[a-z]/.test(value) },
  { label: 'One number (0–9)', test: (value) => /[0-9]/.test(value) },
  { label: 'One symbol (for example, ! or #)', test: (value) => /[^A-Za-z0-9\s]/.test(value) },
]

function PasswordField({ name, label, autoComplete, minLength, maxLength, onChange }) {
  const [visible, setVisible] = useState(false)
  const action = `${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`

  return (
    <div className="admin-password-field">
      <label htmlFor={`admin-${name}`}>{label}</label>
      <span className="admin-password-input-wrap">
        <input
          id={`admin-${name}`}
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          minLength={minLength}
          maxLength={maxLength}
          onChange={onChange}
          required
        />
        <button
          className="admin-password-toggle"
          type="button"
          aria-label={action}
          aria-pressed={visible}
          title={action}
          onClick={() => setVisible((current) => !current)}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M2.5 12s3.3-6 9.5-6 9.5 6 9.5 6-3.3 6-9.5 6-9.5-6-9.5-6Z" />
            <circle cx="12" cy="12" r="2.5" />
            {visible && <path d="m4 4 16 16" />}
          </svg>
        </button>
      </span>
    </div>
  )
}

function editorSnapshot(editor) {
  return JSON.stringify({
    title: editor.title,
    slug: editor.slug,
    status: editor.status,
    fields: editor.fields,
  })
}

function createEditor(record) {
  const editor = {
    id: record.id,
    type: record.type,
    title: record.title,
    slug: record.slug,
    status: record.status,
    fields: record.data || {},
  }
  return { ...editor, initialSnapshot: editorSnapshot(editor) }
}

function hasUnsavedChanges(editor) {
  return !editor.id || editor.initialSnapshot !== editorSnapshot(editor)
}

async function readResponse(response) {
  if (response.status !== 204 && !/application\/(?:[\w.-]+\+)?json/i.test(response.headers.get('content-type') || '')) {
    throw new Error('The CMS API returned a webpage instead of JSON. Restart the development server and reload this page.')
  }
  const result = response.status === 204 ? {} : await response.json()
  if (!response.ok) throw new Error(result.error || 'The request could not be completed.')
  return result
}

function Login({ onLogin, csrfToken, theme }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const values = new FormData(event.currentTarget)
    try {
      const response = await apiFetch('/auth/login', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-CSRF-Token': csrfToken,
        },
        body: JSON.stringify({
          email: values.get('email'),
          password: values.get('password'),
        }),
      })
      const result = await readResponse(response)
      onLogin(result)
    } catch (requestError) {
      setError(requestError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="admin-login" data-theme={theme}>
      <a className="admin-brand" href={`${import.meta.env.BASE_URL}`}>
        <img src={`${import.meta.env.BASE_URL}${theme === 'light' ? 'logo2-light.png' : 'logo2.png'}`} alt="Revolution Events" />
      </a>
      <section className="admin-panel admin-login-panel">
        <p className="eyebrow">Content management</p>
        <h1>Administrator</h1>
        <p className="admin-login-description">
          Sign in to manage your website, media and enquiries.
        </p>
        <form className="admin-form" onSubmit={submit}>
          <label>
            Email
            <input name="email" type="email" autoComplete="username" required />
          </label>
          <PasswordField name="password" label="Password" autoComplete="current-password" />
          {error && <p className="admin-message is-error" role="alert">{error}</p>}
          <button className="admin-button is-primary" type="submit" disabled={busy || !csrfToken}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
        </form>
      </section>
    </main>
  )
}

function AccountSecurity({ onSave, busy }) {
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const missingPasswordRules = passwordRules.filter(({ test }) => !test(newPassword))

  async function submit(event) {
    event.preventDefault()
    setMessage('')
    setError('')
    const form = event.currentTarget
    const values = new FormData(form)
    if (missingPasswordRules.length) {
      setError(`Password does not meet these requirements: ${missingPasswordRules.map(({ label }) => label).join('; ')}.`)
      return
    }
    if (values.get('newPassword') !== values.get('confirmPassword')) {
      setError('New passwords do not match.')
      return
    }
    try {
      await onSave(values)
      form.reset()
      setNewPassword('')
      setMessage('Password changed. Other administrator sessions have been signed out.')
    } catch (requestError) {
      setError(requestError.message)
    }
  }

  return (
    <section className="admin-panel">
      <div className="admin-panel-heading">
        <div>
          <p className="eyebrow">Account security</p>
          <h2>Change your password</h2>
        </div>
      </div>
      <form className="admin-form" onSubmit={submit}>
        <PasswordField name="currentPassword" label="Current password" autoComplete="current-password" />
        <PasswordField
          name="newPassword"
          label="New password"
          autoComplete="new-password"
          maxLength={128}
          onChange={(event) => setNewPassword(event.target.value)}
        />
        <div className="admin-password-guidance">
          <p>Password requirements</p>
          <ul className="admin-password-requirements">
            {passwordRules.map(({ label, test }) => {
              const isMet = test(newPassword)
              return (
                <li className={isMet ? 'is-met' : ''} key={label}>
                  <span aria-hidden="true">{isMet ? '✓' : '○'}</span>
                  {label}
                </li>
              )
            })}
          </ul>
        </div>
        <PasswordField
          name="confirmPassword"
          label="Confirm new password"
          autoComplete="new-password"
          maxLength={128}
        />
        <div className="admin-password-reminder" role="note">
          <strong>Important:</strong> Enter the same password in both fields and save it somewhere secure.
          It cannot be recovered after you leave this page.
        </div>
        <p className="admin-help">Changing your password signs out other active sessions.</p>
        {error && <p className="admin-message is-error" role="alert">{error}</p>}
        {message && <p className="admin-message is-success" role="status">{message}</p>}
        <button className="admin-button is-primary" type="submit" disabled={busy}>
          {busy ? 'Saving…' : 'Change password'}
        </button>
      </form>
    </section>
  )
}

function ContentEditor({
  editor,
  onChange,
  onSave,
  onUploadImage,
  onBrowseImageLibrary,
  busy,
}) {
  const updateField = (field, value) => onChange({
    ...editor,
    fields: { ...editor.fields, [field]: value },
  })
  const fields = entryFields[editor.type] || []
  const imageLabel = editor.type === 'clients' ? 'Logo' : 'Cover photo'
  const supportsImage = editor.type !== 'testimonials'

  async function uploadSelectedImage(event) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    await onUploadImage(file)
    input.value = ''
  }

  return (
    <section className="admin-panel admin-editor">
      <div className="admin-panel-heading">
        <div>
          <p className="eyebrow">{editor.id ? 'Edit entry' : 'New entry'}</p>
          <h2>{editor.title || `New ${entrySingulars[editor.type]}`}</h2>
        </div>
      </div>
      <form className="admin-form" onSubmit={onSave}>
        <div className="admin-form-grid">
          <label>
            {entryTitles[editor.type] || 'Title'}
            <input
              value={editor.title}
              maxLength="120"
              onChange={(event) => onChange({ ...editor, title: event.target.value })}
              required
            />
          </label>
          <label>
            Visibility
            <select
              value={editor.status}
              onChange={(event) => onChange({ ...editor, status: event.target.value })}
            >
              <option value="draft">Draft (not public)</option>
              <option value="published">Published</option>
            </select>
          </label>
          {supportsImage && (
            <div className="admin-image-field admin-form-full">
              <strong>{imageLabel}</strong>
              <p>Upload a new image or choose one already in the media library.</p>
              {editor.fields.image && (
                <img
                  className="admin-image-preview"
                  src={adminImageUrl(editor.fields.image)}
                  alt={editor.fields.alt || editor.title}
                />
              )}
              <label>
                Image URL or filename
                <input
                  value={editor.fields.image || ''}
                  maxLength="1000"
                  onChange={(event) => updateField('image', event.target.value)}
                />
              </label>
              <div className="admin-actions admin-confirm-actions">
                <label className="admin-image-upload">
                  Upload new image
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    onChange={uploadSelectedImage}
                    disabled={busy}
                  />
                </label>
                <button className="admin-button is-quiet" type="button" onClick={onBrowseImageLibrary}>
                  Choose from library
                </button>
                {editor.fields.image && (
                  <button className="admin-button is-danger" type="button" onClick={() => updateField('image', '')}>
                    Remove image
                  </button>
                )}
              </div>
            </div>
          )}
          {fields.map((field) => (
            <label className={field.multiline ? 'admin-form-full' : ''} key={field.name}>
              {field.label}
              {field.multiline ? (
                <textarea
                  value={editor.fields[field.name] || ''}
                  maxLength={field.name === 'body' ? 12000 : 5000}
                  rows={field.name === 'body' ? 5 : 3}
                  onChange={(event) => updateField(field.name, event.target.value)}
                />
              ) : (
                <input
                  type={field.type || 'text'}
                  min={field.type === 'number' ? '1' : undefined}
                  step={field.type === 'number' ? '1' : undefined}
                  value={editor.fields[field.name] || ''}
                  maxLength={field.name === 'alt' ? 300 : 1000}
                  onChange={(event) => updateField(field.name, event.target.value)}
                />
              )}
            </label>
          ))}
        </div>
        <details className="admin-advanced">
          <summary>Optional: custom page address</summary>
          <label>
            URL slug
            <input
              value={editor.slug}
              maxLength="160"
              onChange={(event) => onChange({ ...editor, slug: event.target.value })}
              placeholder="Leave blank to use the title"
            />
          </label>
        </details>
        <div className="admin-actions">
          <button className="admin-button is-primary" type="submit" disabled={busy}>
            {busy ? 'Saving…' : 'Save entry'}
          </button>
        </div>
      </form>
    </section>
  )
}

function MediaLibrary({
  media,
  busy,
  onUpload,
  onUpdate,
  onReplace,
  onDelete,
  onUseImage,
  onEditEntry,
  canUseImage,
}) {
  const [editingId, setEditingId] = useState('')
  const [editingCategory, setEditingCategory] = useState('')
  const [uploadCategory, setUploadCategory] = useState(mediaCategories[0].value)
  const [categoryFilter, setCategoryFilter] = useState('all')
  const categoryLabels = new Map(mediaCategories.map(({ label, value }) => [value, label]))
  const availableCategories = [...new Set(media.map(({ category }) => category))]
    .sort((first, second) => categoryLabel(first).localeCompare(categoryLabel(second)))
  const visibleMedia = categoryFilter === 'all'
    ? media
    : media.filter((item) => item.category === categoryFilter)

  function categoryLabel(value) {
    return categoryLabels.get(value) || value
  }

  async function replaceImage(event, item) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    await onReplace(item.id, file)
    input.value = ''
  }

  async function saveMetadata(event, item) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const saved = await onUpdate(item.id, {
      altText: values.get('altText'),
      caption: values.get('caption'),
      category: values.get('category'),
      showOnHomepage: values.get('showOnHomepage') === 'true',
    })
    if (saved) {
      setEditingId('')
      setEditingCategory('')
    }
  }

  return (
    <section className="admin-panel">
      <div className="admin-panel-heading">
        <div>
          <p className="eyebrow">Images</p>
          <h2>Media library</h2>
        </div>
      </div>
      <p className="admin-help">
        Organize gallery photos by category, manage client logos, and choose which non-logo images also
        appear in the homepage slideshow. Stage &amp; AV images automatically appear in the LED &amp; AV slideshow.
        Uploads up to 8 MB are optimized automatically.
      </p>
      <form className="admin-upload-form" onSubmit={onUpload}>
        <label>
          Image file
          <input name="file" type="file" accept="image/jpeg,image/png,image/webp,image/avif" required />
        </label>
        <label>
          Category
          <select
            name="category"
            value={uploadCategory}
            onChange={(event) => setUploadCategory(event.target.value)}
          >
            {mediaCategories.map(({ label, value }) => (
              <option value={value} key={value}>{label}</option>
            ))}
          </select>
        </label>
        {uploadCategory !== clientLogoCategory && (
          <label className="admin-checkbox-label">
            <input name="showOnHomepage" type="checkbox" value="true" />
            Include in homepage slideshow
          </label>
        )}
        <label>
          {uploadCategory === clientLogoCategory ? 'Client name' : 'Caption (optional)'}
          <input
            name="caption"
            maxLength="300"
            required={uploadCategory === clientLogoCategory}
          />
        </label>
        <details className="admin-upload-optional">
          <summary>Optional image details</summary>
          <label>
            Image description (alt text)
            <input name="altText" maxLength="300" />
          </label>
        </details>
        <button className="admin-button is-primary" type="submit" disabled={busy}>
          {busy ? 'Uploading…' : 'Upload image'}
        </button>
      </form>
      {media.length ? (
        <>
          <label className="admin-media-category-filter">
            Filter by category
            <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
              <option value="all">All categories</option>
              {availableCategories.map((category) => (
                <option value={category} key={category}>{categoryLabel(category)}</option>
              ))}
            </select>
          </label>
          <div className="admin-media-grid">
          {visibleMedia.map((item) => (
            <article className="admin-media-card" key={item.id}>
              <img src={item.url} alt={item.altText || item.originalName} loading="lazy" />
              <div>
                <strong>{item.originalName}</strong>
                <p>{categoryLabel(item.category)}</p>
                {item.caption && <p>{item.caption}</p>}
                {!item.isBuiltIn && item.category !== clientLogoCategory && (
                  <p>{item.showOnHomepage ? 'Included in homepage slideshow' : 'Not in homepage slideshow'}</p>
                )}
                <code>{item.url}</code>
              </div>
              {item.usedBy?.length > 0 && !canUseImage && (
                <div className="admin-media-uses">
                  <strong>Used in:</strong>
                  {item.usedBy.map((reference) => (
                    <button
                      className="admin-button is-quiet"
                      type="button"
                      key={reference.id}
                      onClick={() => onEditEntry(reference)}
                    >
                      Edit {reference.title}
                    </button>
                  ))}
                </div>
              )}
              {!item.isBuiltIn && editingId === item.id && (
                <form className="admin-media-edit" onSubmit={(event) => saveMetadata(event, item)}>
                  <label>
                    Alt text
                    <input name="altText" maxLength="300" defaultValue={item.altText} />
                  </label>
                  <label>
                    {editingCategory === clientLogoCategory ? 'Client name' : 'Caption'}
                    <input
                      name="caption"
                      maxLength="300"
                      defaultValue={item.caption}
                      required={editingCategory === clientLogoCategory}
                    />
                  </label>
                  <label>
                    Category
                    <select
                      name="category"
                      value={editingCategory}
                      onChange={(event) => setEditingCategory(event.target.value)}
                    >
                      {mediaCategories.map(({ label, value }) => (
                        <option value={value} key={value}>{label}</option>
                      ))}
                      {!mediaCategories.some(({ value }) => value === item.category) && (
                        <option value={item.category}>{categoryLabel(item.category)}</option>
                      )}
                    </select>
                  </label>
                  {editingCategory !== clientLogoCategory && (
                    <label className="admin-checkbox-label">
                      <input
                        name="showOnHomepage"
                        type="checkbox"
                        value="true"
                        defaultChecked={item.showOnHomepage}
                      />
                      Include in homepage slideshow
                    </label>
                  )}
                  <div className="admin-actions">
                    <button className="admin-button is-primary" type="submit" disabled={busy}>Save details</button>
                    <button className="admin-button is-quiet" type="button" onClick={() => {
                      setEditingId('')
                      setEditingCategory('')
                    }}>Cancel</button>
                  </div>
                </form>
              )}
              <div className="admin-actions">
                {!item.isBuiltIn && (
                  <button className="admin-button is-quiet" type="button" onClick={() => {
                    setEditingId(item.id)
                    setEditingCategory(item.category)
                  }}>
                    Edit details
                  </button>
                )}
                {canUseImage && (
                  <button className="admin-button is-quiet" type="button" onClick={() => onUseImage(item.url)}>
                    Use in entry
                  </button>
                )}
                {!item.isBuiltIn && (
                  <>
                    <label className="admin-button is-quiet admin-media-replace">
                      Replace image
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif"
                        onChange={(event) => replaceImage(event, item)}
                        disabled={busy}
                      />
                    </label>
                    <button className="admin-button is-danger" type="button" onClick={() => onDelete(item.id)}>
                      Delete
                    </button>
                  </>
                )}
              </div>
            </article>
          ))}
          </div>
        </>
      ) : <p className="admin-empty">No uploaded images yet.</p>}
    </section>
  )
}

function Enquiries({ enquiries, onStatus, onDelete }) {
  if (!enquiries.length) return <section className="admin-panel"><h2>Enquiries</h2><p className="admin-empty">No enquiries received yet.</p></section>
  return (
    <div className="admin-enquiry-list">
      {enquiries.map((item) => (
        <article className="admin-panel admin-enquiry" key={item.id}>
          <div className="admin-panel-heading">
            <div>
              <p className="eyebrow">{new Date(item.createdAt).toLocaleString()} · {item.notificationStatus} notification</p>
              <h2>{item.name}{item.company ? ` · ${item.company}` : ''}</h2>
            </div>
            <select aria-label={`Status for enquiry from ${item.name}`} value={item.status} onChange={(event) => onStatus(item.id, event.target.value)}>
              <option value="new">New</option>
              <option value="reviewed">Reviewed</option>
              <option value="archived">Archived</option>
            </select>
          </div>
          <div className="admin-enquiry-details">
            <a href={`mailto:${encodeURIComponent(item.email)}`}>{item.email}</a>
            {item.phone && <a href={`tel:${encodeURIComponent(item.phone)}`}>{item.phone}</a>}
            {[item.eventType, item.eventDate, item.location, item.attendance && `${item.attendance} attendees`, item.budget].filter(Boolean).map((value) => <span key={value}>{value}</span>)}
          </div>
          {item.services.length > 0 && <p><strong>Services:</strong> {item.services.join(', ')}</p>}
          <p className="admin-enquiry-description">{item.description}</p>
          <button className="admin-button is-danger" type="button" onClick={() => onDelete(item.id)}>Delete enquiry</button>
        </article>
      ))}
    </div>
  )
}

function WebsiteAppearance({ appearance, onChange, onSave, busy }) {
  const [confirming, setConfirming] = useState(false)
  const confirmationRef = useRef(null)
  const updatePage = (key, mode) => onChange({
    ...appearance,
    pages: { ...appearance.pages, [key]: mode },
  })
  const updateVisibility = (key, visible) => onChange({
    ...appearance,
    visibility: { ...appearance.visibility, [key]: visible },
  })

  useEffect(() => {
    const dialog = confirmationRef.current
    if (confirming && dialog && !dialog.open) dialog.showModal()
    if (!confirming && dialog?.open) dialog.close()
  }, [confirming])

  return (
    <>
    <form
      className="admin-panel admin-appearance"
      onSubmit={(event) => {
        event.preventDefault()
        setConfirming(true)
      }}
    >
      <div className="admin-panel-heading">
        <div>
          <p className="eyebrow">Public website</p>
          <h2>Choose how the website looks</h2>
        </div>
      </div>
      <p className="admin-help">
        Choose the default mode and whether visitors can switch themes. Explicit page and section
        overrides remain in effect when visitors use the theme button.
      </p>
      <fieldset className="admin-appearance-visibility">
        <legend>Show or hide pages and sections</legend>
        <p className="admin-help">
          Turn a section off to remove it from the public homepage and navigation. Each switch works
          independently; Home controls the hero section.
        </p>
        <div className="admin-appearance-visibility-list">
          {appearanceVisibilityTargets.map(({ key, label }) => (
            <label className="admin-appearance-visibility-row" key={key}>
              <span>
                <strong>{label}</strong>
                <small>{resolvePageVisibility(appearance, key) ? 'Visible to visitors' : 'Hidden from visitors'}</small>
              </span>
              <input
                type="checkbox"
                checked={resolvePageVisibility(appearance, key)}
                onChange={(event) => updateVisibility(key, event.target.checked)}
              />
            </label>
          ))}
        </div>
      </fieldset>
      <label className="admin-appearance-default">
        Site-wide default
        <select
          value={appearance.defaultTheme}
          onChange={(event) => onChange({ ...appearance, defaultTheme: event.target.value })}
        >
          <option value="system">Device default</option>
          <option value="night">Night mode</option>
          <option value="light">Light mode</option>
        </select>
      </label>
      <label className="admin-appearance-visitor-toggle">
        <input
          type="checkbox"
          checked={appearance.allowThemeToggle !== false}
          onChange={(event) => onChange({ ...appearance, allowThemeToggle: event.target.checked })}
        />
        <span>Allow visitors to switch between light and night mode</span>
      </label>
      <div className="admin-appearance-list">
        {appearancePageTargets.map(({ key, label, parentKey }) => (
          <label className="admin-appearance-row" key={key}>
            <span>
              <strong>{label}</strong>
              <small>{parentKey
                ? 'Overrides the Home page mode for this section.'
                : 'Inherits the site-wide default unless changed.'}</small>
            </span>
            <select
              aria-label={`${label} theme`}
              value={appearance.pages[key] || 'inherit'}
              onChange={(event) => updatePage(key, event.target.value)}
            >
              <option value="inherit">
                {parentKey ? 'Use Home page mode' : 'Use site-wide mode'}
              </option>
              <option value="night">Night mode</option>
              <option value="light">Light mode</option>
            </select>
          </label>
        ))}
      </div>
      <button className="admin-button is-primary" type="submit" disabled={busy}>
        Save website appearance
      </button>
    </form>
    <dialog
      className="admin-confirm-dialog"
      ref={confirmationRef}
      aria-labelledby="appearance-confirm-title"
      aria-describedby="appearance-confirm-description"
      onCancel={(event) => {
        event.preventDefault()
        setConfirming(false)
      }}
      onClick={(event) => {
        if (event.target === confirmationRef.current) setConfirming(false)
      }}
    >
      <div className="admin-confirm-dialog-content">
        <p className="eyebrow">Confirm changes</p>
        <h2 id="appearance-confirm-title">Update website appearance?</h2>
        <p id="appearance-confirm-description">
          These settings will change the public website for all visitors. Do you want to save them?
        </p>
        <div className="admin-actions">
          <button
            className="admin-button is-quiet"
            type="button"
            disabled={busy}
            onClick={() => setConfirming(false)}
          >
            Cancel
          </button>
          <button
            className="admin-button is-primary"
            type="button"
            disabled={busy}
            onClick={() => {
              setConfirming(false)
              onSave()
            }}
          >
            {busy ? 'Saving…' : 'Confirm and save'}
          </button>
        </div>
      </div>
    </dialog>
    </>
  )
}

function currentTanzaniaDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Dar_es_Salaam',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const getPart = (type) => parts.find((part) => part.type === type)?.value
  return `${getPart('year')}-${getPart('month')}-${getPart('day')}`
}

function createOccasionDraft(occasion = null) {
  if (occasion) return { ...occasion, imageIds: [...occasion.imageIds], images: [...occasion.images] }
  const today = currentTanzaniaDate()
  return {
    id: '',
    type: 'christmas',
    title: occasionTitles.christmas,
    greeting: '',
    startDate: today,
    endDate: today,
    animation: defaultOccasionAnimation('christmas'),
    animationEnabled: true,
    heroSlideshow: false,
    imageIds: [],
    images: [],
    enabled: false,
    priority: 1,
    showCountdown: false,
  }
}

function SeasonalOccasionManager({
  occasions,
  busy,
  onSaveOccasion,
  onDeleteOccasion,
  onUploadImage,
}) {
  const [draft, setDraft] = useState(null)
  const [confirmation, setConfirmation] = useState(null)
  const [working, setWorking] = useState(false)
  const [uploadError, setUploadError] = useState('')
  const dialogRef = useRef(null)

  useEffect(() => {
    const dialog = dialogRef.current
    if (confirmation && dialog && !dialog.open) dialog.showModal()
    if (!confirmation && dialog?.open) dialog.close()
  }, [confirmation])

  function updateDraft(field, value) {
    setDraft((current) => ({ ...current, [field]: value }))
  }

  function chooseOccasionType(type) {
    const defaultTitle = occasionTitles[type]
    setDraft((current) => ({
      ...current,
      type,
      title: type === 'custom' ? '' : defaultTitle,
      animation: defaultOccasionAnimation(type),
      showCountdown: type === 'new-year' ? current.showCountdown : false,
    }))
  }

  async function uploadOccasionImages(event) {
    const input = event.currentTarget
    const files = Array.from(input.files || [])
    input.value = ''
    setUploadError('')
    if (draft.images.length + files.length > 12) {
      setUploadError('An occasion can have up to 12 images.')
      return
    }

    setWorking(true)
    try {
      for (const file of files) {
        const image = await onUploadImage(file)
        setDraft((current) => {
          const images = [...current.images, image]
          return { ...current, images, imageIds: images.map(({ id }) => id) }
        })
      }
    } catch (error) {
      setUploadError(error.message)
    } finally {
      setWorking(false)
    }
  }

  function moveOccasionImage(index, direction) {
    setDraft((current) => {
      const target = index + direction
      if (target < 0 || target >= current.images.length) return current
      const images = [...current.images]
      ;[images[index], images[target]] = [images[target], images[index]]
      return { ...current, images, imageIds: images.map(({ id }) => id) }
    })
  }

  async function confirmAction() {
    if (!confirmation) return
    setWorking(true)
    try {
      if (confirmation.action === 'delete') {
        await onDeleteOccasion(confirmation.occasion.id)
      } else {
        await onSaveOccasion(confirmation.occasion)
      }
      setConfirmation(null)
      setDraft(null)
      setUploadError('')
    } catch {
      setConfirmation(null)
    } finally {
      setWorking(false)
    }
  }

  function occasionStatus(occasion) {
    if (!occasion.enabled) return 'Inactive'
    const today = currentTanzaniaDate()
    if (today < occasion.startDate) return 'Scheduled'
    if (today > occasion.endDate) return 'Expired'
    return 'Active now'
  }

  return (
    <section className="admin-panel admin-seasonal-manager">
      <div className="admin-panel-heading">
        <div>
          <p className="eyebrow">Special occasions</p>
          <h2>Seasonal experiences</h2>
        </div>
        {!draft && (
          <button
            className="admin-button is-primary"
            type="button"
            onClick={() => setDraft(createOccasionDraft())}
          >
            Add occasion
          </button>
        )}
      </div>
      <p className="admin-help">
        Schedule a subtle celebration. Dates use Tanzania time; when occasions overlap, the higher
        priority one is shown first. Ties are resolved by the most recently saved occasion.
      </p>

      {occasions.length ? (
        <div className="admin-occasion-list">
          {occasions.map((occasion) => (
            <article className="admin-occasion-card" key={occasion.id}>
              <div>
                <p className="eyebrow">{occasionTitles[occasion.type] || 'Special occasion'}</p>
                <h3>{occasion.title}</h3>
                <p>{occasion.startDate} – {occasion.endDate}</p>
                <span className={`admin-status is-${occasionStatus(occasion).toLowerCase().replaceAll(' ', '-')}`}>
                  {occasionStatus(occasion)}
                </span>
                {occasion.heroSlideshow && <span className="admin-occasion-tag">Homepage slides</span>}
              </div>
              <div className="admin-actions">
                <button
                  className="admin-button is-quiet"
                  type="button"
                  onClick={() => {
                    setDraft(createOccasionDraft(occasion))
                    setUploadError('')
                  }}
                >
                  Edit
                </button>
                <button
                  className="admin-button is-quiet"
                  type="button"
                  onClick={() => setConfirmation({
                    action: 'toggle',
                    occasion: { ...occasion, enabled: !occasion.enabled },
                  })}
                >
                  {occasion.enabled ? 'Deactivate' : 'Activate'}
                </button>
                <button
                  className="admin-button is-danger"
                  type="button"
                  onClick={() => setConfirmation({ action: 'delete', occasion })}
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <p className="admin-empty">No special occasions yet. Add one to schedule a seasonal experience.</p>
      )}

      {draft && (
        <form
          className="admin-form admin-occasion-editor"
          onSubmit={(event) => {
            event.preventDefault()
            setConfirmation({ action: 'save', occasion: draft })
          }}
        >
          <div className="admin-panel-heading">
            <div>
              <p className="eyebrow">{draft.id ? 'Edit occasion' : 'New occasion'}</p>
              <h3>{draft.title || 'Name your occasion'}</h3>
            </div>
            <button className="admin-button is-quiet" type="button" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>

          <div className="admin-form-grid">
            <label>
              Occasion
              <select value={draft.type} onChange={(event) => chooseOccasionType(event.target.value)}>
                {seasonalOccasionTypes.map(({ value, label }) => (
                  <option value={value} key={value}>{label}</option>
                ))}
              </select>
            </label>
            {draft.type === 'custom' && (
              <label>
                Occasion name
                <input
                  value={draft.title}
                  maxLength="100"
                  onChange={(event) => updateDraft('title', event.target.value)}
                  required
                />
              </label>
            )}
            <label>
              Start date (Tanzania time)
              <input
                type="date"
                lang="en-GB"
                value={draft.startDate}
                onChange={(event) => updateDraft('startDate', event.target.value)}
                required
              />
            </label>
            <label>
              End date (Tanzania time)
              <input
                type="date"
                lang="en-GB"
                value={draft.endDate}
                onChange={(event) => updateDraft('endDate', event.target.value)}
                required
              />
            </label>
            <p className="admin-help admin-occasion-date-help">
              Choose a date with the calendar, or focus a date segment and use the keyboard to change it.
              Dates are stored as Tanzania calendar dates.
            </p>
            <label>
              Occasion animation
              <select
                value={draft.animation}
                onChange={(event) => updateDraft('animation', event.target.value)}
              >
                {seasonalAnimations.map(({ value, label }) => (
                  <option value={value} key={value}>{label}</option>
                ))}
              </select>
            </label>
            <label>
              Overlap priority
              <select
                value={draft.priority}
                onChange={(event) => updateDraft('priority', Number(event.target.value))}
              >
                <option value={0}>Low</option>
                <option value={1}>Normal</option>
                <option value={2}>High</option>
              </select>
            </label>
            <label className="admin-occasion-greeting">
              Optional greeting
              <input
                value={draft.greeting}
                maxLength="180"
                placeholder="Season's greetings from Revolution Events"
                onChange={(event) => updateDraft('greeting', event.target.value)}
              />
            </label>
          </div>

          <fieldset className="admin-occasion-options">
            <legend>Experience options</legend>
            <label>
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(event) => updateDraft('enabled', event.target.checked)}
              />
              <span>Enable this occasion during its scheduled dates</span>
            </label>
            <div className="admin-occasion-schedule-status" role="status">
              <span className={`admin-status is-${occasionStatus(draft).toLowerCase().replaceAll(' ', '-')}`}>
                {occasionStatus(draft)}
              </span>
              <p>
                {!draft.enabled
                  ? 'This occasion will not appear on the website until it is enabled.'
                  : occasionStatus(draft) === 'Scheduled'
                    ? `It will appear automatically from ${draft.startDate}.`
                    : occasionStatus(draft) === 'Expired'
                      ? 'Its end date has passed, so it will not appear on the website.'
                      : 'It is scheduled to appear on the website now.'}
              </p>
            </div>
            <label>
              <input
                type="checkbox"
                checked={draft.animationEnabled}
                onChange={(event) => updateDraft('animationEnabled', event.target.checked)}
              />
              <span>Show animation (can be turned off independently of images)</span>
            </label>
            <label>
              <input
                type="checkbox"
                checked={draft.heroSlideshow}
                disabled={!draft.images.length}
                onChange={(event) => updateDraft('heroSlideshow', event.target.checked)}
              />
              <span>Add these images to the homepage slideshow</span>
            </label>
            {draft.type === 'new-year' && (
              <label>
                <input
                  type="checkbox"
                  checked={draft.showCountdown}
                  onChange={(event) => updateDraft('showCountdown', event.target.checked)}
                />
                <span>Show an optional New Year countdown</span>
              </label>
            )}
          </fieldset>

          <div className="admin-occasion-images">
            <div>
              <strong>Occasion images</strong>
              <p>Upload up to 12 images. Use the arrows to set their slideshow order.</p>
            </div>
            <label className="admin-image-upload">
              {working ? 'Uploading…' : 'Upload images'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/avif"
                multiple
                disabled={working || busy || draft.images.length >= 12}
                onChange={uploadOccasionImages}
              />
            </label>
            {uploadError && <p className="admin-message is-error" role="alert">{uploadError}</p>}
            {draft.images.length > 0 && (
              <ol className="admin-occasion-image-list">
                {draft.images.map((image, index) => (
                  <li key={image.id}>
                    <img src={adminImageUrl(image.url)} alt={image.altText || image.originalName} />
                    <span>{image.originalName}</span>
                    <button
                      className="admin-button is-quiet"
                      type="button"
                      aria-label={`Move ${image.originalName} earlier`}
                      disabled={index === 0}
                      onClick={() => moveOccasionImage(index, -1)}
                    >
                      ↑
                    </button>
                    <button
                      className="admin-button is-quiet"
                      type="button"
                      aria-label={`Move ${image.originalName} later`}
                      disabled={index === draft.images.length - 1}
                      onClick={() => moveOccasionImage(index, 1)}
                    >
                      ↓
                    </button>
                    <button
                      className="admin-button is-danger"
                      type="button"
                      onClick={() => {
                        const images = draft.images.filter(({ id }) => id !== image.id)
                        setDraft((current) => ({
                          ...current,
                          images,
                          imageIds: images.map(({ id }) => id),
                          heroSlideshow: images.length ? current.heroSlideshow : false,
                        }))
                      }}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ol>
            )}
            {draft.heroSlideshow && !draft.images.length && (
              <p className="admin-message is-error" role="alert">
                Upload at least one image to use the homepage slideshow.
              </p>
            )}
          </div>

          <div>
            <strong>Preview</strong>
            <p className="admin-help">This preview is only visible here until you confirm and save.</p>
            <div className="seasonal-preview">
              {draft.images[0] && (
                <img
                  className="seasonal-preview-image"
                  src={adminImageUrl(draft.images[0].url)}
                  alt=""
                />
              )}
              {draft.animationEnabled && <SeasonalDecorations animation={draft.animation} />}
              <div className="seasonal-preview-copy">
                <span>{draft.greeting || draft.title || 'Your occasion greeting'}</span>
                <strong>Beyond events. We engineer experiences.</strong>
                {draft.showCountdown && <small>New Year countdown preview</small>}
              </div>
            </div>
          </div>

          <div className="admin-actions">
            <button className="admin-button is-primary" type="submit" disabled={working || busy}>
              Review and save occasion
            </button>
            <button className="admin-button is-quiet" type="button" onClick={() => setDraft(null)}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <dialog
        className="admin-confirm-dialog"
        ref={dialogRef}
        aria-labelledby="occasion-confirm-title"
        onCancel={(event) => {
          event.preventDefault()
          setConfirmation(null)
        }}
        onClick={(event) => {
          if (event.target === dialogRef.current) setConfirmation(null)
        }}
      >
        <div className="admin-confirm-dialog-content">
          <p className="eyebrow">Confirm occasion</p>
          <h2 id="occasion-confirm-title">
            {confirmation?.action === 'delete'
              ? `Delete ${confirmation.occasion.title}?`
              : confirmation?.action === 'toggle'
                ? `${confirmation.occasion.enabled ? 'Activate' : 'Deactivate'} ${confirmation.occasion.title}?`
                : `Save ${confirmation?.occasion.title || 'this occasion'}?`}
          </h2>
          <p>
            {confirmation?.action === 'delete'
              ? 'The occasion schedule will be removed. Its uploaded images remain safely in the media library.'
              : confirmation?.action === 'toggle'
                ? 'This change controls whether the occasion is allowed to appear during its scheduled dates.'
                : 'The public seasonal experience will follow these dates, images and animation settings.'}
          </p>
          <div className="admin-actions admin-confirm-actions">
            <button
              className="admin-button is-quiet"
              type="button"
              disabled={working}
              onClick={() => setConfirmation(null)}
            >
              Cancel
            </button>
            <button
              className={confirmation?.action === 'delete' ? 'admin-button is-danger' : 'admin-button is-primary'}
              type="button"
              disabled={working || busy}
              onClick={confirmAction}
            >
              {working ? 'Working…' : confirmation?.action === 'delete' ? 'Delete occasion' : 'Confirm'}
            </button>
          </div>
        </div>
      </dialog>
    </section>
  )
}

export default function AdminApp() {
  const [theme, setTheme] = useState(() => (
    window.localStorage.getItem('revolution-admin-theme') === 'light' ? 'light' : 'night'
  ))
  const [csrfToken, setCsrfToken] = useState('')
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  const [view, setView] = useState('overview')
  const [records, setRecords] = useState([])
  const [media, setMedia] = useState([])
  const [enquiries, setEnquiries] = useState([])
  const [counts, setCounts] = useState({})
  const [appearance, setAppearance] = useState(defaultWebsiteAppearance)
  const [occasions, setOccasions] = useState([])
  const [editor, setEditor] = useState(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)

  useEffect(() => {
    window.localStorage.setItem('revolution-admin-theme', theme)
  }, [theme])

  useEffect(() => {
    let active = true
    async function initialize() {
      try {
        const csrfResponse = await apiFetch('/auth/csrf')
        const csrf = await readResponse(csrfResponse)
        if (!active) return
        setCsrfToken(csrf.csrfToken)
        const sessionResponse = await apiFetch('/auth/me')
        const sessionResult = await readResponse(sessionResponse)
        if (active) setUser(sessionResult.user)
      } catch (requestError) {
        if (active) setError(requestError.message)
      } finally {
        if (active) setLoading(false)
      }
    }
    initialize()
    return () => { active = false }
  }, [])

  const request = useCallback(async (url, { method = 'GET', body, formData = false } = {}) => {
    const headers = {}
    if (csrfToken && method !== 'GET') headers['X-CSRF-Token'] = csrfToken
    if (body && !formData) headers['Content-Type'] = 'application/json'
    const response = await apiFetch(url, {
      method,
      headers,
      body: body ? (formData ? body : JSON.stringify(body)) : undefined,
    })
    return readResponse(response)
  }, [csrfToken])

  useEffect(() => {
    if (!user) return
    let active = true
    async function loadView() {
      setError('')
      try {
        if (view === 'overview') {
          const result = await request('/admin/overview')
          if (active) setCounts(result.counts)
        } else if (['services', 'posts', 'testimonials', 'clients'].includes(view)) {
          const result = await request(`/admin/content?type=${encodeURIComponent(view)}`)
          if (active) setRecords(result.records)
        } else if (view === 'media') {
          const result = await request('/admin/media')
          if (active) setMedia([...result.media, ...result.assets])
        } else if (view === 'enquiries') {
          const [result, overview] = await Promise.all([
            request('/admin/enquiries'),
            request('/admin/overview'),
          ])
          if (active) {
            setEnquiries(result.enquiries)
            setCounts(overview.counts)
          }
        } else if (view === 'appearance') {
          const [appearanceResult, occasionResult] = await Promise.all([
            request('/admin/appearance'),
            request('/admin/occasions'),
          ])
          if (active) {
            setAppearance(appearanceResult.appearance)
            setOccasions(occasionResult.occasions)
          }
        }
      } catch (requestError) {
        if (active) setError(requestError.message)
      }
    }
    loadView()
    return () => { active = false }
  }, [request, user, view, refreshKey])

  function showError(requestError) {
    setError(requestError.message)
    setNotice('')
  }

  function refresh(message = '') {
    setNotice(message)
    setError('')
    setRefreshKey((key) => key + 1)
  }

  async function saveContent(event) {
    event.preventDefault()
    setBusy(true)
    try {
      const body = {
        type: editor.type,
        title: editor.title,
        slug: editor.slug || editor.title,
        status: editor.status,
        data: editor.type === 'clients'
          ? { ...editor.fields, name: editor.title }
          : editor.fields,
      }
      await request(editor.id ? `/admin/content/${editor.id}` : '/admin/content', {
        method: editor.id ? 'PUT' : 'POST',
        body,
      })
      setEditor(null)
      refresh('Content saved.')
    } catch (requestError) {
      showError(requestError)
    } finally {
      setBusy(false)
    }
  }

  async function saveWebsiteAppearance() {
    setBusy(true)
    try {
      const result = await request('/admin/appearance', {
        method: 'PUT',
        body: appearance,
      })
      setAppearance(result.appearance)
      window.localStorage.setItem(websiteAppearanceUpdateKey, String(Date.now()))
      refresh('Website appearance saved.')
    } catch (requestError) {
      showError(requestError)
    } finally {
      setBusy(false)
    }
  }

  async function saveOccasion(occasion) {
    try {
      const result = await request(
        occasion.id ? `/admin/occasions/${encodeURIComponent(occasion.id)}` : '/admin/occasions',
        {
          method: occasion.id ? 'PUT' : 'POST',
          body: {
            id: occasion.id,
            type: occasion.type,
            title: occasion.title,
            greeting: occasion.greeting,
            startDate: occasion.startDate,
            endDate: occasion.endDate,
            animation: occasion.animation,
            animationEnabled: occasion.animationEnabled,
            heroSlideshow: occasion.heroSlideshow,
            imageIds: occasion.images.map(({ id }) => id),
            enabled: occasion.enabled,
            priority: occasion.priority,
            showCountdown: occasion.showCountdown,
          },
        },
      )
      window.localStorage.setItem(websiteAppearanceUpdateKey, String(Date.now()))
      refresh(`Occasion ${occasion.id ? 'updated' : 'created'}.`)
      return result.occasion
    } catch (requestError) {
      showError(requestError)
      throw requestError
    }
  }

  async function deleteOccasion(id) {
    try {
      await request(`/admin/occasions/${encodeURIComponent(id)}`, { method: 'DELETE' })
      window.localStorage.setItem(websiteAppearanceUpdateKey, String(Date.now()))
      refresh('Occasion deleted. Its uploaded images remain in the media library.')
    } catch (requestError) {
      showError(requestError)
      throw requestError
    }
  }

  async function uploadOccasionImage(file) {
    const formData = new FormData()
    formData.set('file', file)
    formData.set('category', 'Seasonal occasion')
    try {
      const result = await request('/admin/media', { method: 'POST', body: formData, formData: true })
      setMedia((current) => [result.media, ...current.filter((item) => item.id !== result.media.id)])
      return result.media
    } catch (requestError) {
      showError(requestError)
      throw requestError
    }
  }

  async function deleteContent(id) {
    if (!window.confirm('Delete this content entry? This cannot be undone.')) return
    try {
      await request(`/admin/content/${id}`, { method: 'DELETE' })
      if (editor?.id === id) setEditor(null)
      refresh('Content deleted.')
    } catch (requestError) {
      showError(requestError)
    }
  }

  async function uploadMedia(event) {
    event.preventDefault()
    const form = event.currentTarget
    setBusy(true)
    const formData = new FormData(form)
    try {
      await request('/admin/media', { method: 'POST', body: formData, formData: true })
      form.reset()
      refresh('Image uploaded and optimized.')
    } catch (requestError) {
      showError(requestError)
    } finally {
      setBusy(false)
    }
  }

  async function uploadEditorImage(file) {
    setBusy(true)
    const formData = new FormData()
    formData.set('file', file)
    formData.set('category', 'general')
    try {
      const result = await request('/admin/media', { method: 'POST', body: formData, formData: true })
      setEditor((current) => current
        ? { ...current, fields: { ...current.fields, image: result.media.url } }
        : current)
      setMedia((current) => [result.media, ...current.filter((item) => item.id !== result.media.id)])
      setNotice('Image uploaded. Save the entry to show it on the website.')
      setError('')
    } catch (requestError) {
      showError(requestError)
    } finally {
      setBusy(false)
    }
  }

  async function replaceMedia(id, file) {
    setBusy(true)
    const formData = new FormData()
    formData.set('file', file)
    try {
      await request(`/admin/media/${encodeURIComponent(id)}/replace`, {
        method: 'POST',
        body: formData,
        formData: true,
      })
      refresh('Image replaced. Existing website entries keep using the new image.')
    } catch (requestError) {
      showError(requestError)
    } finally {
      setBusy(false)
    }
  }

  async function deleteMedia(id) {
    if (!window.confirm('Delete this uploaded image?')) return
    try {
      await request(`/admin/media/${id}`, { method: 'DELETE' })
      refresh('Image deleted.')
    } catch (requestError) {
      showError(requestError)
    }
  }

  async function updateMedia(id, body) {
    try {
      await request(`/admin/media/${id}`, { method: 'PATCH', body })
      refresh('Image details updated.')
      return true
    } catch (requestError) {
      showError(requestError)
      return false
    }
  }

  async function editImageReference(reference) {
    try {
      const result = await request(`/admin/content?type=${encodeURIComponent(reference.type)}`)
      const record = result.records.find((item) => item.id === reference.id)
      if (!record) throw new Error('The content entry using this image could not be found.')
      setRecords(result.records)
      setEditor(createEditor(record))
      setView(reference.type)
      setNotice('Remove or replace the image, then save the entry to update the website.')
      setError('')
    } catch (requestError) {
      showError(requestError)
    }
  }

  async function updateEnquiry(id, status) {
    try {
      await request(`/admin/enquiries/${id}`, { method: 'PATCH', body: { status } })
      refresh('Enquiry status updated.')
    } catch (requestError) {
      showError(requestError)
    }
  }

  async function deleteEnquiry(id) {
    if (!window.confirm('Delete this enquiry? This cannot be undone.')) return
    try {
      await request(`/admin/enquiries/${id}`, { method: 'DELETE' })
      refresh('Enquiry deleted.')
    } catch (requestError) {
      showError(requestError)
    }
  }

  async function logout() {
    try {
      await request('/auth/logout', { method: 'POST' })
      setUser(null)
      setView('overview')
      setNotice('')
      setError('')
    } catch (requestError) {
      showError(requestError)
    }

  }

  async function changePassword(values) {
    setBusy(true)
    try {
      const result = await request('/auth/password', {
        method: 'POST',
        body: {
          currentPassword: values.get('currentPassword'),
          newPassword: values.get('newPassword'),
          confirmPassword: values.get('confirmPassword'),
        },
      })
      setCsrfToken(result.csrfToken)
    } finally {
      setBusy(false)
    }
  }

  function closeEditor() {
    if (editor && hasUnsavedChanges(editor) && !window.confirm('Discard unsaved changes and return to the list?')) return
    setEditor(null)
    setNotice('')
    setError('')
  }

  if (loading) return <main className="admin-login"><p>Loading administrator session…</p></main>
  if (!user) {
    return (
      <>
        {error && (
          <p
            className={`admin-global-message is-error ${theme === 'light' ? 'is-light' : ''}`}
            role="alert"
          >
            {error}
          </p>
        )}
        <Login
          csrfToken={csrfToken}
          theme={theme}
          onLogin={(result) => {
            setUser(result.user)
            setCsrfToken(result.csrfToken)
            setError('')
          }}
        />
      </>
    )
  }

  const currentLabel = sections.find((section) => section.key === view)?.label
    || (view === 'clients' ? 'Client logo details' : 'Dashboard')
  const pageTitle = editor && view === editor.type
    ? `${editor.id ? 'Edit' : 'New'} ${entrySingulars[editor.type]}`
    : currentLabel
  return (
    <div className="admin-layout" data-theme={theme}>
      <aside className="admin-sidebar">
        <a className="admin-brand" href={`${import.meta.env.BASE_URL}`}>
          <img src={`${import.meta.env.BASE_URL}${theme === 'light' ? 'logo2-light.png' : 'logo2.png'}`} alt="Revolution Events" />
        </a>
        <p className="admin-sidebar-label">Workspace</p>
        <nav aria-label="Admin navigation">
          {sections.map((section) => (
            <button
              className={view === section.key ? 'is-active' : ''}
              type="button"
              key={section.key}
              onClick={() => {
                if (editor && section.key !== 'media' && section.key !== editor.type) {
                  if (hasUnsavedChanges(editor) && !window.confirm('Discard unsaved changes and leave this entry?')) return
                  setEditor(null)
                }
                setView(section.key)
                setNotice('')
                setError('')
              }}
            >
              {section.label}
              {section.key === 'enquiries' && counts.newEnquiries > 0 && <span>{counts.newEnquiries}</span>}
            </button>
          ))}
        </nav>
        <div className="admin-sidebar-footer">
          <span>{user.email}</span>
          <button className="admin-button is-quiet" type="button" onClick={logout}>Sign out</button>
          <a href={import.meta.env.BASE_URL}>View website ↗</a>
        </div>
      </aside>

      <main className="admin-main">
        <header className="admin-topbar">
          <div>
            <p className="eyebrow">Revolution Events · CMS</p>
            <h1>{pageTitle}</h1>
          </div>
          <div className="admin-topbar-actions">
            {editor && (view === 'media' || view === editor.type) && (
              <button
                className="admin-button is-quiet admin-back-button"
                type="button"
                onClick={() => {
                  if (view === 'media') {
                    setView(editor.type)
                    setNotice('')
                  } else {
                    closeEditor()
                  }
                }}
              >
                ← {view === 'media'
                  ? `Back to editing ${editor.title || `new ${entrySingulars[editor.type]}`}`
                  : `Back to ${currentLabel}`}
              </button>
            )}
            {!editor && ['services', 'posts', 'testimonials'].includes(view) && (
              <button
                className="admin-button is-primary"
                type="button"
                onClick={() => setEditor(createEditor({
                  id: '',
                  type: view,
                  title: '',
                  slug: '',
                  status: 'draft',
                  fields: {},
                }))}
              >
                {addLabels[view]}
              </button>
            )}
            <button
              className="admin-button is-quiet admin-theme-toggle"
              type="button"
              aria-pressed={theme === 'light'}
              onClick={() => setTheme((current) => current === 'night' ? 'light' : 'night')}
            >
              Switch to {theme === 'night' ? 'light' : 'night'} mode
            </button>
          </div>
        </header>

        {error && <p className="admin-global-message is-error" role="alert">{error}</p>}
        {notice && <p className="admin-global-message is-success" role="status">{notice}</p>}

        {view === 'overview' && (
          <section className="admin-stat-grid" aria-label="CMS overview">
            {sections.filter(({ key }) => !['overview', 'media', 'appearance', 'security'].includes(key)).map(({ key, label }) => (
              <button className="admin-stat-card" type="button" key={key} onClick={() => setView(key)}>
                <span>{label}</span>
                <strong>{counts[key] ?? 0}</strong>
              </button>
            ))}
          </section>
        )}

        {['services', 'posts', 'testimonials', 'clients'].includes(view) && (
          <>
            {editor ? (
              <ContentEditor
                editor={editor}
                onChange={setEditor}
                onSave={saveContent}
                onUploadImage={uploadEditorImage}
                onBrowseImageLibrary={() => {
                  setView('media')
                  setNotice('Choose an image and select “Use in entry”.')
                }}
                busy={busy}
              />
            ) : (
              <section className="admin-panel">
                {view === 'clients' && (
                  <p className="admin-help">
                    These existing logo entries are kept for reference. Add and manage new client logos in Media library.
                  </p>
                )}
                <div className="admin-panel-heading">
                  <div>
                    <p className="eyebrow">Entries</p>
                    <h2>{currentLabel}</h2>
                  </div>
                  <span>{records.length} {records.length === 1 ? 'entry' : 'entries'}</span>
                </div>
                {records.length ? (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead><tr><th>Title</th><th>Visibility</th><th>Actions</th></tr></thead>
                      <tbody>
                        {records.map((record) => (
                          <tr key={record.id}>
                            <td>{record.title}</td>
                            <td><span className={`admin-status is-${record.status}`}>{record.status}</span></td>
                            <td>
                              <div className="admin-actions">
                                <button
                                  className="admin-button is-quiet"
                                  type="button"
                                  onClick={() => setEditor(createEditor(record))}
                                >
                                  Edit
                                </button>
                                <button className="admin-button is-danger" type="button" onClick={() => deleteContent(record.id)}>Delete</button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <p className="admin-empty">No entries yet. Add one to get started.</p>}
              </section>
            )}
          </>
        )}

        {view === 'media' && (
          <MediaLibrary
            media={media}
            busy={busy}
            onUpload={uploadMedia}
            onUpdate={updateMedia}
            onReplace={replaceMedia}
            onDelete={deleteMedia}
            onUseImage={(url) => {
              if (!editor) return
              setEditor({ ...editor, fields: { ...editor.fields, image: url } })
              setView(editor.type)
              setNotice('Image selected. Save the open entry to update the website.')
            }}
            onEditEntry={editImageReference}
            canUseImage={Boolean(editor)}
          />
        )}

        {view === 'enquiries' && (
          <Enquiries enquiries={enquiries} onStatus={updateEnquiry} onDelete={deleteEnquiry} />
        )}

        {view === 'appearance' && (
          <>
            <WebsiteAppearance
              appearance={appearance}
              onChange={setAppearance}
              onSave={saveWebsiteAppearance}
              busy={busy}
            />
            <SeasonalOccasionManager
              occasions={occasions}
              busy={busy}
              onSaveOccasion={saveOccasion}
              onDeleteOccasion={deleteOccasion}
              onUploadImage={uploadOccasionImage}
            />
          </>
        )}

        {view === 'security' && (
          <AccountSecurity onSave={changePassword} busy={busy} />
        )}
      </main>
    </div>
  )
}

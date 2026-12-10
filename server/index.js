import 'dotenv/config'
import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import { mkdirSync, existsSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import session from 'express-session'
import rateLimit from 'express-rate-limit'
import helmet from 'helmet'
import multer from 'multer'
import sharp from 'sharp'
import nodemailer from 'nodemailer'
import {
  appearancePageTargets,
  appearanceVisibilityTargets,
  defaultWebsiteAppearance,
} from '../src/data/appearance.js'
import { clientLogoCategory, galleryCategories } from '../src/data/gallery.js'
import { contentTypes, slugify } from '../src/data/defaultContent.js'
import {
  occasionTitles,
  seasonalAnimations,
  seasonalOccasionTypes,
} from '../src/data/seasonal.js'
import { getRow, getRows, initializeDatabase, run } from './database.js'
import { hashPassword, verifyPassword } from './passwords.js'

const currentDirectory = path.dirname(fileURLToPath(import.meta.url))
const projectDirectory = path.resolve(currentDirectory, '..')
const configuredBasePath = process.env.BASE_PATH || '/revolution_events'
const basePath = configuredBasePath === '/' ? '' : configuredBasePath.replace(/\/+$/, '')
const galleryCategoryValues = galleryCategories.map(({ value }) => value)
const publicMediaCategoryValues = [...galleryCategoryValues, clientLogoCategory]
const apiBasePath = `${basePath}/api`
const staticBasePath = basePath || '/'
const mediaDirectory = path.resolve(process.env.DATA_DIR || 'data', 'media')
const appearanceSettingKey = 'website_appearance'
const seasonalAnimationValues = new Set(seasonalAnimations.map(({ value }) => value))
const seasonalOccasionValues = new Set(seasonalOccasionTypes.map(({ value }) => value))
const production = process.env.NODE_ENV === 'production'
const app = express()
let dummyPasswordHash

class InputError extends Error {
  constructor(message, statusCode = 400) {
    super(message)
    this.statusCode = statusCode
  }
}

if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1)

const sessionSecret = process.env.SESSION_SECRET
if (production && (!sessionSecret || sessionSecret.length < 32)) {
  throw new Error('Set SESSION_SECRET to at least 32 characters before starting in production.')
}
if (!sessionSecret) console.warn('SESSION_SECRET is not set; a temporary development secret will be used.')

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait 15 minutes and try again.' },
})
const enquiryLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { error: 'Too many enquiries from this connection. Please try again later.' },
})

class SqliteSessionStore extends session.Store {
  get(sid, callback) {
    try {
      const row = getRow('SELECT data, expires_at FROM sessions WHERE sid = ?', [sid])
      if (!row) return callback(null, null)
      if (row.expires_at <= Date.now()) {
        run('DELETE FROM sessions WHERE sid = ?', [sid])
        return callback(null, null)
      }
      callback(null, JSON.parse(row.data))
    } catch (error) {
      callback(error)
    }
  }

  set(sid, sessionData, callback = () => {}) {
    try {
      const expiresAt = sessionData.cookie?.expires
        ? new Date(sessionData.cookie.expires).getTime()
        : Date.now() + 24 * 60 * 60 * 1000
      run(
        'INSERT INTO sessions (sid, expires_at, data) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET expires_at = excluded.expires_at, data = excluded.data',
        [sid, expiresAt, JSON.stringify(sessionData)],
      )
      callback(null)
    } catch (error) {
      callback(error)
    }
  }

  destroy(sid, callback = () => {}) {
    try {
      run('DELETE FROM sessions WHERE sid = ?', [sid])
      callback(null)
    } catch (error) {
      callback(error)
    }
  }

  touch(sid, sessionData, callback = () => {}) {
    try {
      const expiresAt = sessionData.cookie?.expires
        ? new Date(sessionData.cookie.expires).getTime()
        : Date.now() + 24 * 60 * 60 * 1000
      run('UPDATE sessions SET expires_at = ? WHERE sid = ?', [expiresAt, sid])
      callback(null)
    } catch (error) {
      callback(error)
    }
  }
}

app.disable('x-powered-by')
app.use(helmet({
  strictTransportSecurity: production
    ? { maxAge: 31536000, includeSubDomains: true }
    : false,
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:'],
      objectSrc: ["'none'"],
      frameAncestors: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
    },
  },
}))
app.use(express.json({ limit: '100kb' }))
app.use(session({
  name: 'revolution.sid',
  secret: sessionSecret || randomBytes(32).toString('hex'),
  store: new SqliteSessionStore(),
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    secure: production,
    sameSite: 'lax',
    maxAge: 8 * 60 * 60 * 1000,
  },
}))

const api = express.Router()
api.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})
app.use(apiBasePath, api)

const mailer = process.env.SMTP_HOST
  ? nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      auth: process.env.SMTP_USER
        ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD }
        : undefined,
    })
  : null

if (mailer && !process.env.SMTP_FROM) {
  throw new Error('Set SMTP_FROM when SMTP_HOST is configured.')
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next)
}

function text(value, field, maxLength, { required = false, multiline = false } = {}) {
  if (typeof value !== 'string') throw new InputError(`${field} must be text.`)
  const result = value.trim().replace(/\r\n?/g, '\n')
  if (required && !result) throw new InputError(`${field} is required.`)
  if (result.length > maxLength) throw new InputError(`${field} must be ${maxLength} characters or fewer.`)
  const containsControlCharacter = Array.from(result).some((character) => {
    const code = character.charCodeAt(0)
    return multiline
      ? (code <= 8 || code === 11 || code === 12 || (code >= 14 && code <= 31))
      : (code <= 31 || code === 127)
  })
  if (containsControlCharacter) {
    throw new InputError(`${field} contains unsupported characters.`)
  }
  return result
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function checkCsrf(req, res, next) {
  const provided = req.get('x-csrf-token')
  const expected = req.session.csrfToken
  const isValid = provided && expected && Buffer.byteLength(provided) === Buffer.byteLength(expected)
    && timingSafeEqual(Buffer.from(provided), Buffer.from(expected))
  if (!isValid) {
    return res.status(403).json({ error: 'Invalid or missing CSRF token. Refresh the page and try again.' })
  }
  next()
}

function requireAdmin(req, res, next) {
  if (!req.session.adminId) return res.status(401).json({ error: 'Sign in is required.' })
  next()
}

function contentRow(row) {
  const data = JSON.parse(row.data_json)
  return {
    ...data,
    id: row.id,
    type: row.type,
    slug: row.slug,
    title: row.title,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    data,
  }
}

function parseContentInput(body, previous = null) {
  if (!isPlainObject(body)) throw new InputError('A content record is required.')
  const type = body.type ?? previous?.type
  if (!contentTypes.includes(type)) throw new InputError('Choose a supported content type.')
  const title = text(body.title ?? previous?.title, 'Title', 120, { required: true })
  const slugInput = body.slug ?? previous?.slug ?? title
  const slug = slugify(text(slugInput, 'Slug', 160, { required: true }))
  if (!slug) throw new InputError('Slug must contain at least one letter or number.')
  const status = body.status ?? previous?.status ?? 'draft'
  if (!['draft', 'published'].includes(status)) throw new InputError('Status must be draft or published.')
  const data = body.data ?? previous?.data ?? {}
  if (!isPlainObject(data)) throw new InputError('Content fields must be an object.')
  const serializedData = JSON.stringify(data)
  if (Buffer.byteLength(serializedData, 'utf8') > 30000) throw new InputError('Content fields exceed the 30 KB limit.')
  if (/"(?:__proto__|constructor|prototype)"\s*:/.test(serializedData)) {
    throw new InputError('Content fields contain a reserved property.')
  }
  return { type, title, slug, status, data, serializedData }
}

function listContent(type, status = null) {
  const parameters = status ? [type, status] : [type]
  const statusClause = status ? ' AND status = ?' : ''
  const orderClause = status === 'published' ? 'rowid ASC' : 'updated_at DESC, title COLLATE NOCASE'
  return getRows(
    `SELECT * FROM content WHERE type = ?${statusClause} ORDER BY ${orderClause}`,
    parameters,
  ).map(contentRow)
}

function getWebsiteAppearance() {
  const setting = getRow('SELECT value_json FROM site_settings WHERE key = ?', [appearanceSettingKey])
  if (!setting) return defaultWebsiteAppearance
  const stored = JSON.parse(setting.value_json)
  return {
    defaultTheme: stored.defaultTheme,
    pages: Object.fromEntries(appearancePageTargets.map(({ key }) => [
      key,
      stored.pages?.[key] ?? defaultWebsiteAppearance.pages[key],
    ])),
    visibility: { ...defaultWebsiteAppearance.visibility, ...stored.visibility },
  }
}

function parseWebsiteAppearance(input) {
  if (!isPlainObject(input) || !['night', 'light'].includes(input.defaultTheme) || !isPlainObject(input.pages)) {
    throw new InputError('Choose a valid default theme and page settings.')
  }
  const validKeys = new Set(appearancePageTargets.map(({ key }) => key))
  if (Object.keys(input.pages).some((key) => !validKeys.has(key))) {
    throw new InputError('Appearance settings contain an unknown page.')
  }
  const pages = {}
  for (const { key } of appearancePageTargets) {
    const mode = input.pages[key] ?? 'inherit'
    if (!['inherit', 'night', 'light'].includes(mode)) {
      throw new InputError(`Choose a valid theme for ${key}.`)
    }
    pages[key] = mode
  }
  const visibilityInput = input.visibility === undefined ? {} : input.visibility
  const validVisibilityKeys = new Set(appearanceVisibilityTargets.map(({ key }) => key))
  if (
    !isPlainObject(visibilityInput)
    || Object.keys(visibilityInput).some((key) => !validVisibilityKeys.has(key))
  ) {
    throw new InputError('Appearance settings contain an unknown page visibility option.')
  }
  const visibility = {}
  for (const { key } of appearanceVisibilityTargets) {
    const enabled = visibilityInput[key] ?? true
    if (typeof enabled !== 'boolean') {
      throw new InputError(`Choose whether ${key} is visible on the public website.`)
    }
    visibility[key] = enabled
  }
  return { defaultTheme: input.defaultTheme, pages, visibility }
}

function tanzaniaToday() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Dar_es_Salaam',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const part = (type) => parts.find((item) => item.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

function isValidDateOnly(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function seasonalOccasionRecord(row) {
  const imageIds = JSON.parse(row.image_ids_json)
  const imagesById = new Map(
    getRows(
      `SELECT * FROM media WHERE id IN (${imageIds.map(() => '?').join(',') || 'NULL'})`,
      imageIds,
    ).map((image) => [image.id, mediaRecord(image)]),
  )
  return {
    id: row.id,
    type: row.occasion_type,
    title: row.title,
    greeting: row.greeting,
    startDate: row.start_date,
    endDate: row.end_date,
    animation: row.animation,
    animationEnabled: Boolean(row.animation_enabled),
    heroSlideshow: Boolean(row.hero_slideshow),
    imageIds,
    images: imageIds.map((id) => imagesById.get(id)).filter(Boolean),
    enabled: Boolean(row.enabled),
    priority: row.priority,
    showCountdown: Boolean(row.show_countdown),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function parseSeasonalOccasion(input) {
  if (!isPlainObject(input)) throw new InputError('An occasion is required.')
  const type = input.type
  if (!seasonalOccasionValues.has(type)) throw new InputError('Choose a supported occasion.')
  const title = text(
    type === 'custom' ? input.title : (input.title || occasionTitles[type]),
    'Occasion name',
    100,
    { required: true },
  )
  const greeting = text(input.greeting || '', 'Greeting', 180)
  const startDate = input.startDate
  const endDate = input.endDate
  if (!isValidDateOnly(startDate) || !isValidDateOnly(endDate) || startDate > endDate) {
    throw new InputError('Choose valid start and end dates, with the end date on or after the start date.')
  }
  const animation = input.animation
  if (!seasonalAnimationValues.has(animation)) throw new InputError('Choose a supported occasion animation.')
  const animationEnabled = input.animationEnabled
  const heroSlideshow = input.heroSlideshow
  const enabled = input.enabled
  const showCountdown = input.showCountdown ?? false
  if (
    typeof animationEnabled !== 'boolean'
    || typeof heroSlideshow !== 'boolean'
    || typeof enabled !== 'boolean'
    || typeof showCountdown !== 'boolean'
  ) {
    throw new InputError('Choose valid occasion activation, animation, slideshow and countdown options.')
  }
  if (showCountdown && type !== 'new-year') {
    throw new InputError('The countdown is only available for New Year.')
  }
  const priority = input.priority ?? 1
  if (!Number.isInteger(priority) || priority < 0 || priority > 2) {
    throw new InputError('Choose a valid occasion priority.')
  }
  const imageIds = input.imageIds ?? []
  if (
    !Array.isArray(imageIds)
    || imageIds.length > 12
    || imageIds.some((id) => typeof id !== 'string' || id.length > 64)
    || new Set(imageIds).size !== imageIds.length
  ) {
    throw new InputError('Choose up to 12 unique occasion images.')
  }
  if (imageIds.length) {
    const placeholders = imageIds.map(() => '?').join(',')
    const found = getRows(`SELECT id FROM media WHERE id IN (${placeholders})`, imageIds)
    if (found.length !== imageIds.length) throw new InputError('One or more selected occasion images could not be found.')
  }
  if (heroSlideshow && imageIds.length === 0) {
    throw new InputError('Upload at least one occasion image before adding it to the homepage slideshow.')
  }
  return {
    type,
    title,
    greeting,
    startDate,
    endDate,
    animation,
    animationEnabled,
    heroSlideshow,
    enabled,
    priority,
    showCountdown,
    imageIds,
  }
}

function listSeasonalOccasions() {
  return getRows(
    'SELECT * FROM seasonal_occasions ORDER BY priority DESC, updated_at DESC, title COLLATE NOCASE',
  ).map(seasonalOccasionRecord)
}

function getActiveSeasonalOccasion() {
  const today = tanzaniaToday()
  const row = getRow(
    `SELECT * FROM seasonal_occasions
     WHERE enabled = 1 AND start_date <= ? AND end_date >= ?
     ORDER BY priority DESC, updated_at DESC, id ASC LIMIT 1`,
    [today, today],
  )
  return row ? seasonalOccasionRecord(row) : null
}

function homepageImages(occasion = getActiveSeasonalOccasion()) {
  const regularImages = getRows(
    'SELECT * FROM media WHERE show_homepage = 1 ORDER BY created_at ASC, id ASC',
  ).map(mediaRecord)
  if (!occasion?.heroSlideshow || !occasion.images.length) return regularImages
  const existingIds = new Set(regularImages.map(({ id }) => id))
  return [
    ...regularImages,
    ...occasion.images.filter(({ id }) => !existingIds.has(id)),
  ]
}

function publicSeasonalExperience(occasion = getActiveSeasonalOccasion()) {
  if (!occasion) return null
  return {
    id: occasion.id,
    type: occasion.type,
    title: occasion.title,
    greeting: occasion.greeting,
    animation: occasion.animationEnabled ? occasion.animation : 'none',
    showCountdown: occasion.showCountdown,
    endDate: occasion.endDate,
  }
}

function mediaUrl(id) {
  return `${basePath}/api/media/${id}`
}

function mediaIsPublished(id) {
  return getRows(
    `SELECT data_json FROM content WHERE status = ? AND type IN (${contentTypes.map(() => '?').join(', ')})`,
    ['published', ...contentTypes],
  )
    .some((row) => JSON.stringify(JSON.parse(row.data_json)).includes(id))
}

function mediaIsPublic(id) {
  return mediaIsPublished(id)
    || Boolean(getRow(
      `SELECT id FROM media
       WHERE id = ? AND (show_homepage = 1 OR category IN (${publicMediaCategoryValues.map(() => '?').join(', ')}))`,
      [id, ...publicMediaCategoryValues],
    ))
    || (() => {
      const occasion = getActiveSeasonalOccasion()
      return Boolean(occasion?.heroSlideshow && occasion.imageIds.includes(id))
    })()
}

function mediaIsReferencedBySeasonal(id) {
  return getRows('SELECT image_ids_json FROM seasonal_occasions')
    .some((row) => JSON.parse(row.image_ids_json).includes(id))
}

function mediaRecord(row) {
  return {
    id: row.id,
    url: mediaUrl(row.id),
    originalName: row.original_name,
    byteSize: row.byte_size,
    altText: row.alt_text,
    caption: row.caption,
    category: row.category,
    showOnHomepage: row.show_homepage === 1,
    createdAt: row.created_at,
  }
}

function imageReferenceRecords() {
  return getRows(
    `SELECT id, type, title, data_json FROM content WHERE type IN (${contentTypes.map(() => '?').join(', ')})`,
    contentTypes,
  )
    .map(({ id, type, title, data_json }) => ({
      id,
      type,
      title,
      image: JSON.parse(data_json).image,
    }))
}

function contentImageReferences(identifier, records, isMediaId = false) {
  return records
    .filter(({ image }) => typeof image === 'string'
      && (isMediaId ? image.includes(identifier) : image === identifier || image.endsWith(`/${identifier}`)))
    .map(({ id, type, title }) => ({ id, type, title }))
}

function listBuiltInImages(records) {
  const imageExtensions = new Set(['.avif', '.jpg', '.jpeg', '.png', '.webp'])
  const publicDirectory = path.join(projectDirectory, 'public')
  return readdirSync(publicDirectory, { withFileTypes: true })
    .filter((entry) => entry.isFile() && imageExtensions.has(path.extname(entry.name).toLowerCase()))
    .map((entry) => {
      const usedBy = contentImageReferences(entry.name, records)
      return {
        id: `built-in:${entry.name}`,
        url: `${basePath}/${encodeURIComponent(entry.name)}`,
        originalName: entry.name,
        category: usedBy.some(({ type }) => type === 'clients') ? clientLogoCategory : 'Built-in website image',
        isBuiltIn: true,
        usedBy,
      }
    })
}

async function optimizeUploadedImage(file) {
  let metadata
  try {
    metadata = await sharp(file.buffer, { limitInputPixels: 40000000 }).metadata()
  } catch (error) {
    if (error instanceof Error && /^(Input buffer|Input file)/i.test(error.message)) {
      throw new InputError('The uploaded file is not a supported, readable image.', 415)
    }
    throw error
  }
  if (!['jpeg', 'png', 'webp', 'avif'].includes(metadata.format)) {
    throw new InputError('Upload a JPEG, PNG, WebP or AVIF image.', 415)
  }
  return sharp(file.buffer, { limitInputPixels: 40000000 })
    .rotate()
    .resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer()
}

function newCsrfToken() {
  return randomBytes(32).toString('hex')
}

api.get('/health', (_req, res) => res.json({ status: 'ok' }))

api.get('/public/content', (_req, res) => {
  res.set('Cache-Control', 'no-store')
  const published = (type) => listContent(type, 'published')
  const activeOccasion = getActiveSeasonalOccasion()
  res.json({
    services: published('services'),
    posts: published('posts'),
    testimonials: published('testimonials'),
    clients: [
      ...published('clients'),
      ...getRows('SELECT * FROM media WHERE category = ? ORDER BY created_at DESC, id DESC', [clientLogoCategory])
        .map((row) => ({
          id: row.id,
          name: row.caption || path.parse(row.original_name).name,
          image: mediaUrl(row.id),
          alt: row.alt_text || row.caption || '',
        })),
    ],
    galleryImages: getRows(
      `SELECT * FROM media WHERE category IN (${galleryCategoryValues.map(() => '?').join(', ')})
       ORDER BY created_at DESC, id DESC`,
      galleryCategoryValues,
    ).map(mediaRecord),
    heroImages: homepageImages(activeOccasion),
    seasonalExperience: publicSeasonalExperience(activeOccasion),
    ledAvImages: getRows(
      'SELECT * FROM media WHERE category = ? ORDER BY created_at ASC, id ASC',
      [galleryCategories[0].value],
    ).map(mediaRecord),
  })
})

api.get('/public/seasonal', (_req, res) => {
  res.set('Cache-Control', 'no-store')
  const occasion = getActiveSeasonalOccasion()
  res.json({
    seasonalExperience: publicSeasonalExperience(occasion),
    heroImages: homepageImages(occasion),
  })
})

api.get('/public/appearance', (_req, res) => {
  res.json({ appearance: getWebsiteAppearance() })
})

api.get('/public/bootstrap', (req, res) => {
  if (!req.session.csrfToken) req.session.csrfToken = newCsrfToken()
  res.json({ csrfToken: req.session.csrfToken })
})

api.post('/public/enquiries', enquiryLimiter, checkCsrf, asyncRoute(async (req, res) => {
  const body = req.body
  if (!isPlainObject(body)) throw new InputError('An enquiry is required.')
  const name = text(body.name, 'Name', 120, { required: true })
  const company = text(body.company || '', 'Company', 160)
  const email = text(body.email, 'Email', 254, { required: true }).toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email address.' })
  const phone = text(body.phone || '', 'Phone', 60)
  const eventType = text(body.eventType || '', 'Event type', 120)
  const eventDate = text(body.eventDate || '', 'Event date', 30)
  const location = text(body.location || '', 'Location', 160)
  const attendance = text(body.attendance || '', 'Attendance', 30)
  const budget = text(body.budget || '', 'Budget', 80)
  const description = text(body.description, 'Project description', 5000, { required: true, multiline: true })
  const requestedServices = body.services === undefined ? [] : body.services
  if (!Array.isArray(requestedServices) || requestedServices.length > 20) {
    return res.status(400).json({ error: 'Choose a valid list of services.' })
  }
  const enquiryServices = requestedServices.map((item) => text(item, 'Service', 120))
  const id = randomUUID()
  const createdAt = new Date().toISOString()

  run(
    `INSERT INTO enquiries
      (id, name, company, email, phone, event_type, event_date, location, attendance, services_json, budget, description, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, name, company, email, phone, eventType, eventDate, location, attendance, JSON.stringify(enquiryServices), budget, description, createdAt],
  )

  let notificationStatus = 'not-configured'
  if (mailer) {
    try {
      await mailer.sendMail({
        from: process.env.SMTP_FROM,
        to: process.env.ENQUIRY_TO || 'revolutioneventstzltd@gmail.com',
        replyTo: email,
        subject: `Website project enquiry from ${name}`,
        text: [
          `Name: ${name}`,
          `Company: ${company || 'Not provided'}`,
          `Email: ${email}`,
          `Phone: ${phone || 'Not provided'}`,
          `Event type: ${eventType || 'Not provided'}`,
          `Event date: ${eventDate || 'Not provided'}`,
          `Location: ${location || 'Not provided'}`,
          `Attendance: ${attendance || 'Not provided'}`,
          `Services: ${enquiryServices.join(', ') || 'Not provided'}`,
          `Budget: ${budget || 'Not provided'}`,
          '',
          description,
        ].join('\n'),
      })
      notificationStatus = 'sent'
    } catch (error) {
      notificationStatus = 'failed'
      console.error(`Enquiry notification failed for ${id}:`, error)
    }
    run('UPDATE enquiries SET notification_status = ? WHERE id = ?', [notificationStatus, id])
  }

  res.status(201).json({
    message: 'Your enquiry has been received and stored for the team to review.',
    notificationStatus,
  })
}))

api.get('/admin/csrf', (req, res) => {
  if (!req.session.csrfToken) req.session.csrfToken = newCsrfToken()
  res.json({ csrfToken: req.session.csrfToken })
})

api.get('/admin/session', (req, res) => {
  if (!req.session.adminId) return res.json({ user: null })
  const admin = getRow('SELECT id, email FROM admins WHERE id = ?', [req.session.adminId])
  if (!admin) {
    delete req.session.adminId
    return res.json({ user: null })
  }
  res.json({ user: { id: admin.id, email: admin.email } })
})

api.post('/admin/login', loginLimiter, checkCsrf, asyncRoute(async (req, res) => {
  const body = isPlainObject(req.body) ? req.body : {}
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  const password = typeof body.password === 'string' ? body.password : ''
  const admin = getRow('SELECT id, email, password_hash FROM admins WHERE email = ?', [email])
  const authenticated = await verifyPassword(password, admin?.password_hash || dummyPasswordHash)

  if (!authenticated || !admin) return res.status(401).json({ error: 'Email or password is incorrect.' })
  await new Promise((resolve, reject) => {
    req.session.regenerate((error) => error ? reject(error) : resolve())
  })
  req.session.adminId = admin.id
  req.session.csrfToken = newCsrfToken()
  res.json({ user: { id: admin.id, email: admin.email }, csrfToken: req.session.csrfToken })
}))

api.post('/admin/logout', requireAdmin, checkCsrf, (req, res, next) => {
  req.session.destroy((error) => {
    if (error) return next(error)
    res.clearCookie('revolution.sid', { httpOnly: true, secure: production, sameSite: 'lax' })
    res.status(204).end()
  })
})

api.get('/admin/overview', requireAdmin, (_req, res) => {
  const counts = {}
  for (const type of contentTypes) {
    counts[type] = getRow('SELECT COUNT(*) AS count FROM content WHERE type = ?', [type]).count
  }
  counts.enquiries = getRow('SELECT COUNT(*) AS count FROM enquiries').count
  counts.newEnquiries = getRow("SELECT COUNT(*) AS count FROM enquiries WHERE status = 'new'").count
  res.json({ counts })
})

api.get('/admin/appearance', requireAdmin, (_req, res) => {
  res.json({ appearance: getWebsiteAppearance() })
})

api.get('/admin/occasions', requireAdmin, (_req, res) => {
  res.json({ occasions: listSeasonalOccasions() })
})

api.post('/admin/occasions', requireAdmin, checkCsrf, (req, res) => {
  try {
    const occasion = parseSeasonalOccasion(req.body)
    const id = randomUUID()
    const now = new Date().toISOString()
    run(
      `INSERT INTO seasonal_occasions
        (id, occasion_type, title, greeting, start_date, end_date, animation, animation_enabled,
         hero_slideshow, image_ids_json, enabled, priority, show_countdown, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        occasion.type,
        occasion.title,
        occasion.greeting,
        occasion.startDate,
        occasion.endDate,
        occasion.animation,
        Number(occasion.animationEnabled),
        Number(occasion.heroSlideshow),
        JSON.stringify(occasion.imageIds),
        Number(occasion.enabled),
        occasion.priority,
        Number(occasion.showCountdown),
        now,
        now,
      ],
    )
    res.status(201).json({ occasion: seasonalOccasionRecord(getRow('SELECT * FROM seasonal_occasions WHERE id = ?', [id])) })
  } catch (error) {
    if (error instanceof InputError) return res.status(error.statusCode).json({ error: error.message })
    throw error
  }
})

api.put('/admin/occasions/:id', requireAdmin, checkCsrf, (req, res) => {
  if (!getRow('SELECT id FROM seasonal_occasions WHERE id = ?', [req.params.id])) {
    return res.status(404).json({ error: 'Occasion not found.' })
  }
  try {
    const occasion = parseSeasonalOccasion(req.body)
    run(
      `UPDATE seasonal_occasions SET
        occasion_type = ?, title = ?, greeting = ?, start_date = ?, end_date = ?,
        animation = ?, animation_enabled = ?, hero_slideshow = ?, image_ids_json = ?,
        enabled = ?, priority = ?, show_countdown = ?, updated_at = ?
       WHERE id = ?`,
      [
        occasion.type,
        occasion.title,
        occasion.greeting,
        occasion.startDate,
        occasion.endDate,
        occasion.animation,
        Number(occasion.animationEnabled),
        Number(occasion.heroSlideshow),
        JSON.stringify(occasion.imageIds),
        Number(occasion.enabled),
        occasion.priority,
        Number(occasion.showCountdown),
        new Date().toISOString(),
        req.params.id,
      ],
    )
    res.json({
      occasion: seasonalOccasionRecord(getRow('SELECT * FROM seasonal_occasions WHERE id = ?', [req.params.id])),
    })
  } catch (error) {
    if (error instanceof InputError) return res.status(error.statusCode).json({ error: error.message })
    throw error
  }
})

api.delete('/admin/occasions/:id', requireAdmin, checkCsrf, (req, res) => {
  const changes = run('DELETE FROM seasonal_occasions WHERE id = ?', [req.params.id])
  if (!changes) return res.status(404).json({ error: 'Occasion not found.' })
  res.status(204).end()
})

api.put('/admin/appearance', requireAdmin, checkCsrf, (req, res) => {
  const appearance = parseWebsiteAppearance(req.body)
  run(
    `INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    [appearanceSettingKey, JSON.stringify(appearance), new Date().toISOString()],
  )
  res.json({ appearance })
})

api.get('/admin/content', requireAdmin, (req, res) => {
  const { type } = req.query
  if (!contentTypes.includes(type)) return res.status(400).json({ error: 'Choose a supported content type.' })
  res.json({ records: listContent(type) })
})

api.post('/admin/content', requireAdmin, checkCsrf, (req, res) => {
  try {
    const record = parseContentInput(req.body)
    const id = randomUUID()
    const now = new Date().toISOString()
    run(
      'INSERT INTO content (id, type, slug, title, status, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [id, record.type, record.slug, record.title, record.status, record.serializedData, now, now],
    )
    res.status(201).json({
      record: contentRow({
        id,
        type: record.type,
        slug: record.slug,
        title: record.title,
        status: record.status,
        data_json: record.serializedData,
        created_at: now,
        updated_at: now,
      }),
    })
  } catch (error) {
    if (error.message.includes('UNIQUE constraint failed')) return res.status(409).json({ error: 'That slug is already in use for this content type.' })
    if (error instanceof InputError) return res.status(error.statusCode).json({ error: error.message })
    throw error
  }
})

api.put('/admin/content/:id', requireAdmin, checkCsrf, (req, res) => {
  const existing = getRow('SELECT * FROM content WHERE id = ?', [req.params.id])
  if (!existing) return res.status(404).json({ error: 'Content record not found.' })
  try {
    const record = parseContentInput(req.body, contentRow(existing))
    if (record.type !== existing.type) return res.status(400).json({ error: 'A content record type cannot be changed.' })
    const now = new Date().toISOString()
    run(
      'UPDATE content SET slug = ?, title = ?, status = ?, data_json = ?, updated_at = ? WHERE id = ?',
      [record.slug, record.title, record.status, record.serializedData, now, existing.id],
    )
    res.json({
      record: contentRow({
        ...existing,
        slug: record.slug,
        title: record.title,
        status: record.status,
        data_json: record.serializedData,
        updated_at: now,
      }),
    })
  } catch (error) {
    if (error.message.includes('UNIQUE constraint failed')) return res.status(409).json({ error: 'That slug is already in use for this content type.' })
    if (error instanceof InputError) return res.status(error.statusCode).json({ error: error.message })
    throw error
  }
})

api.delete('/admin/content/:id', requireAdmin, checkCsrf, (req, res) => {
  const changes = run('DELETE FROM content WHERE id = ?', [req.params.id])
  if (!changes) return res.status(404).json({ error: 'Content record not found.' })
  res.status(204).end()
})

api.get('/admin/media', requireAdmin, (_req, res) => {
  const references = imageReferenceRecords()
  const media = getRows('SELECT * FROM media ORDER BY created_at DESC').map((row) => ({
    ...mediaRecord(row),
    usedBy: contentImageReferences(row.id, references, true),
  }))
  res.json({ media, assets: listBuiltInImages(references) })
})

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
})

api.post('/admin/media', requireAdmin, checkCsrf, upload.single('file'), asyncRoute(async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Choose an image to upload.' })
  const optimizedImage = await optimizeUploadedImage(req.file)
  const id = randomUUID()
  const filename = `${id}.webp`
  const originalName = path.basename(req.file.originalname).slice(0, 160)
  const altText = text(req.body.altText || '', 'Alt text', 300)
  const category = text(req.body.category || galleryCategories[0].value, 'Category', 60) || galleryCategories[0].value
  const caption = text(req.body.caption || '', 'Caption', 300, {
    required: category === clientLogoCategory,
  })
  if (req.body.showOnHomepage !== undefined && !['true', 'false'].includes(req.body.showOnHomepage)) {
    throw new InputError('Homepage slideshow visibility must be true or false.')
  }
  const showOnHomepage = category !== clientLogoCategory && req.body.showOnHomepage === 'true'
  mkdirSync(mediaDirectory, { recursive: true })
  const filePath = path.join(mediaDirectory, filename)
  const createdAt = new Date().toISOString()
  const byteSize = optimizedImage.byteLength
  writeFileSync(filePath, optimizedImage, { flag: 'wx' })
  try {
    run(
      'INSERT INTO media (id, filename, original_name, mime_type, byte_size, alt_text, caption, category, show_homepage, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, filename, originalName, 'image/webp', byteSize, altText, caption, category, showOnHomepage ? 1 : 0, createdAt],
    )
  } catch (error) {
    try {
      unlinkSync(filePath)
    } catch (cleanupError) {
      console.error(`Temporary media cleanup failed for ${filename}:`, cleanupError)
    }
    throw error
  }
  res.status(201).json({
    media: {
      id,
      url: mediaUrl(id),
      originalName,
      byteSize,
      altText,
      caption,
      category,
      showOnHomepage,
      createdAt,
    },
  })
}))

api.post('/admin/media/:id/replace', requireAdmin, checkCsrf, upload.single('file'), asyncRoute(async (req, res) => {
  const existing = getRow('SELECT * FROM media WHERE id = ?', [req.params.id])
  if (!existing) return res.status(404).json({ error: 'Media record not found.' })
  if (!req.file) return res.status(400).json({ error: 'Choose a replacement image.' })
  const optimizedImage = await optimizeUploadedImage(req.file)
  const originalName = path.basename(req.file.originalname).slice(0, 160)
  writeFileSync(path.join(mediaDirectory, existing.filename), optimizedImage)
  run('UPDATE media SET original_name = ?, byte_size = ? WHERE id = ?', [
    originalName,
    optimizedImage.byteLength,
    existing.id,
  ])
  res.json({ media: mediaRecord(getRow('SELECT * FROM media WHERE id = ?', [existing.id])) })
}))

api.patch('/admin/media/:id', requireAdmin, checkCsrf, (req, res) => {
  const existing = getRow('SELECT * FROM media WHERE id = ?', [req.params.id])
  if (!existing) return res.status(404).json({ error: 'Media record not found.' })
  try {
    const altText = text(req.body.altText ?? existing.alt_text, 'Alt text', 300)
    const category = text(req.body.category ?? existing.category, 'Category', 60)
    const caption = text(req.body.caption ?? existing.caption, 'Caption', 300, {
      required: category === clientLogoCategory,
    })
    if (req.body.showOnHomepage !== undefined && typeof req.body.showOnHomepage !== 'boolean') {
      throw new InputError('Homepage slideshow visibility must be true or false.')
    }
    const requestedShowOnHomepage = req.body.showOnHomepage ?? (existing.show_homepage === 1)
    const showOnHomepage = category !== clientLogoCategory && requestedShowOnHomepage
    run('UPDATE media SET alt_text = ?, caption = ?, category = ?, show_homepage = ? WHERE id = ?', [
      altText,
      caption,
      category,
      showOnHomepage ? 1 : 0,
      existing.id,
    ])
    res.json({
      media: mediaRecord({
        ...existing,
        alt_text: altText,
        caption,
        category,
        show_homepage: showOnHomepage ? 1 : 0,
      }),
    })
  } catch (error) {
    if (error instanceof InputError) return res.status(error.statusCode).json({ error: error.message })
    throw error
  }
})

api.delete('/admin/media/:id', requireAdmin, checkCsrf, (req, res) => {
  const media = getRow('SELECT * FROM media WHERE id = ?', [req.params.id])
  if (!media) return res.status(404).json({ error: 'Media record not found.' })
  if (mediaIsReferencedBySeasonal(media.id)) {
    return res.status(409).json({ error: 'This image is attached to a seasonal occasion. Remove it from that occasion first.' })
  }
  if (mediaIsPublished(media.id)) {
    return res.status(409).json({ error: 'This image is used by published content. Replace or unpublish that content first.' })
  }
  const filePath = path.join(mediaDirectory, media.filename)
  run('DELETE FROM media WHERE id = ?', [media.id])
  if (existsSync(filePath)) unlinkSync(filePath)
  res.status(204).end()
})

api.get('/media/:id', (req, res) => {
  const media = getRow('SELECT * FROM media WHERE id = ?', [req.params.id])
  if (!media) return res.status(404).json({ error: 'Image not found.' })
  const isPublic = mediaIsPublic(media.id)
  if (!isPublic && !req.session.adminId) return res.status(404).json({ error: 'Image not found.' })
  res.set('Cache-Control', isPublic ? 'public, max-age=0, must-revalidate' : 'private, no-store')
  res.type(media.mime_type).sendFile(path.join(mediaDirectory, media.filename), { dotfiles: 'allow' })
})

api.get('/admin/enquiries', requireAdmin, (req, res) => {
  const status = req.query.status
  if (status && !['new', 'reviewed', 'archived'].includes(status)) {
    return res.status(400).json({ error: 'Choose a supported enquiry status.' })
  }
  const rows = status
    ? getRows('SELECT * FROM enquiries WHERE status = ? ORDER BY created_at DESC LIMIT 200', [status])
    : getRows('SELECT * FROM enquiries ORDER BY created_at DESC LIMIT 200')
  res.json({
    enquiries: rows.map((row) => ({
      id: row.id,
      name: row.name,
      company: row.company,
      email: row.email,
      phone: row.phone,
      eventType: row.event_type,
      eventDate: row.event_date,
      location: row.location,
      attendance: row.attendance,
      services: JSON.parse(row.services_json),
      budget: row.budget,
      description: row.description,
      status: row.status,
      notificationStatus: row.notification_status,
      createdAt: row.created_at,
    })),
  })
})

api.patch('/admin/enquiries/:id', requireAdmin, checkCsrf, (req, res) => {
  const status = req.body.status
  if (!['new', 'reviewed', 'archived'].includes(status)) {
    return res.status(400).json({ error: 'Choose a supported enquiry status.' })
  }
  const changes = run('UPDATE enquiries SET status = ? WHERE id = ?', [status, req.params.id])
  if (!changes) return res.status(404).json({ error: 'Enquiry not found.' })
  res.json({ status })
})

api.delete('/admin/enquiries/:id', requireAdmin, checkCsrf, (req, res) => {
  const changes = run('DELETE FROM enquiries WHERE id = ?', [req.params.id])
  if (!changes) return res.status(404).json({ error: 'Enquiry not found.' })
  res.status(204).end()
})

api.use((_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' })
})

function sendRobots(_req, res) {
  const disallowPaths = new Set(['/admin', '/api'])
  if (basePath) {
    disallowPaths.add(`${basePath}/admin`)
    disallowPaths.add(`${basePath}/api`)
  }
  const lines = [
    'User-agent: *',
    'Allow: /',
    ...Array.from(disallowPaths, (route) => `Disallow: ${route}`),
    '',
    'Sitemap: https://revolutionevents.co.tz/sitemap.xml',
    '',
  ]
  res.type('text/plain').send(lines.join('\n'))
}

function sendSitemap(_req, res) {
  const pages = ['/', '/privacy']
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...pages.map((page) => `  <url><loc>https://revolutionevents.co.tz${page}</loc></url>`),
    '</urlset>',
  ].join('\n')
  res.type('application/xml').send(xml)
}

app.get([...new Set(['/robots.txt', `${basePath}/robots.txt`])], sendRobots)
app.get([...new Set(['/sitemap.xml', `${basePath}/sitemap.xml`])], sendSitemap)

app.use(staticBasePath, express.static(path.join(projectDirectory, 'dist'), { index: false }))

function sendFrontend(_req, res) {
  const indexPath = path.join(projectDirectory, 'dist', 'index.html')
  if (!existsSync(indexPath)) return res.status(503).send('Build the website first with npm run build.')
  res.sendFile(indexPath)
}

app.get(staticBasePath, sendFrontend)
const escapedBasePath = basePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
app.get(new RegExp(`^${escapedBasePath}/(?:admin|privacy)/?$`), sendFrontend)

app.use((error, req, res, next) => {
  if (error instanceof InputError) return res.status(error.statusCode).json({ error: error.message })
  if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'Request body contains invalid JSON.' })
  if (error.type === 'entity.too.large') return res.status(413).json({ error: 'Request body exceeds the allowed size.' })
  if (error instanceof multer.MulterError) {
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? 'Image uploads must be 8 MB or smaller.'
      : 'The image upload could not be processed.'
    return res.status(400).json({ error: message })
  }
  console.error(`Request failed (${req.method} ${req.originalUrl}):`, error)
  if (res.headersSent) return next(error)
  res.status(500).json({ error: 'The request could not be completed. Check the server logs for details.' })
})

const port = Number(process.env.PORT || 3001)
const host = process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1')

await initializeDatabase()
dummyPasswordHash = await hashPassword(randomBytes(24).toString('hex'))
run('DELETE FROM sessions WHERE expires_at <= ?', [Date.now()])
const sessionCleanup = setInterval(() => {
  try {
    run('DELETE FROM sessions WHERE expires_at <= ?', [Date.now()])
  } catch (error) {
    console.error('Expired session cleanup failed:', error)
  }
}, 60 * 60 * 1000)
sessionCleanup.unref()
app.listen(port, host, () => {
  console.log(`Revolution Events server listening at http://${host}:${port}${basePath}/`)
})

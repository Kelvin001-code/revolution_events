import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { randomBytes, randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import sharp from 'sharp'
import { services as defaultServices, slugify } from '../src/data/defaultContent.js'
import { defaultWebsiteAppearance } from '../src/data/appearance.js'
import { previousAdminEmail, primaryAdminEmail } from '../src/data/admin.js'

const temporaryDirectory = mkdtempSync(path.join(os.tmpdir(), 'revolution-cms-test-'))
const basePath = '/revolution_events'
const previousAdminPassword = `${randomBytes(32).toString('base64url')}!`
const adminEmail = primaryAdminEmail
const adminPassword = previousAdminPassword
const sessionSecret = randomBytes(48).toString('hex')

process.env.DATA_DIR = temporaryDirectory
process.env.BASE_PATH = basePath

const { getRow, initializeDatabase, run } = await import('../server/database.js')
const { hashPassword } = await import('../server/passwords.js')

async function findAvailablePort() {
  const listener = net.createServer()
  await new Promise((resolve, reject) => {
    listener.once('error', reject)
    listener.listen(0, '127.0.0.1', resolve)
  })
  const port = listener.address().port
  await new Promise((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()))
  return port
}

function currentTanzaniaDate() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Dar_es_Salaam',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const part = (type) => parts.find((item) => item.type === type)?.value
  return `${part('year')}-${part('month')}-${part('day')}`
}

function updateCookie(response, jar) {
  const cookies = response.headers.getSetCookie?.() || []
  const cookie = cookies.at(-1) || response.headers.get('set-cookie')
  if (cookie) jar.cookie = cookie.split(';', 1)[0]
}

async function request(origin, route, { jar, method = 'GET', body, csrf, formData = false } = {}) {
  const headers = {}
  if (jar?.cookie) headers.Cookie = jar.cookie
  if (csrf) headers['X-CSRF-Token'] = csrf
  if (body && !formData) headers['Content-Type'] = 'application/json'
  const response = await fetch(`${origin}${basePath}/api${route}`, {
    method,
    headers,
    body: body ? (formData ? body : JSON.stringify(body)) : undefined,
    signal: AbortSignal.timeout(10000),
  })
  updateCookie(response, jar || {})
  return response
}

test('CMS API protects sessions and persists published content, uploads and enquiries', async () => {
  let serverProcess
  let output = ''
  try {
    await initializeDatabase()
    const previousAdminId = randomUUID()
    const previousAdminHash = await hashPassword(previousAdminPassword)
    run(
      'INSERT INTO admins (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
      [previousAdminId, previousAdminEmail, previousAdminHash, new Date().toISOString()],
    )
    await initializeDatabase()
    assert.equal(getRow('SELECT id FROM admins WHERE email = ?', [previousAdminEmail]), null)
    assert.deepEqual(
      getRow('SELECT id, password_hash FROM admins WHERE email = ?', [primaryAdminEmail]),
      { id: previousAdminId, password_hash: previousAdminHash },
    )

    const duplicateService = defaultServices[0]
    run(
      'INSERT INTO content (id, type, slug, title, status, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [
        randomUUID(),
        'services',
        `${slugify(duplicateService.title)}-duplicate-seed`,
        duplicateService.title,
        'published',
        JSON.stringify(duplicateService),
        new Date().toISOString(),
        new Date().toISOString(),
      ],
    )
    const port = await findAvailablePort()
    serverProcess = spawn(process.execPath, ['server/index.js'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATA_DIR: temporaryDirectory,
        BASE_PATH: basePath,
        HOST: '127.0.0.1',
        PORT: String(port),
        NODE_ENV: 'test',
        SESSION_SECRET: sessionSecret,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    serverProcess.stdout.setEncoding('utf8').on('data', (chunk) => { output += chunk })
    serverProcess.stderr.setEncoding('utf8').on('data', (chunk) => { output += chunk })
    const origin = `http://127.0.0.1:${port}`
    let ready = false
    for (let attempt = 0; attempt < 80; attempt++) {
      if (serverProcess.exitCode !== null) throw new Error(`CMS server exited unexpectedly:\n${output}`)
      try {
        const response = await fetch(`${origin}${basePath}/api/health`, { signal: AbortSignal.timeout(500) })
        if (response.ok) {
          ready = true
          break
        }
      } catch {
        await delay(100)
      }
    }
    assert.equal(ready, true, `CMS server did not start:\n${output}`)

    const initialContentResponse = await request(origin, '/public/content')
    assert.equal(initialContentResponse.status, 200)
    const initialContent = await initialContentResponse.json()
    assert.equal(initialContent.services.length, 5)
    assert.equal(initialContent.services[0].title, 'High-definition LED screens')
    assert.equal(Object.hasOwn(initialContent, 'projects'), false)
    assert.deepEqual(initialContent.galleryImages, [])
    assert.equal(initialContent.clients.length, 31)
    assert.equal(initialContent.clients[0].name, 'ABSA')
    assert.deepEqual(initialContent.heroImages, [])
    const defaultAppearanceResponse = await request(origin, '/public/appearance')
    assert.equal(defaultAppearanceResponse.status, 200)
    assert.deepEqual((await defaultAppearanceResponse.json()).appearance, defaultWebsiteAppearance)
    const missingApiResponse = await request(origin, '/no-such-endpoint')
    assert.equal(missingApiResponse.status, 404)
    assert.match(missingApiResponse.headers.get('content-type'), /application\/json/)
    assert.deepEqual(await missingApiResponse.json(), { error: 'API endpoint not found.' })

    const adminJar = { cookie: '' }
    assert.equal((await request(origin, '/admin/content?type=projects', { jar: adminJar })).status, 401)
    assert.equal((await request(origin, '/admin/appearance', { jar: adminJar })).status, 401)
    assert.equal((await request(origin, '/admin/occasions', { jar: adminJar })).status, 401)
    const csrfResponse = await request(origin, '/admin/csrf', { jar: adminJar })
    const csrfToken = (await csrfResponse.json()).csrfToken
    assert.equal(csrfResponse.status, 200)
    assert.equal((await request(origin, '/admin/login', {
      jar: adminJar,
      method: 'POST',
      csrf: csrfToken,
      body: { email: adminEmail, password: 'incorrect-password' },
    })).status, 401)

    const loginResponse = await request(origin, '/admin/login', {
      jar: adminJar,
      method: 'POST',
      csrf: csrfToken,
      body: { email: adminEmail, password: adminPassword },
    })
    assert.equal(loginResponse.status, 200)
    const login = await loginResponse.json()
    assert.equal(login.user.email, adminEmail)
    assert.equal((await request(origin, '/admin/content', {
      jar: adminJar,
      method: 'POST',
      body: {},
    })).status, 403)
    assert.equal((await request(origin, '/admin/appearance', { jar: adminJar })).status, 200)
    assert.deepEqual((await (await request(origin, '/admin/occasions', { jar: adminJar })).json()).occasions, [])
    const legacyAppearanceResponse = await request(origin, '/admin/appearance', {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: {
        defaultTheme: 'night',
        pages: { ...defaultWebsiteAppearance.pages },
      },
    })
    assert.equal(legacyAppearanceResponse.status, 200)
    assert.deepEqual((await legacyAppearanceResponse.json()).appearance, defaultWebsiteAppearance)
    assert.equal((await request(origin, '/admin/appearance', {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: { defaultTheme: 'blue', pages: {} },
    })).status, 400)
    const websiteAppearance = {
      defaultTheme: 'light',
      pages: { ...defaultWebsiteAppearance.pages, home: 'night', privacy: 'light' },
      visibility: { ...defaultWebsiteAppearance.visibility, home: false, services: false },
    }
    assert.equal((await request(origin, '/admin/appearance', {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: {
        ...websiteAppearance,
        visibility: { ...websiteAppearance.visibility, about: 'hidden' },
      },
    })).status, 400)
    const appearanceSaveResponse = await request(origin, '/admin/appearance', {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: websiteAppearance,
    })
    assert.equal(appearanceSaveResponse.status, 200)
    assert.deepEqual((await appearanceSaveResponse.json()).appearance, websiteAppearance)
    assert.deepEqual(
      (await (await request(origin, '/public/appearance')).json()).appearance,
      websiteAppearance,
    )

    const overviewResponse = await request(origin, '/admin/overview', { jar: adminJar })
    const overview = await overviewResponse.json()
    assert.equal(overview.counts.services, 5)
    assert.equal(Object.hasOwn(overview.counts, 'projects'), false)
    assert.equal((await request(origin, '/admin/content?type=projects', { jar: adminJar })).status, 400)

    const mediaCatalogResponse = await request(origin, '/admin/media', { jar: adminJar })
    assert.equal(mediaCatalogResponse.status, 200)
    const mediaCatalog = await mediaCatalogResponse.json()
    const builtInServiceImage = mediaCatalog.assets.find((item) => item.originalName === 'high-definition-led-screens.jpg')
    assert.ok(builtInServiceImage)
    assert.equal(builtInServiceImage.usedBy.some((item) => item.type === 'services'), true)
    assert.equal((await fetch(`${origin}${builtInServiceImage.url}`)).status, 200)
    const builtInClientLogo = mediaCatalog.assets.find((item) => item.usedBy.some((reference) => reference.type === 'clients'))
    assert.ok(builtInClientLogo)
    assert.equal(builtInClientLogo.category, 'Client logo')

    const imageBuffer = await sharp({
      create: { width: 3, height: 2, channels: 3, background: { r: 230, g: 20, b: 30 } },
    }).png().toBuffer()
    const upload = new FormData()
    upload.set('file', new Blob([imageBuffer], { type: 'image/png' }), 'cms-test.png')
    upload.set('altText', 'Temporary CMS test image')
    upload.set('category', 'Stage & AV')
    const uploadResponse = await request(origin, '/admin/media', {
      jar: adminJar,
      method: 'POST',
      csrf: login.csrfToken,
      body: upload,
      formData: true,
    })
    assert.equal(uploadResponse.status, 201)
    const media = (await uploadResponse.json()).media
    assert.equal(media.category, 'Stage & AV')
    assert.equal(media.showOnHomepage, false)
    assert.equal((await request(origin, `/media/${media.id}`, { jar: adminJar })).status, 200)
    assert.equal((await request(origin, `/media/${media.id}`)).status, 200)
    const replacementBuffer = await sharp({
      create: { width: 5, height: 4, channels: 3, background: { r: 20, g: 230, b: 30 } },
    }).png().toBuffer()
    const replacement = new FormData()
    replacement.set('file', new Blob([replacementBuffer], { type: 'image/png' }), 'replacement.png')
    const replaceResponse = await request(origin, `/admin/media/${media.id}/replace`, {
      jar: adminJar,
      method: 'POST',
      csrf: login.csrfToken,
      body: replacement,
      formData: true,
    })
    assert.equal(replaceResponse.status, 200)
    assert.equal((await replaceResponse.json()).media.url, media.url)
    const replacedImageResponse = await request(origin, `/media/${media.id}`, { jar: adminJar })
    assert.match(replacedImageResponse.headers.get('cache-control'), /max-age=0/)
    const replacedImage = await sharp(Buffer.from(await replacedImageResponse.arrayBuffer())).metadata()
    assert.deepEqual([replacedImage.width, replacedImage.height], [5, 4])

    const metadataResponse = await request(origin, `/admin/media/${media.id}`, {
      jar: adminJar,
      method: 'PATCH',
      csrf: login.csrfToken,
      body: {
        altText: 'Updated test alternative text',
        caption: 'Test caption',
        category: 'Stage & AV',
        showOnHomepage: true,
      },
    })
    assert.equal(metadataResponse.status, 200)
    assert.equal((await metadataResponse.json()).media.altText, 'Updated test alternative text')
    let publicContent = await (await request(origin, '/public/content')).json()
    assert.equal(publicContent.heroImages.some((item) => item.id === media.id), true)
    assert.equal(publicContent.ledAvImages.some((item) => item.id === media.id), true)
    assert.equal(publicContent.galleryImages.some((item) => item.id === media.id), true)
    assert.equal((await request(origin, `/media/${media.id}`)).status, 200)
    assert.equal((await request(origin, `/admin/media/${media.id}`, {
      jar: adminJar,
      method: 'PATCH',
      csrf: login.csrfToken,
      body: { category: 'Stage & AV', showOnHomepage: false },
    })).status, 200)
    publicContent = await (await request(origin, '/public/content')).json()
    const galleryImage = publicContent.galleryImages.find((item) => item.id === media.id)
    assert.equal(galleryImage.category, 'Stage & AV')
    assert.equal(galleryImage.altText, 'Updated test alternative text')
    assert.equal(galleryImage.caption, 'Test caption')
    assert.equal(publicContent.heroImages.some((item) => item.id === media.id), false)
    assert.equal(publicContent.ledAvImages.some((item) => item.id === media.id), true)
    assert.equal((await request(origin, `/media/${media.id}`)).status, 200)
    const clientLogoUpdate = await request(origin, `/admin/media/${media.id}`, {
      jar: adminJar,
      method: 'PATCH',
      csrf: login.csrfToken,
      body: { category: 'Client logo', caption: 'Test Client', showOnHomepage: true },
    })
    assert.equal(clientLogoUpdate.status, 200)
    const logoMetadata = (await clientLogoUpdate.json()).media
    publicContent = await (await request(origin, '/public/content')).json()
    assert.equal(publicContent.galleryImages.some((item) => item.id === media.id), false)
    assert.equal(publicContent.heroImages.some((item) => item.id === media.id), false)
    assert.equal(publicContent.ledAvImages.some((item) => item.id === media.id), false)
    assert.equal(publicContent.clients.some((item) => item.id === media.id && item.name === 'Test Client'), true)
    assert.equal(logoMetadata.showOnHomepage, false)
    assert.equal((await request(origin, `/media/${media.id}`)).status, 200)
    assert.equal((await request(origin, `/admin/media/${media.id}`, {
      jar: adminJar,
      method: 'PATCH',
      csrf: login.csrfToken,
      body: { category: 'general' },
    })).status, 200)
    publicContent = await (await request(origin, '/public/content')).json()
    assert.equal(publicContent.heroImages.some((item) => item.id === media.id), false)
    assert.equal(publicContent.ledAvImages.some((item) => item.id === media.id), false)
    assert.equal(publicContent.galleryImages.some((item) => item.id === media.id), false)
    assert.equal((await request(origin, `/media/${media.id}`)).status, 404)

    const logoUpload = new FormData()
    logoUpload.set('file', new Blob([imageBuffer], { type: 'image/png' }), 'new-client-logo.png')
    logoUpload.set('category', 'Client logo')
    logoUpload.set('caption', 'New Logo Client')
    logoUpload.set('showOnHomepage', 'true')
    const logoUploadResponse = await request(origin, '/admin/media', {
      jar: adminJar,
      method: 'POST',
      csrf: login.csrfToken,
      body: logoUpload,
      formData: true,
    })
    assert.equal(logoUploadResponse.status, 201)
    const newLogo = (await logoUploadResponse.json()).media
    assert.equal(newLogo.showOnHomepage, false)
    publicContent = await (await request(origin, '/public/content')).json()
    assert.equal(publicContent.clients.some((item) => item.id === newLogo.id && item.name === 'New Logo Client'), true)
    assert.equal(publicContent.galleryImages.some((item) => item.id === newLogo.id), false)
    assert.equal(publicContent.heroImages.some((item) => item.id === newLogo.id), false)
    assert.equal((await request(origin, `/media/${newLogo.id}`)).status, 200)

    const secondOccasionImageUpload = new FormData()
    secondOccasionImageUpload.set('file', new Blob([imageBuffer], { type: 'image/png' }), 'occasion-slide-2.png')
    secondOccasionImageUpload.set('category', 'Seasonal occasion')
    const secondOccasionImageResponse = await request(origin, '/admin/media', {
      jar: adminJar,
      method: 'POST',
      csrf: login.csrfToken,
      body: secondOccasionImageUpload,
      formData: true,
    })
    assert.equal(secondOccasionImageResponse.status, 201)
    const secondOccasionImage = (await secondOccasionImageResponse.json()).media
    const today = currentTanzaniaDate()
    const christmasOccasion = {
      type: 'christmas',
      title: 'Christmas',
      greeting: 'Season’s greetings',
      startDate: today,
      endDate: today,
      animation: 'snow',
      animationEnabled: true,
      heroSlideshow: true,
      imageIds: [media.id, secondOccasionImage.id],
      enabled: true,
      priority: 1,
      showCountdown: false,
    }
    assert.equal((await request(origin, '/admin/occasions', {
      jar: adminJar,
      method: 'POST',
      csrf: login.csrfToken,
      body: { ...christmasOccasion, startDate: '2026-02-31' },
    })).status, 400)
    assert.equal((await request(origin, '/admin/occasions', {
      jar: adminJar,
      method: 'POST',
      csrf: login.csrfToken,
      body: { ...christmasOccasion, heroSlideshow: true, imageIds: [] },
    })).status, 400)
    const christmasResponse = await request(origin, '/admin/occasions', {
      jar: adminJar,
      method: 'POST',
      csrf: login.csrfToken,
      body: christmasOccasion,
    })
    assert.equal(christmasResponse.status, 201)
    let christmas = (await christmasResponse.json()).occasion
    assert.deepEqual(christmas.imageIds, [media.id, secondOccasionImage.id])
    assert.deepEqual(christmas.images.map((item) => item.id), christmas.imageIds)

    const newYearResponse = await request(origin, '/admin/occasions', {
      jar: adminJar,
      method: 'POST',
      csrf: login.csrfToken,
      body: {
        ...christmasOccasion,
        type: 'new-year',
        title: 'New Year',
        animation: 'fireworks',
        imageIds: [secondOccasionImage.id],
        showCountdown: true,
        priority: 2,
      },
    })
    assert.equal(newYearResponse.status, 201)
    const newYearOccasion = (await newYearResponse.json()).occasion
    const activeSeasonalResponse = await request(origin, '/public/seasonal')
    assert.equal(activeSeasonalResponse.headers.get('cache-control'), 'no-store')
    let activeSeasonal = await activeSeasonalResponse.json()
    assert.equal(activeSeasonal.seasonalExperience.title, 'New Year')
    assert.equal(activeSeasonal.seasonalExperience.animation, 'fireworks')
    assert.equal(activeSeasonal.seasonalExperience.showCountdown, true)
    assert.deepEqual(activeSeasonal.heroImages.map((item) => item.id), [secondOccasionImage.id])
    assert.equal((await request(origin, `/media/${secondOccasionImage.id}`)).status, 200)
    const activePublicContentResponse = await request(origin, '/public/content')
    assert.equal(activePublicContentResponse.headers.get('cache-control'), 'no-store')
    publicContent = await activePublicContentResponse.json()
    assert.deepEqual(publicContent.heroImages.map((item) => item.id), [secondOccasionImage.id])
    assert.equal((await request(origin, `/admin/media/${media.id}`, {
      jar: adminJar,
      method: 'DELETE',
      csrf: login.csrfToken,
    })).status, 409)

    const deactivateNewYear = await request(origin, `/admin/occasions/${newYearOccasion.id}`, {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: { ...newYearOccasion, enabled: false },
    })
    assert.equal(deactivateNewYear.status, 200)
    activeSeasonal = await (await request(origin, '/public/seasonal')).json()
    assert.equal(activeSeasonal.seasonalExperience.title, 'Christmas')
    assert.deepEqual(activeSeasonal.heroImages.map((item) => item.id), [media.id, secondOccasionImage.id])

    const disableChristmasAnimation = await request(origin, `/admin/occasions/${christmas.id}`, {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: { ...christmas, animationEnabled: false },
    })
    assert.equal(disableChristmasAnimation.status, 200)
    activeSeasonal = await (await request(origin, '/public/seasonal')).json()
    assert.equal(activeSeasonal.seasonalExperience.animation, 'none')
    assert.deepEqual(activeSeasonal.heroImages.map((item) => item.id), [media.id, secondOccasionImage.id])

    const yesterday = new Date(`${today}T00:00:00Z`)
    yesterday.setUTCDate(yesterday.getUTCDate() - 1)
    const expiredDate = yesterday.toISOString().slice(0, 10)
    const expireChristmas = await request(origin, `/admin/occasions/${christmas.id}`, {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: {
        ...christmas,
        startDate: expiredDate,
        endDate: expiredDate,
        animationEnabled: true,
      },
    })
    assert.equal(expireChristmas.status, 200)
    activeSeasonal = await (await request(origin, '/public/seasonal')).json()
    assert.equal(activeSeasonal.seasonalExperience, null)
    assert.deepEqual(activeSeasonal.heroImages, [])
    publicContent = await (await request(origin, '/public/content')).json()
    assert.deepEqual(publicContent.heroImages, [])
    assert.equal((await request(origin, `/media/${media.id}`)).status, 404)
    const renewChristmas = await request(origin, `/admin/occasions/${christmas.id}`, {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: { ...christmas, animationEnabled: true },
    })
    assert.equal(renewChristmas.status, 200)
    christmas = (await renewChristmas.json()).occasion
    const removeChristmasImages = await request(origin, `/admin/occasions/${christmas.id}`, {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: { ...christmas, imageIds: [], heroSlideshow: false },
    })
    assert.equal(removeChristmasImages.status, 200)
    christmas = (await removeChristmasImages.json()).occasion
    assert.deepEqual(christmas.imageIds, [])
    assert.equal((await request(origin, `/admin/occasions/${newYearOccasion.id}`, {
      jar: adminJar,
      method: 'DELETE',
      csrf: login.csrfToken,
    })).status, 204)

    const tomorrow = new Date(`${today}T00:00:00Z`)
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1)
    const tomorrowDate = tomorrow.toISOString().slice(0, 10)
    const customOccasionResponse = await request(origin, '/admin/occasions', {
      jar: adminJar,
      method: 'POST',
      csrf: login.csrfToken,
      body: {
        type: 'custom',
        title: 'Community Celebration',
        greeting: 'Celebrating together',
        startDate: tomorrowDate,
        endDate: tomorrowDate,
        animation: 'sparkles',
        animationEnabled: true,
        heroSlideshow: false,
        imageIds: [],
        enabled: true,
        priority: 2,
        showCountdown: false,
      },
    })
    assert.equal(customOccasionResponse.status, 201)
    const customOccasion = (await customOccasionResponse.json()).occasion
    assert.equal(customOccasion.type, 'custom')
    assert.equal(customOccasion.title, 'Community Celebration')
    activeSeasonal = await (await request(origin, '/public/seasonal')).json()
    assert.equal(activeSeasonal.seasonalExperience.title, 'Christmas')
    assert.equal((await request(origin, `/admin/occasions/${customOccasion.id}`, {
      jar: adminJar,
      method: 'DELETE',
      csrf: login.csrfToken,
    })).status, 204)

    const serviceList = await (await request(origin, '/admin/content?type=services', { jar: adminJar })).json()
    const service = serviceList.records.find((item) => item.title === 'High-definition LED screens')
    assert.ok(service)
    const serviceUpdate = {
      type: service.type,
      title: service.title,
      slug: service.slug,
      status: service.status,
      data: { ...service.data, image: media.url, alt: 'Updated service cover' },
    }
    assert.equal((await request(origin, `/admin/content/${service.id}`, {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: serviceUpdate,
    })).status, 200)
    publicContent = await (await request(origin, '/public/content')).json()
    assert.equal(publicContent.services.find((item) => item.id === service.id).image, media.url)
    const publicImageResponse = await request(origin, `/media/${media.id}`, { jar: adminJar })
    assert.match(publicImageResponse.headers.get('cache-control'), /max-age=0/)
    assert.equal((await request(origin, `/admin/content/${service.id}`, {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: { ...serviceUpdate, data: { ...service.data, image: '' } },
    })).status, 200)
    publicContent = await (await request(origin, '/public/content')).json()
    assert.equal(publicContent.services.find((item) => item.id === service.id).image, '')

    const unsupportedProjectResponse = await request(origin, '/admin/content', {
      jar: adminJar,
      method: 'POST',
      csrf: login.csrfToken,
      body: {
        type: 'projects',
        title: 'CMS integration test entry',
        slug: 'cms-integration-test-entry',
        status: 'draft',
        data: { image: media.url },
      },
    })
    assert.equal(unsupportedProjectResponse.status, 400)
    assert.equal((await request(origin, `/admin/media/${media.id}`, {
      jar: adminJar,
      method: 'PATCH',
      csrf: login.csrfToken,
      body: { category: 'general' },
    })).status, 200)
    assert.equal((await request(origin, `/admin/content/${service.id}`, {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: serviceUpdate,
    })).status, 200)
    assert.equal((await request(origin, `/media/${media.id}`)).status, 200)
    assert.equal((await request(origin, `/admin/media/${media.id}`, {
      jar: adminJar,
      method: 'DELETE',
      csrf: login.csrfToken,
    })).status, 409)
    assert.equal((await request(origin, `/admin/content/${service.id}`, {
      jar: adminJar,
      method: 'PUT',
      csrf: login.csrfToken,
      body: { ...serviceUpdate, data: { ...service.data, image: '' } },
    })).status, 200)
    assert.equal((await request(origin, `/admin/media/${media.id}`, {
      jar: adminJar,
      method: 'DELETE',
      csrf: login.csrfToken,
    })).status, 204)
    publicContent = await (await request(origin, '/public/content')).json()
    assert.equal(publicContent.galleryImages.some((item) => item.id === media.id), false)
    const publicJar = { cookie: '' }
    const publicBootstrap = await request(origin, '/public/bootstrap', { jar: publicJar })
    const publicCsrf = (await publicBootstrap.json()).csrfToken
    const enquiryResponse = await request(origin, '/public/enquiries', {
      jar: publicJar,
      method: 'POST',
      csrf: publicCsrf,
      body: {
        name: 'CMS Integration Test',
        email: 'enquiry@example.invalid',
        description: 'Temporary test enquiry',
        services: ['Fireworks'],
      },
    })
    assert.equal(enquiryResponse.status, 201)
    assert.equal((await enquiryResponse.json()).notificationStatus, 'not-configured')
    const enquiryList = await (await request(origin, '/admin/enquiries', { jar: adminJar })).json()
    assert.equal(enquiryList.enquiries.some((item) => item.email === 'enquiry@example.invalid'), true)

    assert.equal((await request(origin, '/admin/logout', {
      jar: adminJar,
      method: 'POST',
      csrf: login.csrfToken,
    })).status, 204)
    assert.equal((await request(origin, '/admin/content?type=projects', { jar: adminJar })).status, 401)

    const persistentJar = { cookie: '' }
    const persistentCsrfResponse = await request(origin, '/admin/csrf', { jar: persistentJar })
    const persistentCsrf = (await persistentCsrfResponse.json()).csrfToken
    const persistentLoginResponse = await request(origin, '/admin/login', {
      jar: persistentJar,
      method: 'POST',
      csrf: persistentCsrf,
      body: { email: adminEmail, password: adminPassword },
    })
    assert.equal(persistentLoginResponse.status, 200)
    const persistentLogin = await persistentLoginResponse.json()

    const rateLimitCsrf = await request(origin, '/admin/csrf', { jar: adminJar })
    const freshToken = (await rateLimitCsrf.json()).csrfToken
    for (let attempt = 0; attempt < 3; attempt++) {
      const response = await request(origin, '/admin/login', {
        jar: adminJar,
        method: 'POST',
        csrf: freshToken,
        body: { email: adminEmail, password: 'incorrect-password' },
      })
      assert.equal(response.status, attempt < 2 ? 401 : 429)
    }

    await new Promise((resolve) => {
      serverProcess.once('exit', resolve)
      serverProcess.kill()
    })
    serverProcess = undefined
    const restartedPort = await findAvailablePort()
    const restartedServer = spawn(process.execPath, ['server/index.js'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATA_DIR: temporaryDirectory,
        BASE_PATH: basePath,
        HOST: '127.0.0.1',
        PORT: String(restartedPort),
        NODE_ENV: 'test',
        SESSION_SECRET: sessionSecret,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    serverProcess = restartedServer
    restartedServer.stdout.setEncoding('utf8').on('data', (chunk) => { output += chunk })
    restartedServer.stderr.setEncoding('utf8').on('data', (chunk) => { output += chunk })
    const restartedOrigin = `http://127.0.0.1:${restartedPort}`
    ready = false
    for (let attempt = 0; attempt < 80; attempt++) {
      if (restartedServer.exitCode !== null) throw new Error(`CMS server restart failed:\n${output}`)
      try {
        const response = await fetch(`${restartedOrigin}${basePath}/api/health`, { signal: AbortSignal.timeout(500) })
        if (response.ok) {
          ready = true
          break
        }
      } catch {
        await delay(100)
      }
    }
    assert.equal(ready, true, `CMS server did not restart:\n${output}`)
    assert.equal((await request(restartedOrigin, '/admin/overview', { jar: persistentJar })).status, 200)
    assert.equal((await request(restartedOrigin, '/admin/content?type=projects', { jar: persistentJar })).status, 400)
    assert.deepEqual(
      (await (await request(restartedOrigin, '/public/appearance')).json()).appearance,
      websiteAppearance,
    )
    const persistedPublicContent = await (await request(restartedOrigin, '/public/content')).json()
    assert.equal(Object.hasOwn(persistedPublicContent, 'projects'), false)
    const persistedSeasonalExperience = await (await request(restartedOrigin, '/public/seasonal')).json()
    assert.equal(persistedSeasonalExperience.seasonalExperience.title, 'Christmas')
    assert.deepEqual(persistedSeasonalExperience.heroImages, [])
    const persistedEnquiries = await (await request(restartedOrigin, '/admin/enquiries', { jar: persistentJar })).json()
    assert.equal(persistedEnquiries.enquiries.some((item) => item.email === 'enquiry@example.invalid'), true)
    assert.equal((await request(restartedOrigin, '/admin/logout', {
      jar: persistentJar,
      method: 'POST',
      csrf: persistentLogin.csrfToken,
    })).status, 204)

    const publicPage = await fetch(`${restartedOrigin}${basePath}/`)
    assert.equal(publicPage.status, 200)
    assert.match(await publicPage.text(), /id="root"/)
    const adminPage = await fetch(`${restartedOrigin}${basePath}/admin`)
    assert.equal(adminPage.status, 200)
    assert.match(await adminPage.text(), /id="root"/)
    const privacyPage = await fetch(`${restartedOrigin}${basePath}/privacy`)
    assert.equal(privacyPage.status, 200)
    assert.match(await privacyPage.text(), /id="root"/)
    const oldProjectPage = await fetch(`${restartedOrigin}${basePath}/work/old-project`)
    assert.equal(oldProjectPage.status, 404)
    const sitemapResponse = await fetch(`${restartedOrigin}${basePath}/sitemap.xml`)
    assert.equal(sitemapResponse.status, 200)
    assert.doesNotMatch(await sitemapResponse.text(), /\/work\//)
    const robotsResponse = await fetch(`${restartedOrigin}${basePath}/robots.txt`)
    assert.equal(robotsResponse.status, 200)
    assert.match(await robotsResponse.text(), /Disallow: \/revolution_events\/admin/)
  } catch (error) {
    error.message += `\nCMS server output:\n${output}`
    throw error
  } finally {
    if (serverProcess && serverProcess.exitCode === null) {
      serverProcess.kill()
      await Promise.race([
        new Promise((resolve) => serverProcess.once('exit', resolve)),
        delay(3000),
      ])
    }
    rmSync(temporaryDirectory, { recursive: true, force: true })
  }
})

test('root base path serves direct public routes and SEO endpoints', async () => {
  const rootDataDirectory = mkdtempSync(path.join(os.tmpdir(), 'revolution-root-test-'))
  let serverProcess
  let output = ''
  try {
    const port = await findAvailablePort()
    serverProcess = spawn(process.execPath, ['server/index.js'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        DATA_DIR: rootDataDirectory,
        BASE_PATH: '/',
        HOST: '127.0.0.1',
        PORT: String(port),
        NODE_ENV: 'test',
        SESSION_SECRET: randomBytes(48).toString('hex'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    serverProcess.stdout.setEncoding('utf8').on('data', (chunk) => { output += chunk })
    serverProcess.stderr.setEncoding('utf8').on('data', (chunk) => { output += chunk })
    const origin = `http://127.0.0.1:${port}`
    let ready = false
    for (let attempt = 0; attempt < 80; attempt++) {
      if (serverProcess.exitCode !== null) throw new Error(`CMS server exited unexpectedly:\n${output}`)
      try {
        const response = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(500) })
        if (response.ok) {
          ready = true
          break
        }
      } catch {
        await delay(100)
      }
    }
    assert.equal(ready, true, `CMS server did not start:\n${output}`)

    const paths = ['/', '/admin', '/privacy']
    for (const route of paths) {
      const response = await fetch(`${origin}${route}`)
      assert.equal(response.status, 200, `Expected ${route} to serve the frontend`)
      assert.match(await response.text(), /id="root"/)
    }
    const sitemap = await (await fetch(`${origin}/sitemap.xml`)).text()
    assert.doesNotMatch(sitemap, /\/work\//)
    const robots = await (await fetch(`${origin}/robots.txt`)).text()
    assert.match(robots, /Disallow: \/admin/)
  } catch (error) {
    error.message += `\nRoot-path server output:\n${output}`
    throw error
  } finally {
    if (serverProcess && serverProcess.exitCode === null) {
      serverProcess.kill()
      await Promise.race([
        new Promise((resolve) => serverProcess.once('exit', resolve)),
        delay(3000),
      ])
    }
    rmSync(rootDataDirectory, { recursive: true, force: true })
  }
})

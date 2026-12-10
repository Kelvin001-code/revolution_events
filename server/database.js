import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import initSqlJs from 'sql.js'
import { previousAdminEmail, primaryAdminEmail } from '../src/data/admin.js'
import { clients, services, slugify } from '../src/data/defaultContent.js'

const require = createRequire(import.meta.url)
const databaseDirectory = path.resolve(process.env.DATA_DIR || 'data')
const databasePath = path.join(databaseDirectory, 'revolution-events.sqlite')
let database

export async function initializeDatabase() {
  mkdirSync(databaseDirectory, { recursive: true })
  const SQL = await initSqlJs({
    locateFile: (filename) => path.join(path.dirname(require.resolve('sql.js')), filename),
  })

  database = existsSync(databasePath)
    ? new SQL.Database(new Uint8Array(readFileSync(databasePath)))
    : new SQL.Database()

  database.run(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS admins (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      sid TEXT PRIMARY KEY,
      expires_at INTEGER NOT NULL,
      data TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS content (
      id TEXT PRIMARY KEY,
      type TEXT NOT NULL CHECK (type IN ('services', 'projects', 'posts', 'testimonials', 'clients')),
      slug TEXT NOT NULL,
      title TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('draft', 'published')),
      data_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (type, slug)
    );
    CREATE TABLE IF NOT EXISTS media (
      id TEXT PRIMARY KEY,
      filename TEXT NOT NULL UNIQUE,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      byte_size INTEGER NOT NULL,
      alt_text TEXT NOT NULL DEFAULT '',
      caption TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL DEFAULT 'Stage & AV',
      show_homepage INTEGER NOT NULL DEFAULT 0 CHECK (show_homepage IN (0, 1)),
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS seasonal_occasions (
      id TEXT PRIMARY KEY,
      occasion_type TEXT NOT NULL CHECK (occasion_type IN ('christmas', 'new-year', 'eid', 'valentines', 'custom')),
      title TEXT NOT NULL,
      greeting TEXT NOT NULL DEFAULT '',
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      animation TEXT NOT NULL CHECK (animation IN ('none', 'snow', 'sparkles', 'fireworks', 'lanterns', 'hearts')),
      animation_enabled INTEGER NOT NULL DEFAULT 1 CHECK (animation_enabled IN (0, 1)),
      hero_slideshow INTEGER NOT NULL DEFAULT 0 CHECK (hero_slideshow IN (0, 1)),
      image_ids_json TEXT NOT NULL DEFAULT '[]',
      enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
      priority INTEGER NOT NULL DEFAULT 0 CHECK (priority BETWEEN 0 AND 2),
      show_countdown INTEGER NOT NULL DEFAULT 0 CHECK (show_countdown IN (0, 1)),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS enquiries (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      company TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      event_type TEXT NOT NULL DEFAULT '',
      event_date TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL DEFAULT '',
      attendance TEXT NOT NULL DEFAULT '',
      services_json TEXT NOT NULL DEFAULT '[]',
      budget TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'archived')),
      notification_status TEXT NOT NULL DEFAULT 'not-configured',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS content_type_status ON content(type, status, updated_at);
    CREATE INDEX IF NOT EXISTS enquiry_status_date ON enquiries(status, created_at);
    CREATE INDEX IF NOT EXISTS seasonal_occasions_active_dates ON seasonal_occasions(enabled, start_date, end_date, priority, updated_at);
  `)

  const mediaColumns = database.exec('PRAGMA table_info(media)')[0]?.values ?? []
  if (!mediaColumns.some((column) => column[1] === 'show_homepage')) {
    database.run('ALTER TABLE media ADD COLUMN show_homepage INTEGER NOT NULL DEFAULT 0 CHECK (show_homepage IN (0, 1))')
  }
  database.run(
    `UPDATE media
     SET category = 'Stage & AV', show_homepage = 1
     WHERE category IN ('Hero Background Slideshow', 'LED & AV Slideshow')`,
  )

  const previousAdmin = getRow('SELECT id FROM admins WHERE email = ?', [previousAdminEmail])
  const primaryAdmin = getRow('SELECT id FROM admins WHERE email = ?', [primaryAdminEmail])
  if (previousAdmin && primaryAdmin) {
    throw new Error(`Both ${previousAdminEmail} and ${primaryAdminEmail} exist; resolve the duplicate administrator accounts before starting.`)
  }
  if (previousAdmin) {
    database.run('UPDATE admins SET email = ? WHERE id = ?', [primaryAdminEmail, previousAdmin.id])
  }

  seedContent('services', services)
  seedContent('clients', clients)
  persistDatabase()
}

function seedContent(type, records) {
  const now = new Date().toISOString()
  for (const [index, record] of records.entries()) {
    const title = record.title || record.name
    const serializedData = JSON.stringify(record)
    const existingRows = getRows(
      'SELECT id, data_json FROM content WHERE type = ? AND title = ? ORDER BY rowid',
      [type, title],
    )
    const exactSeedRows = existingRows.filter((row) => row.data_json === serializedData)
    const customizedRows = existingRows.filter((row) => row.data_json !== serializedData)
    const redundantSeedRows = customizedRows.length ? exactSeedRows : exactSeedRows.slice(1)
    for (const row of redundantSeedRows) {
      database.run('DELETE FROM content WHERE id = ?', [row.id])
    }
    if (existingRows.length) continue

    const slug = `${slugify(title)}-${index + 1}`
    database.run(
      'INSERT OR IGNORE INTO content (id, type, slug, title, status, data_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      [randomUUID(), type, slug, title, 'published', serializedData, now, now],
    )
  }
}

export function getDatabase() {
  if (!database) throw new Error('Database has not been initialized.')
  return database
}

export function getRows(sql, parameters = []) {
  const statement = getDatabase().prepare(sql)
  try {
    statement.bind(parameters)
    const rows = []
    while (statement.step()) rows.push(statement.getAsObject())
    return rows
  } finally {
    statement.free()
  }
}

export function getRow(sql, parameters = []) {
  return getRows(sql, parameters)[0] || null
}

export function run(sql, parameters = []) {
  const db = getDatabase()
  db.run(sql, parameters)
  const changes = db.getRowsModified()
  persistDatabase()
  return changes
}

export function persistDatabase() {
  if (!database) throw new Error('Database has not been initialized.')
  const temporaryPath = `${databasePath}.${process.pid}.tmp`
  writeFileSync(temporaryPath, Buffer.from(database.export()))
  try {
    renameSync(temporaryPath, databasePath)
  } catch (error) {
    if (!existsSync(databasePath)) throw error
    const backupPath = `${databasePath}.bak`
    copyFileSync(databasePath, backupPath)
    try {
      renameSync(temporaryPath, databasePath)
    } catch (replaceError) {
      writeFileSync(databasePath, Buffer.from(database.export()))
      throw replaceError
    }
  }
}

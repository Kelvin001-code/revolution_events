import { cpSync, existsSync, mkdirSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { randomUUID } from 'node:crypto'

const dataDirectory = path.resolve(process.env.DATA_DIR || 'data')
const backupDirectory = process.env.BACKUP_DIR
  ? path.resolve(process.env.BACKUP_DIR)
  : ''

function isWithin(parent, candidate) {
  const relativePath = path.relative(parent, candidate)
  return relativePath === '' || (
    relativePath !== '..'
    && !relativePath.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relativePath)
  )
}

if (!backupDirectory) {
  throw new Error('Set BACKUP_DIR to a secure location outside the application data directory.')
}
if (!existsSync(dataDirectory) || !statSync(dataDirectory).isDirectory()) {
  throw new Error(`Data directory does not exist: ${dataDirectory}`)
}
if (isWithin(dataDirectory, backupDirectory)) {
  throw new Error('BACKUP_DIR must be outside DATA_DIR to avoid recursive backups.')
}

mkdirSync(backupDirectory, { recursive: true })
const resolvedDataDirectory = realpathSync(dataDirectory)
const resolvedBackupDirectory = realpathSync(backupDirectory)
if (isWithin(resolvedDataDirectory, resolvedBackupDirectory)) {
  throw new Error('BACKUP_DIR must resolve outside DATA_DIR to avoid recursive backups.')
}
const timestamp = new Date().toISOString().replace(/[:.]/g, '-')
const backupPath = path.join(resolvedBackupDirectory, `revolution-events-${timestamp}`)
const temporaryPath = `${backupPath}.partial-${randomUUID()}`

try {
  cpSync(resolvedDataDirectory, temporaryPath, { recursive: true, errorOnExist: true, force: false })
  renameSync(temporaryPath, backupPath)
  console.log(`Backup created at ${backupPath}`)
} catch (error) {
  rmSync(temporaryPath, { recursive: true, force: true })
  throw error
}

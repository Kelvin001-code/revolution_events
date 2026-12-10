import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { test } from 'node:test'

const scriptPath = path.resolve('scripts/backup-data.js')

test('data backup requires an external destination and copies the runtime data', () => {
  const testDirectory = mkdtempSync(path.join(os.tmpdir(), 'revolution-backup-test-'))
  const dataDirectory = path.join(testDirectory, 'data')
  const backupDirectory = path.join(testDirectory, 'secure-backups')
  mkdirSync(path.join(dataDirectory, 'media'), { recursive: true })
  writeFileSync(path.join(dataDirectory, 'revolution-events.sqlite'), 'test database')
  writeFileSync(path.join(dataDirectory, 'media', 'image.webp'), 'test image')

  try {
    const unsafeResult = spawnSync(process.execPath, [scriptPath], {
      cwd: process.cwd(),
      env: { ...process.env, DATA_DIR: dataDirectory, BACKUP_DIR: path.join(dataDirectory, 'backup') },
      encoding: 'utf8',
    })
    assert.notEqual(unsafeResult.status, 0)
    assert.match(unsafeResult.stderr, /BACKUP_DIR must be outside DATA_DIR/)

    const backupResult = spawnSync(process.execPath, [scriptPath], {
      cwd: process.cwd(),
      env: { ...process.env, DATA_DIR: dataDirectory, BACKUP_DIR: backupDirectory },
      encoding: 'utf8',
    })
    assert.equal(backupResult.status, 0, backupResult.stderr)
    const backupName = readdirSync(backupDirectory)[0]
    assert.match(backupName, /^revolution-events-/)
    const backupPath = path.join(backupDirectory, backupName)
    assert.equal(readFileSync(path.join(backupPath, 'revolution-events.sqlite'), 'utf8'), 'test database')
    assert.equal(readFileSync(path.join(backupPath, 'media', 'image.webp'), 'utf8'), 'test image')
  } finally {
    rmSync(testDirectory, { recursive: true, force: true })
  }
})

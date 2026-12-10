import 'dotenv/config'
import { randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline/promises'
import { stdin, stdout } from 'node:process'
import { initializeDatabase, getRow, run } from './database.js'
import { hashPassword, isStrongPassword } from './passwords.js'
import { primaryAdminEmail } from '../src/data/admin.js'

function readHiddenPassword() {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    throw new Error('Run this command in an interactive terminal so the password can be entered privately.')
  }

  return new Promise((resolve, reject) => {
    let password = ''
    stdout.write('Admin password (minimum 14 characters): ')
    stdin.setRawMode(true)
    stdin.setEncoding('utf8')
    stdin.resume()

    const cleanup = () => {
      stdin.setRawMode(false)
      stdin.pause()
      stdin.removeListener('data', onData)
    }

    const onData = (chunk) => {
      for (const character of chunk) {
        if (character === '\u0003') {
          cleanup()
          stdout.write('\n')
          reject(new Error('Administrator setup cancelled.'))
          return
        }
        if (character === '\r' || character === '\n') {
          cleanup()
          stdout.write('\n')
          resolve(password)
          return
        }
        if (character === '\u007f' || character === '\b') {
          password = password.slice(0, -1)
        } else if (character >= ' ') {
          password += character
        }
      }
    }

    stdin.on('data', onData)
  })
}

const prompts = createInterface({ input: stdin, output: stdout })

try {
  await initializeDatabase()
  const emailInput = await prompts.question(`Admin email [${primaryAdminEmail}]: `)
  const email = emailInput.trim().toLowerCase() || primaryAdminEmail
  prompts.close()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    throw new Error('Enter a valid email address.')
  }
  if (getRow('SELECT id FROM admins WHERE email = ?', [email])) {
    throw new Error('An administrator with that email already exists.')
  }

  const password = await readHiddenPassword()
  if (!isStrongPassword(password)) {
    throw new Error('Password must be between 14 and 128 characters.')
  }
  const passwordHash = await hashPassword(password)
  run(
    'INSERT INTO admins (id, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
    [randomUUID(), email, passwordHash, new Date().toISOString()],
  )
  stdout.write(`Administrator created: ${email}\n`)
} catch (error) {
  prompts.close()
  console.error(error.message)
  process.exitCode = 1
}

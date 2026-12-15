import { existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'

const root = process.cwd()
const args = process.argv.slice(2)
const command = args.shift()
const venvPython = process.platform === 'win32'
  ? path.join(root, '.venv', 'Scripts', 'python.exe')
  : path.join(root, '.venv', 'bin', 'python')

const commands = {
  api: ['-m', 'uvicorn', 'backend.app.main:app', '--host', '127.0.0.1', '--port', '8000', ...args],
  migrate: ['-m', 'alembic', '-c', 'backend/alembic.ini', ...args],
  admin: ['-m', 'backend.create_admin', ...args],
  test: ['-m', 'pytest', 'backend/tests', ...args],
}

if (!commands[command]) {
  console.error('Choose one of: api, migrate, admin, test.')
  process.exit(2)
}

let executable
let pythonArgs = commands[command]
if (existsSync(venvPython)) {
  executable = venvPython
} else if (process.env.PYTHON) {
  executable = process.env.PYTHON
} else if (process.platform === 'win32') {
  executable = 'py'
  pythonArgs = ['-3.12', ...pythonArgs]
} else {
  executable = 'python3'
}

const child = spawn(executable, pythonArgs, { cwd: root, stdio: 'inherit' })
child.on('error', (error) => {
  console.error(`Unable to start Python backend: ${error.message}`)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal)
  else process.exitCode = code ?? 1
})

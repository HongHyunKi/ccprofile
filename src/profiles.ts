import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

type Json = Record<string, unknown>

const ROOT = join(homedir(), '.ccprofile')
const PROFILES = join(ROOT, 'profiles')
const CURRENT = join(ROOT, 'current')
const RESERVED = ['default', 'add', 'rm', 'init', 'help']

const AUTH_ENV = ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDE_CODE_OAUTH_TOKEN']

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export const profileDir = (name: string): string => join(PROFILES, name)

/** The user's own CLAUDE_CONFIG_DIR when they had one, otherwise undefined. */
function customDefaultDir(): string | undefined {
  const { CCPROFILE_DEFAULT_DIR, CLAUDE_CONFIG_DIR } = process.env
  if (CCPROFILE_DEFAULT_DIR) return CCPROFILE_DEFAULT_DIR
  return CLAUDE_CONFIG_DIR?.startsWith(PROFILES) ? undefined : CLAUDE_CONFIG_DIR || undefined
}

const configDir = (name: string): string =>
  name === 'default' ? (customDefaultDir() ?? join(homedir(), '.claude')) : profileDir(name)

// Claude Code keeps .claude.json beside ~/.claude, but inside a custom config directory.
function stateFile(name: string): string {
  if (name !== 'default') return join(profileDir(name), '.claude.json')
  return join(customDefaultDir() ?? homedir(), '.claude.json')
}

function readJson(file: string): Json {
  if (!existsSync(file)) return {}
  const value: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isObject(value)) throw new Error(`${file} is not a JSON object`)
  return value
}

export function listProfiles(): string[] {
  if (!existsSync(PROFILES)) return ['default']
  const names = readdirSync(PROFILES, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
  // Oldest first, so adding an account does not change the others' sprites.
  const created = (name: string): number => statSync(profileDir(name)).birthtimeMs
  return ['default', ...names.sort((a, b) => created(a) - created(b) || a.localeCompare(b))]
}

export function currentProfile(): string {
  const name = existsSync(CURRENT) ? readFileSync(CURRENT, 'utf8').trim() : ''
  return listProfiles().includes(name) ? name : 'default'
}

export function setCurrent(name: string): void {
  mkdirSync(ROOT, { recursive: true, mode: 0o700 })
  writeFileSync(CURRENT, `${name}\n`)
}

export function profileEmail(name: string): string {
  try {
    const account = readJson(stateFile(name)).oauthAccount
    return isObject(account) && typeof account.emailAddress === 'string'
      ? account.emailAddress
      : '-'
  } catch {
    return '-'
  }
}

/** Creates the profile if needed. Returns whether it is new. */
export function createProfile(name: string): boolean {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(name) || RESERVED.includes(name)) {
    throw new Error(
      `Invalid name. Use letters, numbers, - and _ (not ${RESERVED.join(', ')}).`
    )
  }
  if (listProfiles().includes(name)) return false
  // macOS disks ignore case, but Claude Code's Keychain entry depends on the exact path.
  const clash = listProfiles().find((other) => other.toLowerCase() === name.toLowerCase())
  if (clash) throw new Error(`Profile '${clash}' already exists.`)
  mkdirSync(profileDir(name), { recursive: true, mode: 0o700 })
  return true
}

// Windows ends a junction's target with a separator.
const linkTarget = (link: string): string => readlinkSync(link).replace(/[\\/]$/, '')

/** Links the original account's skills that the profile does not have yet, and drops links to deleted ones. */
export function linkSkills(name: string): void {
  const source = join(configDir('default'), 'skills')
  if (name === 'default') return
  const target = join(profileDir(name), 'skills')
  if (existsSync(target)) {
    for (const entry of readdirSync(target, { withFileTypes: true })) {
      const link = join(target, entry.name)
      // Only links made here: other broken links belong to the user.
      if (entry.isSymbolicLink() && !existsSync(link) && linkTarget(link) === join(source, entry.name)) {
        unlinkSync(link)
      }
    }
  }
  if (!existsSync(source)) return
  mkdirSync(target, { recursive: true })
  for (const skill of readdirSync(source)) {
    // Claude Code syncs `synced` per account.
    if (skill.startsWith('.') || skill === 'synced') continue
    // existsSync is also false for a link that points to itself, where statSync throws.
    if (!existsSync(join(source, skill)) || !statSync(join(source, skill)).isDirectory()) continue
    try {
      // Windows needs no administrator rights for a junction. Other systems ignore the type.
      symlinkSync(join(source, skill), join(target, skill), 'junction')
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
}

export function deleteProfile(name: string): void {
  rmSync(profileDir(name), { recursive: true })
}

/** Credentials Claude Code would use instead of the selected profile's login. */
export function authOverrides(name: string): string[] {
  const found = AUTH_ENV.filter(
    // The shell hook sets this one aside for profiles.
    (key) => process.env[key] && !(key === 'CLAUDE_CODE_OAUTH_TOKEN' && name !== 'default')
  )
  try {
    const settings = readJson(join(configDir(name), 'settings.json'))
    if (settings.apiKeyHelper) found.push('apiKeyHelper in settings.json')
    const env = isObject(settings.env) ? settings.env : {}
    found.push(...AUTH_ENV.filter((key) => env[key]).map((key) => `${key} in settings.json`))
  } catch {
    // Claude Code reports a broken settings.json itself.
  }
  return found
}

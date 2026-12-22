#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { emitKeypressEvents, type Key } from 'node:readline'
import { createInterface } from 'node:readline/promises'
import {
  authOverrides,
  createProfile,
  currentProfile,
  deleteProfile,
  linkSkills,
  listProfiles,
  profileDir,
  setCurrent
} from './profiles.js'
import { powershellHook, zshHook } from './shell.js'
import { list, menu, switched } from './ui.js'

const HELP = `Usage:
  ccprofile              Pick an account (↑/↓ or j/k, Enter, q)
  ccprofile <name>       Switch to an account (your original one is "default")
  ccprofile add <name>   Add an account and log in, or log in again
  ccprofile rm <name>    Log out and delete an account's profile and conversations
  ccprofile init <shell> Print the shell hook (zsh or powershell)
`

const windows = process.platform === 'win32'
const HOOKS: Record<string, string> = { zsh: zshHook, powershell: powershellHook }

const warn = (message: string): void => console.error(`! ${message}`)

function requireProfile(name: string | undefined): string {
  if (!name || !listProfiles().includes(name)) {
    throw new Error(`No profile '${name ?? ''}'. Add it with: ccprofile add <name>`)
  }
  return name
}

function claude(name: string, ...args: string[]): void {
  const env: NodeJS.ProcessEnv = { ...process.env, CLAUDE_CONFIG_DIR: profileDir(name) }
  // npm installs claude as claude.cmd, which only cmd.exe can run. Without this variable,
  // cmd.exe would prefer a claude.cmd in the current folder.
  if (windows) env.NoDefaultCurrentDirectoryInExePath = '1'
  const { error, status } = windows
    ? spawnSync(['claude', ...args].join(' '), { stdio: 'inherit', env, shell: true })
    : spawnSync('claude', args, { stdio: 'inherit', env })
  if (error) throw new Error(`Could not run claude: ${error.message}`)
  if (status !== 0) throw new Error(`claude ${args.join(' ')} did not finish.`)
}

function use(name: string): void {
  setCurrent(name)
  console.log(switched(name))
  for (const source of authOverrides(name)) warn(`${source} takes priority over this login.`)
  if (!process.env.CCPROFILE_HOOK) {
    const line = windows
      ? '$PROFILE: Invoke-Expression (ccprofile init powershell | Out-String)'
      : '~/.zshrc: eval "$(ccprofile init zsh)"'
    warn(`The shell hook is not loaded. Add to ${line}`)
  }
  try {
    linkSkills(name)
  } catch (error) {
    warn(`Could not link skills: ${(error as Error).message}`)
  }
}

function add(name: string): void {
  const isNew = createProfile(name)
  try {
    claude(name, 'auth', 'login')
  } catch (error) {
    if (isNew) deleteProfile(name)
    throw error
  }
  use(name)
}

async function remove(name: string): Promise<void> {
  if (name === 'default') throw new Error('The default account cannot be removed.')
  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await prompt.question(`Log out and delete '${name}', including its conversation history? [y/N] `)
  prompt.close()
  if (answer.trim().toLowerCase() !== 'y') return
  const wasCurrent = currentProfile() === name
  claude(name, 'auth', 'logout')
  deleteProfile(name)
  if (wasCurrent) use('default')
}

function pick(): void {
  const names = listProfiles()
  const { stdin, stdout } = process
  if (!stdin.isTTY || !stdout.isTTY) {
    console.log(list())
    return
  }
  let index = names.indexOf(currentProfile())
  let height = 0
  const clear = (): string => (height ? `\x1b[${height}A\x1b[J` : '')
  const draw = (): void => {
    const lines = menu(index)
    // Line wrap is off while drawing, so a narrow window cannot shift the rows.
    stdout.write(`${clear()}\x1b[?25l\x1b[?7l${lines.join('\n')}\n\x1b[?7h`)
    height = lines.length
  }
  const onKey = (_: string | undefined, key: Key): void => {
    const chosen = key.name === 'return' || key.name === 'enter'
    if (key.name === 'up' || key.name === 'k') index = (index || names.length) - 1
    else if (key.name === 'down' || key.name === 'j') index = (index + 1) % names.length
    else if (chosen || ['q', 'escape'].includes(key.name ?? '') || (key.ctrl && key.name === 'c')) {
      stdin.off('keypress', onKey).setRawMode(false).pause()
      stdout.write(`${clear()}\x1b[?25h`)
      if (chosen) run(() => use(names[index]!))
      return
    } else return
    draw()
  }
  emitKeypressEvents(stdin)
  stdin.setRawMode(true).on('keypress', onKey)
  draw()
}

async function main([command, arg]: string[]): Promise<void> {
  if (command === undefined) pick()
  else if (command === 'add') add(arg ?? '')
  else if (command === 'rm') await remove(requireProfile(arg))
  else if (command === 'init') {
    const hook = arg && Object.hasOwn(HOOKS, arg) ? HOOKS[arg] : undefined
    if (!hook) throw new Error('Supported shells: ccprofile init zsh, ccprofile init powershell')
    process.stdout.write(hook)
  } else if (['help', '-h', '--help'].includes(command)) process.stdout.write(HELP)
  else use(requireProfile(command))
}

async function run(task: () => void | Promise<void>): Promise<void> {
  try {
    await task()
  } catch (error) {
    console.error(`ccprofile: ${(error as Error).message}`)
    process.exitCode = 1
  }
}

await run(() => main(process.argv.slice(2)))

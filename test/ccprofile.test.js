import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { beforeEach, test } from 'node:test'

const cli = resolve('dist/cli.js')
const windows = process.platform === 'win32'
const fakeClaude = `#!/usr/bin/env node
const fs = require('fs'), path = require('path')
const { CLAUDE_CONFIG_DIR: dir, CLAUDE_CODE_OAUTH_TOKEN: token, FAIL_LOGIN } = process.env
const command = process.argv.slice(2).join(' ')
if (command === 'auth login') {
  if (FAIL_LOGIN) process.exit(1)
  const file = path.join(dir, '.claude.json')
  const state = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {}
  state.oauthAccount = { emailAddress: path.basename(dir) + '@example.com' }
  fs.writeFileSync(file, JSON.stringify(state))
} else if (command === 'auth logout') console.log('logout ' + dir)
else console.log('RUN dir=' + (dir || 'none') + ' token=' + (token || 'none'))
`

let home
let env
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'ccprofile-')))
  mkdirSync(join(home, 'bin'))
  mkdirSync(join(home, '.claude'))
  writeFileSync(join(home, 'bin/claude'), fakeClaude)
  chmodSync(join(home, 'bin/claude'), 0o755)
  if (windows) {
    // The same launchers npm creates.
    writeFileSync(join(home, 'bin/claude.cmd'), '@node "%~dp0claude" %*\r\n')
    writeFileSync(join(home, 'bin/ccprofile.cmd'), `@node "${cli}" %*\r\n`)
  } else {
    chmodSync(cli, 0o755)
    symlinkSync(cli, join(home, 'bin/ccprofile'))
  }
  writeFileSync(join(home, '.zshrc'), 'eval "$(command ccprofile init zsh)"\n')
  env = { HOME: home, PATH: `${home}/bin:${dirname(process.execPath)}:/usr/bin:/bin`, TERM: 'xterm' }
  if (windows) {
    const system = Object.entries(process.env).filter(([name]) => !/^(path$|claude|anthropic|ccprofile)/i.test(name))
    env = { ...Object.fromEntries(system), USERPROFILE: home, PATH: `${home}\\bin;${process.env.PATH}` }
  }
})

const run = (args, options = {}) =>
  spawnSync(process.execPath, [cli, ...args], {
    encoding: 'utf8',
    input: options.input ?? '',
    env: { ...env, ...options.env }
  })
const profile = (name) => join(home, '.ccprofile/profiles', name)
const shell = (script, extra = {}) => {
  const result = spawnSync('zsh', ['-i'], { encoding: 'utf8', input: script, env: { ...env, ...extra } })
  assert.equal(result.error, undefined)
  return result.stdout.split('\n').filter((line) => line.startsWith('RUN'))
}

// Every path under the original account with its content, to prove nothing is written there.
const original = () =>
  ['.claude', '.claude.json'].flatMap((root) => {
    const path = join(home, root)
    if (!lstatSync(path).isDirectory()) return [[root, readFileSync(path, 'utf8')]]
    return readdirSync(path, { recursive: true })
      .sort()
      .map((entry) => {
        const file = join(path, entry)
        return [entry, lstatSync(file).isFile() ? readFileSync(file, 'utf8') : 'dir']
      })
  })

test('accounts start without the original data and the original account is never written to', () => {
  writeFileSync(
    join(home, '.claude.json'),
    '{"oauthAccount":{"emailAddress":"me@example.com"},"mcpServers":{"mine":{}}}'
  )
  mkdirSync(join(home, '.claude/projects'))
  writeFileSync(join(home, '.claude/projects/chat.jsonl'), 'history')
  const before = original()

  const result = run(['add', 'work'])
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(readdirSync(profile('work')), ['.claude.json'])
  assert.deepEqual(JSON.parse(readFileSync(join(profile('work'), '.claude.json'), 'utf8')), {
    oauthAccount: { emailAddress: 'work@example.com' }
  })
  const list = run([]).stdout
  assert.match(list, /  default +me@example\.com/)
  assert.match(list, /● work +work@example\.com/)

  run(['default'])
  run(['work'])
  run(['rm', 'work'], { input: 'y\n' })
  assert.deepEqual(original(), before)
})

test('rejects bad names and cleans up after a failed login', () => {
  for (const name of ['', '../x', '.hidden', 'default', 'add', 'a b']) {
    assert.equal(run(['add', name]).status, 1, name)
  }
  assert.equal(run(['add', 'work'], { env: { FAIL_LOGIN: '1' } }).status, 1)
  assert.equal(existsSync(profile('work')), false)
  run(['add', 'work'])
  assert.equal(run(['add', 'Work']).status, 1)
  assert.equal(run(['add', 'work'], { env: { FAIL_LOGIN: '1' } }).status, 1)
  assert.equal(existsSync(profile('work')), true)
  assert.equal(run(['nope']).status, 1)
  assert.match(run(['init', 'constructor']).stderr, /Supported shells/)
})

test('accounts keep their order when another is added', () => {
  for (const name of ['work', 'client', 'lab']) run(['add', name])
  const names = run([]).stdout.trim().split('\n').map((line) => line.replace('●', '').trim().split(' ')[0])
  assert.deepEqual(names, ['default', 'work', 'client', 'lab'])
})

test('rm asks first, logs out and returns to default', () => {
  run(['add', 'work'])
  run(['rm', 'work'], { input: 'n\n' })
  assert.equal(existsSync(profile('work')), true)
  const result = run(['rm', 'work'], { input: 'y\n' })
  assert.ok(result.stdout.includes(`logout ${profile('work')}`))
  assert.equal(existsSync(profile('work')), false)
  assert.match(run([]).stdout, /● default/)
  assert.equal(run(['rm', 'default']).status, 1)
})

test('warns about credentials that outrank the login', () => {
  run(['add', 'work'])
  writeFileSync(join(profile('work'), 'settings.json'), '{"apiKeyHelper":"x"}')
  const { stderr } = run(['work'], { env: { ANTHROPIC_API_KEY: 'k' } })
  assert.match(stderr, /ANTHROPIC_API_KEY takes priority/)
  assert.match(stderr, /apiKeyHelper in settings\.json/)
  assert.match(stderr, /hook is not loaded/)
})

test('zsh follows switches and restores the original environment', { skip: windows }, () => {
  run(['add', 'work'])
  run(['default'])
  const work = `RUN dir=${profile('work')} token=none`
  const script = `claude
ccprofile work && claude
echo default > ~/.ccprofile/current
claude
echo work > ~/.ccprofile/current
claude
ccprofile default; claude
`
  const none = 'RUN dir=none token=none'
  assert.deepEqual(shell(script), [none, work, none, work, none])
  const own = `RUN dir=${home}/own token=tok`
  assert.deepEqual(
    shell(script, { CLAUDE_CONFIG_DIR: `${home}/own`, CLAUDE_CODE_OAUTH_TOKEN: 'tok' }),
    [own, work, own, work, own]
  )
})

test('apps reading the login shell environment still see the original account', { skip: windows }, () => {
  run(['add', 'work'])
  const read = (extra = {}) =>
    spawnSync('zsh', ['-ilc', 'echo "RUN dir=${CLAUDE_CONFIG_DIR:-none}"'], {
      encoding: 'utf8',
      env: { ...env, ...extra }
    }).stdout.trim()
  assert.equal(read(), 'RUN dir=none')
  assert.equal(read({ CLAUDE_CONFIG_DIR: `${home}/own` }), `RUN dir=${home}/own`)
})

test('omc sessions ignore the account the tmux server was started with', { skip: windows }, () => {
  run(['add', 'work'])
  // omc runs this in a tmux pane: the server's old environment, then ~/.zshrc, then claude.
  const pane = (server) =>
    spawnSync('zsh', ['-c', '. ~/.zshrc; claude'], {
      encoding: 'utf8',
      env: { ...env, TMUX: 'server', ...server }
    }).stdout.trim()
  assert.equal(pane({ CLAUDE_CODE_OAUTH_TOKEN: 'tok' }), `RUN dir=${profile('work')} token=none`)
  run(['default'])
  const stale = { CLAUDE_CONFIG_DIR: profile('work'), CCPROFILE_DEFAULT_DIR: `${home}/own` }
  assert.equal(pane(stale), 'RUN dir=none token=none')
})

test('switching links missing skills and rm keeps the originals', () => {
  const skill = (root, name, text) => {
    mkdirSync(join(root, name), { recursive: true })
    writeFileSync(join(root, name, 'SKILL.md'), text)
  }
  const source = join(home, '.claude/skills')
  const target = join(profile('work'), 'skills')
  const read = (name) => readFileSync(join(target, name, 'SKILL.md'), 'utf8')
  writeFileSync(join(home, '.claude.json'), '{}')
  skill(source, 'one', 'one')
  skill(source, 'synced', 'account')
  skill(source, '.trash', 'old')
  // Installers link skills with relative paths.
  skill(join(home, '.agents/skills'), 'linked', 'linked')
  symlinkSync('../../.agents/skills/linked', join(source, 'linked'))

  // A link to itself and a loose file are not skills, and must not stop the others.
  symlinkSync('loop', join(source, 'loop'))
  writeFileSync(join(source, 'notes.md'), 'notes')

  run(['add', 'work'])
  assert.deepEqual(readdirSync(target).sort(), ['linked', 'one'])
  assert.equal(read('linked'), 'linked')

  skill(source, 'two', 'two')
  skill(source, 'mine', 'original')
  skill(target, 'mine', 'work')
  const before = original()
  const result = run(['work'])
  assert.equal(result.status, 0, result.stderr)
  assert.doesNotMatch(result.stderr, /link skills/)
  assert.equal(read('two'), 'two')
  assert.equal(read('mine'), 'work')

  run(['rm', 'work'], { input: 'y\n' })
  assert.equal(existsSync(profile('work')), false)
  assert.deepEqual(original(), before)
})

test('switching drops links to deleted skills only', () => {
  const source = join(home, '.claude/skills')
  const target = join(profile('work'), 'skills')
  for (const name of ['kept', 'gone']) mkdirSync(join(source, name), { recursive: true })
  mkdirSync(join(home, '.agents/skills/linked'), { recursive: true })
  symlinkSync('../../.agents/skills/linked', join(source, 'linked'))
  run(['add', 'work'])
  assert.deepEqual(readdirSync(target).sort(), ['gone', 'kept', 'linked'])

  mkdirSync(join(target, 'mine'))
  symlinkSync(join(home, 'elsewhere'), join(target, 'other'))
  rmSync(join(source, 'gone'), { recursive: true })
  // The original account's own link breaks: it must not be linked again.
  rmSync(join(home, '.agents'), { recursive: true })
  run(['work'])
  assert.deepEqual(readdirSync(target).sort(), ['kept', 'mine', 'other'])

  rmSync(source, { recursive: true })
  const result = run(['work'])
  assert.equal(result.status, 0, result.stderr)
  assert.doesNotMatch(result.stderr, /link skills/)
  assert.deepEqual(readdirSync(target).sort(), ['mine', 'other'])
})

// CI must run these, so a missing shell only skips them on a developer's machine.
const missing = (command, args) => !process.env.CI && spawnSync(command, args).error !== undefined
const loadHook = 'Invoke-Expression (ccprofile init powershell | Out-String)'

for (const powershell of windows ? ['pwsh', 'powershell'] : ['pwsh']) {
  test(`${powershell} follows switches and restores the original environment`, { skip: missing(powershell, ['-v']) }, () => {
    run(['add', 'work'])
    const current = join(home, '.ccprofile/current')
    // PowerShell calls PSConsoleHostReadLine for each line you type; stand in for PSReadLine.
    const script = `
function global:PSConsoleHostReadLine { 'typed' }
${loadHook}
${loadHook}
# Reloading a profile that imports PSReadLine puts its function back.
function global:PSConsoleHostReadLine { 'typed' }
${loadHook}
claude
ccprofile work; claude
Set-Content -LiteralPath '${current}' default
"RUN $(PSConsoleHostReadLine)"; claude
Set-Content -LiteralPath '${current}' work
"RUN $(PSConsoleHostReadLine)"; claude
ccprofile default; claude
"RUN ok=$?"
ccprofile nope 2>$null
"RUN ok=$? code=$LASTEXITCODE"
"RUN $((ccprofile -h)[0])"
`
    const shell = (extra = {}) => {
      const result = spawnSync(powershell, ['-NoProfile', '-NonInteractive', '-Command', script], {
        encoding: 'utf8',
        env: { ...env, ...extra }
      })
      assert.equal(result.error, undefined)
      assert.equal(result.stderr, '')
      return result.stdout.split(/\r?\n/).filter((line) => line.startsWith('RUN'))
    }
    const work = `RUN dir=${profile('work')} token=none`
    const expected = (own) => [own, work, 'RUN typed', own, 'RUN typed', work, own, 'RUN ok=True', 'RUN ok=False code=1', 'RUN Usage:']
    run(['default'])
    assert.deepEqual(shell(), expected('RUN dir=none token=none'))
    run(['default'])
    const own = join(home, 'own')
    assert.deepEqual(
      shell({ CLAUDE_CONFIG_DIR: own, CLAUDE_CODE_OAUTH_TOKEN: 'tok' }),
      expected(`RUN dir=${own} token=tok`)
    )
  })
}

test(
  'an open PowerShell terminal follows switches and shows the picker',
  { skip: windows || missing('pwsh', ['-v']) || missing('tmux', ['-V']) },
  async () => {
    run(['add', 'work'])
    run(['default'])
    const config = join(home, '.config/powershell')
    mkdirSync(config, { recursive: true })
    writeFileSync(join(config, 'Microsoft.PowerShell_profile.ps1'), `Import-Module PSReadLine\n${loadHook}\n`)
    const tmux = (...args) =>
      spawnSync('tmux', ['-S', join(home, 'tmux'), '-f', '/dev/null', ...args], {
        encoding: 'utf8',
        env: { ...process.env, ...env, LC_ALL: 'C.UTF-8', XDG_CONFIG_HOME: join(home, '.config') }
      })
    const until = async (text) => {
      for (let i = 0; i < 150; i++) {
        const screen = tmux('capture-pane', '-p', '-J', '-t', 'test').stdout
        if (screen.includes(text)) return
        await new Promise((done) => setTimeout(done, 200))
      }
      assert.fail(`'${text}' did not appear:\n${tmux('capture-pane', '-p', '-J', '-t', 'test').stdout}`)
    }
    try {
      const started = tmux('new-session', '-d', '-s', 'test', '-x', '200', '-y', '40', 'pwsh -NoLogo')
      assert.equal(started.status, 0, started.stderr)
      await until('PS ')
      tmux('send-keys', '-t', 'test', '. $PROFILE; "re" + "loaded"', 'Enter')
      await until('reloaded')
      // The terminal is already waiting at its prompt when another one switches.
      run(['work'])
      tmux('send-keys', '-t', 'test', 'claude', 'Enter')
      await until(`RUN dir=${profile('work')} token=none`)
      tmux('send-keys', '-t', 'test', 'ccprofile', 'Enter')
      await until('▶')
      tmux('send-keys', '-t', 'test', 'Up')
      tmux('send-keys', '-t', 'test', 'Enter')
      await until('switched to default')
      tmux('send-keys', '-t', 'test', 'claude', 'Enter')
      await until('RUN dir=none token=none')
    } finally {
      tmux('kill-server')
    }
  }
)

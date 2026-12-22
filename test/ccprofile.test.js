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
const fakeClaude = `#!/bin/sh
case "$1 $2" in
  "auth login")
    [ -n "$FAIL_LOGIN" ] && exit 1
    node -e '
      const fs = require("fs"), dir = process.env.CLAUDE_CONFIG_DIR, f = dir + "/.claude.json"
      const s = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : {}
      s.oauthAccount = { emailAddress: require("path").basename(dir) + "@example.com" }
      fs.writeFileSync(f, JSON.stringify(s))' ;;
  "auth logout") echo "logout $CLAUDE_CONFIG_DIR" ;;
  *) echo "RUN dir=\${CLAUDE_CONFIG_DIR:-none} token=\${CLAUDE_CODE_OAUTH_TOKEN:-none}" ;;
esac
`

let home
let env
beforeEach(() => {
  home = realpathSync(mkdtempSync(join(tmpdir(), 'ccprofile-')))
  mkdirSync(join(home, 'bin'))
  mkdirSync(join(home, '.claude'))
  writeFileSync(join(home, 'bin/claude'), fakeClaude)
  chmodSync(join(home, 'bin/claude'), 0o755)
  chmodSync(cli, 0o755)
  symlinkSync(cli, join(home, 'bin/ccprofile'))
  writeFileSync(join(home, '.zshrc'), 'eval "$(command ccprofile init zsh)"\n')
  env = { HOME: home, PATH: `${home}/bin:${dirname(process.execPath)}:/usr/bin:/bin`, TERM: 'xterm' }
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
  assert.match(result.stdout, new RegExp(`logout ${profile('work')}`))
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

test('zsh follows switches and restores the original environment', () => {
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

test('apps reading the login shell environment still see the original account', () => {
  run(['add', 'work'])
  const read = (extra = {}) =>
    spawnSync('zsh', ['-ilc', 'echo "RUN dir=${CLAUDE_CONFIG_DIR:-none}"'], {
      encoding: 'utf8',
      env: { ...env, ...extra }
    }).stdout.trim()
  assert.equal(read(), 'RUN dir=none')
  assert.equal(read({ CLAUDE_CONFIG_DIR: `${home}/own` }), `RUN dir=${home}/own`)
})

test('omc sessions ignore the account the tmux server was started with', () => {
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

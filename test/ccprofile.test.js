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

test('accounts start empty and the original account is never written to', () => {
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

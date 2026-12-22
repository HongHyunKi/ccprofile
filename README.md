# ccprofile

**English** | [한국어](README.ko.md) | [日本語](README.ja.md)

Switch Claude Code accounts from your terminal, without logging out.

ccprofile uses only `CLAUDE_CONFIG_DIR`, the [documented way](https://code.claude.com/docs/en/authentication#log-in-with-multiple-accounts) to stay signed in to several accounts. Claude Code handles every login itself. ccprofile never reads or copies your login tokens.

<img src="assets/demo.png" width="458" alt="ccprofile showing four accounts as pixel-art characters, with the work account selected">

It is meant for keeping separate accounts apart, such as work and personal. This is an unofficial project, not affiliated with Anthropic.

## Install

Requires zsh on macOS or Linux, or PowerShell on Windows (experimental), plus Node.js 22 or later and Claude Code.

```sh
npm install -g ccprofile-cli
echo 'eval "$(ccprofile init zsh)"' >> ~/.zshrc
source ~/.zshrc
```

On Windows, install it and open your PowerShell profile:

```powershell
npm install -g ccprofile-cli
if (!(Test-Path $PROFILE)) { New-Item -ItemType File -Path $PROFILE -Force }
notepad $PROFILE
```

Add this line at the end, save, and open a new terminal:

```powershell
Invoke-Expression (ccprofile init powershell | Out-String)
```

Windows support is experimental: it passes automated tests but has not been tried with real accounts. Please [report problems](https://github.com/HongHyunKi/ccprofile/issues). CMD and Git Bash are not supported. If PowerShell refuses to run scripts, see [execution policies](https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_execution_policies).

## Use

| Command | What it does |
|---|---|
| `ccprofile` | Pick an account with ↑/↓ and Enter |
| `ccprofile work` | Switch to `work` |
| `ccprofile default` | Switch back to your original account |
| `ccprofile add work` | Add an account and log in, or log in again |
| `ccprofile rm work` | Log out and delete the profile, including its conversations |

Set `NO_COLOR=1` for plain text without pixel art.

Then run `claude` as usual. Terminals that are already open use the new account from their next command. Run `/status` in Claude Code to check which account is active.

A running session keeps its account. Quit and start `claude` again to use the new one. `claude --continue` and `/resume` only show conversations from the active account.

## What stays separate

Everything except skills. Each added account gets its own folder in `~/.ccprofile/profiles`, and Claude Code keeps that account's login, conversations, settings, MCP servers and plugins there.

Your original account does not change. ccprofile never writes to `~/.claude` or `~/.claude.json`, and `default` runs Claude Code exactly as before.

Skills in `~/.claude/skills` are shared: each time you switch to an added account, ccprofile links the ones it does not have yet and removes links to skills you deleted. Editing a shared skill changes it for every account. To keep a skill to one account, put it only in `~/.ccprofile/profiles/<name>/skills`. Skills that come from plugins or that Claude Code syncs for an account are not shared.

## Limits

- `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and `apiKeyHelper` take priority over any login. ccprofile warns you when one is set.
- `CLAUDE_CODE_OAUTH_TOKEN` is unset in your shell while an added account is active, and restored when you switch back to `default`.
- Apps that choose an account themselves, such as Orca, can be overridden by ccprofile in their terminals. Use `ccprofile default` there.
- The selection applies to commands you type, not to `~/.zshrc` itself. Apps that read your environment from a login shell (Orca, editors) keep seeing your original account. In PowerShell, the selection also applies when your profile loads.

## Uninstall

Run `ccprofile rm <name>` for each account, remove the `eval` line from `~/.zshrc` (or the `Invoke-Expression` line from `$PROFILE`), then run `npm uninstall -g ccprofile-cli`.

## Development

```sh
npm install
npm test   # needs zsh on macOS and Linux
```

## License

MIT

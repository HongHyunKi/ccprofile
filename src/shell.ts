// The CLI cannot change its parent shell, so this hook applies the selection.
// It runs before every command, which is how already-open terminals follow a switch.
// It does not run when an interactive shell loads ~/.zshrc: apps such as Orca and editors
// read your environment through `zsh -ilc`, and would take the profile for your own ~/.claude.
// A non-interactive shell never reaches preexec, so it syncs on load. omc starts claude that
// way in tmux, whose server keeps the account variables of the terminal that started it. omc
// exports its caller's variables after ~/.zshrc, so the server's CCPROFILE_DEFAULT_DIR is
// stale at best.
export const zshHook = String.raw`_ccprofile_sync() {
  local root="$HOME/.ccprofile" name=''
  [[ -r "$root/current" ]] && name=$(<"$root/current")
  if [[ -n "$name" && -d "$root/profiles/$name" ]]; then
    if [[ -n "$CLAUDE_CONFIG_DIR" && "$CLAUDE_CONFIG_DIR" != "$root/profiles/"* ]]; then
      export CCPROFILE_DEFAULT_DIR="$CLAUDE_CONFIG_DIR"
    fi
    export CLAUDE_CONFIG_DIR="$root/profiles/$name"
    # This token outranks the profile's login, so set it aside until default is selected.
    if [[ -n "$CLAUDE_CODE_OAUTH_TOKEN" ]]; then
      typeset -g _ccprofile_oauth_token="$CLAUDE_CODE_OAUTH_TOKEN"
      unset CLAUDE_CODE_OAUTH_TOKEN
    fi
  elif [[ "$CLAUDE_CONFIG_DIR" == "$root/profiles/"* ]]; then
    if [[ -n "$CCPROFILE_DEFAULT_DIR" ]]; then
      export CLAUDE_CONFIG_DIR="$CCPROFILE_DEFAULT_DIR"
    else
      unset CLAUDE_CONFIG_DIR
    fi
    unset CCPROFILE_DEFAULT_DIR
    if [[ -n "$_ccprofile_oauth_token" ]]; then
      export CLAUDE_CODE_OAUTH_TOKEN="$_ccprofile_oauth_token"
      unset _ccprofile_oauth_token
    fi
  fi
}

ccprofile() {
  CCPROFILE_HOOK=1 command ccprofile "$@"
  local code=$?
  _ccprofile_sync
  return $code
}

autoload -Uz add-zsh-hook
add-zsh-hook preexec _ccprofile_sync
if [[ ! -o interactive ]]; then
  [[ -n "$TMUX" ]] && unset CCPROFILE_DEFAULT_DIR
  _ccprofile_sync
fi
`

// PowerShell has no preexec. It calls PSConsoleHostReadLine for every line you type, so
// syncing after it returns has the same effect. The profile also syncs on load, for shells
// that never read a line, such as `pwsh -Command claude`.
// ASCII only: Windows PowerShell decodes this output with the console's legacy code page.
export const powershellHook = String.raw`function global:_ccprofile_sync {
  $userHome = if ($env:USERPROFILE) { $env:USERPROFILE } else { $HOME }
  $root = Join-Path $userHome '.ccprofile'
  $profiles = Join-Path $root 'profiles'
  $current = Join-Path $root 'current'
  $name = ''
  if (Test-Path -LiteralPath $current) { $name = "$(Get-Content -LiteralPath $current -TotalCount 1)".Trim() }
  $prefix = $profiles + [IO.Path]::DirectorySeparatorChar
  $inProfile = "$env:CLAUDE_CONFIG_DIR".StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)
  if ($name -and (Test-Path -LiteralPath (Join-Path $profiles $name) -PathType Container)) {
    if ($env:CLAUDE_CONFIG_DIR -and -not $inProfile) { $env:CCPROFILE_DEFAULT_DIR = $env:CLAUDE_CONFIG_DIR }
    $env:CLAUDE_CONFIG_DIR = Join-Path $profiles $name
    # This token outranks the profile's login, so set it aside until default is selected.
    if ($env:CLAUDE_CODE_OAUTH_TOKEN) {
      $global:_ccprofile_oauth_token = $env:CLAUDE_CODE_OAUTH_TOKEN
      $env:CLAUDE_CODE_OAUTH_TOKEN = $null
    }
  } elseif ($inProfile) {
    $env:CLAUDE_CONFIG_DIR = $env:CCPROFILE_DEFAULT_DIR
    $env:CCPROFILE_DEFAULT_DIR = $null
    if (Test-Path variable:global:_ccprofile_oauth_token) {
      $env:CLAUDE_CODE_OAUTH_TOKEN = $global:_ccprofile_oauth_token
      Remove-Variable -Scope Global _ccprofile_oauth_token
    }
  }
}

function global:ccprofile {
  [CmdletBinding()]
  param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Arguments = @())
  $env:CCPROFILE_HOOK = '1'
  try { & (Get-Command ccprofile -CommandType Application | Select-Object -First 1) @Arguments }
  finally { $env:CCPROFILE_HOOK = $null }
  $code = $LASTEXITCODE
  _ccprofile_sync
  if ($code) {
    # The CLI already printed the error. This only sets $? so that && stops.
    $ErrorActionPreference = 'SilentlyContinue'
    $failure = New-Object Exception "ccprofile exited with code $code"
    $PSCmdlet.WriteError((New-Object Management.Automation.ErrorRecord $failure, 'ccprofile', 'NotSpecified', $null))
  }
}

# Reloading the profile must not wrap the wrapper, but importing PSReadLine again replaces
# it. So look at the current function, and let each wrapper keep the one it replaced.
if ("$function:PSConsoleHostReadLine" -notlike '*_ccprofile_sync*') {
  $_ccprofile_inner = $function:PSConsoleHostReadLine
  $function:global:PSConsoleHostReadLine = {
    $line = if ($_ccprofile_inner) { & $_ccprofile_inner } else { $Host.UI.ReadLine() }
    _ccprofile_sync
    $line
  }.GetNewClosure()
}
_ccprofile_sync
`

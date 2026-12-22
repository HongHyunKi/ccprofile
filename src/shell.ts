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

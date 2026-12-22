# ccprofile

[English](README.md) | **한국어** | [日本語](README.ja.md)

로그아웃하지 않고 터미널에서 Claude Code 계정을 전환하세요.

ccprofile은 여러 계정에 동시에 로그인해 두는 [공식 문서의 방법](https://code.claude.com/docs/en/authentication#log-in-with-multiple-accounts)인 `CLAUDE_CONFIG_DIR`만 사용합니다. 로그인은 모두 Claude Code가 직접 처리하며, ccprofile은 로그인 토큰을 읽거나 복사하지 않습니다.

<img src="assets/demo.png" width="458" alt="네 개의 계정을 도트 캐릭터로 보여주고 회사 계정을 선택한 ccprofile 화면">

회사 계정과 개인 계정처럼 서로 다른 계정을 분리해서 쓰기 위한 도구입니다. Anthropic과 관련 없는 비공식 프로젝트입니다.

## 설치

macOS 또는 Linux의 zsh, Node.js 22 이상, Claude Code가 필요합니다.

```sh
npm install -g ccprofile-cli
echo 'eval "$(ccprofile init zsh)"' >> ~/.zshrc
source ~/.zshrc
```

## 사용법

| 명령 | 동작 |
|---|---|
| `ccprofile` | ↑/↓와 Enter로 계정 선택 |
| `ccprofile work` | `work`로 전환 |
| `ccprofile default` | 원래 계정으로 복귀 |
| `ccprofile add work` | 계정을 추가하고 로그인, 이미 있으면 다시 로그인 |
| `ccprofile rm work` | 로그아웃하고 대화 기록을 포함한 프로필 삭제 |

도트 그림 없이 텍스트만 보려면 `NO_COLOR=1`을 설정하세요.

전환한 뒤에는 평소처럼 `claude`를 실행하면 됩니다. 이미 열려 있는 터미널도 다음 명령부터 새 계정을 사용합니다. 현재 계정은 Claude Code에서 `/status`로 확인할 수 있습니다.

실행 중인 세션의 계정은 바뀌지 않습니다. 새 계정을 쓰려면 종료한 뒤 `claude`를 다시 실행하세요. `claude --continue`와 `/resume`에는 현재 계정의 대화만 나옵니다.

## 분리되는 항목

전부 분리됩니다. 추가한 계정마다 `~/.ccprofile/profiles`에 폴더가 생기고, Claude Code가 그 계정의 로그인, 대화 기록, 설정, MCP 서버, 스킬, 플러그인을 그 안에 저장합니다.

원래 계정은 바뀌지 않습니다. ccprofile은 `~/.claude`와 `~/.claude.json`에 아무것도 쓰지 않으며, `default`에서는 Claude Code가 이전과 똑같이 동작합니다.

따라서 새 계정은 빈 상태로 시작합니다. 가져오고 싶은 것이 있으면 직접 복사하세요.

```sh
cp -R ~/.claude/skills ~/.ccprofile/profiles/work/
```

## 제한 사항

- `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `apiKeyHelper`는 모든 로그인보다 우선합니다. 설정되어 있으면 ccprofile이 경고합니다.
- 추가한 계정을 쓰는 동안에는 셸에서 `CLAUDE_CODE_OAUTH_TOKEN`이 해제되고, `default`로 돌아오면 복원됩니다.
- Orca처럼 계정을 직접 선택하는 앱의 터미널에서는 ccprofile의 선택이 앱의 선택을 덮어쓸 수 있습니다. 그곳에서는 `ccprofile default`를 사용하세요.
- 선택은 입력한 명령에 적용되고, `~/.zshrc`를 읽을 때는 적용되지 않습니다. 로그인 셸에서 환경을 읽는 앱(Orca, 에디터)은 계속 원래 계정을 봅니다.

## 제거

계정마다 `ccprofile rm <이름>`을 실행하고, `~/.zshrc`에서 `eval` 줄을 지운 뒤 `npm uninstall -g ccprofile-cli`를 실행하세요.

## 개발

```sh
npm install
npm test   # zsh 필요
```

## 라이선스

MIT

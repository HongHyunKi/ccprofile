# ccprofile

[English](README.md) | [한국어](README.ko.md) | **日本語**

ログアウトせずに、ターミナルから Claude Code のアカウントを切り替えられます。

ccprofile が使うのは `CLAUDE_CONFIG_DIR` だけです。これは複数のアカウントに同時にログインしておくための[公式ドキュメントの方法](https://code.claude.com/docs/en/authentication#log-in-with-multiple-accounts)です。ログインはすべて Claude Code 自身が処理し、ccprofile がログイントークンを読み取ったりコピーしたりすることはありません。

<img src="assets/demo.png" width="458" alt="4つのアカウントをドット絵のキャラクターで表示し、仕事用アカウントを選択している ccprofile の画面">

仕事用と個人用など、別々のアカウントを分けて使うためのツールです。Anthropic とは関係のない非公式プロジェクトです。

## インストール

macOS または Linux の zsh、もしくは Windows の PowerShell（実験的サポート）と、Node.js 22 以降、Claude Code が必要です。

```sh
npm install -g ccprofile-cli
echo 'eval "$(ccprofile init zsh)"' >> ~/.zshrc
source ~/.zshrc
```

Windows では、インストール後に PowerShell プロファイルを開きます。

```powershell
npm install -g ccprofile-cli
if (!(Test-Path $PROFILE)) { New-Item -ItemType File -Path $PROFILE -Force }
notepad $PROFILE
```

最後に次の行を追加して保存し、新しいターミナルを開いてください。

```powershell
Invoke-Expression (ccprofile init powershell | Out-String)
```

Windows のサポートは実験的です。自動テストは通っていますが、実際のアカウントでは確認できていません。問題があれば [Issue でお知らせください](https://github.com/HongHyunKi/ccprofile/issues)。CMD と Git Bash には対応していません。PowerShell がスクリプトの実行を拒否する場合は、[実行ポリシー](https://learn.microsoft.com/powershell/module/microsoft.powershell.core/about/about_execution_policies)を参照してください。

## 使い方

| コマンド | 動作 |
|---|---|
| `ccprofile` | ↑/↓ と Enter でアカウントを選択 |
| `ccprofile work` | `work` に切り替え |
| `ccprofile default` | 元のアカウントに戻す |
| `ccprofile add work` | アカウントを追加してログイン（既にある場合は再ログイン） |
| `ccprofile rm work` | ログアウトし、会話履歴を含めてプロファイルを削除 |

ドット絵なしのテキスト表示にするには `NO_COLOR=1` を設定してください。

切り替えた後は、いつもどおり `claude` を実行します。すでに開いているターミナルも、次のコマンドから新しいアカウントを使います。現在のアカウントは Claude Code の `/status` で確認できます。

実行中のセッションのアカウントは変わりません。新しいアカウントを使うには、終了してから `claude` を起動し直してください。`claude --continue` と `/resume` には、現在のアカウントの会話だけが表示されます。

## 分離されるもの

スキル以外はすべて分離されます。追加したアカウントごとに `~/.ccprofile/profiles` にフォルダーが作られ、Claude Code はそのアカウントのログイン、会話履歴、設定、MCP サーバー、プラグインをそこに保存します。

元のアカウントは変わりません。ccprofile が `~/.claude` や `~/.claude.json` に書き込むことはなく、`default` では Claude Code がこれまでとまったく同じように動作します。

`~/.claude/skills` のスキルは共有されます。追加したアカウントに切り替えるたびに、ccprofile がまだないスキルをリンクし、元が削除されたスキルのリンクは取り除きます。共有スキルを編集すると、すべてのアカウントに反映されます。1 つのアカウントだけで使うスキルは `~/.ccprofile/profiles/<名前>/skills` にのみ置いてください。プラグインに含まれるスキルと、Claude Code がアカウントごとに同期するスキルは共有されません。

## 制限事項

- `ANTHROPIC_API_KEY`、`ANTHROPIC_AUTH_TOKEN`、`apiKeyHelper` は、どのログインよりも優先されます。設定されている場合は ccprofile が警告します。
- 追加したアカウントを使っている間、シェルの `CLAUDE_CODE_OAUTH_TOKEN` は解除され、`default` に戻すと復元されます。
- Orca のように独自にアカウントを選択するアプリのターミナルでは、ccprofile の選択がアプリの選択を上書きすることがあります。そこでは `ccprofile default` を使ってください。
- 選択は入力したコマンドに適用され、`~/.zshrc` の読み込み時には適用されません。ログインシェルから環境を読むアプリ（Orca、エディタ）は元のアカウントを見続けます。PowerShell では、プロファイルの読み込み時にも適用されます。

## アンインストール

アカウントごとに `ccprofile rm <名前>` を実行し、`~/.zshrc` から `eval` の行（PowerShell では `$PROFILE` から `Invoke-Expression` の行）を削除してから、`npm uninstall -g ccprofile-cli` を実行してください。

## 開発

```sh
npm install
npm test   # macOS と Linux では zsh が必要
```

## ライセンス

MIT

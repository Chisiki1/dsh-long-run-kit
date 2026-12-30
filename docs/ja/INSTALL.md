# インストール

既存の DeepSeek Harness（DSH）プロファイルへこのキットを導入します。DSH 本体は書き換えません。追加するのはバンドルと、あなたの DSH ホーム配下のスキルファイルだけです。

## 前提

| 要件 | 備考 |
| --- | --- |
| DeepSeek Harness `^0.3.0-rc.4` | 各バンドルの `engines.dsh` で宣言。 |
| Node.js 20+ | リポジトリのツールとテスト用（バンドルの実行時依存はなし）。 |
| `plugin_manager` ツールまたは Plugins ページ | Standard / PTC / Creator プリセットは `plugin_manager` を公開。それ以外は **Plugins → Add plugin** でローカルディレクトリを指定。 |
| goal ツールと `subagent` | `create_goal` / `update_goal` / `skill` / `subagent` はキャンペーン契約の一部。 |
| Git | clone と更新に使用。 |

```sh
dsh --version
```

## 1. リポジトリを clone する

DSH のワークスペースとは別の場所に clone してください（キャンペーン状態と混ざらないため）。

```sh
git clone https://github.com/Chisiki1/dsh-long-run-kit.git
cd dsh-long-run-kit
```

以下、`$KIT` はこのディレクトリの絶対パス、`$DSH_HOME` は DSH ホーム（既定 `~/.dsh`）を表します。

## 2. バンドルを導入する

`plugin_manager` で3つのバンドルをインストールします。`target` は**パッケージディレクトリの絶対パス**です（リポジトリのルートではありません）。

```text
plugin_manager  action: install_bundle  target: "$KIT/bundles/dsh-long-run-campaign"
plugin_manager  action: install_bundle  target: "$KIT/bundles/dsh-knowledge-distiller"
plugin_manager  action: install_bundle  target: "$KIT/bundles/dsh-goal-max-tokens-recovery"
```

ツールが無い場合は **Plugins → Add plugin** でローカルディレクトリを選び、有効化します。

成功の目安：

- 各 `install_bundle` の結果が `application: applied`。
- `plugin_manager list_plugins` に `long-run-campaign`、`knowledge-distiller`、`goal-max-tokens-recovery` が `enabled: true` で出る。
- 知識バンドルが `knowledge` ツールと、会話ヘッダーの **自己改善（Self-improve）** ビューを追加する。

`applied` にならない場合は、`nextStep` と `warnings` を読んでから次へ進んでください。プロファイルの `package.json` や `cordis.patch.yml` を手で編集しないでください。

> 知識バンドルの2つのスキル（`knowledge-distiller`、`research-first`）はプログラムから登録されるため、コピーは不要です。

## 3. スキルをコピーする

4つのスキルディレクトリを DSH の skills ディレクトリへコピーします。

POSIX シェル：

```sh
mkdir -p "$DSH_HOME/skills"
cp -R skills/long-run-campaign-brief \
      skills/long-run-goal-marker-binding \
      skills/subagent-delegation-policy \
      skills/knowledge-curation-integrity \
      "$DSH_HOME/skills/"
```

Windows PowerShell：

```powershell
$dest = Join-Path $env:USERPROFILE ".dsh\skills"
New-Item -ItemType Directory -Force -Path $dest | Out-Null
"long-run-campaign-brief", "long-run-goal-marker-binding", "subagent-delegation-policy", "knowledge-curation-integrity" |
  ForEach-Object { Copy-Item -Recurse -Force "skills\$_" $dest }
```

`$DSH_HOME` の既定は `~/.dsh` です。`DSH_SKILLS_ROOT` を設定している場合はそちらへコピーします。

新しいセッションを開くか、`plugin_manager` の `set_plugin` で知識バンドルを再読み込みすると、スキルカタログに反映されます。

## 4. スキルを adopt して監査する

知識蒸留バンドルの台帳は、新しいマシンでは空から始まります。導入済みスキルを adopt して、バージョン・現在のファイルハッシュ・変更履歴を持たせます。

```sh
node tools/adopt-skills.mjs
node tools/check-skill-catalog.mjs --installed
```

1つ目は `$DSH_SKILLS_ROOT` / `$DSH_HOME/skills` と `$DSH_KNOWLEDGE_ROOT` / `$DSH_HOME/knowledge/ledger.json` を読み、このリポジトリのバンドルスキル `long-run-campaign` も adopt します。2つ目が `"ok": true` で終了コード 0 なら合格です。

台帳がまだ無い場合、`adopt-skills` が作成します。先に知識バンドルを有効化しておくと、蒸留バンドル自身がカタログ全体を台帳へ登録します。

## 5. リポジトリ自体を検証する

```sh
npm test
node tools/check-skill-catalog.mjs
node tools/check-repo-hygiene.mjs
```

- `npm test` — 3つのバンドルのテストを一時ディレクトリで実行。
- `check-skill-catalog` — リポジトリ内の2層スキル（frontmatter、layer、reference メタデータ、リンク、サイズ）を監査。
- `check-repo-hygiene` — 個人パス、ドメイン残骸、実行時状態、必須 OSS ファイルを検査。

## 6. 最初の実行

新しい DSH セッションで、スキルカタログに `long-run-campaign`、`long-run-campaign-brief`、`long-run-goal-marker-binding`、`subagent-delegation-policy`、`knowledge-curation-integrity` が出ていることを確認します。

次に [`examples/smoke/BRIEF.md`](../../examples/smoke/BRIEF.md) をエージェントに渡し、ロングランとして実行してもらいます。数 goal round で終わる小さな課題です。成功すると `.dsh/longrun/<campaignId>.json` の状態が `DONE` になり、独立した批評の成果物が残ります。

詰まった場合は [TROUBLESHOOTING.md](TROUBLESHOOTING.md) を参照してください。

**次に読む:** [USAGE.md](USAGE.md) に、キャンペーンの一連の流れ（`long-run-campaign-brief` で brief を作る → 新しいセッションで開始する → 結果を確認する）を詳しく書いています。English: [../USAGE.md](../USAGE.md)。

## 設定

| 環境変数 | 既定値 | 利用者 |
| --- | --- | --- |
| `DSH_HOME` | `~/.dsh` | 両バンドルと全ツール。 |
| `DSH_KNOWLEDGE_ROOT` | `$DSH_HOME/knowledge` | 台帳（`ledger.json`）と inbox（`inbox.jsonl`）。 |
| `DSH_SKILLS_ROOT` | `$DSH_HOME/skills` | ユーザー管理スキルのディレクトリ。 |

キャンペーンコントローラに必須の設定はありません。予算はキャンペーン自身の RUNSTATE（`state.budget`）にあります。

## アップデート

```sh
git pull
```

更新後のバンドルを `plugin_manager` で再インストール（`install_bundle` を再実行、または remove → install）し、スキルをコピーし直して、`adopt-skills` と `check-skill-catalog --installed` を再実行します。知識台帳とあなたのスキルは保持されます。

## アンインストール

1. `plugin_manager` で3バンドルを削除（`remove_bundle`：`dsh-long-run-campaign`、`dsh-knowledge-distiller`、`dsh-goal-max-tokens-recovery`）。
2. `$DSH_HOME/skills` から4つのスキルディレクトリを削除。
3. 台帳と inbox も捨てたい場合のみ `$DSH_HOME/knowledge` を削除。学んだ知識なので、再導入の可能性があるなら残してください。

キャンペーンの RUNSTATE（`<workspace>/.dsh/longrun/`）はアンインストールでは消えません。

# dsh-long-run-kit

[![CI](https://github.com/Chisiki1/dsh-long-run-kit/actions/workflows/ci.yml/badge.svg)](https://github.com/Chisiki1/dsh-long-run-kit/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/Chisiki1/dsh-long-run-kit)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-3c873a)](package.json)

**DeepSeek Harness（DSH）で、長期の自律キャンペーンを規律正しく回すためのフレームワークだけのキットです。**

English: [README.md](README.md)

長時間の自律実行は、決まった壊れ方をします。早すぎる完了宣言、同じ死路への再投資、試したことの忘却、再利用できる学びが残らないこと。このキットは、それを防ぐ仕組みをまとめています。

- **キャンペーンコントローラ** — キャンペーンごとに1つの永続 `RUNSTATE`、単一の next-action 評価器、goal round の preflight、証拠・クロージャ・批評ゲート、予算とラウンド時計、37の順序不変量。
- **自己改善ループ** — 失敗と修正を自動キャプチャし、再利用可能な知見をスキルへ蒸留し、6動詞ライフサイクルでキュレーションします。
- **2層スキル管理** — main スキルは小さな制御面に保ち、運用の詳細は必要なときだけ読む reference に逃がします。
- **依頼文作成スキル** — 願いを、適応的な探索下限・集団ベースの発想ループ・鮮度ルール・クロージャ批評を備えたキャンペーン契約に変えます。

**ドメイン知識・ドメイン固有のスキル・個人情報は一切含みません。** 学んだ知識は、あなた自身の `~/.dsh/knowledge` 台帳と `~/.dsh/skills` にのみ蓄積されます。

---

## 同梱物

| コンポーネント | 種別 | 役割 |
| --- | --- | --- |
| [`dsh-long-run-campaign`](bundles/dsh-long-run-campaign) | バンドル | コントローラ：RUNSTATE v3 契約、評価器、preflight、クロージャ／批評ゲート、予算。 |
| [`dsh-knowledge-distiller`](bundles/dsh-knowledge-distiller) | バンドル | `knowledge` ツール、自動キャプチャ、6動詞ライフサイクル、台帳、`research-first`、自己改善 UI。 |
| [`dsh-goal-max-tokens-recovery`](bundles/dsh-goal-max-tokens-recovery) | バンドル（推奨） | reasoning のみで max-tokens 終了したアクティブ goal を1回だけ再武装。 |
| [`long-run-campaign-brief`](skills/long-run-campaign-brief) | スキル | ロングランの依頼文の書き方。成果・深さ・発想・鮮度・批評・自律性。 |
| [`long-run-campaign`](bundles/dsh-long-run-campaign/skills/long-run-campaign.md) | スキル（バンドル） | エージェント向けの実行契約。 |
| [`long-run-goal-marker-binding`](skills/long-run-goal-marker-binding) | スキル | `[long-run:<campaignId>]` マーカーで goal とキャンペーンを結び付ける手順。 |
| [`subagent-delegation-policy`](skills/subagent-delegation-policy) | スキル | 委譲の判断、批評成果物の来歴、wait／parallelPlan の規則。 |
| [`knowledge-curation-integrity`](skills/knowledge-curation-integrity) | スキル | 6動詞キュレーションの完全性と2層カタログの統治。 |
| [`tools/`](tools) | Node スクリプト | スキル導入（adopt）、カタログ監査、知識ヘルス、リポジトリ衛生、テスト実行。 |
| [`examples/`](examples) | 依頼文 | smoke キャンペーンと汎用のスターター依頼文2本。 |

## 必要条件

- **DeepSeek Harness `^0.3.0-rc.4`** — 各バンドルが `engines.dsh` を宣言しています。他のバージョンでは動作未検証です（[docs/ja/COMPATIBILITY.md](docs/COMPATIBILITY.md) 相当は英語版 [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)）。
- **Node.js 20+** — テストとツールで使用（バンドルの実行時依存はありません）。
- `plugin_manager` ツール（Standard / PTC / Creator プリセット）または **Plugins** ページ。
- goal ツール（`create_goal` / `update_goal`）、`skill` ツール、`subagent`。

## クイックスタート

配布はこの GitHub リポジトリのみです（npm 未公開）。DSH のワークスペースとは別の場所に clone してください。

```sh
git clone https://github.com/Chisiki1/dsh-long-run-kit.git
cd dsh-long-run-kit
```

### 1. バンドルを導入する

DSH のエージェントに頼むか、**Plugins → Add plugin** から、各バンドルのディレクトリを `plugin_manager` でインストールします（`target` はパッケージディレクトリの絶対パス）。

```text
plugin_manager  action: install_bundle  target: <dsh-long-run-kit の絶対パス>/bundles/dsh-long-run-campaign
plugin_manager  action: install_bundle  target: <dsh-long-run-kit の絶対パス>/bundles/dsh-knowledge-distiller
plugin_manager  action: install_bundle  target: <dsh-long-run-kit の絶対パス>/bundles/dsh-goal-max-tokens-recovery
```

最初の2つが中核です。recovery バンドルは長時間運用に推奨です。

### 2. スキルを DSH の skills ディレクトリへコピーする

```sh
mkdir -p ~/.dsh/skills
cp -R skills/long-run-campaign-brief skills/long-run-goal-marker-binding \
      skills/subagent-delegation-policy skills/knowledge-curation-integrity \
      ~/.dsh/skills/
```

Windows PowerShell では `Copy-Item -Recurse` で `$env:USERPROFILE\.dsh\skills` へ。`DSH_HOME` / `DSH_SKILLS_ROOT` を変えている場合はそのパスへ。

### 3. 台帳へ adopt し、監査する

```sh
node tools/adopt-skills.mjs
node tools/check-skill-catalog.mjs --installed
```

`adopt-skills` は導入済みスキルとバンドルの `long-run-campaign` スキルを、知識蒸留バンドルの台帳に「バージョン・現在の SHA-256・変更履歴」付きで登録します。`check-skill-catalog --installed` は導入済みファイルと台帳の一致を確認します。

### 4. smoke キャンペーンを回す

**同じワークスペースで新しい DSH セッションを開き**、スキルカタログに `long-run-campaign` と `long-run-campaign-brief` があることを確認して、次のブロックを最初のメッセージとして送ります。`<KIT>` はチェックアウトの絶対パスに置き換えてください。

```text
[long-run:smoke-check-001] ロングランして。

Read examples/smoke/BRIEF.md under <KIT> and run it as a long-run campaign.
```

smoke brief は全体のループを1回だけ通すための小さな課題です。

`setup → goal round preflight → NEXT_ACTION → roundLog → knowledge action → closure → 独立批評 → DONE_READY`

状態が拒否された場合は、エラーコードが不足しているフィールドを示します（[docs/ja/TROUBLESHOOTING.md](docs/ja/TROUBLESHOOTING.md)）。

### 5. 自分のキャンペーンを回す：3ステップ

これが毎回のキャンペーンの流れです。コピペ用プロンプトとレビューチェックリストを含む詳しい手順は **[docs/ja/USAGE.md](docs/ja/USAGE.md)** にあります（English: [docs/USAGE.md](docs/USAGE.md)）。

1. **指示文作成スキルで brief を作る。** 任意の DSH セッションで、`long-run-campaign-brief` を読み込んで目的・成果物・制約を伝え、brief を書いてもらいます。確認の質問には答えてください。仕上がりは `[long-run:<campaign-id>]` で始まり、合格条件・正直なフォールバック・成果物・批評プロトコルを含みます。
2. **新しいセッションを開く**（同じワークスペース）。これが推奨です。setup ターンが brief 作成の会話と混ざらず、preflight が確実に付きます。
3. **brief を最初のメッセージとして貼る。** エージェントが setup ターン（goal と RUNSTATE の作成）を実行してターンを終え、DSH が goal round を進めます。あとは走らせ、承認依頼に答え、クロージャ時に成果物と独立批評の評決を確認します。

キャンペーン中の RUNSTATE は、コントローラの文書化された遷移以外で手で書き換えないでください。

## キャンペーンの流れ

1. **依頼文（brief）** — 成果志向の依頼、正直なフォールバック、適応的な探索下限、合格条件を書く。
2. **setup ターン** — `long-run-campaign` を読み込み、`[long-run:<campaignId>]` を含む goal を作成し、schemaVersion 3 の RUNSTATE を goal id とラウンド時計付きで書く。スキル呼び出しを記録し、ターンを終了する（調査・テストはしない）。
3. **goal round** — コントローラの preflight（`NEXT_ACTION: …`）から始まり、実際の作業を行い、証拠・内省・knowledge action を含む `roundLog` を追記します。
4. **クロージャ** — 候補は合格条件を証拠で満たす必要があります。bounded-negative は探索の frontier を閉じた後だけ許されます。独立した批評が現ラウンドの証拠と成果物をレビューします。
5. **終端状態** — `update_goal complete` は正準評価器が `DONE_READY` を返したときのみ受理されます。EXHAUSTED は独立した `complete` 評決が必要で、`DONE` ではありません。
6. **学習** — 再利用可能な学びを capture → distill → curate します。

契約の全文は [`bundles/dsh-long-run-campaign/skills/long-run-campaign.md`](bundles/dsh-long-run-campaign/skills/long-run-campaign.md)、実装メモは [`bundles/dsh-long-run-campaign/docs/DETAIL.md`](bundles/dsh-long-run-campaign/docs/DETAIL.md)。

## リポジトリ構成

```text
dsh-long-run-kit/
├── bundles/                 DSH バンドル（plugin_manager で導入）
│   ├── dsh-long-run-campaign/
│   ├── dsh-knowledge-distiller/
│   └── dsh-goal-max-tokens-recovery/
├── skills/                  ユーザースキル（~/.dsh/skills へコピー）
│   ├── long-run-campaign-brief/
│   ├── long-run-goal-marker-binding/
│   ├── subagent-delegation-policy/
│   └── knowledge-curation-integrity/
├── tools/                   Node スクリプト：adopt・監査・ヘルス・衛生・テスト
├── examples/                smoke キャンペーンとスターター brief
├── docs/                    使い方・導入・アーキテクチャ・スキル2層・互換性・トラブルシューティング
│   └── ja/                  日本語ドキュメント
├── .github/                 CI、issue / PR テンプレート
├── CHANGELOG.md
├── CONTRIBUTING.md
├── CODE_OF_CONDUCT.md
├── SECURITY.md
└── LICENSE
```

## ドキュメント

| ドキュメント | 内容 |
| --- | --- |
| [docs/ja/USAGE.md](docs/ja/USAGE.md) / [docs/USAGE.md](docs/USAGE.md) | **導入後にまず読む：** brief 作成 → 新セッションで開始 → 結果確認までの一連の使い方。 |
| [docs/INSTALL.md](docs/INSTALL.md) / [docs/ja/INSTALL.md](docs/ja/INSTALL.md) | 導入手順、検証、アップデート、アンインストール。 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) / [docs/ja/ARCHITECTURE.md](docs/ja/ARCHITECTURE.md) | コンポーネント、契約、データフロー、設計境界。 |
| [docs/SKILL-LAYERS.md](docs/SKILL-LAYERS.md) / [docs/ja/SKILL-LAYERS.md](docs/ja/SKILL-LAYERS.md) | 2層スキルモデル、台帳契約、監査ツール。 |
| [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md) / [docs/ja/COMPATIBILITY.md](docs/ja/COMPATIBILITY.md) | 検証済み DSH バージョン、対応 OS、アップグレード方針。 |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) / [docs/ja/TROUBLESHOOTING.md](docs/ja/TROUBLESHOOTING.md) | よくあるエラーコードと最初の確認。 |

## 設計原則

- **フレームワークのみ。** ドメインスキル、学習済み知識、キャンペーン成果物は含めません。ドメイン固有の意味論は各キャンペーンの `domainAdapter` と利用者自身のスキルに置きます。
- **評価器は1つ、状態は1つ。** `evaluateCampaign` が次の行動を決め、すべてのゲートが同じ状態を読みます。
- **主張より証拠。** 進捗・クロージャ・完了は構造化され、内容とハッシュで結び付けられます。
- **正直な自律性。** 内部の新規性・方針転換は自動。pause は本当の外部ブロッカーか探索尽瘁のときだけ。
- **知識は複利で、しかし小さく。** 6動詞キュレーションと main/reference ルーティングでカタログを高信号に保ちます。
- **Fail closed。** 旧スキーマ、壊れた台帳、ハッシュ不一致は黙って直さず拒否します。

## テストと貢献

```sh
npm test
node tools/check-skill-catalog.mjs
node tools/check-repo-hygiene.mjs
```

開発手順は [CONTRIBUTING.md](CONTRIBUTING.md)、脆弱性の報告は [SECURITY.md](SECURITY.md) を参照してください。

## ライセンス

[MIT](LICENSE) © dsh-long-run-kit contributors

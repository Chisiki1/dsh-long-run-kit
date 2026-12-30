# 使い方ガイド

このガイドでは、ロングランキャンペーンを最初から最後まで通す手順を説明します。**指示文作成スキル（`long-run-campaign-brief`）でプロンプトを作り、新しいセッションでそのプロンプトを貼ってロングランを開始し、goal round の完了を確認する**、という流れです。

> **一言でいうと：** 導入は一度だけ。あとは ① `long-run-campaign-brief` スキルを読み込ませて指示文（brief）を作る → ② **新しいセッション**を開く → ③ brief を最初のメッセージとして貼る → ④ goal round が回るのを待つ → ⑤ 結果を確認する。

English version: [../USAGE.md](../USAGE.md)。

## 2つのフェーズ

| フェーズ | 使うスキル | 役割 |
| --- | --- | --- |
| 依頼文の作成 | `long-run-campaign-brief` | 成果・合格条件・深さの下限・発想・鮮度・批評・安全ゲートを備えた「質の高い依頼文」の書き方。 |
| キャンペーンの実行 | `long-run-campaign` | コントローラが強制する実行契約（RUNSTATE、preflight、roundLog、クロージャ、批評、終端状態）。 |

**brief 作成スキルは「依頼文を書く」ため**のもので、**long-run スキルは「実行する」ため**のものです。あなたが実行契約の全文を読む必要はありませんが、brief は実行側が満たせる形で書かれている必要があります。

```text
  あなた ──►「この目的で brief を作って」──► long-run-campaign-brief スキル
                                                   │
                                                   ▼
                                          完成した brief
                                                   │
                                                   ▼
  新しいセッション ──► brief を貼る ──► long-run-campaign スキル＋コントローラ
                                                   │
                       setup ターン ──► goal round ──► クロージャ ──► DONE / EXHAUSTED
```

## 0. 最初のキャンペーンの前に

まず [INSTALL.md](INSTALL.md) の導入を済ませます。そのうえで次を確認してください。

- [ ] `plugin_manager list_plugins` に `long-run-campaign`、`knowledge-distiller`、`goal-max-tokens-recovery` が enabled で出る。
- [ ] スキルカタログに `long-run-campaign`、`long-run-campaign-brief`、`long-run-goal-marker-binding`、`subagent-delegation-policy`、`knowledge-curation-integrity` が出る。
- [ ] `node tools/adopt-skills.mjs` と `node tools/check-skill-catalog.mjs --installed` が成功する。
- [ ] smoke キャンペーン（[examples/smoke/BRIEF.md](../../examples/smoke/BRIEF.md)）を一度回して `DONE` になるのを確認した。

1つでも欠けていると、本番のキャンペーンは setup で「スキルが無い」「フィールドが足りない」系のエラーになって止まります。先に潰しておきましょう。

## 1. 指示文作成スキルで brief を作る

作業を行うワークスペースで DSH のセッションを開きます（ここは今のセッションのままで構いません。実行は次の手順で新しいセッションを使います）。

次のような短い依頼を送ります。

```text
long-run-campaign-brief スキルを読み込んで、次の依頼のロングラン指示文（brief）を作ってください。

目的: <達成したいこと。1〜3文で>
成果物: <欲しいファイル名・形式・判定方法があれば>
制約: <触ってはいけないもの、予算や時間、承認が必要な操作>
ドメイン: <研究 / 実装 / ベンチマーク / その他>
```

英語でも構いません。

```text
Load the long-run-campaign-brief skill and draft a long-run campaign brief for the following request.

Goal: <what you want to achieve, in 1-3 sentences>
Deliverables: <files, format or decision criteria you expect>
Constraints: <what must not be touched, budget or time, actions that need approval>
Domain: <research / implementation / benchmark / other>
```

エージェントはスキル（必要なら参照ファイルも）を読み込み、目的が曖昧なら確認の質問をし、完全な brief を書き上げます。**質問にはきちんと答えてください** — brief の質は「明確な成果」と「検証可能な合格条件」に大きく依存します。

### よい brief に含まれるもの

- 先頭に正確なマーカー `[long-run:<campaign-id>]`（例：`[long-run:research-001]`）。
- **1つの主成果**と、深さの下限を満たしたときだけ許される**正直なフォールバック**。
- 具体的で第三者にも確認できる**合格条件**（ファイル、コマンド、テスト、しきい値）。
- **適応的な深さの下限**（固定ノルマではなく目安）と停止ルール。
- 正確なパスを書いた**成果物**の一覧。
- **批評プロトコル**：独立批評はクロージャ時に呼ぶ（進捗報告には使わない）。評決語は `ready` / `complete` / `continue`。
- **setup ターンの指示**：goal を作成し、RUNSTATE を初期化し、ターンを終了する。
- **安全ゲート**：あなたの明示的な承認が必要な操作。

必要なら `skills/long-run-campaign-brief/SKILL.md` と `references/`（domain-adapters / ideation-research / method-first-search / brief-template）を読んで調整できます。

### 開始前のレビューチェックリスト

- [ ] brief が `[long-run:<campaign-id>]` で始まり、id が小文字英数字とハイフンで41文字以内。
- [ ] 主成果が「プロセスを回す」「レポートを書く」ではなく、具体的な結果になっている。
- [ ] フォールバックが明示され、証拠なしに早期終了へ逃げられない。
- [ ] 合格条件が成果物から第三者に確認できる。
- [ ] 成果物のパスが正確（例：`RESEARCH-REPORT.md`、`.dsh/longrun/<id>.json`）。
- [ ] setup ターンでは setup だけをしてターンを終えるよう書かれている。
- [ ] 安全ゲート（公開・開示・支出・破壊的操作）が明記されている。

マーカーが抜けていたら、エージェントに「brief の先頭に `[long-run:<campaign-id>]` を入れてください」と伝えてください。マーカーは goal とキャンペーン状態を結び付ける要で、無いと preflight が付きません。

仕上がった brief はファイルに保存しておくと（例：`briefs/<campaign-id>.md`）、次の手順で貼りやすくなります。

## 2. 新しいセッションでロングランを開始する

**同じワークスペースで新しい DSH セッションを開き**、brief 全文を最初のメッセージとして貼ります。前置きは付けず、1行目が `[long-run:<campaign-id>]` の行になるようにしてください。

新しいセッションを推奨する理由：

- コントローラは **setup ターンが終わってから** goal round を始めます。新しいセッションなら setup と round 1 がきれいに分かれます。
- brief 作成中の会話（質問、検討した代替案、却下した案）が実行コンテキストに混ざりません。
- スキルカタログとコントローラを新しく読み込むので、preflight が確実に付きます。
- キャンペーン状態はセッションの記憶ではなくワークスペースのファイル（`.dsh/longrun/<campaignId>.json`）にあるので、同じワークスペースの新しいセッションが同じキャンペーンを引き継ぎます。

> **ワークスペースが重要です。** RUNSTATE はセッションの作業ディレクトリからの相対で解決されます。タスクが対象とするファイルのあるワークスペースで実行してください。

brief 作成に使ったセッションのまま開始しても構いませんが、**新しいセッションでの開始が推奨**です。

## 3. setup ターン

エージェントは次の順で動きます。

1. `long-run-campaign`（と `long-run-goal-marker-binding`）を読み込む。
2. 正確な `[long-run:<campaign-id>]` マーカーを含む objective で `create_goal` を呼ぶ。
3. `.dsh/longrun/<campaignId>.json` を `schemaVersion: 3`、`contractVersion: 1`、返ってきた goal id、新しい `cycleId` 付きで書く。
4. `skillCalls` / `skillCallBindings` を記録し、必要なブロック（`domainAdapter`、`strategyReview`、`orderMatrix`、`coverageMatrix` など）を埋める。
5. **ターンを終了する。**

setup ターンで調査・テスト・subagent 起動をしてはいけません。もし始めてしまったら「setup ターンだけ。goal と RUNSTATE を作ってターンを終了して」と伝えてください。

setup ターンが終わると、DSH が自動的に goal round を進めます。

## 4. goal round の進み方

各 goal round はコントローラの preflight（`NEXT_ACTION: …`）から始まります。エージェントは実作業を行い、証拠・内省・knowledge action を含む `roundLog` を追記し、RUNSTATE を更新して続けます。

キャンペーン実行中のあなたの関わり方：

- **基本は何もしなくて大丈夫。** 走らせます。
- **承認を求められたら答える。** 外部への公開・開示・支出・破壊的変更は、brief に書かれた安全ゲートで止まります。
- **RUNSTATE を手で編集しない。** ゲートを飛ばすよう頼まない。状態遷移はコントローラが検証します。
- **内部の pivot は自動。** 批評の `park` / `pivot` や重複証拠の連続で goal は pause しません。`BLOCKED` は具体的な外部依存があるときだけ、`EXHAUSTED` は探索の frontier を閉じたうえでの正直な打ち切りです。
- **途中で止めたいときは**、明示的に「goal を pause して」と伝えてください。ウィンドウを閉じただけでは「完了」になりません。

待っている間に見られるもの（読み取り専用）：

```text
.dsh/longrun/<campaignId>.json     state.round、state.status、state.nextAction、state.metrics
```

詰まっているように見えたら [TROUBLESHOOTING.md](TROUBLESHOOTING.md) を確認してください。エラーコードが不足しているフィールドを教えてくれます。

## 5. クロージャと結果の確認

キャンペーンは次の2つの正直な終端状態のどちらかで終わります。

| 終端状態 | 意味 | 必要な証拠 |
| --- | --- | --- |
| `DONE` | 目的と合格条件を満たした。 | `criteriaEvidence`、`completionEvidence`、現ラウンドの独立批評の `ready` または `complete`。 |
| `EXHAUSTED`（status は `EXHAUSTED`） | 有効な結果なしに frontier を閉じた。 | 独立批評の `complete`、exhaustion review、残課題と再開条件。 |

bounded negative を `DONE` にすることはありません。

終わったら次を確認します。

- brief に書いた成果物；
- `.dsh/longrun/<campaignId>.json` の最終 `status`、`criteriaEvidence`、`completionEvidence`；
- 独立批評の評決成果物（内容とハッシュで結び付いていること）；
- `metrics` と残課題。

問題があれば受け入れず、修正を依頼してください。コントローラは状態が裏付けない限り `update_goal complete` を通しません。

## 6. キャンペーンのあと：学びを残す

知識のループはラウンド中にすでに回っています（`knowledgeAction`、capture → distill → curate）。キャンペーン後は次を実行します。

```sh
node tools/adopt-skills.mjs
node tools/check-skill-catalog.mjs --installed
```

- ライフサイクル外で変わったスキルファイルを adopt し、監査を green に保ちます。
- 未処理の候補やスキルカタログを見直します（**Self-improve** ビュー、または `knowledge` ツール）。
- カタログは小さく保ちます。似たスキルを増やすより既存を改善し、運用詳細は `references/` に逃がし、退役は根拠ある reason code があるときだけ行います。
- 学んだ知識はあなたの `~/.dsh/knowledge` の台帳と `~/.dsh/skills` にだけ残ります。キットのリポジトリには含まれません。

## 7. バリエーション

- **brief がすでにある** — 手順 1 を飛ばして手順 2 へ。[examples/briefs/](../../examples/briefs) のテンプレートが土台になります。
- **まず流れを試す** — [examples/smoke/BRIEF.md](../../examples/smoke/BRIEF.md) を新しいセッションで。小さな目的で setup → round → closure → 批評 → `DONE` を一周します。
- **別のドメイン** — `skills/long-run-campaign-brief/references/domain-adapters.md`（研究・実装・ベンチマーク・分析）で合格条件と成果物を合わせます。
- **複数キャンペーン** — キャンペーンごとに固有の `campaign-id` と別セッションを使います。同じセッションで2つの goal を同時に走らせないでください。
- **別のワークスペース** — そのワークスペースで新しいセッションを開きます。RUNSTATE はその `.dsh/longrun/` にできます。

## 8. よくある質問

**本当に新しいセッションが必要ですか？** 強く推奨します。コントローラは「きれいな setup ターン → 自動 goal round」を前提にしています。新しいセッションなら、作成中の会話が実行に混ざらず、goal マーカーと preflight が確実に付きます。

**マーカーを忘れたら？** preflight が付かず、`preflightCount` が 0 のままになります。自動 round が始まる前に goal の objective を直してもらってください（`long-run-goal-marker-binding` を参照）。

**キャンペーン状態はどこですか？** `<workspace>/.dsh/longrun/<campaignId>.json` です。コミットされず、ワークスペースをまたいで共有されません。

**データはどこかへ送られますか？** いいえ。ローカルファイルに書くだけです。brief が求めた場合、エージェントはウェブ調査をすることがあります。外部への作用はあなたの承認が必要です。

**brief スキルと long-run スキルの違いは？** `long-run-campaign-brief` は *あなたが依頼文を書くため* のガイド、`long-run-campaign` は *実行側が守る契約* です。後者をあなたが読み込む必要はありません — 実行するエージェントが読み込みます。

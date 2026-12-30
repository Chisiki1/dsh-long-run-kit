# アーキテクチャ

このキットは3層でできています。**バンドル**（DSH 内で動くランタイム）、**スキル**（エージェント向けの契約と手順）、**ツール**（オフラインの監査と台帳採用）。それぞれの関心の所有者は1つだけです。

## コンポーネントの対応

| 関心 | 所有者 | 備考 |
| --- | --- | --- |
| キャンペーン状態・ラウンド時計・次の行動・クロージャ／完了ゲート | `dsh-long-run-campaign` | 評価器は `evaluateCampaign` の1つだけ。RUNSTATE を書くのはコントローラのみ。 |
| goal との結び付け | `create_goal` の objective に含める `[long-run:<campaignId>]` マーカー | コントローラはマーカーからキャンペーンを解決する。手順は `long-run-goal-marker-binding`。 |
| 知識の capture / distill / curate / 台帳 | `dsh-knowledge-distiller` | 台帳を書くのは `knowledge` ツールだけ。 |
| スキル2層の契約と監査 | `docs/SKILL-LAYERS.md` + `tools/check-skill-catalog.mjs` | 書き込み時のルーティングガードは蒸留バンドルが強制。 |
| 依頼文の作成 | `long-run-campaign-brief` スキル | 依頼の書き方。実行契約ではない。 |
| 委譲と批評の来歴 | `subagent-delegation-policy` スキル | `subagent`、`wait_agent`、成果物とハッシュの規則。 |
| max-tokens 後の復旧 | `dsh-goal-max-tokens-recovery` | 任意だが推奨。1 goal につき最大1回。 |

## キャンペーンのライフサイクル

```text
依頼文（brief）
   │
   ▼
setup ターン ──► create_goal（objective に [long-run:<campaignId>]）
   │             .dsh/longrun/<campaignId>.json を書く（schemaVersion 3）
   │             skillCalls / skillCallBindings を記録してターン終了
   ▼
goal round ──► コントローラ preflight → NEXT_ACTION
   │             実作業（ツール、subagent、テスト）
   │             roundLog 追記：証拠・内省・knowledgeAction
   │             approaches / criteriaEvidence / researchLog を更新
   ▼
クロージャ ──► 独立批評の成果物（内容と SHA-256 で結合）
   │             criteriaEvidence 充足、completionEvidence、鮮度の更新
   ▼
update_goal complete ──► 正準評価器が DONE_READY を返す
   │
   ▼
RUNSTATE.status = DONE（または complete 評決後の EXHAUSTED）
```

主な不変量：

- **schemaVersion 3 のみ。** 旧スキーマは `LEGACY_SCHEMA` で拒否し、フォールバックしない。
- **評価器は1つ。** preflight、自動完了、探索尽瘁の pause、`update_goal complete` ガードがすべて `evaluateCampaign` を呼ぶ。
- **ラウンド時計は1つ。** `state.round` は永続。`goalId`、`goalRoundWatermark`、`goalRoundOffset` で現在の DSH goal に結び付ける。
- **証拠は構造化。** `criteriaEvidence`、クロージャ記録、批評成果物、`completionEvidence` は散文ではなくオブジェクトとして検証する。
- **Fail closed。** 壊れた台帳、旧スキーマ、ハッシュ不一致は黙って直さない。

## 知識のライフサイクル

1. フックがツール失敗とユーザー修正の可能性を `inbox.jsonl` へ自動記録。
2. `knowledge capture` で再利用可能な知見を記録。
3. `knowledge distill` が `$DSH_SKILLS_ROOT/<name>/SKILL.md` と、バージョン・ハッシュ・履歴付きの台帳エントリを書く。
4. `knowledge curate` が6動詞のいずれかを適用：`keep-using` / `improve` / `strengthen` / `consolidate` / `organize` / `retire`。
5. `improve` / `strengthen` は実ファイル変更を必須とし、前後の SHA-256 を台帳に残す。
6. `retire` は根拠ある `reasonCode` と evidence が必要。`consolidate` は `supersededBy` が必要。
7. ルーティングガードは `metadata.layer: main` への運用詳細・3000字超の追記を `ROUTE_TO_REFERENCE` で拒否する。

## 2層スキルモデル

main スキルは制御面（安定したトリガー、不変量、判断規則、短いチェックリスト、リンク）。reference は運用詳細・例・調査を担い、必要になったときだけ読み込みます。契約・メタデータ・予算・監査ツールは [SKILL-LAYERS.md](SKILL-LAYERS.md) を参照してください。

## 設計境界

- **コアにドメイン知識を入れない。** バグバウンティや監査などの意味論は各キャンペーンの `domainAdapter` と利用者スキルに置く。このリポジトリは意図的に何も同梱しない。
- **個人データを入れない。** 台帳、inbox、キャンペーン状態、セッション ID、ローカルパスは含まない。`tools/check-repo-hygiene.mjs` が検査する。
- **契約の外に隠れた状態を持たない。** コントローラは `<workspace>/.dsh/longrun/`、蒸留バンドルは `$DSH_KNOWLEDGE_ROOT` の `ledger.json` と `inbox.jsonl` に保存する。
- **外部への自動アクションはしない。** 外部送信、開示、スコープ変更、状態を変えるトランザクションは、常にユーザーの明示的な承認を要する。

## リポジトリ構成

ツリーは [README.ja.md](../../README.ja.md) を参照。バンドルの詳細：

- [`bundles/dsh-long-run-campaign/docs/DETAIL.md`](../../bundles/dsh-long-run-campaign/docs/DETAIL.md) — 評価器、ゲート、クロージャ、台帳。
- [`bundles/dsh-knowledge-distiller/README.md`](../../bundles/dsh-knowledge-distiller/README.md) — ツールアクション、台帳フィールド、ガード。
- [`bundles/dsh-goal-max-tokens-recovery/README.md`](../../bundles/dsh-goal-max-tokens-recovery/README.md) — 復旧の振る舞い。

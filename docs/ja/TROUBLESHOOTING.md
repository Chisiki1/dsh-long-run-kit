# トラブルシューティング

まず次の順に確認します。

1. `dsh --version` が `^0.3.0-rc.4` に一致する。
2. `plugin_manager list_plugins` に `long-run-campaign`、`knowledge-distiller`、`goal-max-tokens-recovery` が enabled で出る。
3. スキルカタログに `long-run-campaign`、`long-run-campaign-brief`、`long-run-goal-marker-binding`、`subagent-delegation-policy`、`knowledge-curation-integrity` が出る。
4. `node tools/check-skill-catalog.mjs` と `node tools/check-repo-hygiene.mjs` が終了コード 0。
5. 導入後に新しいセッションを開いた（または `plugin_manager set_plugin` で再読み込みした）。

## インストール

**`install_bundle` が互換性エラーになる。** `engines.dsh` と DSH のバージョンが合っていません。対応するキットのリリースを入れるか、DSH を更新してください。

**`already-installed` になる。** そのプロファイルに既に入っています。`remove_bundle` してから再インストールしてください。

**`applied` なのにツールやスキルが見えない。** 新しいセッションを開いてください。スキルはリポジトリではなく `$DSH_HOME/skills` へコピーされているか確認してください。

**Plugins ページにバンドルが出ない。** **Plugins → Add plugin** で、リポジトリのルートではなくバンドル自身のディレクトリ（`bundles/dsh-long-run-campaign` など）を選んでください。

## キャンペーンのセットアップ

**`LONG_RUN_SKILL_NOT_LOADED`。** goal 作成や RUNSTATE 書き込みの前に、`skill` ツールで `long-run-campaign` を読み込んでください。プロンプト内の suggestion は読み込みの証明ではありません。

**`RUNSTATE_MISSING`。** コントローラは `<workspace>/.dsh/longrun/<campaignId>.json` を探します。setup ターンで `create_goal` の後に作成します。

**preflight が付かない（`preflightCount` が 0 のまま）。** `create_goal` の objective に `[long-run:<campaignId>]` が正確に入っていません。`long-run-goal-marker-binding` を参照。自動 goal round 中は `update_goal edit` で直せないので、ラウンドを終え、スキルの手順に従って新しい goal で調整します。

**`LEGACY_SCHEMA` / `CONTRACT_VERSION_REQUIRED`。** RUNSTATE は `schemaVersion: 3`、`contractVersion: 1` が必要です。旧状態は拒否されます。状態を作り直すか、明示的な移行手順を使ってください。

**`MIGRATION_REVIEW_REQUIRED`。** 移行済みの状態は、使う前にレビューと検証が必要です。

**`STATE_INCONSISTENT`。** `state.round` を生の goal（`goal.roundsStarted`、`goalRoundWatermark`、`goalRoundOffset`）と最新の `roundLog` と突き合わせてください。エラーを消すためにラウンド番号を手で書き換えないでください。

**`ROUNDLOG_INTEGRITY_REQUIRED`。** `(round, approach)` の組は一意で、最新の `roundLog.round` は `state.round` と一致し、欠番があってはいけません。baseline が 1 より大きい場合は `roundLogBaselineProvenance` が必要です。

## キャンペーン中

**`DUPLICATE_EVIDENCE`。** 同じ証拠フィンガープリントが繰り返されています。新しい証拠を記録してください。重複が続くと、その approach は自動で park され、pivot します。

**`CLAIM_EVIDENCE_REQUIRED` / `OBJECTIVE_EVIDENCE_REQUIRED`。** 構造化された証拠なしに進捗を主張しています。`progressEvidence`、`newEvidence` を追加し、本当に基準が進んだときだけ `objectiveCriterionAdvanced` を立てます。

**`FAILURE_HARVEST_REQUIRED`。** 最新ラウンドに有効な knowledge action か `knowledgeTarget` / `knowledgeEvidence` がありません。6動詞のいずれかを使い、対象をリンクしてください。

**`RESEARCH_REQUIRED` / `FRESHNESS_REQUIRED`。** 外部調査が必要か、`methodFreshness.round` が古い状態です。http(s)・arXiv・DOI の実在する情報源を使ってください。ローカルメモだけでは通りません。

**`STRATEGY_REVIEW_REQUIRED` / `STRATEGY_CRITIC_REQUIRED`。** `strategyReview` が欠落または不完全です。`objectiveGap`、`currentEvidence`、`untestedSurfaces`、`highestLeverageTest`、`expectedDecisionValue`、`killCriteria`、`nextApproachSeed` を埋めます。

**`DOMAIN_ADAPTER_INCOMPLETE`。** `domainAdapter` には `impactClasses`、`surfaceTaxonomy`、`proofRequirements`、`escalationMatrix`、`knownDuplicateGate`、`successCriteria` が必要です。ドメイン非依存の枠なので、自分の課題に合わせて埋めます。

**`ORDER_AUDIT_INCOMPLETE` / `COVERAGE_AUDIT_INCOMPLETE`。** `orderMatrix` と `coverageMatrix` は37の順序すべてを、空でない証拠付きで持つ必要があります。汎用の使い回しの N/A 証拠は拒否されます。

**`PARENT_WORK_INVALID` / `PARALLEL_PLAN_STALE` / `PARALLEL_TASKS_MISSING`。** `parallelPlan` を現在のラウンドに合わせます。`round` は `state.round` と等しく、`tasks` は active / untested の approach id を列挙し、`parentWork` は `null` か、現ラウンドの `roundLog` を持つ active な approach です。

**`WAIT_WITHOUT_ACTION` / `WAIT_TIMEOUT_TOO_LONG`。** `wait_agent` を続けて呼ばず、結果を処理するか別の行動を先にします。待ち時間は `state.waitPolicy.maxWaitMs` 以下にします。

**`CANONICAL_BLOCK_DENIED`。** `update_goal blocked` は、正準評価器が `UNBLOCK_REQUIRED` を返し、かつ blocker に具体的な `rootCause`、`evidence`、`whyUnresolvable`、`waitingOn`、`resolutionTest` がある場合だけ受理されます。内部の新規性や批評回数の制限は外部ブロッカーではありません。

**`CAMPAIGN_NOT_COMPLETE`。** `update_goal complete` は `DONE_READY` のときだけ許可されます。返されたコードと理由を確認し、状態か証拠を直してから再試行します。

**批評を呼ぶのが早すぎる。** 批評はクロージャのゲートであり、進捗報告者ではありません。ラウンド・RUNSTATE・メトリクス・成果物ハッシュを確定してから呼びます。評決が `continue` なら、指摘をすべて直してから新しい批評を1回呼びます。修正後の再呼び出しは想定内で、外部ブロッカーではありません。

**`knowledge curate` で `ROUTE_TO_REFERENCE`。** `metadata.layer: main` のスキルに、運用詳細（Evidence: / Incident: / Round N / test.mjs:12 / validation/…）や 3000 字超の追記をしようとしました。詳細は `references/<topic>.md` に置き、main には1行のポインタを残します。

**`knowledge` ツールが無い。** `dsh-knowledge-distiller` が有効になっていないか、セッションが導入前のものです。`plugin_manager list_plugins` を確認し、新しいセッションを開きます。

## 知識台帳と監査

**`adopt-skills` が台帳の形が不正だと言う。** 台帳を手で編集しないでください。中身を確認し、必要ならバックアップから戻し、蒸留バンドルに正しい台帳を作らせます（壊れた台帳や未来バージョンの台帳は、空として扱わない設計です）。

**`check-skill-catalog --installed` が `ledger lastChangeHash does not match`。** スキルファイルがライフサイクル外（または編集後）に変わっています。`node tools/adopt-skills.mjs` で新しいファイル状態を adopt するか、`knowledge curate` の流れで変更を記録します。

**`check-skill-catalog` が `main exceeds soft threshold 15000`。** 運用詳細を reference に分離し、main からリンクし、不変量だけを main に残します。

**スキルがカタログに出ない。** YAML frontmatter を確認してください。`: ` を含む値は引用符が必要で、重複キー（`metadata.layer` の二重定義など）はファイルを無効にします。`node tools/check-skill-catalog.mjs` を再実行します。

## 再読み込み

再読み込みには `plugin_manager` の `set_plugin` を使ってください。エージェントのターンから共有 DSH プロセスを再起動しないでください。`set_bundle enabled=false` を再読み込みの近道にすると、アクティブなプリセットとそのツールが消えることがあります。

## それでも詰まったら

Issue に、DSH のバージョン、OS、Node のバージョン、エラーコード、RUNSTATE の該当部分（機密は伏せる）、`node tools/check-skill-catalog.mjs` の出力を添えてください。

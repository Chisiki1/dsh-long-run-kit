# 互換性

English: [../COMPATIBILITY.md](../COMPATIBILITY.md)

## 検証済みバージョン

| コンポーネント | バージョン | 備考 |
| --- | --- | --- |
| DeepSeek Harness | `0.3.0-rc.4` | このリポジトリの準備・検証に使ったバージョン。 |
| Node.js | 20 / 22 / 24 | テストとツールは Node 標準ライブラリのみ使用。CI は Node 22。 |
| OS | Windows 11、Ubuntu（CI） | バンドルとツールは純粋な Node ESM で、パス依存はありません。 |

各バンドルは DSH の対応範囲を `package.json` で宣言しています。

```json
"engines": { "dsh": "^0.3.0-rc.4" }
```

範囲外の DSH では、インストール時または起動時に互換性エラーで拒否されます。

## 依存している公開サーフェス

バンドルが使うのは DSH の公開プラグイン API だけです。

- Host プラグインのエクスポート（`inject`、`apply`）と Cordis イベント（`agent/pre-step`、`tools/post-execute`、`tools/pre-execute`、`goal/changed`、`skills/change`、`session/event` など）。
- サービス：`agents`、`goals`、`skills`、`tools`、`subagents`、`sessionProjections`、`commands`。
- Self-improve ビューで使うクライアント登録（`window.__ModuleLoader__` と会話 UI スロット）。
- インストールと再読み込みの `plugin_manager`。

DSH のソース、`app.asar`、内部パッケージは一切変更しません。

## アップグレード方針

1. DSH のバージョンを変える前に、リリースノートでプラグイン API の変更を確認する。
2. 新しい DSH を入れたら、対応するキットのリリースからバンドルを再インストールする。
3. `npm test`、`node tools/check-skill-catalog.mjs`、`node tools/check-repo-hygiene.mjs` を実行する。
4. 新しいセッションで smoke キャンペーンを1回回す。

アップグレード後にバンドルが読み込まれない場合は、DSH 同梱の `dsh-upgrade-plugin` スキルが診断に役立ちます。

## バージョニング

キットはリポジトリ単位でセマンティックバージョニングに従います（`v0.1.0`、`v0.1.1`、…）。3つのバンドルはキットのリリースバージョンを共有するので、タグが一貫した組を指します。

| 変更 | バージョン |
| --- | --- |
| 新しいバンドル・ツール・スキル、後方互換な契約追加 | minor |
| バグ修正、ドキュメント、除染 | patch |
| RUNSTATE や台帳の互換性を壊す変更 | major |

## 互換性マトリクス

| キット | DSH | 状態 |
| --- | --- | --- |
| 0.1.x | 0.3.0-rc.4 | 検証済み |

別の組み合わせを検証したら、DSH のバージョン、OS、Node のバージョン、`npm test` の出力を添えて issue を立ててください。

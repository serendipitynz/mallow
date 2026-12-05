---
id: TASK-73
title: Find what the markdown view keeps resident after rendering a small document
status: In Review
assignee: []
created_date: '2026-11-23T06:07:00Z'
updated_date: '2026-12-05T22:02:34Z'
labels:
  - research
dependencies: []
priority: medium
ordinal: 94000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-70 (doc-3) measured mallow 0.15.0's memory 20 s after launching with a 23 KiB README-like document: **272 MiB footprint**, against 135–173 MiB for Marky, MD Viewer and SkimDown, with no overlap across five runs. The difference is almost all WebKit's WebContent process — **217 MiB** in mallow against 89–114 MiB — and mallow's own WebContent holds 46 MiB when the same launch opens a folder and no document, so rendering the small document costs about 170 MiB. Marky also highlights with Shiki and holds 114 MiB. With the 1 MiB Large document mallow's median is the lowest of the three Tauri/WebView apps (438 MiB against 560 and 664; one mallow run read 688, so the ranges overlap), so the cost looks fixed per first render rather than proportional to the document.

Find what that ~170 MiB is — Shiki's WASM engine, grammars or themes loaded at first highlight, the markdown pipeline, or something else the first preview pulls in — using Web Inspector's memory timeline or heap snapshots on a built app, and say which part of it is avoidable. Measure before and after with doc-2's procedure (`scripts/bench/run.mjs`), which is an outside measurement and comparable with doc-3's numbers.

Out of scope: changing anything before the cause is known; Large-document memory, whose median is already lower than the WebView peers'.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The resident memory a small rendered markdown document adds to WebContent is broken down by what holds it, measured on a built app
- [x] #2 Each avoidable part is named with its expected saving, and the change that would remove it is proposed (as this task's own change or as a follow-up task)
- [x] #3 Any change made is measured with doc-2's procedure, five runs, against doc-3's Small footprint
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 計測 (完了): 1.1.0 を現行 main からビルドし、doc-2 の手順で Small と tree-100 を 5 回ずつ計測する。run.mjs に WebContent のメモリ種別ごとの内訳と --app-path を追加。
2. 切り分け (完了): Shiki なし / テーマのみ・言語なし / Small が使う 4 言語のみ / JS 正規表現エンジン (32 言語) の 4 バリアントを同じ手順で計測する。
3. 結論: 増分の大半は lib/shiki が最初のハイライト時に 32 言語 (依存込み 31 文法) を一括ロードすること。WebKit malloc (JS ヒープ) に乗る。
4. 提案する変更: ハイライタはテーマのみで作り、文書のフェンス (入れ子を含む) とソースビューの言語で必要な文法だけを loadLanguage する。対象は lib/shiki・lib/markdown・lib/deck・SourceView。フェンス言語の走査と curated set への解決は純粋関数にして単体テストを付ける。
5. 変更後を doc-2 の手順で 5 回計測し、doc-3 と本タスクの baseline と比べる。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## 計測 (doc-2 の手順、warm・args、各 5 回、2026-12-06、MacBook Air M2)

doc-3 は 0.15.0 の配布版を計測したもの。現行は 1.1.0 なので、変更前の値は main から `pnpm tauri build --bundles app --no-sign` でビルドしたもので取り直した。値はアプリ全体の footprint の中央値 (min–max)。WC は WebContent プロセス。

| ビルド | Small 合計 MiB | WC | WC の WebKit malloc |
| --- | --- | --- | --- |
| フォルダのみ (tree-100、変更前) | 108 (104–110) | 58 | 24 |
| 変更前 (32 言語を一括ロード) | 296 (293–306) | 243 | 173 |
| Shiki なし | 149 (149–150) | 98 | 31 |
| テーマとエンジンのみ (言語なし) | 165 (157–166) | 113 | 46 |
| Small が使う 4 言語のみ | 175 (175–191) | 123 | 54 |
| JS 正規表現エンジン (32 言語) | 324 (199–328) | 273 | 204 |
| **変更後 (必要な文法だけ読み込む)** | **176 (175–194)** | 124 | 55 |

- 内訳 (AC #1): 増分はほぼすべて WebKit malloc (JS ヒープ) で、WASM のメモリが置かれる JS VM Gigacage は 1.5 MiB。Shiki 全体で約 147 MiB。うちテーマとエンジンが約 16、Small が使う 4 言語 (json / python / rust / sh) が約 10、**文書が使わない残りの文法が約 120 MiB**。Shiki を外しても残る約 40 MiB (WC 98 対 58) は markdown-it のパイプラインと描画した DOM などで、これ以上は分けていない。
- 削れる部分 (AC #2): 使われない文法の約 120 MiB。JS 正規表現エンジンへの切り替えはむしろ約 30 MiB 増えるので採らない。テーマとエンジンの約 16 MiB は、コードブロックを持つ文書なら必要になるので残した。
- 変更 (AC #3): ハイライタはテーマだけで作り、文書のコードブロックの言語とソースビューの言語だけを `highlighterFor` で読み込む。Small は 296 → 176 MiB で、5 回の範囲は重ならない。doc-3 の 0.15.0 の 272 MiB と比べても約 96 MiB 少なく、doc-3 の他アプリ (152–173、別セッションの値) とほぼ並ぶ。

### 他の文書 (変更前 → 変更後、合計 MiB と表示完了 ms)

| 文書 | footprint | complete |
| --- | --- | --- |
| Mermaid | 376 (324–381) → 284 (269–331) | 1,589 (1,505–1,710) → 1,417 (1,266–3,109) |
| Medium | 267 (265–273) → 247 (245–249) | 2,035 (1,974–2,159) → 1,865 (1,811–1,943) |
| Large | 451 (447–586) → 441 (429–532) | 4,508 (4,396–4,580) → 4,158 (4,092–4,255) |

- Mermaid 文書はコードブロックを持たないが、これまでは Markdown を描画するたびに 32 言語の読み込みを待っていたため、同じ約 90 MiB を払っていた。
- Medium と Large は 5 言語を使うので、メモリの差は 10〜20 MiB。表示完了はどちらも 5 回の範囲が重ならない幅で短くなった (TASK-74 に関係する)。
- 1.1.0 の変更前の表示完了は doc-3 の 0.15.0 より長い (Medium 1,576 → 2,035)。版の違いかセッションの条件の違いかは切り分けていない。

## 実装で選んだこと

- markdown-it プラグインの `fallbackLanguage` は、プラグインを組み込んだ時点の読み込み済み言語で判定するので、遅延ロードと組み合わせるとすべてのブロックが素のテキストになる。各ブロックで `loadedLanguageOr` が判定するよう `md.options.highlight` を包んだ。
- コードブロックの言語は正規表現で拾う (`fenceLanguages`)。markdown-it のトークンを使えば厳密になるが、Marpit の描画は内部でパースするので、デッキと Markdown のソースビューに同じ仕組みを使える正規表現にした。入れ子のコードブロックも拾うのは、Markdown 文法が埋め込みブロックをハイライトするため。
- `LANGS` に `glsl`・`regexp`・`haml` を足した。キュレーション済みの文法 (cpp・php など) がこれらを埋め込んでいて、一括ロードのころはハイライトされていたため。

## 計測手段の追加

- `scripts/bench/run.mjs` に `--app-path` (ローカルビルドを計測する) と、WebContent の footprint を種類別に残す記録を追加した。doc-2 にも追記した。
- Web Inspector は使っていない。代わりに footprint の種類別の値と、部品を外したビルドの比較で内訳を出した。

## 確認

`pnpm lint`・`pnpm build`・`pnpm test` (815 件) が通った。`pnpm mutation --since main` は 97.7%。`aliases ?? []` の変異は等価なので accept した。Rust 側は変更していない。実アプリの目視確認 (ハイライトの色、Markdown のソースビュー内のコードブロック、デッキ) はしていない。
<!-- SECTION:NOTES:END -->

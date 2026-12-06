---
id: TASK-79
title: Tokenize each code block once for both of Shiki's themes
status: In Review
assignee: []
created_date: '2026-12-06T00:41:51Z'
updated_date: '2026-12-06T03:38:49Z'
labels:
  - feature
dependencies: []
priority: low
ordinal: 100000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
mallow highlights code with two themes, github-light inlined and github-dark emitted as `--shiki-dark` (`lib/shiki`), and Shiki produces that output by tokenizing each block once per theme. TASK-74 measured it in Node (V8) on doc-3's Large document, 378 blocks: **1,038 ms with both themes against 532 ms with one**, and 455 ms tokenizing alone. In the built app (WebKit) highlighting took about 1,070 ms of Large's render and 350 ms of Medium's, so the second tokenization is roughly half of that: about 530 ms on Large and 175 ms on Medium.

Find a way to produce both themes' colours from one tokenization, and decide it before building it, because the obvious options are not equal:
- a css-variables theme: one pass, but code is then coloured by that theme's token categories rather than by github-light / github-dark, which is a visible change to every code block;
- tokenizing once and giving each token the second theme's colour from its scopes (Shiki's `includeExplanation`), whose cost is unmeasured;
- something else Shiki offers by then.

The slides depend on both token sets: `lib/code-side` picks which one a slide's code block is drawn with from the ground it sits on (decision-19's amendment), so the light and dark colours both have to stay available per token. The source view and the markdown preview share `lib/shiki`.

The saving overlaps the one in TASK-78 (highlighting the blocks off screen later) rather than adding to it.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The approach is chosen, and any change to how code looks is agreed with the owner before it is made
- [x] #2 Each code block's light and dark colours come from one tokenization, in the markdown preview, the source view and the slides (lib/code-side still finds both sets)
- [x] #3 The change is measured with doc-2's procedure, five runs, against TASK-74's after numbers (complete: Medium 1,710 ms, Large 3,752 ms)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. lib/shiki に、2 テーマの HTML を 1 回のトークン化で作る codeToHtml を置く。grammar.tokenizeLine (スコープ付き) を 1 回だけ回し、各テーマの色と書体は vscode-textmate の Theme.match をスコープの列ごとに引いて (結果はキャッシュ)、tokenizeLine2 が属性を積むのと同じ規則 (fontStyle -1 と前景 0 は上書きしない) で決める。HTML は Shiki が公開する flatTokenVariants・tokensToHast・hastToHtml で組む。使うのはすべて shiki / shiki/core / shiki/textmate の公開 export で、依存は増えない。
2. 空行でトークン化を飛ばす、空白だけのトークンを次に寄せる、といった Shiki の codeToHast の振る舞いは写す。transformers の preprocess / tokens / postprocess も通す。対応しないオプション (themes 以外の色指定、enforce 付きの transformer、平文と ansi など) は Shiki の codeToHtml にそのまま回す。
3. getHighlighter が返すハイライタの codeToHtml をこれに差し替える。markdown のプレビュー (@shikijs/markdown-it 経由)、ソースビュー、スライドの 3 つが同じハイライタを使うので、呼び出し側は変えない。lib/code-side が読む --shiki-dark は今まで通り出る。
4. 単体テスト: Shiki 自身の codeToTokensWithThemes と、文字ごとの色と書体が一致すること (複数言語、埋め込み言語を含む markdown)、transformer が効くこと、平文が今まで通りであること。
5. doc-2 の手順で Medium / Large を 5 回ずつ計測する (同セッションの変更前と比べる)。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## 方式 (AC #1)

Node (V8) で doc-3 の Large (378 ブロック) を使い、候補を比べてから決めた。ハイライトの時間 (7 回の中央値):

| 方式 | 時間 | 見た目 |
| --- | --- | --- |
| 変更前 (Shiki がテーマごとにトークン化) | 1,005 ms | — |
| 1 テーマだけ (参考) | 521 ms | — |
| 採用: 1 回のトークン化で、スコープから両テーマの色を引く | 602 ms | 変わらない |
| `includeExplanation: 'scopeName'` | トークン化だけで 898 ms | 変わらない |
| `includeExplanation: true` | トークン化だけで 2,054 ms | 変わらない |
| css-variables テーマ | 測っていない | 全ブロックの色が変わるので外した |

`includeExplanation` は Shiki の中で `tokenizeLine` と `tokenizeLine2` を両方回すので、今より遅くなる。採用した方式は、`grammar.tokenizeLine` を 1 回回してスコープの列を得て、各テーマの色と書体を vscode-textmate の `Theme.match` で引く。属性の積み方はエンジンと同じで、未設定の書体と前景 0 は継承する。HTML は Shiki が公開している `flatTokenVariants`・`tokensToHast`・`hastToHtml` で組むので、依存は増えない。オーナーの了承を得てから実装した (2026-12-06)。

Shiki の振る舞いのうち 2 つを写した。空行はトークン化せず状態をそのまま残す (そのため `para`・空行・`---` は setext の見出しになる)。空白だけのトークンは次のトークンに渡す。対応しないオプション (単一テーマ、`defaultColor`、`enforce` 付きの transformer、平文など) は Shiki の `codeToHtml` に回す。

## 見た目が変わらないこと

Large・Medium と、このリポジトリの ts/tsx/mjs/rs/scss/css/json/md/yml/toml/sh/html/xml を合わせた 893 ブロック・約 400 万文字で、Shiki の出力と比べた。

- Shiki 自身のトークンと比べて、文字ごとの色と書体の差は 0 件。
- 出力 HTML のインライン style で比べると、差は 57 文字あり、すべて空白の色だった。下線・取り消し線・背景の付く文字は 0 件。Shiki はトークン種別が変わる所でも span を分け、こちらは両テーマで同じ見た目のトークンをまとめるため、空白が span の境目の反対側に入ることがある。span の数は 329,695 → 329,187。Large だけで比べると HTML はバイト単位で一致した。

## 3 つの画面 (AC #2)

ハイライタを作るのは `getHighlighter` だけで、そこで `tokenizingOnce` に包んでいる。markdown のプレビュー (`@shikijs/markdown-it` 経由)、ソースビュー、スライド (`createMarkdownIt` を共有) は同じハイライタの `codeToHtml` を通る。単体テストで、アプリのハイライタの出力が 1 回のトークン化の出力と一致すること、各 span に `--shiki-dark` が出ること (`lib/code-side` と `slides.scss` が読むもの) を確かめている。実アプリで目で見たのはライトの markdown プレビューだけで (計測の最終フレーム、Large のコードブロックが github-light の色)、ダーク、スライド、ソースビューの見た目は目で確かめていない。

## 計測 (AC #3)

doc-2 の手順 (warm・args)、2026-12-06、MacBook Air M2、ウィンドウ 1560×933。変更前 (`getHighlighter` の差し替え 1 行だけを戻したビルド) と変更後を 1 回ずつ交互に 5 回ずつ。complete の中央値 (min–max):

| 文書 | TASK-74 の変更後 | 変更前 (同セッション) | 変更後 |
| --- | --- | --- | --- |
| Medium | 1,710 (1,626–1,988) | 1,051 (1,001–9,753) | 1,030 (1,021–4,317) |
| Large | 3,752 (3,691–3,799) | 2,120 (2,005–2,170) | 2,085 (2,047–2,116) |

- complete は変わらない (範囲が重なる)。TASK-74 の変更後との差は TASK-78 によるもの。TASK-78 以降は画面に入るブロックだけを表示前にハイライトし、残りは表示後に裏でハイライトする。裏の作業は画面を変えないので complete に出ない。課題文にあるとおり、節約は TASK-78 と重なっている。
- 最大値の外れ (変更前 Medium 9,753、変更後 Medium 4,317) はどちらもセッション最初の Medium で、起動そのものが遅れていた (first paint 1,762 / 3,250 ms。他の run は 450 前後)。変更前の 9,753 はその後 7 秒たってからの変化で、アプリの描画とは別の外乱と見ている。
- footprint の中央値: Medium 389 → 341 MiB (両方とも 244 前後と 380 前後の 2 通りに分かれる。TASK-74 と同じ GC の時期)、Large 427 → 431 MiB。

節約が実アプリでどれだけあるかは、計測用ビルド (main に入れないパッチ。`_sandbox/bench/task-79/instrument.patch`) で裏のハイライトの時刻を記録して測った。同じく交互に 5 回ずつ、起動コマンドからの ms の中央値 (min–max):

| | Medium 変更前 | Medium 変更後 | Large 変更前 | Large 変更後 |
| --- | --- | --- | --- | --- |
| ハイライトにかかった時間の合計 | 357 (349–383) | 254 (247–261) | 1,078 (1,065–1,106) | 688 (680–695) |
| 全ブロックのハイライトが終わる時刻 | 1,725 (1,678–2,638) | 1,486 (1,456–2,066) | 5,576 (5,475–5,807) | 4,514 (4,253–4,564) |
| 画面に入るブロックのハイライトが終わる時刻 | 1,025 | 995 | 1,749 | 1,734 |
| complete | 1,205 | 1,041 | 2,110 | 2,086 |

- WebKit でのハイライトの時間は Large で 390 ms (36%)、Medium で 103 ms 減った。Node での比 (0.6) と同じ。TASK-74 の見積もり (約 530 ms) より小さいのは、HTML の組み立てなどトークン化以外の分が残るため。
- 全ブロックが終わる時刻は Large で約 1,060 ms 早まった。8 ms のスライスの間に他の作業が入るので、短くなったのは CPU 時間の差より大きい。
- 画面に入るブロック (表示前にハイライトするもの) は数が少なく、差は出ていない。

## 確認

`pnpm lint`・`pnpm build`・`pnpm test` (854 件) が通った。`pnpm mutation --since main` は変更した行で 100%。`lib/shiki-one-pass` だけを回すと生き残りが 8 件あり、`mutator.accepted.json` に理由を書いて受け入れた: 7 件はキャッシュ (スコープ列ごとのスタイルと、ハイライタとテーマごとの resolver) で、外しても時間が変わるだけ。1 件は、空白だけのトークンが 2 つ続くときの offset で、どのテストの入力でも起きず、mallow の transformer はどれも offset を読まない。Rust は変更していない。
<!-- SECTION:NOTES:END -->

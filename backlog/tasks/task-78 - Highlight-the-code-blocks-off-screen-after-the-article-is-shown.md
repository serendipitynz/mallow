---
id: TASK-78
title: Highlight the code blocks off screen after the article is shown
status: Done
assignee: []
created_date: '2026-12-06T00:41:38Z'
updated_date: '2026-12-06T02:43:41Z'
labels:
  - feature
dependencies: []
priority: low
ordinal: 99000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-74 broke the render time of doc-3's documents down by phase (its Implementation Notes). On the ~1 MiB Large document (378 code blocks) Shiki's highlighting took about **1,070 ms** of the time between the text arriving and the article appearing, and Medium's 90 blocks about **350 ms**, all before anything of the article is shown. The highlighted HTML is also what makes the rest slow: 5.4 MB and 97,576 elements on Large, mostly Shiki's per-token spans, so the React commit (parsing that HTML) took about 630 ms and the layout about 290 ms.

Render the article with its code blocks unhighlighted first, then highlight the blocks off screen afterwards, so the first screen waits only for the blocks on it. Expected saving on when the article first appears: up to about 1,000 ms on Large and 300 ms on Medium, plus part of the commit and layout; the complete time moves by as much if the later highlighting changes nothing on screen.

What this has to keep, each of which a later write into the article touches:
- TASK-29's invariant that the article's HTML is written exactly when its enhancements re-run (AGENTS.md, the markdown view) — replacing a block's HTML after the effect is a write it does not cover today.
- Find (TASK-47): its matches are ranges over text nodes a replaced block takes away, and its MutationObserver re-runs on every swap.
- Print… and Export as PDF…, and the unattended export's render-settled signal: no unhighlighted block may reach the paper.
- The remembered scroll position and the outline's scroll spy: a block must keep its height when it is highlighted.

TASK-74 also measured that the two themes tokenize every block twice; that is its own task, and the two savings overlap rather than add.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A markdown document's code blocks outside the first screen are highlighted after the article is first shown, and every block ends highlighted
- [x] #2 Find, Print…, Export as PDF… and the unattended export behave as before: no unhighlighted block reaches the paper, and find keeps working across a block being highlighted
- [x] #3 The change is measured with doc-2's procedure, five runs, against TASK-74's after numbers (complete: Medium 1,710 ms, Large 3,752 ms)
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. lib/markdown: renderMarkdown に deferHighlight を足す。fence ルールで Shiki の代わりに、テキストだけの pre.shiki.shiki-pending (data-lang / data-attrs、末尾の改行 1 つを Shiki と同じく落とす) を出す。後からのハイライトは同じ md.options.highlight を通すので、即時の出力と同じ HTML になる。RenderResult に highlightCode を持たせる。デッキと既定は今まで通り即時。
2. lib/deferred-highlight (DOM): 最初の画面にかかる pending ブロックをレイアウトの effect の中 (ペイント前) でハイライトし、残りは MessageChannel の短いスライスで続ける。IntersectionObserver で画面の近くにあるものを先に。pre 要素は置き換えず属性と子だけ差し替える (フォーカスと横スクロールを保つ)。flush と stop を返す。
3. MarkdownView: レイアウトの effect で、記憶したスクロール位置とライブリロードの位置を先に当ててから 2 を始める (画面に出るブロックを決めるため)。useRememberedScroll は再適用の関数を返す。
4. 紙: Print… は lib/markdown-preview に登録する準備関数 (flush) を App の印刷の前に呼ぶ。Export as PDF… は markdown の PdfTarget の prepare で flush。unattended は描画完了の合図の前に flush。
5. 検索は MutationObserver で再実行され、テキストは同じなので一致の数と順が変わらない。高さが変わらないことを実アプリで確かめる。
6. テスト (遅延した HTML を後でハイライトすると即時と同じ、デッキは即時、markdown-preview の登録と解除) と lint / build / test。doc-2 の手順で Medium / Large を 5 回計測し TASK-74 の変更後と比べる。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## 変更

- `renderMarkdown` に `deferHighlight` を足した。プレビューでは各フェンスをテキストだけの `pre.shiki.shiki-pending` で出す (テキストは `@shikijs/markdown-it` と同じく末尾の改行を 1 つ落とす)。後からのハイライトは `RenderResult.highlightCode` が同じ `md.options.highlight` を通すので、即時に描いたブロックと同じ HTML になる。デッキと既定は今まで通り即時。
- `lib/deferred-highlight`: HTML を書いた直後のレイアウトの effect で、画面にかかるブロックを最初のペイントの前に、残りを MessageChannel の 8 ms のスライスで、IntersectionObserver で画面の上下 1 画面以内にあるものから順にハイライトする。`<pre>` は置き換えず属性と子を差し替える (フォーカスと横スクロールを保つ)。
- 画面にかかるブロックを決める前に、記憶したスクロール位置 (`useRememberedScroll` が返す再適用) とライブリロードの位置を当てる。どちらも冪等で、ブロックの高さは変わらないので後で当て直す必要はない。
- 紙: `Print…` はプレビューが `setPreviewPaperPreparation` に登録した処理を印刷の前に呼ぶ (印刷イベントは macOS で発火しない)。`Export as PDF…` は markdown の `PdfTarget.prepare`、unattended は描画完了を知らせる前に、それぞれ残りを同期でハイライトする。

## パースを `<template>` でなく Range で行う理由

最初は `<template>` で Shiki の HTML をパースして移していたが、Large の 20 秒時点の footprint が変更前の約 420 MiB から約 620 MiB に増えた (WebContent の WebKit malloc 289 → 488 MiB、45 秒時点でも約 600 MiB)。template の中身は別の文書に属し、その節点を article に移すことが原因と見て、article の文書の Range (`createContextualFragment`) でパースするようにしたら 394–427 MiB (中央値 410) で、変更前と同等以下になった。

## 高さ (AC #1)

doc-3 の Large を Node で即時と遅延の両方で描画し、ビルドした CSS で並べて 378 ブロックの高さを比べた。WKWebView (Swift の小さなスクリプト) と Chromium の両方で全ブロックが一致し、文書全体の高さも一致した (WKWebView 495,215px)。単体テストで、遅延したブロックを `highlightCode` でハイライトすると即時の HTML と完全に一致することを確かめている (言語なし、info の残り、末尾の空行、空のフェンス、リスト内、引用内、閉じていないフェンス)。

## 計測 (AC #3)

doc-2 の手順 (warm・args)、2026-12-06、MacBook Air M2。変更前 (main 相当のフロントエンドで作ったバンドル) と変更後を 1 回ずつ交互に 5 回。ウィンドウは 1560×933 で TASK-74 と同じ。complete の中央値 (min–max):

| 文書 | TASK-74 の変更後 | 変更前 (同セッション) | 変更後 |
| --- | --- | --- | --- |
| Medium | 1,710 (1,626–1,988) | 1,478 (1,434–1,628) | 1,028 (924–12,429) |
| Large | 3,752 (3,691–3,799) | 3,470 (3,431–3,555) | 1,970 (1,954–2,037) |

- Large は約 1,500 ms、Medium は約 450 ms 短くなった。TASK-74 が見込んだハイライト分 (Large 約 1,000 ms、Medium 約 300 ms) より大きいのは、HTML が小さくなり (Large 5.7 MB → 1.6 MB) コミットとレイアウトも短くなったため。範囲は重ならない。
- 変更後 Medium の 12,429 は、10.7 秒以降にウィンドウ全体が変わり続けた外乱 (その run 自身の最後の変化は 946 ms)。
- first paint はどちらも 350–600 ms で変わらない (アプリのウィンドウ枠が出る時刻)。
- 変更前の数値が TASK-74 の変更後より速いのは、このセッションの負荷の違いと見ている (同じコードのはず)。比較は同セッションの変更前とで行った。
- footprint の中央値: Medium 422 → 276、Large 425 → 410 MiB。Medium の変更前は 241/422 の 2 通りに分かれる (TASK-74 と同じ、GC の時期)。
- 最初の計測は IINA の動画再生中で使えず捨てた。2 回目の計測中に Spotlight の索引で load average が 26 まで上がった区間も捨て、7 を切ってから測った。
- 最終フレームの画像で、画面内のコードブロックがハイライト済みで、表示後に変化がないことを確認した。

## 紙 (AC #2 の一部)

unattended のビルドで 40 ブロックの文書と Large (614 ページ) を書き出し、最終ページ付近のブロックがハイライト済みであることを画像で確認した。Large は裏のハイライトに約 1 秒かかり、描画完了の合図はそれより先に来るので、これは flush が効いた結果。

## 確認していないこと

- 実アプリでの検索 (ハイライト中に一致が保たれること)、`Print…`、`Export as PDF…` は手で確かめていない。AC #2 はそのため未チェック。検索は MutationObserver で再実行され、テキストが変わらないので一致の数と順は同じはず。
- Windows と Linux の WebView。

## 確認

`pnpm lint`・`pnpm build`・`pnpm test` (830 件) が通った。`pnpm mutation --since main` で追加した行の変異はすべて検出された (残りは変更前からある front-matter と `headingSink` の行)。`lib/deferred-highlight` は DOM 依存なので mutator の対象から外した。Rust は変更していない。

AC #2: 実アプリでの検索 (ハイライト中も一致が保たれること)、Print…、Export as PDF… はユーザーが手で確認した (2026-12-06)。
<!-- SECTION:NOTES:END -->

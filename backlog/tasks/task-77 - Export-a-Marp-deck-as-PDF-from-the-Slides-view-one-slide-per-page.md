---
id: TASK-77
title: Export a Marp deck as PDF from the Slides view, one slide per page
status: Done
assignee: []
created_date: '2026-12-03T04:54:13Z'
updated_date: '2026-12-03T18:03:29Z'
labels:
  - feature
dependencies:
  - TASK-51.2
  - TASK-30
references:
  - src/components/DeckView.tsx
  - src/lib/markdown-preview.ts
  - src/lib/pdf-export.ts
  - src/styles/print.scss
  - src-tauri/src/pdf.rs
  - src-tauri/src/menu.rs
priority: medium
ordinal: 98000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
`Export as PDF…` is off while a Marp deck is shown as Slides (TASK-51.2 AC #4): `DeckView` never sets the markdown-preview gate, and `print.scss` — the stylesheet the export depends on — is written for markdown prose (decision-14). TASK-51 left deck export out of scope until asked for. The owner asked for it on 2026-12-03: from the Slides view, write the deck as a PDF the way it looks as slides.

**What the paper should be (proposed, to confirm at the start):** one slide per page, the page the slide's own size (the deck's `size` — 16:9 or 4:3, or a theme's `@size`), no margin, the slide's theme colours and backgrounds kept. This is what Marp's own PDF export produces, so a deck exported here reads the same as one exported there.

**Why this is more than lifting the gate:**
- **The gate is shared.** `lib/markdown-preview` is one flag behind both `Print…` and `Export as PDF…`, and `report_markdown_preview` enables both menu items together on purpose (decision-14). Slides needs `Export as PDF…` without `Print…`, so the gate splits, and decision-14 gets an amendment saying why.
- **The paper is fixed in Rust.** `pdf.rs` sets A4 with 16mm margins on macOS (`NSPrintInfo`) and Linux (GTK page setup), copying `@page`'s value, because WebKit on macOS reads `@page` only after it has computed the page box and WebKitGTK does not read it on this route at all (TASK-31). A slide-sized page with no margin therefore has to be passed into `write_window_pdf` per export — on all three arms, Windows' `PrintToPdf` settings included — rather than written in CSS.
- **The print stylesheet does not apply.** `print.scss` releases the app's height chain and forces Standard Light for prose. Slides need their own print rules: the app shell hidden, each slide one page with a break after it, backgrounds printed (`print-color-adjust: exact`), the deck CSS and the slide theme left as they are. Marpit runs with `printable: false` (decision-18); whether its `printable` `@page` output helps or the page box comes from Rust alone is part of this task.
- **Which colour side a deck prints in** — the side drawn on screen, or always light as markdown paper is — needs a decision when a theme carries both (kinari's `light-dark()`).

**Out of scope:** `Print…` from Slides (it stays off; Linux refuses printing at all), presenter notes on paper, and exporting other views.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 While a deck is shown as Slides, Export as PDF… is enabled in the menu and by its chord, and Print… stays disabled
- [x] #2 The exported PDF has one page per slide, in slide order, each page the slide's own size with no margin and nothing of the app shell on it
- [x] #3 The slide theme's colours, backgrounds and the deck's own CSS appear on the paper as on screen; which colour side a two-sided theme prints in is decided and written down
- [x] #4 The page size and margins reach write_window_pdf from the export rather than from print.scss's @page, and the markdown preview's paper is unchanged
- [x] #5 decision-14 is amended for the split gate and the per-export paper; AGENTS.md, AGENTS.ja.md and README say what a deck's PDF export does
- [x] #6 The paper job exports a sample deck and measure-paper checks the page count and page size
- [x] #7 Checked on macOS, Windows and Linux
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. lib/pdf-target: 書き出し対象をビューが登録する (find-target と同じ形)。markdown プレビューは既定の用紙 (null) で、デッキは { paper, prepare } で登録する。PDF 書き出しのチョードとメニューのゲートはこの登録の有無で決め、Print は markdown-preview のまま。Rust には report_pdf_export_available を足し、export_pdf の有効化を previews から切り離す。
2. Rust pdf.rs: write_window_pdf に paper: Option<{ widthPt, heightPt, marginPt }> を足す。macOS は NSPrintInfo の paperSize と余白、Linux は GtkPageSetup の custom PaperSize と余白、Windows は ICoreWebView2PrintSettings (用紙寸法・余白・背景あり・ヘッダフッタなし)。None は従来どおり A4 / 16mm。
3. lib/deck: スライドの CSS ピクセル寸法を Marpit の SVG viewBox から読み、DeckResult に載せる。pt への換算 (×0.75) は純関数でテスト。
4. DeckView: 書き出し時だけ全スライドを .deck-print コンテナに描き、mermaid と SVG 補正を済ませてから書き出す。@page { size; margin: 0 } をその間だけ差し込み、print.scss の 16mm を打ち消す。発表中は登録しない。色は画面の配色のまま。
5. styles/slides.scss の @media print: デッキ書き出し中はアプリ外枠を隠し、1 スライド 1 ページ、背景を印刷。
6. unattended: --document をデッキとして Slides で書き出す経路と、paper ジョブにサンプルデッキ、measure-paper にページ数と寸法の検査を足す。
7. decision-14 の追記、AGENTS.md / AGENTS.ja.md / README。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## 実装の要点

- **ゲートを分けた**: `Export as PDF…` は `lib/pdf-target`（ウィンドウごとに 1 つ、書き出すビューが登録）を読み、`Print…` は従来どおり `lib/markdown-preview` を読む。Rust 側も `report_pdf_export_available` を `report_markdown_preview` と別に持つ。デッキはスライド表示中（発表中を除く）に対象を登録し、markdown プレビューは紙 `null`（従来の A4）で登録する。
- **紙は `write_window_pdf` の引数で渡す**（`Paper { widthPt, heightPt, marginPt }`、省略時は従来の A4 + 16mm）。macOS は `NSPrintInfo` の用紙・向き・余白、Windows は `ICoreWebView2PrintSettings`（`CreatePrintSettings`、ヘッダー・フッターなし、背景あり）、Linux は `GtkPageSetup` のカスタム用紙。`@page` に頼らないのは、macOS と WebKitGTK がこの経路で `@page` からページ寸法を決めないため（decision-14 の既存の実測）。
- **全スライドは書き出しの間だけ描く**（`DeckPrint`、`<body>` へのポータル）。mermaid・画像（`img` と CSS の `background-image`、上限 10 秒）を待ってから書き出す。
- **色は画面のまま**（オーナー決定 2026-12-04）: `print.scss` のライト配色は `html.deck-exporting` を除外し、`print-color-adjust: exact` で背景も出す。

## WebKit の 1.25 倍レイアウト（実測と、採らなかった案）

- 最初の macOS 書き出しは 5 スライドで 10 ページになり、各スライドの右端が欠けて下端が次ページに出た。WebKit は 960pt のページを 1200px 幅で組み、0.8 倍で描いていた（WebCore の `printingMinimumShrinkFactor` = 1.25）。
- AppKit の水平ページ分割 `Fit` を試したが、出力は 36104 バイトで 1 バイトも変わらず、効果なし → 戻した。
- `width: 100%` + `aspect-ratio` を印刷時だけ当てると 5 ページにはなるが、スライドの中身が 1280px のまま描かれた。WebKit の foreignObject の不具合を補正する Marpit polyfill が、画面上で測った倍率を焼き込むため。
- 採用: 書き出し前に、印刷コンテナを**画面上でも印刷時と同じ幅**（`printLayoutWidth`: WebKit では紙の pt ×1.25 = 1200px、Chromium では 1280px）で組んでから polyfill を当てる。

## 計測（macOS、`MALLOW_UNATTENDED=1` の debug ビルド、2026-12-04）

- デッキ（`scripts/paper/print-slides.md`、5 スライド）: light / dark とも `measure-paper --deck` が PASS（5 ページ、各 960×540pt、順序どおり、アプリの外枠なし）。PDF を目視で確認: フッター・ページ番号・`_backgroundColor` の背景・dark の地色が出ている。→ AC #2・#3・#4
- markdown の紙: light / dark とも PASS。main のビルドと比較して**バイト単位で同一**（315917 バイト、A4 16 ページ）。→ AC #4 の「markdown の紙は不変」
- `pnpm lint`・`pnpm build`・`pnpm test`（62 ファイル / 800 件）・`cargo fmt --check`・`cargo test`（134 件）・`MALLOW_UNATTENDED=1 cargo test`（7 件）が通過。`pnpm mutation --since main` は 97.6%（残る 1 件は等価な変異として `mutator.accepted.json` に記録）。

## 未確認として残したもの

- AC #1: chord のゲートは単体テストで確認済み。実アプリでのメニュー項目の有効・無効と保存ダイアログは未確認（オーナーの GUI 確認待ち）。
- AC #6: paper ジョブへの組み込みと `measure-paper --deck` は実装済みで、CI での実行はまだ。
- AC #7: Windows と Linux は未計測。Windows の arm はローカルで compile できない（ring の C ビルドが `assert.h` を見つけられない）ので、初回の compile は CI の paper ジョブになる。WebKitGTK が 1.25 倍を共有するかは仮定で、違えば Linux の `--deck` がはみ出しとして落ちる。

## マージ後の確認（2026-12-04、PR #156）

- AC #1: スライド表示中に Export as PDF… がメニューとショートカットで有効になり、Print… が無効のままであることを、オーナーが macOS・Windows・Linux の実アプリで確認した。
- AC #6: PR #156 の CI（run 47099002871）で paper ジョブが 3 プラットフォーム × light / dark のデッキを書き出し、`measure-paper --deck` の全項目が通った（1 スライド 1 ページ・順序・960×540pt・外枠なし、Windows は WebView2 のヘッダー・フッターなしも）。Linux が通ったので、WebKitGTK も 1.25 倍で組むという仮定は成り立っていた。
- AC #7: macOS は実装時の計測、Windows と Linux はオーナーが確認した。Windows の arm も CI で初めてビルドされ、問題なく通った。
<!-- SECTION:NOTES:END -->

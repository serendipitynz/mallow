---
id: TASK-81
title: Hide the menu bar while a deck is presented full-screen on Windows and Linux
status: In Review
assignee: []
created_date: '2026-12-24T22:38:32Z'
updated_date: '2026-12-25T05:43:47Z'
labels:
  - bug
dependencies:
  - TASK-51.2
references:
  - src/components/DeckView.tsx
  - src-tauri/src/menu.rs
  - src/styles/slides.scss
priority: medium
ordinal: 102000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
On Windows and Linux, a deck presented full-screen keeps the native menu bar (File / Edit / View / Help) along the top edge of the screen. The audience sees the app's menu over the slides, and the slide is drawn in what is left.

**Observed on 2026-12-25, while checking TASK-80 on real builds:**
- Windows 11 on a 1920x1080 screen: the webview is 1920x1060 in a full-screen presentation, and the menu bar takes the rest.
- Ubuntu 24.04 (VMware): a screenshot of the full-screen presentation shows the same bar.
- TASK-80's branch changes neither `src-tauri` nor the full-screen code, so this predates it.

**What the code does today:** `usePresentationWindow` in `DeckView.tsx` calls the window's `setFullscreen` and nothing touches the menu. On these two platforms the menu bar belongs to the window. tauri 2.12.7 has `hide_menu` / `show_menu` / `is_menu_visible` per window in Rust; `@tauri-apps/api`'s window has no counterpart, so this needs a command of mallow's own.

**Scope:** a presentation in full screen. A presentation in the window, and a window made full-screen without presenting, keep the menu bar. macOS stays as it is.

**Also in this task: the focus ring around the slide.** After a click on the slide, the next key press draws the engine's focus ring around `.deck__stage`. The stage takes the focus from a click on purpose (`tabIndex={-1}`, so the slide keys stop going to the view switch), and the engine turns `:focus-visible` on for the focused element at the next key press. No key acts on the stage itself, so the ring tells the reader nothing. This also predates TASK-80.
- Windows 11 (WebView2): seen on a real build on 2026-12-25, while checking TASK-80.
- macOS (WKWebView, 26.7): measured on 2026-12-25 on a page with the same structure, with a click and key events sent to it. The ring is drawn outside the stage's box, so it shows where there is room around the slide, as in the Slides view, and falls outside the window in a presentation, where the stage fills it. Not looked at in mallow itself.
- Linux: not checked.

**To settle at the start:**
- whether the menu's accelerators still work while the bar is hidden, on each platform, and whether any that stops has to be handled by the page during a presentation;
- in which order the bar and the full-screen state change, so neither the start nor the end shows a slide laid out twice.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 On Windows and Linux, a full-screen presentation shows no menu bar and the presentation covers the whole screen
- [x] #2 The menu bar is back after every way a full-screen presentation ends: Escape, `F` to the window, a modal opening, and the view or the file going away
- [x] #3 With two windows open, only the presenting window's menu bar is hidden
- [x] #4 A presentation in the window, a window full-screen without presenting, and macOS behave as before
- [x] #5 Checked on Windows and Linux in a real build
- [x] #6 After a click on the slide, pressing a key draws no focus ring around the slide, in the Slides view and in a presentation, and the slide keys still work after that click
- [x] #7 A link on a slide and the previous / next buttons keep their focus ring when reached with Tab
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
着手時の判断: 
- アクセラレータ: Windows の表は tauri のメッセージフックがメニューバーの有無と別に引く（そもそも WebView2 にフォーカスがある間は届かない）。Linux は GTK が画面に出ていないメニューのアクセラレータを止める見込みなので実測する。止まっても Ctrl+O 以外はページ側にも keydown の処理がある。Ctrl+O（フォルダーを開く）は発表中の操作ではないので補わない。
- 順序: バーと全画面を別々の IPC で変えず、Rust の 1 コマンドがメインスレッドの 1 ターンで両方を変える。

1. `src-tauri/src/window.rs`: `set_presentation_window(fullscreen, menu_bar)` を足す。呼んだウィンドウだけに効く。macOS では hide_menu / show_menu が何もしないので全画面だけが変わる。
2. `DeckView` の `usePresentationWindow`: `setFullscreen` の 3 か所をこのコマンドに替える。すでに全画面のウィンドウで全画面の発表を始めたときもバーを隠す。ウィンドウ表示の発表では触らない。
3. `slides.scss`: `.deck__stage` の outline を消す（自身のものだけ。リンクとボタンのリングは残る）。
4. AGENTS.md / AGENTS.ja.md。
5. Windows の実ビルドと、WSL の Ubuntu 24.04 で確認する。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## 実装の判断

- 全画面とメニューバーを 1 つの Rust コマンド `set_presentation_window` で、メインスレッドの 1 ターンの中で変える。Windows で測ると、それでもバーだけが変わった大きさのフレームが 1 つ（約 17ms、高さ 20px の差）描かれる。SetMenu と全画面化がそれぞれ WM_SIZE を送るため。順序を逆にしても同じ数になるので、これ以上は追わなかった。
- すでに全画面のウィンドウで全画面の発表を始めたときもバーを隠し、終わるとバーのある全画面に戻す。
- ページから全画面を変える経路がこのコマンドだけになったので、capability の `core:window:allow-set-fullscreen` を外した。
- 確認中に見つけて直したもの: 発表中に F5 を押すと WebView2 がページを再読み込みし、発表の後始末が走らないので、全画面のままメニューバーが無くなった。ページの読み込みが始まるたびにバーを出し直す。全画面のまま残る点は以前と同じ。
- アクセラレータ: ページ側に keydown の処理が無いのは Ctrl+O だけ。発表中にフォルダーを開くことは無いので補わない。Windows の表は tauri のメッセージフックがバーの有無と別に引く（ソースで確認）。Linux でバーを隠している間に止まるかは未測定。
- フォーカスリングは `.deck__stage` 自身の outline だけを消した。

## 確認したこと（2026-12-25、Windows 11、フロントエンド同梱のデバッグビルド）

CDP でキーとクリックを送り、Win32 の GetMenu とウィンドウの大きさを読んだ。
- 全画面の発表: メニューなし、クライアント領域 1920x1080（ウィンドウと同じ）。
- 終わり方: Esc、F でウィンドウへ、設定の表示（Ctrl+,）、ファイルがデッキでなくなる、Alt+← で別のファイルへ。どれもメニューが戻り、元の大きさに戻る。
- 2 ウィンドウ: 発表している側だけメニューが消える。
- ウィンドウでの発表、発表していない全画面のウィンドウ、その中でのウィンドウでの発表: メニューは残る。
- 実キーの F5: 直す前はメニューが無いまま、直した後は戻る。
- フォーカスリング: スライドをクリックしてキーを押すと `:focus-visible` は真のままで outline は none（既定に戻すと 1px auto）。スライド表示と発表の両方。スライドのキーは動く。Tab で着いたリンクと「次のスライド」にはリングが出る（スライド 1 では「前のスライド」は無効）。

単体テスト 870 件、cargo test 141 件（WSL の Ubuntu 24.04。Windows ではテストの実行ファイルが起動しない既知の問題）。

## macOS の確認（2026-12-25、フロントエンド同梱のデバッグビルド、AC #4 の macOS 分）

この PR のビルドと `main` のビルドで同じ操作をし、ウィンドウの全画面の状態と大きさ、メニューの項目数、画面を比べた。キーは System Events、クリックは CGEvent で送った。フォーカスリング以外は両者で同じだった。
- 全画面の発表: 2560x1440 の画面全体に出て、Esc で元の位置と大きさに戻る。発表中に設定を開く（Cmd+,）と全画面を抜けて設定が出る。
- ウィンドウでの発表: ウィンドウの位置と大きさは変わらない。
- 発表していない全画面のウィンドウ: その中でのウィンドウでの発表と全画面の発表のどちらも、Esc のあと全画面のまま残る。全画面の発表から F でウィンドウに出し、スライドをクリックしてから Esc で終えると全画面に戻る（クリックが要るのは下の不具合のため）。
- メニューの項目数は変わらず、エラーの出力も無い。
- フォーカスリング: スライド表示でスライドをクリックして → を押すと、`main` では出て、この PR では出ない。スライドは進む。

確認中に見つけた以前からの不具合（`main` でも同じ。この PR では直さない）: macOS で発表中に F で全画面からウィンドウに戻すと、スライドをクリックするまでキーがページに届かず、Esc でも発表が終わらない。

## Linux の確認（2026-12-25、Ubuntu の実機）

AC #1〜#5 の操作を担当者が手で行い、問題は無かった。隠れている間のアクセラレータ（Ctrl+O）と、フォーカスリングの結果は報告に含まれていないので、Linux では未記録のまま。
<!-- SECTION:NOTES:END -->

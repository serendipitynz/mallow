---
id: TASK-80
title: Highlight a dragged rectangle of the slide while presenting
status: Done
assignee: []
created_date: '2026-12-24T21:14:18Z'
updated_date: '2026-12-25T04:23:00Z'
labels:
  - feature
dependencies:
  - TASK-51.2
references:
  - src/components/DeckView.tsx
  - src/components/LaserPointer.tsx
  - src/styles/slides.scss
priority: medium
ordinal: 101000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
While presenting a deck, full-screen or in the window, the presenter can press the mouse button and drag a rectangle over the slide to draw the audience's attention to that part. The rectangle keeps the slide as it is inside an orange frame with rounded corners, and everything outside it is dimmed. A click outside the frame fades the dimming and the frame out, and the slide is back as it was.

The owner asked for this on 2026-12-25 with a mock-up: a deck presented in the window, its title slide dimmed to a grey, and the word "kinari" at full brightness inside a thick orange frame.

**Scope:** a presentation in either place (`PresentPlace`). The Slides view outside a presentation keeps today's behaviour, where a drag selects text.

**What it has to fit with, read from the code (2026-12-25):**
- A click on the slide advances the presentation (`SlideStage`'s `onClick` in `DeckView`), and a browser fires `click` after a drag too, when the press and the release share an ancestor. So neither the release that ends a drag nor the click that clears the highlight may advance the slide, and a press that barely moves has to stay an ordinary click.
- A drag over a slide starts the engine's text selection, or a native drag on a link or an image. Neither may start while a rectangle is being dragged.
- The laser pointer (TASK-51.3) is drawn over the window with `pointer-events: none`, so a drag reaches the slide with the laser on, and the red dot and its trail have to stay above the dimming. The slide media overlay (TASK-76) takes its own clicks, and a drag on it draws nothing.
- As with the laser pointer, the highlight is drawn by the app from `<body>` and writes nothing into the slide's DOM.

**To settle at the start:**
- how far the pointer has to move before a press counts as a drag;
- what a click inside the frame does, and whether a new drag while a highlight is up replaces it;
- whether Escape clears a highlight before it ends the presentation;
- the dimming's strength and the frame's colour and width against light and dark slides, and how long the fade takes (and what it does under `prefers-reduced-motion`);
- whether the rectangle follows the slide when the window is resized or `F` moves the presentation, or is cleared.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 During a presentation, full-screen and in the window, dragging with the primary button draws a rectangle over the slide; what is inside keeps its look within a frame and what is outside is dimmed
- [x] #2 A click outside the frame fades the highlight out and does not advance the slide
- [x] #3 The release that ends a drag does not advance the slide, and a click without a drag still advances it or opens the link under it as before
- [x] #4 Dragging selects no text and starts no native drag of a link or an image
- [x] #5 Moving to another slide and ending the presentation both remove the highlight
- [x] #6 Drawing and clearing the highlight neither re-renders nor mutates the slide's DOM, and the laser pointer stays visible above it
- [x] #7 The frame and the dimming can be told apart from the slide on both light and dark slides
- [x] #8 The presentation's opening hint names the gesture in ja and en, and README, README.ja, AGENTS.md and AGENTS.ja.md describe it
- [x] #9 Checked on macOS, Windows and Linux
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
着手時の判断（2026-12-25、オーナー回答）: 枠の中のクリックはリンクなら開き、それ以外は何もしない（枠は残る）。枠が出ている間の新しいドラッグは枠を置き換える。Esc は先に枠を消し、もう一度で発表を終える。ウィンドウの大きさの変更と F は枠を消す（フェードなし）。

1. `src/lib/slide-highlight.ts`（純粋）: 押下から何 px でドラッグとみなすか（8px）、矩形の計算とウィンドウ内への収め方、クリックを「通す・消す・飲み込む」に分ける判断。
2. `src/components/SlideHighlight.tsx`: `.deck-presentation` の子として、スライドの兄弟に描く。ポインタの位置は state にせず要素の style へ直接書く。click はキャプチャ段階で受け、スライドの onClick に届く前に止める。selectstart と dragstart は発表中だけ止める。
3. `DeckView`: 発表中だけ置き、Esc の順序と、スライド・場所の変更で消す処理をつなぐ。
4. 見た目は `slides.scss`。暗転と枠を 1 要素の box-shadow で描き、フェードは 200ms、prefers-reduced-motion では即時。
5. 冒頭のヒント（ja / en）、README と AGENTS の両言語。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## 実装の判断

- 着手時の判断はオーナーに確認した（枠の中のクリックはリンクだけ通す、Esc は先に枠を消す、サイズ変更と F は枠を消す）。それ以外は実装側で決めた。ドラッグとみなす距離は 8px（エンジンの既定より広め。発表者のクリックが少しずれても次へ進むように）、暗転は黒 60%、枠は 5px の #e8590c、フェードは 200ms で prefers-reduced-motion では即時。スライドの移動・サイズ変更・F では、別の絵の上に古い枠を残さないようフェードなしで消す。
- 枠と暗転は 1 要素の box-shadow 2 枚で描いた。角丸の縁を共有するので、穴の形を別に計算しない。描く場所は `<body>` 直下ではなく `.deck-presentation` の中（それ自体が body へのポータル）。発表の位置表示・ヒント・レーザーポインターが、暗転より上に来る。
- ドラッグ後の click は、次の押下まで「飲み込む」状態を保つ。ウィンドウの外で離すと click が来ないので、click で消費する作りにすると次のクリックを失う。
- タッチのドラッグは対象外。エンジンがパンとして途中で打ち切るため。
- 枠の色のコントラスト: 白いスライドに対して 3.6:1、黒に対して 5.9:1（計算値）。

## 確認したこと

DeckView を Tauri のモックで動かすハーネスに、マウスイベントを送って確かめた。mallow 本体では未確認。
- WKWebView（macOS、NSEvent を合成）: 見出し・本文・リンクからのドラッグ、枠の内外のクリック、枠内リンク、6px のずれは次へ進む、ウィンドウ外での解放、置き換え、Esc 2 回、矢印キー、リサイズ、F、レーザー併用。選択文字列は常に空、dragstart / selectstart は止まり、枠の表示と解除でスライドの DOM の変更は 0 件。
- Blink（内蔵ブラウザー）: リンクと本文からのドラッグ、枠内リンク、枠外クリック、次へ進むクリック、暗いスライド。
- 単体テスト: `slide-highlight.test.ts`。mutator は 48 件中 47 件を検出し、残り 1 件（押下なしの click）にはテストを足した。

## 実機での確認（2026-12-25、5e34410 の `--debug --no-bundle` ビルド）

- Windows 11（WebView2）: ウィンドウと全画面の両方で OK。枠の表示と暗転、枠の内外のクリック、6px のずれ、リンクと画像からのドラッグ、枠内リンク、Esc 2 回、スライド移動、F、レーザー併用、ウィンドウ外での解放を、CDP から送った入力で確かめた。選択文字列は空、枠の表示中のスライドの DOM の変更は 0 件。実マウスでは、ドラッグと枠外クリックでの解除を両方の表示で、次へ進むクリックをウィンドウ表示で確かめた。
- Linux（Ubuntu 24.04、VMware）: ユーザーが実マウスで確認し OK。本文・リンク・画像からのドラッグ、枠の外のクリック、次へ進むクリック、枠内リンク、Esc 2 回、→ と F、暗いスライドとレーザー。枠はドラッグ中に出るので、pointermove の `buttons` は押下中に届いている。

確認中に見つけた、この変更の前からある挙動（未対応）:
- 全画面の発表でもメニューバーが画面の上端に残る（Windows と Linux）。
- スライドをクリックしたあとにキーを押すと、`.deck__stage`（`tabIndex={-1}`）にフォーカスリングが出る（Windows で確認）。

## 残り

- AC #9 は macOS の実機（mallow 本体）での確認だけが残っている。

macOS は、オーナーが 2026-12-25 に確認し OK（全画面の発表を含む）。これで 3 OS の確認がそろった。「残り」に書いた項目は無い。見つかった以前からの不具合 2 件は TASK-81 に移した。
<!-- SECTION:NOTES:END -->

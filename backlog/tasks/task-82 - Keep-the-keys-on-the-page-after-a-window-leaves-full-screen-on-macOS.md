---
id: TASK-82
title: Keep the keys on the page after a window leaves full screen on macOS
status: Done
assignee: []
created_date: '2026-12-25T05:13:51Z'
updated_date: '2026-12-25T08:59:49Z'
labels:
  - bug
dependencies:
  - TASK-51.2
references:
  - src-tauri/src/full_screen.rs
priority: medium
ordinal: 103000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
On macOS, a deck presented full-screen and moved to the window with `F` gets no more key input: Escape does not end the presentation, and `F`, the slide keys and `Cmd+Enter` do nothing until the slide is clicked, which also advances it.

**Observed on 2026-12-25, while checking TASK-81 on macOS**, with keys sent by System Events and mallow frontmost. Debug builds of `main` and of TASK-81's branch behaved the same, so this predates TASK-81.

**Not established at the time of filing:** whether the WKWebView loses the window's first responder or the page only loses its focused element, and whether the other ways out of full screen — Escape or a modal ending the presentation, the window's own green button, a window full-screen without presenting — lose the keys too.

**Scope:** macOS. Windows and Linux stay as they are.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 After `F` moves a full-screen presentation to the window, Escape, `F` and the slide keys work without a click
- [x] #2 After Escape or a modal ends a full-screen presentation, the keys work without a click
- [x] #3 After leaving full screen with the window's own button, while presenting and while not, the keys work without a click
- [x] #4 Leaving full screen takes the focus from no other window
- [x] #5 Windows and Linux behave as before
- [x] #6 Checked on macOS in a real build
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 実ビルドで再現し、全画面を抜ける前後の first responder とページのフォーカスを測る。
2. `src-tauri/src/full_screen.rs`: 全画面を抜けた通知を受けて、WebView を first responder に戻す。抜け方を問わず 1 か所で受ける。
3. 緑のボタンで抜けたことを発表側に伝え、次の `F` で全画面に戻れるようにする。
4. AGENTS.md / AGENTS.ja.md。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## 原因

WKWebView が first responder を失う。ページ側の `document.activeElement` は変わらない（発表中は BODY、設定を開いたときは選択欄のまま）。

tao 0.37.2 は `windowDidExitFullScreen:` でスタイルマスクを戻し、続けて自分のビューを first responder にする（`util/async.rs` の `set_style_mask`）。そのビューは wry がウィンドウの中身を差し替えたときに外れているので、ウィンドウ自身（`TaoWindow`）が first responder のまま残る。上流の修正は tauri-apps/tao#1463 で、2026-12-25 の時点では未マージ。

## 測ったこと（2026-12-25、macOS、フロントエンド同梱のデバッグビルド）

キーとクリックは CGEvent で送った。first responder・`document.hasFocus()`・発表の状態を 20ms ごとに書き出す一時的なコードを入れたビルドで、修正の有無を切り替えて比べた。

修正なし: `F`、Escape、設定を開く（Cmd+,）、発表していないときの緑のボタンのどれでも、抜けきった時点で first responder が `WryWebView` から `TaoWindow` に移り、`document.hasFocus()` が false になった。`main` そのままのビルドでも、`F` のあと Escape と → が効かないことを画面で確かめた。発表中の緑のボタンは修正なしでは測っていない。

修正あり: 同じところで、ふつうは 10〜30ms のうちに `WryWebView` へ戻る（負荷が高いときに約 200ms が 1 回）。
- 全画面を抜ける途中で新しいウィンドウを開く・Finder を前面に出す: どちらも前面のまま。抜けたウィンドウはキーウィンドウにならない。
- 抜ける途中でもう一度 `F`: 全画面に戻り、発表の状態もずれない。続けて 4 回押しても、キーは届く。

診断コードを外した最終ビルドで、画面を見て確かめた: `F` のあとの → と Escape、Escape のあとの →、設定を Escape で閉じたあとの →、緑のボタンのあとの →・`F`・Escape。

TASK-81 のブランチ（PR #175）と合わせた診断なしのビルドでも、同じ手順で同じ結果だった。イベントの受け口は、競合しないように `usePresentationWindow` の外（`DeckView` 本体）に置いた。

## 実装の判断

- 通知のブロックからメインキューで 2 回あとに戻す。tao の復元も同じ通知からキューに積まれ、どちらのブロックが先に呼ばれるかは決まっていないため。
- `WebviewWindow::set_focus` はウィンドウを前面に出すので使わず、`Webview::set_focus` を使う。
- 緑のボタンで抜けると、発表側は全画面のつもりのままで、次の `F` が何も起こさなかった。`window:left-full-screen` を送り、`F` でウィンドウに出したのと同じ状態にする。
- 新しいクレートは無い（objc2-foundation の feature を 3 つ足しただけ。Cargo.lock は変わらない）。

## 直していないこと

- 全画面のアニメーションの途中に押したキーは落ちることがある。設定を開いて 0.5 秒後の Escape で起き、修正を無効にしたビルドでも同じ。マシンの負荷が高くアニメーションが延びたときに目立った。
- Windows と Linux の実機では確かめていない。どちらも `init` は何もせず、`window:left-full-screen` も送られない。

## Windows の確認（2026-12-25、Windows 11 Home 10.0.26300 の実機、AC #5 の Windows 分）

PR #176 をマージした `0cfc739` のフロントエンド同梱のデバッグビルドで、`scripts/paper/print-slides.md` を開いて確かめた。OS のキー入力（`keybd_event`）を送り、途中でクリックはしていない。画面の目視ではなく、キーごとにウィンドウの大きさ、発表中かどうか、スライド番号、設定の表示を読み取って判定した。どれも期待どおりだったので、直前のコミット `a1a430b` とは比べていない。
- 全画面の発表から `F` でウィンドウに出したあと、→ と ← でスライドが動き、1 回の `F` で全画面に戻り、Escape で発表が終わる。
- 全画面の発表を Escape で終えたあと、元の位置と大きさに戻り、← が効く。
- 全画面の発表中に設定を開く（Ctrl+,）と全画面を抜け、Escape で設定を閉じたあと → が効く。
- ウィンドウで始めた発表（Ctrl+Shift+Enter）を `F` で全画面、ウィンドウと変え、Escape で終わる。
- 全画面で `F` を約 80ms 間隔で 4 回押すと全画面のままで、→ と Escape が効く。

Linux は未確認なので、AC #5 は未完了のまま。

## Linux の確認（2026-12-25、Ubuntu 24.04.5 arm64、GNOME 46 / Wayland、WebKitGTK 2.52.6、AC #5 の Linux 分）

UTM（QEMU）の仮想マシンで、PR #176 をマージした `0cfc739` のフロントエンド同梱のデバッグビルドを使い、Windows と同じ手順で確かめた。キーは UTM の仮想キーボードから送り、始める前にスライド表示へ切り替えた 1 回を除いてクリックはしていない。キーごとに VM の画面を撮影して判定した。どれも期待どおりだったので、直前のコミット `a1a430b` とは比べていない。
- 全画面の発表から `F` でウィンドウに出したあと、→ と ← でスライドが動き、1 回の `F` で全画面に戻り、Escape で発表が終わる。
- 全画面の発表を Escape で終えたあと、元のウィンドウに戻り、← が効く。
- 全画面の発表中に設定を開く（Ctrl+,）と全画面を抜け、Escape で設定を閉じたあと → が効く。
- ウィンドウで始めた発表（Ctrl+Shift+Enter）を `F` で全画面、ウィンドウと変え、Escape で終わる。
- 全画面で `F` を続けて 4 回押すと全画面のままで、→ と Escape が効く。

TASK-81（PR #175）を含むビルドは、Linux ではこの手順で確かめていない。
<!-- SECTION:NOTES:END -->

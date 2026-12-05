---
id: TASK-75
title: Show the native menu in the app's UI language
status: Done
assignee: []
created_date: '2026-11-26T23:57:00Z'
updated_date: '2026-12-05T21:15:41Z'
labels:
  - feature
dependencies: []
references:
  - src-tauri/src/menu.rs
  - src/lib/i18n.tsx
  - src-tauri/src/settings.rs
  - src/lib/settings-sync.ts
  - AGENTS.md
priority: low
ordinal: 96000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The native menu bar is English whatever language the app's UI is in. Every label in `src-tauri/src/menu.rs` is an English literal — the File, Edit, View, Window and Help submenus, their items, Open Recent's "No Recent Folders" entry and the macOS-only Install / Uninstall 'mallow' Command… items — while the rest of the UI follows `lib/i18n` (ja / en). Seen again while preparing the Microsoft Store screenshots (TASK-64, 2026-11-27): the Japanese set shows `File / Edit / View / Help` above a Japanese UI.

**Why it is English today.** TASK-12.4 kept it so ("Menu labels stay English"): the menu is built in Rust, in `setup`, before any window exists, while the UI language lives in the WebView's localStorage (`lang`, falling back to the OS locale and then to Japanese). Rust cannot read that store, so translating the menu needs the language to reach Rust and the menu to be relabelled when it changes.

**To settle at the start:**
- **Where Rust learns the language at launch.** The first menu is built before any window can report anything. Candidates: move `lang` into settings.json as a store-backed preference (then `commit_setting` already orders and relays it, and Rust reads it in `setup`), with a one-time read of the localStorage value; or keep it in localStorage, build the first menu from the same OS-locale fallback in Rust, and relabel when the first window reports. The second can show the wrong language until a window mounts.
- **How a change reaches the menu.** A language change already goes out as `settings:change`; the menu side can rebuild or call `set_text` on each item. Either way ids, accelerators, enabled state (the per-window gates in `MenuState`) and the Open Recent entries must survive it.
- **Predefined items.** The macOS app menu (About, Services, Hide, Hide Others, Show All, Quit), the Edit menu's Undo / Redo / Cut / Copy / Paste / Select All, Window's Minimize / Zoom and the Help menu's About take their text from muda. Whether each platform localizes them on its own or mallow has to pass the text is unmeasured.
- **The macOS Window menu's own entries** that AppKit appends (the open windows) are the system's and are out of scope.

**Documentation.** AGENTS.md's "Known follow-ups" says the menu is English on every platform and that README states this as deliberate; README has no such sentence today, so that claim is stale either way and goes with this task.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Where Rust reads the UI language at launch, and how a change reaches the menu, are settled at the start and recorded in the task
- [x] #2 With the UI language set to Japanese, every label mallow sets in the menu bar is Japanese on macOS, Windows and Linux, and with English it is English; whether the predefined items follow is measured and recorded per platform
- [x] #3 Changing the language in Settings relabels the menu in every open window without a restart
- [x] #4 With no stored language, the menu comes up in the same language the UI falls back to
- [x] #5 Relabelling leaves ids, accelerators, the per-window enabled state and the Open Recent entries unchanged, and the label table per language is covered by a Rust unit test
- [x] #6 AGENTS.md no longer describes the menu as English-only, and README says nothing that contradicts the result
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 着手時の判定（2026-12-05 オーナー決定）: 言語の正本は localStorage のまま。各ウィンドウが表示中の UI 言語を lang の effect で Rust に報告し（report_ui_language）、Rust はメニューを set_text で貼り替え、settings.json の Rust 所有キー menuLanguage に記録する。起動時はその記録でメニューを組み、記録がなければ英語で組んでマウント時の報告で貼り替える。定義済み項目も mallow が文言を渡す。
2. Rust: menu_text.rs に言語×ラベルの表（macOS / それ以外の慣習差は引数）とユニットテスト。
3. menu.rs: 定義済み項目を PredefinedMenuItem で明示構築し、全ラベル付き項目のハンドルを MenuState に保持。report_ui_language で貼り替え・記録。Open Recent の空表示は固定 id で貼り替え。
4. フロント: lib/tauri の reportUiLanguage と App の lang effect、Settings 型に menuLanguage（Rust 所有）を追加。
5. AGENTS.md の Known follow-ups と menu.rs 説明を更新。macOS で実測、Windows / Linux は未計測として残す。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## 着手時の判定（2026-12-05 オーナー決定、AC #1）

- **起動時の言語の出どころ**: 言語の正本は localStorage の `lang` のまま。各ウィンドウが UI の解決した言語（保存値、なければ OS ロケールからのフォールバック）を `App` の `lang` の effect で `report_ui_language` に報告する。Rust はメニューを貼り替え、settings.json の Rust 所有キー `menuLanguage` に記録する。次回起動はその記録で組む。`lang` を store 管理の設定へ移す案は、描画前に同期で読むために localStorage の複製が残って書き込みが 2 系統になり、移行も要るため採らなかった。
- **記録がない初回起動**（このバージョンへの更新直後を含む）は英語で組み、ウィンドウのマウント時の報告で貼り替える（OS ロケール推定は初回だけのために 3 プラットフォーム分の分岐が要るので見送り）。
- **変更の届け方**: 作り直しではなく、全ラベル付き項目のハンドルを `MenuState` に持たせて `set_text` する。言語変更は既存の `settings:change` で各ウィンドウの `lang` が変わり、それぞれが報告する（最初の報告で貼り替わり、残りは何もしない）。
- **定義済み項目**: muda の既定文言はどの環境でも英語で、OS は訳さない（muda-0.20.0 `src/items/predefined.rs`）。そのため mallow が文言を渡し、貼り替えの対象に含めた。

## 実装

- `src-tauri/src/menu_text.rs`: 言語 × ラベルの表。macOS と Windows・Linux の言い回しは引数で分ける（`recent_label` と同じく、1 台で両方をテストするため）。ラベルは muda のニーモニック記法。英語は muda の印をそのまま残すので見た目は従来と同じ。日本語は、英語にニーモニックがある項目にだけ Windows・Linux で `(&X)` を付ける。「ウィンドウ」は macOS の「ウインドウ」ではなく `lib/i18n` の表記に合わせた。
- `menu.rs`: 定義済み項目を `PredefinedMenuItem` で明示的に組み、`Labels` で構築と記録を 1 か所にまとめた。Open Recent の空表示には固定 id `recent:none` を付け、貼り替え時にサブメニューから探す。この id は `menu_action` でパスとして読まれないよう対応付けてある。unattended ビルドでは `MenuState` がないので何もせず `Ok`（settings.json にも書かない）。
- README.ja.md のメニュー名は英語表記だったため日本語ラベルに改め、両 README に「メニューは設定の言語に従う」と追記。AGENTS.md / AGENTS.ja.md の Known follow-ups から英語固定の項を削除し、menu.rs と menu_text.rs の説明を追加。

## 計測（macOS、2026-12-05、`pnpm tauri build --debug --no-bundle --no-sign` のバイナリを System Events で読む）

- `menuLanguage` を "ja" にして起動 → メニューバーは最初「ファイル / 編集 / 表示 / ウィンドウ」で組まれる。UI が英語（デバッグバイナリ独自の WebKit データで `lang` が未保存、OS は英語）のウィンドウがマウントすると「File / Edit / View / Window」へ貼り替わり、`menuLanguage` は "en" に。
- デバッグ用 localStorage に `lang=ja` を入れて起動 → mallow が設定する全ラベルが日本語。定義済み項目（mallow について・サービス・mallow を隠す・ほかを隠す・すべてを表示・mallow を終了・取り消す・やり直す・カット・コピー・ペースト・すべてを選択・しまう・拡大/縮小・ウィンドウを閉じる）も追従。アクセラレータ（N/O/P/E/W/Z/X/C/V/A/F/G/B/[/]）と有効状態（印刷・PDF は有効、戻る・進むは無効）は英語時と同じで、Open Recent は 10 件が残った。次回起動は記録どおり最初から日本語。
- AppKit が自分で足す項目（Close All・AutoFill・Start Dictation…・Emoji & Symbols・Enter Full Screen・Minimize All・Zoom All・Fill・Center など）は英語のまま。これはシステム側の項目で対象外。
- 計測で変えた値（デバッグ用 localStorage の `lang`、settings.json の `menuLanguage`）は元に戻した。

## 未計測（オーナーの確認待ち）

- AC #2: Windows と Linux での表示（定義済み項目の追従、`(&X)` の表示を含む）。
- AC #3: 設定画面から言語を変えたときの貼り替え（複数ウィンドウ）。今回の計測は起動時とマウント時の報告による貼り替えだけで、設定画面は自動操作できなかった。Windows・Linux はウィンドウごとにメニューバーを持つので、全ウィンドウに反映されるかもそこで見る。
- AC #4: UI のフォールバックが英語の場合だけ確認済み。OS が日本語で `lang` 未保存の場合、記録がない初回はマウントまで英語になる（判定どおり）。

## オーナー確認（2026-12-05）

- AC #2: Windows・Linux とも日本語 UI で mallow が設定する項目が日本語になった（編集メニューで確認）。定義済み項目も追従し、Windows・Linux では `(&X)` のニーモニック表記が出る。Linux の編集メニューに取り消す・やり直すがないのは従来どおり（muda の GTK バックエンドが持たない）。macOS は上の計測どおり。
- AC #4: 確認 OK。
- AC #3: Windows・macOS は設定画面で言語を変えた瞬間にメニューが変わった。**Linux は再起動するまで変わらなかった。**

## Linux で即時に変わらなかった原因と対処

- muda 0.20.0 の GTK バックエンドはサブメニュー見出しを `gtk::Box` の中の `AccelLabel` で描く（`create_gtk_submenu`）。`set_text` が呼ぶ `gtk_menu_item_set_label` は子が `GtkLabel` のときしか書き換えないので、見出しは muda の状態だけ更新され、画面は古いままになる。通常項目と定義済み項目は子が `GtkLabel` なので届くはず（ソースからの推定で、未計測）。
- 対処として `rebuild_submenu_titles`（Linux のみ）を追加した。貼り替えのあと各トップレベルのサブメニューをメニューバーから外して同じ位置に戻し、muda が保持する項目から GTK のウィジェットを組み直す。File の中の Open Recent の見出しもこれで組み直される。項目自体は muda のものなので、id・アクセラレータ・有効/無効はそのまま戻る。
- macOS 上で cfg を一時的に広げて型検査（clippy）だけ通した。Linux 実機での動作は未確認のため、AC #3 は Linux の再確認まで未チェックにしておく。

- AC #3（2026-12-06 オーナー確認）: `rebuild_submenu_titles` を入れた Linux ビルドで、設定画面から言語を変えると再起動なしでメニューが切り替わった。

- PR #158 でマージ（2026-12-06、321b6fa）。
<!-- SECTION:NOTES:END -->

---
id: TASK-74
title: Find where the time to render a code-heavy markdown document goes
status: Done
assignee: []
created_date: '2026-11-23T06:07:00Z'
updated_date: '2026-12-06T00:42:07Z'
labels:
  - research
dependencies: []
priority: low
ordinal: 95000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
TASK-70 (doc-3) timed, from the launch command to the last change of the window on screen, mallow 0.15.0 and three other viewers opening generated documents. On the ~200 KiB Medium document (headings, tables, code blocks) mallow was the **slowest of the four, 1,576 ms** against MD Viewer 1,477, Marky 1,304 and SkimDown 978, with no overlap across five runs; on the ~1 MiB Large document (378 code blocks) it took 3,436 ms against Marky's 2,938 and SkimDown's 1,709, though MD Viewer took 4,377. On the Small document the four were within 0.2 s of each other, so the gap grows with the document, which points at per-block work (Shiki highlighting, the markdown pipeline, the enhancements effect) rather than at launch.

Find where the time between the document's text arriving and the last change on screen goes, on a built app (Web Inspector's timeline), and say which part is avoidable — for instance highlighting blocks that are not on screen yet. Measure any change with doc-2's procedure against doc-3's Medium and Large numbers.

Out of scope: a change before the cause is known; launch time, where mallow is within the others' spread.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The render time of doc-3's Medium and Large documents is broken down by phase on a built app
- [x] #2 Each avoidable part is named with its expected saving, and the change that would remove it is proposed (as this task's own change or as a follow-up task)
- [x] #3 Any change made is measured with doc-2's procedure, five runs, against doc-3's Medium and Large complete times
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. 計測 (完了): フェーズの時刻を記録する計測用ビルド (コミットしないパッチ) を doc-2 の手順で Medium / Large 各 5 回起動し、launchwatch の画面変化と突き合わせる。launchwatch に起動時刻 (epoch) を、run.mjs に --frames-dir を追加。
2. 切り分け (完了): Node で markdown-it と Shiki の内訳 (ハイライトなし、単一テーマ、トークン化のみ) を測る。
3. このタスクの変更: コピーボタンと .code-block の枠をレンダラの HTML に含め、クリックは article への委譲で処理する。最初のペイント後に 378 ブロックを書き換えて全体のレイアウトをやり直す約 400 ms (Large) をなくす。デッキでは出さない。
4. 変更後を doc-2 の手順で 5 回計測し、doc-3 と変更前ビルドと比べる。
5. 残りの削れる部分 (画面外のハイライトの後回し、2 テーマで 2 回のトークン化、画面外のレイアウト) はフォローアップとして提案する。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## 内訳 (AC #1)

doc-2 の手順 (warm・args、各 5 回、2026-12-06、MacBook Air M2) で、フェーズの時刻を記録する計測用ビルド (main にコミットしないパッチ。`_sandbox/bench/results/task-74/instrument.patch`) を起動し、launchwatch の画面変化の時刻と突き合わせた。launchwatch が起動の壁時計時刻を出すようにしたのはこのため。値は起動コマンドからの ms で、Medium・Large とも 1 回目 (新しいバイナリの初回起動) を除く 4 回のおおよその中央値。

| フェーズ | Medium | Large |
| --- | --- | --- |
| テキスト到着 (read_file の完了) | 約 980 | 約 1,000 |
| ハイライタの生成と文法の読み込み | 約 50 | 約 65 |
| markdown-it の描画 (Shiki を除く) | 約 140 | 約 630 |
| Shiki のハイライト | 約 350 (90 ブロック) | 約 1,070 (378 ブロック) |
| React のコミット (HTML の挿入) | 約 145 | 約 630 |
| スタイルとレイアウト | 約 65 | 約 290 |
| article が画面に出るまでの残り (ペイント) | 約 60 | 約 100 |
| article の表示後、最後の変化まで | 0 | 約 420 |

- 描画した HTML は Medium 1.3 MB・23,386 要素、Large 5.4 MB・97,576 要素。大半は Shiki がトークンごとに出す `style` 付きの span。
- Large の表示後の約 420 ms は、コピーボタンを足す effect (`enhanceCodeBlocks`) が、表示済みの article の 378 ブロックを書き換えたことで起きた 2 回目のスタイル・レイアウト・ペイント。画面の録画で、article の出現 → コピーボタンの出現 → フッタの文字数の順に変わることを確認した。Medium ではボタンが article と同じフレームで出ていた。
- Node (V8) での切り分け: Large の描画 1,158 ms のうちハイライトが約 1,040 ms、markdown-it 本体は 118 ms (素の markdown-it 42 ms、fuzzy linkify 込みで 115 ms)。Shiki は 2 テーマ 1,038 ms に対して 1 テーマ 532 ms、トークン化だけで 455 ms で、2 テーマのためにトークン化を 2 回している。WebKit (JSC) では markdown-it 本体が約 630 ms と V8 の約 5 倍で、そちらの内訳は分けていない。

## 削れる部分と提案 (AC #2)

1. **表示後のコピーボタン追加による 2 回目のレイアウトとペイント** — Large で約 420 ms、Medium で 0。このタスクで変更した: 枠とボタンを markdown のレンダラが HTML に含め (`frameCodeBlock`)、クリックは article の 1 つのリスナーで受ける。デッキでは出さない (`copyButtons: false`)。
2. **画面外のコードブロックのハイライト** — 最初に画面に出るまでの時間から Large で最大約 1,000 ms、Medium で約 300 ms。ハイライトしない `<pre>` は HTML が小さいので、コミットとレイアウトも短くなる見込み。先に素のテキストで描画し、画面外のブロックを後からハイライトする。TASK-29 の不変条件 (article の HTML を書くのは強化を再実行するときだけ)、検索の MutationObserver、印刷と PDF 書き出し、unattended の描画完了の合図に関わるので、フォローアップのタスクとして提案する。
3. **2 テーマで 2 回のトークン化** — Shiki の時間の約半分 (Large 約 530 ms、Medium 約 175 ms、2 と重なる)。css-variables テーマへの切り替えは見た目が変わり、1 回のトークン化で 2 テーマの色を出すには Shiki の外で作る必要がある。見た目の判断を含むのでフォローアップとして提案する。
4. **画面外のレイアウト** — `content-visibility: auto` で Large 最大約 290 ms、Medium 約 65 ms。アウトラインのスクロール連動、検索のスクロール、印刷に影響するので、2 の後に残るかを見てから判断する。

削れないと判断したもの: markdown-it 本体 (fuzzy linkify は以前の版と同じリンクを保つために有効にしている)、React のコミット (HTML の解析で、大きさは Shiki の span が決める。2 で小さくなる)。

## 変更の計測 (AC #3)

同じセッションで変更前 (TASK-73 の変更後ビルド = 現 main 相当) と変更後を 5 回ずつ計測した。complete の中央値 (min–max):

| 文書 | doc-3 (0.15.0) | 変更前 | 変更後 |
| --- | --- | --- | --- |
| Medium | 1,576 (1,529–1,617) | 1,723 (1,621–7,914) | 1,710 (1,626–1,988) |
| Large | 3,436 (3,392–3,513) | 4,180 (4,072–9,116) | 3,752 (3,691–3,799) |

- Large は約 430 ms 短くなった。変更前の 1・2 回目は外乱を受けていて (Medium 7,914 ms など)、これを除く 3〜5 回目 (4,072–4,180) と変更後 (3,691–3,799) の範囲は重ならない。変更後の画面の変化からコピーボタンの出現が消え、complete は article の出現の約 30 ms 後 (フッタの文字数) になった。
- Medium は変わらない (もともとボタンが article と同じフレームで出ていた)。
- doc-3 より遅いのは、このセッションのウィンドウが 1560×933 で doc-3 の 1071×730 より大きく (run.mjs はウィンドウ位置の記録を戻さない)、描画する範囲が広いことと、版の違いによる。doc-3 との差は同じ条件の比較ではない。
- メモリ: 最初のセッションで変更後の Medium の footprint が 247 / 約 425 MiB の 2 通りに分かれた (差は WebContent の WebKit malloc で、RSS は footprint より小さい)。追加の 8 回では 242–269 MiB (変更前 245–252) で再現しなかったので、20 秒時点の GC の有無と判断した。追加計測のセッションは Chrome の負荷 (load average 26) を受けていて、その時刻は使っていない。

## 計測手段の追加

- launchwatch が起動の壁時計時刻 (`launchedAtEpochMs`) を出すようにした。アプリが自分で記録した時刻を画面のタイムラインに置くため。
- run.mjs に `--frames-dir` (変化ごとのウィンドウ画像を実行ごとのフォルダに残す) を追加した。doc-2 に追記した。
- Web Inspector のタイムラインは使っていない。計測用ビルドの時刻記録と画面の録画で分けた。

## 確認

`pnpm lint`・`pnpm build`・`pnpm test` (823 件) が通った。`pnpm mutation --since main` は 46.7% と出たが、`copyButtons` の 4 つの変異は手で当てるとテストが落ちる (markdown.test.ts の 3 件、deck.test.ts の 1 件)。生き残りは一度だけ実行される初期化 (`createMarkdownIt` と `getMd` のキャッシュ) の行で、mutator が実行するテストを選べていないと見ている。残りは変更前からある `localImageRule` と `getMd` のキャッシュの変異。Rust 側は変更していない。実アプリでコピーボタンを押す操作 (クリックの委譲、コピー後の表示) は確認していない。

## フォローアップ

AC #2 で提案した変更のうち、2 と 3 をタスクにした: TASK-78 (画面外のコードブロックのハイライトを表示後に回す)、TASK-79 (2 テーマの色を 1 回のトークン化で出す)。4 (画面外のレイアウト) は TASK-78 の後に残るかを見てから判断する。
<!-- SECTION:NOTES:END -->

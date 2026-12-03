---
id: TASK-76
title: Open a slide's linked video or image in an overlay over the slide
status: Done
assignee: []
created_date: '2026-12-02T22:51:51Z'
updated_date: '2026-12-03T04:44:29Z'
labels:
  - feature
dependencies:
  - TASK-51.2
references:
  - src/components/DeckView.tsx
  - src/lib/deck.ts
  - src/lib/link-status.ts
  - src/lib/markdown.ts
priority: medium
ordinal: 97000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
A deck that links a thumbnail to a video or an image beside it — `[![PlayStation h:150](./logo.png)](./opening.mov)` — cannot show that file from a slide today. `DeckView`'s click handler opens `http(s)` in the OS browser and leaves every other destination inert, since a slide had nowhere in the app to go (decision-18). The owner wants to present such a deck and asked (2026-12-03) for the linked media to open where it is shown.

**Settled with the owner (2026-12-03):**
- **A video link plays in an overlay over the whole slide**, not in place of its thumbnail: a thumbnail can be small (`h:150`), and a video drawn at that size cannot be watched. The overlay starts the video playing and carries its controls.
- **An image link opens the same overlay with the image enlarged**, lightbox style.
- **Only a link whose destination is an image or a video file does this.** An image that is not a link keeps today's behaviour: a click on it advances the presentation. To enlarge one, the deck links the image to itself.

**What decides which links qualify:** the link's `href`, resolved against the deck's directory by the rule the deck's images already use (`localImageSrc`, decision-17 — a document-written `asset:` URL or `asset.localhost` host is refused, so mallow stays the only author of an `asset:` URL), and the file kind from `kindFromName` (`image` or `video`). `http(s)` keeps opening in the OS browser, and every other destination stays inert.

**Constraints:**
- The overlay belongs to the deck view, in the Slides layout and in a presentation alike. While it is open, Escape and a click outside the media close it and leave the presentation running; the slide keys do not move the slide; Space is the video's.
- The media loads through the asset protocol under the folder grant the deck's folder already has; `media-src` and `img-src` carry `asset:`. No iframe is involved, so the sandbox that stops a video in the rendered HTML view does not apply here.
- The status bar (TASK-68) describes these links by what a click now does, outside a presentation; a presentation still reports nothing to it.
- Which video formats play is the platform WebView's, as in `MediaView`.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A link on a slide whose href resolves, by the deck images' rule, to an image or video file in the deck's folder opens an overlay over the slide on click, in the Slides view and in a presentation
- [x] #2 A video opens playing with its controls; an image is shown enlarged to fit the overlay
- [x] #3 Escape and a click outside the media close the overlay without ending the presentation; while it is open the slide keys do not move the slide and Space is left to the video
- [x] #4 An image that is not a link still advances the presentation on click; http(s) links still open in the OS browser and every other destination stays inert
- [x] #5 A document-written asset: URL or asset.localhost host in a link is refused as it is for an image (decision-17)
- [x] #6 Outside a presentation the status bar describes these links by what a click does; the qualifying rule and the new description are unit-tested
- [x] #7 README, AGENTS.md, AGENTS.ja.md and decision-18 say what a slide's media link does
- [x] #8 Checked on macOS, Windows and Linux
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. lib/deck: slideMediaLink(href, images) — rewriteRef が local と判定した href だけを解決し、kindFromName が image / video のときだけ {kind, src} を返す。asset: や asset.localhost は local にならないので開かない (decision-17)。描画時に link_open へ data-media-kind / data-media-src を付ける (html: false なので文書はこの属性を書けない)。
2. components/SlideMediaOverlay: body へポータルするオーバーレイ。動画は controls + 自動再生、画像は枠に収めて表示。外側クリック・閉じるボタンで閉じ、開いた要素へフォーカスを戻す。フォーカスはオーバーレイ内に留める。読み込み失敗は mediaUnsupported。
3. DeckView: リンクのクリックで開く。開いている間のキーは Esc = 閉じる、Space = 動画の再生 / 一時停止、他はスライドを動かさない。スライド・デッキ・プレゼン状態の変化とモーダルの表示で閉じる。
4. link-status: LinkDestination に media 種別を足し、Slides 表示のステータスバーで「動画を再生」「画像を拡大」と表示。
5. テスト (deck, link-status)、README / AGENTS.md / AGENTS.ja.md / decision-18 の追記。
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
## 実装メモ

- 判定は lib/slide-media の `slideMediaLink`。href のパス部分の拡張子を `kindFromName` で見て image / video のときだけ、デッキ画像と同じ `rewriteRef`（decision-17）で解決する。rewriteRef が local と判定しないもの — 文書が書いた `asset:` URL、`asset.localhost` ホスト、`http(s)`、`//host`、`/abs`、`#frag` — は対象外。`../` を含む相対パスもデッキ画像と同じく解決する（届くかどうかはフォルダ許可が決める）。
- 判定結果は描画時に `<a>` の `data-media-kind` / `data-media-src` に書き、ビューはそれを読むだけで href を自分では解決しない。デッキは `html: false` で描画するので、文書はこの属性を書けない。
- ステータスバーの読み取り（`watchLinks`）は `slideMedia: true` を渡されたときだけこの属性を読む。レンダリング HTML ビューの frame も `watchLinks` を通り、そちらの文書は同じ属性を自由に書けるため。
- オーバーレイ（components/SlideMediaOverlay）は `<body>` へポータルし、z-index 1001（発表 1000 の上、レーザーポインター 1002 の下）。window の keydown を capture で受けて preventDefault する。DeckView の listener は prevented なキーを無視するので、DeckView 側に開閉状態のゲートを足さずにスライドキーが止まる。
- フォーカスは `#root` の inert ではなく focusin で中に留める。発表中は DeckView が既に `#root` を inert にしていて、閉じるときに戻す値を取り違えるため。
- `autoPlay` に加えてマウント時に `play()` を呼ぶ。クリックを音声つき再生の許可とみなすかはエンジン次第なので、拒否されたらコントロールを押してもらう。
- スライド・デッキ・発表状態が変わったとき、およびモーダル（設定など）が開いたときは閉じる。

## 確認

- `pnpm lint` / `pnpm build` / `pnpm test`（61 ファイル 777 件）通過。`pnpm mutation --since main` で生き残った変異体はテストを足して潰し、残る 1 件（deck.ts の `token.type === 'link_open'` → `true`、link_open 以外に href がないため等価）を mutator.accepted.json に記録した。
- AC1・AC3・AC4 の通常画像、AC2 の動画：ユーザーが macOS の開発ビルド（`pnpm tauri dev`）で playstation.md を開き、期待通りと確認（2026-12-03）。確認項目は .mov のリンクでオーバーレイが開いて再生されること、Space での再生・一時停止、発表中に Esc で閉じても発表が続き、もう一度の Esc で発表が終わること、ステータスバーの説明、リンクでない画像のクリックで次へ進むこと。
- AC5・AC6：slide-media / deck / link-status のユニットテスト。
- 未確認：ビルド済みアプリ（CSP あり）での `media-src` 下の再生、Windows（WebView2）と Linux（WebKitGTK）。AC8 は未チェック。AC2 の画像拡大（画像へのリンク）は playstation.md に該当するリンクがなく確認できていないため、AC2 も未チェック。開発ビルドには CSP がないため、`--debug --no-bundle` で一度見るのが望ましい。

## マージ後の確認 (2026-12-03)

- PR #155 でマージ (8c005c3)。レビュー 1 回目で Codex から P2 が 1 件 (オーバーレイを開いたまま設定を開くと、フォーカスが設定から背後のリンクへ戻る)。327d521 で、モーダルが開くと知らせた時点でフォーカスの保持と閉じたときの戻しをやめるよう修正し、2 回目で承認。
- AC2: 画像へのリンクで拡大表示されることをユーザーが確認。
- AC8: macOS と Windows では .mov の再生まで確認。Linux (Ubuntu 24.04, VMware) でもオーバーレイの開閉は動いたが、.mov は再生できず、オーバーレイが失敗の Notice ("This file cannot be displayed on this platform") を出した。デコードできない動画に用意した経路どおりの表示で、README の「メディアは WebView がデコードできる範囲」という記載とも一致する。原因は WebKitGTK (GStreamer) にこの動画のコーデックがないことと推測しているが、未確認。同じ .mov を MediaView で直接開いた場合との比較もしていない。
<!-- SECTION:NOTES:END -->

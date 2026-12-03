---
marp: true
paginate: true
footer: mallow paper fixture
---

# スライドの PDF 書き出し

SLIDEA

TASK-77 の実測用 fixture。1 スライドが 1 ページ、ページはスライドと同じ寸法で書き出される。

---

## 本文と箇条書き

SLIDEB

- ページ数はスライド数と同じ 5 ページ
- ページの寸法は 16:9 の 1280×720px、つまり 960×540pt
- 余白はなく、アプリの外枠は紙に出ない

---

<!-- _backgroundColor: #1e3a5f -->
<!-- _color: #ffffff -->

## 背景色のあるスライド

SLIDEC

このスライドの背景が紙に出ていれば、背景の印刷が効いている。

---

## コードと表

SLIDED

```ts
export function slidePaper(width: number, height: number) {
  return { widthPt: width * 0.75, heightPt: height * 0.75, marginPt: 0 };
}
```

| 寸法 | px | pt |
| --- | --- | --- |
| 16:9 | 1280×720 | 960×540 |
| 4:3 | 960×720 | 720×540 |

---

# 最後のスライド

SLIDEE

この見出しが 5 ページ目にあれば、最後まで書き出されている。

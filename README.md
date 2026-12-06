# 議員の位置を比べる ― 連邦議会の理想点推定 / Comparing Legislators' Positions: Ideal Point Estimates for the U.S. Congress

[日本語](#日本語) ・ [English](#english)

## 日本語

米国連邦議会の議員（第 46〜119 議会、上下院）の位置を、推定の仮定を変えたいくつかの尺度で並べて比べるためのウェブサイトです。
画面は日本語と英語を切り替えられます。

サイト: https://tsuji-y.github.io/congress-ideal-points/

### できること

- **時系列**: 議会ごとの党の平均・中央値や党の差を、尺度を重ねて比べる
- **分布**: 1 つの議会の上下院の議員の分布を見る
- **比較**: 2 つの尺度を議員ごとの散布図で比べる
- **議員**: 1 人の議員の値の移り変わりを見る
- **方法**: 推定の方法、データ、比べられる範囲と限界の説明

### 尺度

| 尺度 | 範囲 |
|---|---|
| 党の結束スコア | 第 46〜119 議会 |
| 基本の 1 次元 IRT（議会ごと） | 第 46〜119 議会 |
| 2 次元 IRT（議会ごと） | 第 46〜119 議会 |
| 大差の採決だけで推定した位置 | 第 46〜119 議会 |
| 採決ごとの党の項を入れた IRT（党内の位置） | 第 46〜119 議会 |
| 階層 IRT（事前平均に党・地域・在職期数）と、その共変量からのずれ | 第 46〜119 議会 |
| 同一法案でつないだ IRT（Asmussen and Jo の方式） | 第 102〜116 議会 |

- 党の結束スコアのほかは、暫定の推定値です。値や定義が変わることがあります。
- 議会ごとに推定した尺度は、目盛りを議会・議院ごとに決めているので（多くは、その議会・議院の中で平均 0・標準偏差 1）、議会をまたいで水準を比べることはできません。
  議会と上下院をまたいで同じ尺度に置くことをねらったのは、同一法案でつないだ推定だけです。
  ただし下院では、多数党が替わった議会の前後で、この推定の値の水準が両党そろってずれます（大きさは「方法」のタブと尺度の注記にあります）。
  多数党が違う議会のあいだで下院の水準を比べるときは、注意してください。
- 定義と注意は、サイトの「方法」のタブと、各尺度の注記にあります。
- Voteview が配っている DW-NOMINATE などのスコアは、このサイトには含めていません。[Voteview](https://voteview.com/data) から入手できます。

### データの出所

- [Voteview](https://voteview.com/data): 点呼投票、議員名簿、大統領の賛否の表明
- ProPublica の法案の一括データ（第 101〜117 議会）: 提案者と共同提案者、同じ形の関連法案、提出時の題名
- [@unitedstates/congress-legislators](https://unitedstates.github.io/congress-legislators/): 議員の番号の対応表

### ライセンス

- コード（`docs/index.html`、`docs/assets/`、`tools/`、`tests/` の試験のスクリプト）: MIT ライセンス（[LICENSE](LICENSE)）
- 推定値と説明の文章（`docs/data/` のファイル。`tests/fixtures/data/` の作り物の値も同じ扱い）: CC BY 4.0（[DATA_LICENSE.md](DATA_LICENSE.md)）。
  議員の名前・ICPSR 番号などの識別の項目は Voteview に由来し、このライセンスの対象外です。

### 引用

値を使うときは、このサイトと、もとの記録の出所である Voteview を引用してください。

> tsuji-y. 2026. Comparing Legislators' Positions: Ideal Point Estimates for the U.S. Congress. https://tsuji-y.github.io/congress-ideal-points/ (accessed [日付]).
>
> Lewis, Jeffrey B., Keith Poole, Howard Rosenthal, Adam Boche, Aaron Rudkin, and Luke Sonnet. 2026. Voteview: Congressional Roll-Call Votes Database. https://voteview.com/

同一法案でつないだ推定の方法は、次の論文によります。

> Asmussen, Nicole, and Jinhee Jo. 2016. "Anchors Away: A New Approach for Estimating Ideal Points Comparable across Time and Chambers." Political Analysis 24 (2): 172–188. https://doi.org/10.1093/pan/mpw003

値は版によって変わることがあります。使うときは、参照した日付と、`docs/data/meta.json` の `generated_at`（生成日時）を控えてください。

### 手元で見る

```
python3 -m http.server --directory docs 8765
# http://localhost:8765/ を開く
```

`docs/` がそのまま公開されるサイトで、外部から読み込むものはありません。このリポジトリには、サイトのファイルと、その試験・道具が入っています。
作りの詳細とデータの形式は [DEVELOPING.md](DEVELOPING.md)（英語）にあります。

## English

A website for comparing the positions of members of the U.S. Congress (Congresses 46–119, House and Senate) across several
measures that make different estimation assumptions. The interface switches between Japanese and English.

Site: https://tsuji-y.github.io/congress-ideal-points/

### What you can do

- **Time series**: compare party means, medians and party gaps across Congresses, with several measures overlaid
- **Distribution**: see the distribution of members in both chambers in one Congress
- **Compare**: compare two measures in a scatter plot of members
- **Member**: follow one member's values over time
- **Methods**: how the measures were estimated, the data, what can be compared and the limits

### Measures

| Measure | Coverage |
|---|---|
| Party unity score | Congresses 46–119 |
| Baseline 1-D IRT (Congress by Congress) | Congresses 46–119 |
| 2-D IRT (Congress by Congress) | Congresses 46–119 |
| Position from lopsided votes only | Congresses 46–119 |
| IRT with a party term for each vote (within-party position) | Congresses 46–119 |
| Hierarchical IRT (party, region and seniority in the prior mean) and its deviation from the covariate prediction | Congresses 46–119 |
| IRT bridged on identical bills (Asmussen and Jo method) | Congresses 102–116 |

- All measures except the party unity score are provisional estimates; values or definitions may change.
- Measures estimated Congress by Congress have their scale set within each Congress and chamber (for most, mean 0 and
  standard deviation 1), so their levels cannot be compared across Congresses. Only the estimate bridged on identical bills aims to put
  both chambers and different Congresses on one scale. In the House, however, the level of that estimate shifts for both parties
  together at the Congresses where majority control changed (the sizes are given in the Methods tab and in the note on the measure);
  take care when comparing House levels between Congresses with different majorities.
- Definitions and cautions are in the Methods tab of the site and in the notes on each measure.
- Voteview's own scores (DW-NOMINATE and others) are not included; they are available from [Voteview](https://voteview.com/data).

### Data sources

- [Voteview](https://voteview.com/data): roll-call votes, member list, presidential positions
- ProPublica bulk bill data (Congresses 101–117): sponsors and cosponsors, related bills marked as identical, titles as introduced
- [@unitedstates/congress-legislators](https://unitedstates.github.io/congress-legislators/): member identifier crosswalk

### License

- Code (`docs/index.html`, `docs/assets/`, `tools/`, and the test scripts under `tests/`): MIT License ([LICENSE](LICENSE))
- Estimates and the text describing them (the files under `docs/data/`; the synthetic values in `tests/fixtures/data/` are
  treated the same way): CC BY 4.0 ([DATA_LICENSE.md](DATA_LICENSE.md)). Identifying fields such as member names and ICPSR
  numbers come from Voteview and are not covered by this license.

### How to cite

When you use the values, please cite this site and Voteview, the source of the underlying records.

> tsuji-y. 2026. Comparing Legislators' Positions: Ideal Point Estimates for the U.S. Congress. https://tsuji-y.github.io/congress-ideal-points/ (accessed [date]).
>
> Lewis, Jeffrey B., Keith Poole, Howard Rosenthal, Adam Boche, Aaron Rudkin, and Luke Sonnet. 2026. Voteview: Congressional Roll-Call Votes Database. https://voteview.com/

The method of the estimate bridged on identical bills is that of:

> Asmussen, Nicole, and Jinhee Jo. 2016. "Anchors Away: A New Approach for Estimating Ideal Points Comparable across Time and Chambers." Political Analysis 24 (2): 172–188. https://doi.org/10.1093/pan/mpw003

Values may change between versions; note the date you accessed them and the `generated_at` time in `docs/data/meta.json`.

### View locally

```
python3 -m http.server --directory docs 8765
# open http://localhost:8765/
```

`docs/` is the published site, as it is; nothing is loaded from outside. This repository holds the site files and their tests
and tools. Technical details and the data contract are in [DEVELOPING.md](DEVELOPING.md).

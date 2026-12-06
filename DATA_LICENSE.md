# データのライセンス / Data license

[日本語](#日本語) ・ [English](#english)

## 日本語

© 2026 tsuji-y

次のものは、[クリエイティブ・コモンズ 表示 4.0 国際（CC BY 4.0）](https://creativecommons.org/licenses/by/4.0/deed.ja)で提供します。

- `docs/data/` のファイルにある、このプロジェクトで計算した値（推定値と、議会・議院ごとの集計）
- `docs/data/meta.json` と `docs/data/methods.json` の文章（尺度の説明と注記、方法の説明）
- `tests/fixtures/data/` の試験用の作り物の値と、そこにある同じ文章の写し（作り物の値は研究結果ではありません）

使うときは、出所としてこのサイト（https://tsuji-y.github.io/congress-ideal-points/ ）を示し、手を加えた場合はその旨を書いてください。
引用の書き方は [README](README.md#引用) にあります。

- 議員の識別の項目（名前、ICPSR 番号、bioguide の番号、生年と没年、党、州、選挙区）は、Voteview の議員名簿に由来します（`docs/data/` と `tests/fixtures/data/` の両方）。
  これらはこのライセンスの対象外で、Voteview の条件に従います。使うときは Voteview を引用してください。
- 推定に使った元の記録（Voteview の点呼投票、ProPublica の法案の一括データ、@unitedstates/congress-legislators の議員の番号の対応表）は、このリポジトリには含めていません。
- コード（`docs/index.html`、`docs/assets/`、`tools/`、`tests/` の試験のスクリプト）は MIT ライセンスです（[LICENSE](LICENSE)）。
  MIT ライセンスの対象に、`docs/data/` と `tests/fixtures/data/` のファイルは含みません。

## English

© 2026 tsuji-y

The following are licensed under the [Creative Commons Attribution 4.0 International license (CC BY 4.0)](https://creativecommons.org/licenses/by/4.0/):

- the values computed in this project that appear in the files under `docs/data/` (the estimates and the summaries by
  Congress and chamber);
- the text in `docs/data/meta.json` and `docs/data/methods.json` (the descriptions of and notes on the measures, and the
  methods);
- the synthetic values in `tests/fixtures/data/` used for tests, and the copies of the same text there (the synthetic values
  are not research results).

When you use them, credit this site (https://tsuji-y.github.io/congress-ideal-points/ ) as the source and indicate if you
made changes. How to cite is in the [README](README.md#how-to-cite).

- The identifying fields of members (name, ICPSR number, bioguide ID, years of birth and death, party, state and district)
  come from Voteview's member list, in both `docs/data/` and `tests/fixtures/data/`. They are not covered by this license
  and remain subject to Voteview's terms; please cite Voteview when you use them.
- The underlying records used for the estimates (Voteview roll-call votes, ProPublica bulk bill data, and the
  @unitedstates/congress-legislators identifier crosswalk) are not included in this repository.
- The code (`docs/index.html`, `docs/assets/`, `tools/`, and the test scripts under `tests/`) is under the MIT License (see
  [LICENSE](LICENSE)). The MIT License does not cover the files under `docs/data/` or `tests/fixtures/data/`.

# アーティファクト版（研究室デザイン・医師の声つき）

Claude のアーティファクトとして公開している版の、追加の層です。本体（`src/`）の計算は変えていません。

- 公開先：https://claude.ai/artifact/1mgxY7wp1Sz3hahWeLYAkK
- ビルド：`VITE_BASE=./ npm run build`（置き場所によらず動く形）
- `build/head.html`：`dist/index.html` の `</head>` の前に入れる（起動画面の設定、読み込むファイル）
- `lab/vent.css`：画面の枠を研究室デザイン（Dark／Light／Console）に合わせる。人工呼吸器・モニタ・ECMO の画面の配色は変えない
- `lab/doc-vent.js`：集中治療医のせりふ（シナリオごとの流れ、途中で起きた問題、急かす言葉）
- `lab/vent-doctor.js`：`window.__vent`（App.jsx が置く状態の写し）を読んで、指示を出し、遅いと急かす
- `build/icu_scene.py`：起動画面の絵（ICU のベッドサイド）を Blender（bpy）で作る
- `build/mh.py`：人（患者・医師・看護師・手前の技士）。MakeHuman の人体（base.obj、既定の骨格と重み。どれも CC0）を読み、姿勢をつけ、術衣・帽子・マスクを着せる。`MH_DIR` に base.obj・default.mhskel・default_weights.mhw を置く
- `build/synth.py`：VOICEVOX で声のファイルを作る。せりふを 1 文字でも変えたら、作り直す

ここにないもの（アーティファクトにだけある）：共通の `lab.css`・`lab.js`・`doctor.js`・`doctor.css`、研究室のロゴ、起動画面の絵（`icu*.jpg`）、声（`voice/*.json`）。

医師のせりふは、画面のヒント（`src/engine/hints.js`）と同じ判定を使い、ガイドラインの数値や「正しい設定」は言いません。

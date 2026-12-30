#!/bin/bash
# サイトを組み立てる：React のビルド結果 + lab/ + voice/
set -e
W=$W; R=$R
rm -rf $W/site; mkdir -p $W/site/lab $W/site/voice
cp -r $R/dist/assets $W/site/
cp $W/lab/{lab.css,lab.js,doctor.css,doctor.js,doc-vent.js,vent-doctor.js,vent.css,lab-dark.png,lab-light.png} $W/site/lab/
cp $W/lab/icu*.jpg $W/lab/icu.json $W/site/lab/ 2>/dev/null || true
cp $W/voice/*.json $W/site/voice/ 2>/dev/null || true
python3 - <<'PY'
W='$W'; R='$R'
s=open(R+'/dist/index.html',encoding='utf-8').read(); h=open(W+'/build/head.html',encoding='utf-8').read()
import re
s=re.sub(r'<title>.*?</title>','<title>Mechanical Ventilation｜人工呼吸器管理シミュレータ</title>\n    <meta name="claude:search" content="人工呼吸器管理と VV ECMO 管理を学ぶ教育用シミュレータ。正常肺・重症 ARDS・COPD 増悪の患者で、換気モードや設定を変えると、波形、血液ガス、ベッドサイドモニタ、胸部 X 線・CT が時間とともに変わる。人工呼吸器の画面は 3 機種風に切り替えられ、集中治療医の声が指示を出す。ICU ventilator simulator、教育用で診療には使えない。">',s,flags=re.S)
s=s.replace('</head>',h+'  </head>')
open(W+'/site/index.html','w',encoding='utf-8').write(s)
PY
du -sh $W/site; ls $W/site/lab $W/site/voice

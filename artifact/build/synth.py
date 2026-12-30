# VOICEVOX で医師・自分の声を作る。出力：voice/<役>-<声>.json（せりふの文 → mp3 の base64）
import json, sys, subprocess, base64, glob, os
from voicevox_core.blocking import Onnxruntime, OpenJtalk, Synthesizer, VoiceModelFile
VV = '/home/claude/vv'; OUT = sys.argv[1]; os.makedirs(OUT, exist_ok=True)
L = json.load(open('/home/claude/vent-art/build/lines.json'))
ort = Onnxruntime.load_once(filename=glob.glob(VV + '/voicevox_onnxruntime-linux-x64-1.17.3/lib/libvoicevox_onnxruntime.so*')[0])
syn = Synthesizer(ort, OpenJtalk(VV + '/open_jtalk_dic_utf_8-1.11'))
for n in (0, 1, 2, 4, 12):
    with VoiceModelFile.open(f'{VV}/{n}.vvm') as m: syn.load_voice_model(m)
V = {'dr': {'take': 11, 'sou': 53, 'sora': 16, 'metan': 2}, 'me': {'himari': 14, 'mesuo': 21}}
only = sys.argv[2] if len(sys.argv) > 2 else None
kana = {}
for role, vs in V.items():
    for name, sid in vs.items():
        if only == 'kana' and name not in ('take', 'himari'): continue
        pack = {}
        for text, yomi in L[role]:
            q = syn.create_audio_query(yomi, sid); kana[text] = q.kana
            if only == 'kana': continue
            wav = syn.synthesis(q, sid)
            mp3 = subprocess.run(['ffmpeg', '-loglevel', 'error', '-f', 'wav', '-i', 'pipe:0', '-ac', '1', '-b:a', '56k', '-f', 'mp3', 'pipe:1'], input=wav, capture_output=True, check=True).stdout
            pack[text] = base64.b64encode(mp3).decode()
        if only != 'kana':
            json.dump(pack, open(f'{OUT}/{role}-{name}.json', 'w'), ensure_ascii=False)
            print(role, name, len(pack), os.path.getsize(f'{OUT}/{role}-{name}.json') // 1000, 'kB', flush=True)
json.dump(kana, open('/home/claude/vent-art/build/kana.json', 'w'), ensure_ascii=False, indent=0)

"""Turn a real voice note into src/voice-data.js (amplitude at 20 Hz) plus assets/voice.wav.
usage: python3 scripts/prepare_voice.py path/to/note.m4a   (needs ffmpeg and NumPy)"""
import json, pathlib, subprocess, sys, wave
import numpy as np
root = pathlib.Path(__file__).resolve().parents[1]
if len(sys.argv) != 2:
    sys.exit(__doc__)
out = root / 'assets' / 'voice.wav'; out.parent.mkdir(exist_ok=True)
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', sys.argv[1], '-ac', '1', '-ar', '44100', '-c:a', 'pcm_s16le', str(out)], check=True)
with wave.open(str(out)) as w:
    x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(float); sr = w.getframerate()
hop = sr // 20
rms = np.array([np.sqrt(np.mean(x[i:i + hop] ** 2)) for i in range(0, len(x) - hop + 1, hop)])
floor = np.percentile(rms, 10); peak = max(np.percentile(rms, 98), floor + 1)
amp = np.clip((rms - floor) / (peak - floor), 0, 1).round(3).tolist()
data = {'duration': round(len(amp) / 20, 2), 'amp': amp, 'src': 'assets/voice.wav'}
(root / 'src' / 'voice-data.js').write_text('window.VOICE = ' + json.dumps(data) + ';\n')
print(f"{data['duration']}s prepared")

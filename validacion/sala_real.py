"""sala_real.py - T20 de una sala real publicada: la app frente a la librería pyrato.
La respuesta al impulso es de la Philharmonie de Berlín (D. Ackermann, TU Berlin, CC BY-NC-SA 4.0)
y la descarga pyfar. Requiere: pip install pyfar pyrato, y Node.  Uso: python3 sala_real.py"""
import json, os, subprocess, tempfile, warnings
import numpy as np, pyfar as pf, pyrato
from scipy import signal
warnings.filterwarnings('ignore')
aqui = os.path.dirname(os.path.abspath(__file__)); fs = 48000
h = pf.signals.files.room_impulse_response(crop_noise_tail=False).time[0]
f = os.path.join(tempfile.mkdtemp(), 'h.f64'); h.astype('<f8').tofile(f)
js = '''const D = require(process.argv[1]), b = require("fs").readFileSync(process.argv[2]);
const h = new Float64Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), p = { fs: 48000, T: 5, f1: 20, f2: 20000 };
const r = D.procesa(D.simulaGrabacion(h, p, { snr: 60, d2: 0, d3: 0, cola: 2.5 }), p, { cola: 2.5 });
console.log(JSON.stringify(r.bandas.map(b => [b.fc, b.T20])));'''
app = json.loads(subprocess.run(['node', '-e', js, os.path.join(aqui, '../js/dsp.js'), f], capture_output=True, text=True, check=True).stdout)
h = h[np.argmax(abs(h) > abs(h).max()/10):]
print('Banda (Hz)  App (s)  pyrato (s)  Dif. (%)')
for fc, T in app:
    hb = signal.sosfilt(signal.butter(3, [fc/2**.5, fc*2**.5], 'bandpass', fs=fs, output='sos'), h)
    E = pyrato.edc.energy_decay_curve_chu_lundeby(pf.Signal(hb, fs))
    Tp = float(np.ravel(pyrato.parameters.reverberation_time_linear_regression(E, T='T20'))[0])
    print(f'{fc:10d} {T:8.3f} {Tp:11.3f} {100*(T/Tp-1):9.1f}')

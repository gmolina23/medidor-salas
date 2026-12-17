"""figuras.py - Dibuja las figuras de la memoria a partir de resultados.json.
Uso: python3 figuras.py  (requiere numpy, scipy y matplotlib)"""
import json, os
import numpy as np, matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from scipy import signal
aqui = os.path.dirname(os.path.abspath(__file__)); R = json.load(open(os.path.join(aqui, 'resultados.json')))
from matplotlib import font_manager
FU = next((f for f in ('Arial', 'Liberation Sans') if f in {x.name for x in font_manager.fontManager.ttflist}), 'DejaVu Sans')
AZ, OR, CL, RJ, GR = '#004379', '#d98200', '#9db9d1', '#b3261e', '#5d6b78'
plt.rcParams.update({'font.family': FU, 'font.size': 10, 'axes.spines.top': False, 'axes.spines.right': False,
  'axes.edgecolor': '#8796a3', 'axes.grid': True, 'grid.color': '#e1e7ec', 'grid.linewidth': .8, 'axes.axisbelow': True, 'legend.frameon': False, 'figure.dpi': 200, 'savefig.bbox': 'tight', 'savefig.pad_inches': .05})
BAN = [63, 125, 250, 500, 1000, 2000, 4000, 8000]; fs = 48000
def guarda(n):
    plt.gcf().canvas.draw()                          # coma decimal en los ejes
    for ax in plt.gcf().axes:
        for e in (ax.xaxis, ax.yaxis):
            t = [k.get_text() for k in e.get_ticklabels()]
            if any('.' in k for k in t): e.set_ticks(e.get_ticklocs()); e.set_ticklabels([k.replace('.', ',') for k in t])
    plt.savefig(os.path.join(aqui, 'figuras', n + '.png')); plt.close()
def eje_f(ax, t): ax.set_xscale('log'); ax.set_xticks(t); ax.set_xticklabels([f'{v//1000}k' if v >= 1000 else str(v) for v in t]); ax.minorticks_off(); ax.set_xlabel('Frecuencia (Hz)')

# 1. Barrido: espectrograma y espectros
fig, a = plt.subplots(1, 2, figsize=(7.2, 2.7)); Le = 5/np.log(1000); t = np.arange(5*fs)/fs
x = np.sin(2*np.pi*20*Le*(np.exp(t/Le)-1)); f, tt, S = signal.spectrogram(x, fs, 'hann', 4096, 3072)
m = a[0].pcolormesh(tt, f[1:], 10*np.log10(S[1:]+1e-14), cmap='Blues', vmin=-90, vmax=-25, shading='auto', rasterized=True); a[0].set_yscale('log'); a[0].set_ylim(20, 22000)
a[0].set_yticks([100, 1000, 10000]); a[0].set_yticklabels(['100', '1k', '10k']); a[0].minorticks_off(); a[0].set_xlabel('Tiempo (s)'); a[0].set_ylabel('Frecuencia (Hz)'); a[0].set_title('Espectrograma de x[n]', fontsize=10)
k = np.argmin(abs(np.array(R['X']['f'])-1000)); n = lambda q: np.array(R[q]['dB'])-R[q]['dB'][k]
a[1].plot(R['X']['f'], n('X'), color=CL, lw=2, label='|X|: −3 dB/oct'); a[1].plot(R['Xi']['f'], n('Xi'), color=OR, lw=2, label='|X$_{inv}$|: +3 dB/oct'); a[1].plot(R['XXi']['f'], n('XXi'), color=AZ, lw=2.2, label='|X·X$_{inv}$|: plano')
eje_f(a[1], [20, 100, 1000, 10000]); a[1].set_ylim(-35, 35); a[1].set_ylabel('dB respecto a 1 kHz'); a[1].legend(fontsize=8.5, loc='upper center', ncol=1); plt.tight_layout(); guarda('ess')

# 2. Salida de la deconvolución con los armónicos
c = np.array(R['arm']['curva']); plt.figure(figsize=(7.2, 2.6)); plt.plot(c[:, 0], c[:, 1], color=AZ, lw=1)
for k, d in zip((2, 3, 4), R['arm']['dt']):
    i = np.argmin(abs(c[:, 0]+d)); y = c[max(0, i-3):i+6, 1].max(); plt.annotate(f'Armónico {k}\n−{d:.2f} s'.replace('.', ','), (-d, y), (-d, y+14), ha='center', fontsize=9, color='#14202b', arrowprops=dict(arrowstyle='-', color=GR))
plt.annotate('Respuesta lineal h[n]', (0, 0), (.1, -6), fontsize=9); plt.ylim(-95, 3); plt.xlabel('Tiempo respecto al sonido directo (s)'); plt.ylabel('Nivel (dB)'); guarda('armonicos')

# 3. Banco de filtros: |H| de los biquads de la app y diferencia con SciPy
fig, ax = plt.subplots(figsize=(7.2, 2.5)); w = np.geomspace(20, 23000, 1500); dif = []
for fc, s in zip(BAN, R['sos']):
    sj = np.array([[q[0], q[1], q[2], 1, q[3], q[4]] for q in s]); H = abs(signal.sosfreqz(sj, w, fs=fs)[1]); ref = abs(signal.sosfreqz(signal.butter(3, [fc/2**.5, fc*2**.5], 'bandpass', fs=fs, output='sos'), w, fs=fs)[1]); dif.append(abs(H-ref).max())
    ax.plot(w, 20*np.log10(H+1e-12), color=OR if fc == 1000 else AZ, lw=1.6)
ax.axhline(-3.01, color=GR, lw=1, ls=':'); ax.set_ylim(-60, 4); ax.set_xlim(20, 23000); eje_f(ax, BAN); ax.set_ylabel('|H(f)| (dB)'); guarda('octavas'); print('Dif. máx. con butter():', max(dif))

# 4. Schroeder con y sin compensación de ruido
s = R['sch']; plt.figure(figsize=(7.2, 2.9)); T = lambda v: np.arange(len(v))*.005
plt.plot(T(s['e']), s['e'], color=CL, lw=1, label='Energía de h²[n] en la banda (5 ms)'); plt.plot(T(s['sin']), s['sin'], color=RJ, lw=1.8, ls='--', label='Schroeder sin tratar el ruido'); plt.plot(T(s['con']), s['con'], color=AZ, lw=2.2, label='Schroeder con ruido compensado')
tt = np.array([0, .75]); plt.plot(tt, s['a']+s['b']*tt, color=OR, lw=1.5, ls=(0, (5, 3)), label=f"Recta de −5 a −25 dB: T20 = {s['T']:.2f} s".replace('.', ',')); plt.ylim(-58, 2); plt.xlim(0, 1.4); plt.xlabel('Tiempo (s)'); plt.ylabel('Nivel (dB)'); plt.legend(fontsize=8.5); guarda('schroeder')

# 5. Error de T20 por banda (16 salas sintéticas)
m = [b['m'] for b in R['dos']['bandas']]; e = [b['s'] for b in R['dos']['bandas']]; plt.figure(figsize=(7.2, 2.6)); i = np.arange(8)
BT = np.array([fc/2**.5*R['T60'][str(fc)] for fc in BAN]); cte = np.median(np.array(e)*np.sqrt(BT)); print('constante s·√BT (%):', np.round(np.array(e)*np.sqrt(BT)), cte)
plt.fill_between(i, -cte/np.sqrt(BT), cte/np.sqrt(BT), color=CL, alpha=.45, lw=0, label=('Tendencia ±%.2f/√(B·T)' % (cte/100)).replace('.', ',')); plt.errorbar(i, m, e, fmt='o', color=AZ, ms=6, capsize=4, lw=1.6, label='Media ± desviación típica'); plt.axhline(0, color=GR, lw=1)
plt.xticks(i, ['63', '125', '250', '500', '1k', '2k', '4k', '8k']); plt.xlabel('Banda de octava (Hz)'); plt.ylabel('Error de T20 (%)'); plt.legend(fontsize=8.5, loc='upper right'); guarda('error')

# 6. Margen frente a duración del barrido
plt.figure(figsize=(4.4, 2.7)); col = {40: CL, 20: '#4f84ad', 10: AZ}
for snr in (40, 20, 10):
    v = [d for d in R['dur'] if d['snr'] == snr]; plt.plot([d['T'] for d in v], [d['margen'] for d in v], 'o-', color=col[snr], lw=2, ms=6); plt.text(11.2, v[-1]['margen'], f'SNR {snr} dB', va='center', fontsize=9)
plt.axhline(35, color=RJ, ls='--', lw=1.3); plt.text(6.2, 31.3, '35 dB: mínimo para T20', fontsize=8.5, color='#14202b'); plt.xscale('log'); plt.xticks([1, 5, 10], ['1', '5', '10']); plt.minorticks_off(); plt.xlim(.9, 20); plt.ylim(25, 75); plt.xlabel('Duración del barrido (s)'); plt.ylabel('Margen sobre el ruido (dB)'); guarda('duracion')

# 7. Un solo móvil: con y sin descartar el sonido directo
plt.figure(figsize=(4.4, 2.7))
for u, co, la in zip(R['uno'], (RJ, AZ), ('Con el directo', 'Sin los primeros 20 ms')):
    plt.plot(T(u['curva']), u['curva'], color=co, lw=2.2, label=f"{la}: T20 = {u['T']:.2f} s".replace('.', ','))
    q = np.array([0, .5]); plt.plot(q, u['a']+u['b']*q, color=co, lw=1, ls=':')
plt.ylim(-50, 1); plt.xlim(0, .5); plt.xlabel('Tiempo (s)'); plt.ylabel('Curva de Schroeder, 1 kHz (dB)'); plt.legend(fontsize=8.5, loc='upper right'); guarda('unmovil')

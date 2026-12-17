/* experimentos.js - Ejecuta en Node el MISMO dsp.js de la app sobre señales de
 * resultado conocido y guarda los números y curvas en resultados.json.
 * Uso:  node experimentos.js   (después: python3 figuras.py)                  */
const D = require('../js/dsp.js'), F = require('fs'), path = require('path');
const fs = 48000, P = T => ({ fs, T, f1: 20, f2: 20000 }), igual = v => Object.fromEntries(D.BANDAS.map(f => [f, v]));
const est = v => { const m = v.reduce((a, b) => a + b, 0) / v.length; return { m, s: Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1)) }; };
const R = {}, p5 = P(5), K = 16;

// 1. Planitud del barrido por su filtro inverso
const x = D.generaESS(p5), xi = D.filtroInverso(x, p5), d = D.convolucionRapida(x, xi);
R.X = D.respuestaFrecuencia(x, fs, 15, 23500, 200, 12); R.Xi = D.respuestaFrecuencia(xi, fs, 15, 23500, 200, 12); R.XXi = D.respuestaFrecuencia(d, fs, 15, 23500, 200, 12);
const zona = R.XXi.dB.filter((_, i) => R.XXi.f[i] > 44 && R.XXi.f[i] < 11400); R.rizado = Math.max(...zona) - Math.min(...zona);

// 2. Coeficientes del banco de octavas y tiempo de caída del propio filtro
R.sos = D.BANDAS.map(f => D.disenaOctava(f, fs));
const delta = new Float64Array(2 * fs); delta[480] = 1;
R.filtroT20 = D.BANDAS.map(fc => { const c = D.schroeder(D.filtraSOS(D.disenaOctava(fc, fs), delta), 480, fs).curva, t = D.tiempoCaida(c, -5, -25, fs); return t && t.T; });

// 3. Exactitud: 16 salas sintéticas con T distinto en cada banda
const T60 = { 63: 1.2, 125: 1.0, 250: 0.9, 500: 0.8, 1000: 0.7, 2000: 0.65, 4000: 0.55, 8000: 0.45 };
const barre = (nivelRev, omite) => {
  const e = D.BANDAS.map(() => []), tm = [];
  for (let s = 1; s <= K; s++) {
    const r = D.procesa(D.simulaGrabacion(D.salaSintetica(T60, fs, { nivelRev, semilla: 7919 * s }), p5, { snr: 40, semilla: s }), p5, { omite });
    r.bandas.forEach((b, i) => b.T20 && e[i].push(100 * (b.T20 / T60[b.fc] - 1))); tm.push(100 * (r.Tm / ((0.8 + 0.7 + 0.65) / 3) - 1));
  }
  return { bandas: e.map(est), Tm: est(tm) };
};
R.T60 = T60; R.dos = barre(3, 0);
// 4. Un móvil: sonido directo 15 y 25 dB por encima del campo reverberante
R.un = [[-15, 0], [-15, 0.02], [-25, 0], [-25, 0.02]].map(([n, o]) => ({ nivel: n, omite: o, ...barre(n, o) }));

// 5. Duración del barrido y ruido (T = 0,8 s)
R.dur = [];
for (const snr of [40, 20, 10, 0]) for (const T of [1, 5, 10]) {
  const rs = []; for (let s = 1; s <= 8; s++) rs.push(D.procesa(D.simulaGrabacion(D.salaSintetica(igual(0.8), fs, { semilla: 77 * s }), P(T), { snr, semilla: s }), P(T)));
  const q = [500, 1000, 2000].map(f => est(rs.map(r => r.bandas.find(b => b.fc === f).rango)).m);
  const t = rs.map(r => r.Tm).filter(Boolean);
  R.dur.push({ snr, T, margen: q.reduce((a, b) => a + b) / 3, Tm: t.length > 1 ? est(t) : null, validas: rs.filter(r => r.TmValida).length, N: rs[0].NFFT, total: rs.length });
}
// 6. Curvas de ejemplo: armónicos, Schroeder y un solo móvil
{
  const y = D.simulaGrabacion(D.salaSintetica(T60, fs), p5, { snr: 40 }), h = D.deconvoluciona(y, p5), n0 = D.inicioDirecto(h, fs), M = 96, o = [];
  let m = 0; for (const v of h) m = Math.max(m, Math.abs(v));
  for (let n = n0 - fs * 1.2 | 0; n < n0 + 0.8 * fs; n += M) { let a = 0; for (let i = 0; i < M; i++) a = Math.max(a, Math.abs(h[n + i])); o.push([(n - n0) / fs, 20 * Math.log10(a / m)]); }
  R.arm = { curva: o, dt: [2, 3, 4].map(k => D.adelantoArmonico(p5, k)), nivel: D.procesa(y, p5).arm };
  const yr = D.simulaGrabacion(D.salaSintetica(igual(0.8), fs), P(5), { snr: 15 }), r = D.procesa(yr, p5), hb = D.filtraSOS(D.disenaOctava(1000, fs), r.h);
  const b = r.bandas.find(q => q.fc === 1000), e = []; for (let n = r.n0; n + 240 <= hb.length; n += 240) { let s = 0; for (let i = 0; i < 240; i++) s += hb[n + i] ** 2; e.push(s / 240); }
  let a = 0; const c = new Float64Array(hb.length - r.n0); for (let n = hb.length - 1; n >= r.n0; n--) { a += hb[n] ** 2; c[n - r.n0] = a; }
  const me = Math.max(...e), dec = (v, q) => Array.from(v).filter((_, i) => i % q === 0);
  R.sch = { e: e.map(v => 10 * Math.log10(v / me)), sin: dec(c, 240).map(v => 10 * Math.log10(v / c[0])), con: dec(b.curva, 240), T: b.T20, a: b.recta.a, b: b.recta.b, rango: b.rango };
  const y1 = D.simulaGrabacion(D.salaSintetica(T60, fs, { nivelRev: -25 }), p5, { snr: 40 });
  R.uno = [0, 0.02].map(omite => { const q = D.procesa(y1, p5, { omite }).bandas.find(z => z.fc === 1000); return { omite, curva: dec(q.curva, 240), T: q.T20, a: q.recta.a, b: q.recta.b, r2: q.r2 }; });
}
// 7. FFT propia: entrada de prueba para compararla con NumPy
{
  const N = 4096, re = new Float64Array(N), im = new Float64Array(N); for (let n = 0; n < N; n++) re[n] = Math.sin(n * n * 0.001) + ((n * 7919) % 101) / 101; R.fftIn = Array.from(re); D.fft(re, im); R.fftRe = Array.from(re); R.fftIm = Array.from(im);
}
F.writeFileSync(path.join(__dirname, 'resultados.json'), JSON.stringify(R));
const f = e => `${e.m.toFixed(1)} ± ${e.s.toFixed(1)}`;
console.log('Rizado 44 Hz-11,4 kHz:', R.rizado.toFixed(4), 'dB\nT20 del propio filtro (s):', R.filtroT20.map(v => v && v.toFixed(3)).join(' '));
console.log('Error T20 (%), dos móviles:', R.dos.bandas.map(f).join(' | '), ' Tm', f(R.dos.Tm));
R.un.forEach(u => console.log('Un móvil', u.nivel, 'dB, omite', u.omite, ':', u.bandas.map(f).join(' | '), ' Tm', f(u.Tm)));
R.dur.forEach(u => console.log(`SNR ${u.snr} T ${u.T}: margen ${u.margen.toFixed(1)} dB, Tm ${u.Tm ? u.Tm.m.toFixed(3) + ' ± ' + u.Tm.s.toFixed(3) : '-'} fiables ${u.validas}/${u.total} N=2^${Math.log2(u.N)}`));
console.log('Armónicos:', R.arm.nivel, 'adelantos', R.arm.dt, 'sch', R.sch.T, R.sch.rango, 'uno', R.uno.map(u => [u.T, u.r2]));

/* ============================================================================
 * dsp.js - Núcleo de procesado de señal del medidor acústico de salas
 * Tratamiento Digital de Señal Aplicado - UCAM - Curso 2026/27
 *
 * Todo está programado a mano, sin librerías: FFT radix-2, barrido exponencial
 * (ESS), filtro inverso, deconvolución, banco de octavas, Schroeder y regresión.
 * Funciona igual en el navegador (window.DSP) y en Node (require), de modo que
 * la validación se hace con EXACTAMENTE el mismo código que usa el móvil.
 * ========================================================================== */
(function (root) {
'use strict';

/* ---------- 1. FFT radix-2 ------------------------------------------------ */

const cacheGiro = {};                         // factores de giro ya calculados

/** Menor potencia de 2 mayor o igual que n. */
function sigPot2(n) { let N = 1; while (N < n) N *= 2; return N; }

/** Factores de giro W_N^k = e^{-j2πk/N}, k = 0..N/2-1. */
function factoresGiro(N) {
  if (!cacheGiro[N]) {
    const c = new Float64Array(N / 2), s = new Float64Array(N / 2);
    for (let k = 0; k < N / 2; k++) {
      c[k] = Math.cos(2 * Math.PI * k / N);
      s[k] = -Math.sin(2 * Math.PI * k / N);
    }
    cacheGiro[N] = { c, s };
  }
  return cacheGiro[N];
}

/**
 * FFT radix-2 con diezmado en el tiempo, sobre los propios vectores.
 * X[k] = Σ x[n] e^{-j2πkn/N}.  Coste: (N/2)·log2(N) mariposas.
 */
function fft(re, im) {
  const N = re.length;
  if (N & (N - 1)) throw new Error('La longitud de la FFT debe ser potencia de 2');
  // a) Reordenación de la entrada por inversión de bits
  for (let i = 1, j = 0; i < N; i++) {
    let bit = N >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i]; re[i] = re[j]; re[j] = t;
      t = im[i]; im[i] = im[j]; im[j] = t;
    }
  }
  // b) log2(N) etapas de mariposas
  const { c, s } = factoresGiro(N);
  for (let M = 2; M <= N; M *= 2) {
    const mitad = M / 2, paso = N / M;
    for (let ini = 0; ini < N; ini += M) {
      for (let k = 0, w = 0; k < mitad; k++, w += paso) {
        const a = ini + k, b = a + mitad;
        const tr = re[b] * c[w] - im[b] * s[w];
        const ti = re[b] * s[w] + im[b] * c[w];
        re[b] = re[a] - tr;  im[b] = im[a] - ti;
        re[a] += tr;         im[a] += ti;
      }
    }
  }
}

/** FFT inversa: x[n] = (1/N)·conj( FFT{ conj(X[k]) } ). */
function ifft(re, im) {
  const N = re.length;
  for (let i = 0; i < N; i++) im[i] = -im[i];
  fft(re, im);
  for (let i = 0; i < N; i++) { re[i] /= N; im[i] = -im[i] / N; }
}

/** Convolución lineal a*b por FFT. N >= La+Lb-1 evita el solapamiento circular. */
function convolucionRapida(a, b) {
  const L = a.length + b.length - 1, N = sigPot2(L);
  const ar = new Float64Array(N), ai = new Float64Array(N);
  const br = new Float64Array(N), bi = new Float64Array(N);
  ar.set(a); br.set(b);
  fft(ar, ai); fft(br, bi);
  for (let k = 0; k < N; k++) {               // Y[k] = A[k]·B[k]
    const r = ar[k] * br[k] - ai[k] * bi[k];
    ai[k] = ar[k] * bi[k] + ai[k] * br[k];
    ar[k] = r;
  }
  ifft(ar, ai);
  return ar.subarray(0, L);
}

/* ---------- 2. Barrido exponencial (ESS) y su filtro inverso -------------- */

/**
 * x[n] = sen( 2π f1 Le (e^{n/(fs Le)} - 1) ),  con Le = T / ln(f2/f1).
 * La frecuencia instantánea es f(t) = f1·e^{t/Le}: el mismo tiempo por octava.
 */
function generaESS(p) {
  const L = Math.round(p.T * p.fs), Le = p.T / Math.log(p.f2 / p.f1);
  const x = new Float64Array(L);
  const nIn = Math.round(0.05 * p.fs), nOut = Math.round(0.01 * p.fs);
  for (let n = 0; n < L; n++) {
    let v = Math.sin(2 * Math.PI * p.f1 * Le * (Math.exp(n / p.fs / Le) - 1));
    if (n < nIn) v *= 0.5 - 0.5 * Math.cos(Math.PI * n / nIn);          // entrada suave
    if (n >= L - nOut) v *= 0.5 - 0.5 * Math.cos(Math.PI * (L - 1 - n) / nOut);
    x[n] = v;
  }
  return x;
}

/**
 * Filtro inverso: barrido invertido en el tiempo con envolvente e^{-t/Le}
 * (+3 dB/oct respecto a |X|, que cae 3 dB/oct → el producto es plano).
 * |X(f)|² = fs²·Le/(4f), así que |X·Xinv| = fs²·Le/(4 f2): se divide por eso
 * para que la banda de paso quede en 0 dB.
 */
function filtroInverso(x, p) {
  const L = x.length, Le = p.T / Math.log(p.f2 / p.f1);
  const C = 4 * p.f2 / (p.fs * p.fs * Le);
  const xi = new Float64Array(L);
  for (let n = 0; n < L; n++) xi[n] = C * x[L - 1 - n] * Math.exp(-n / p.fs / Le);
  return xi;
}

/** Adelanto (s) con el que aparece el armónico k en la deconvolución: Le·ln k. */
function adelantoArmonico(p, k) { return p.T / Math.log(p.f2 / p.f1) * Math.log(k); }

/* ---------- 3. Deconvolución y recorte ------------------------------------ */

/** y * x_inv. La respuesta lineal queda a partir de la muestra L-1. */
function deconvoluciona(y, p) {
  return convolucionRapida(y, filtroInverso(generaESS(p), p));
}

/**
 * Localiza el sonido directo. Primero el máximo de |h|; después retrocede hasta
 * la primera muestra (en los 20 ms previos) que ya está a menos de 20 dB de él.
 */
function buscaInicio(h, desde) {
  let m = desde || 0;
  for (let n = m; n < h.length; n++) if (Math.abs(h[n]) > Math.abs(h[m])) m = n;
  const umbral = Math.abs(h[m]) / 10;
  return { pico: m, umbral };
}
function inicioDirecto(h, fs) {
  const { pico, umbral } = buscaInicio(h);
  for (let n = Math.max(0, pico - Math.round(0.02 * fs)); n < pico; n++)
    if (Math.abs(h[n]) >= umbral) return n;
  return pico;
}

/** Recorta h[n] desde PRE s antes del directo hasta `cola` s después. */
const PRE = 0.01;
function recorta(hTotal, p, cola, Ly) {
  const n0 = inicioDirecto(hTotal, p.fs);
  const ini = Math.max(0, n0 - Math.round(PRE * p.fs));
  // Más allá de Ly la grabación ya ha terminado: esas muestras no son sala
  const fin = Math.min(Math.max(Ly || 0, n0 + 1), hTotal.length, n0 + Math.round(cola * p.fs));
  const h = Float64Array.from(hTotal.subarray(ini, fin));
  const nf = Math.round(PRE * p.fs / 2);      // fundido de entrada (media Hann)
  for (let n = 0; n < nf; n++) h[n] *= 0.5 - 0.5 * Math.cos(Math.PI * n / nf);
  return { h, n0: n0 - ini, n0Total: n0 };
}

/* ---------- 4. Banco de filtros de octava --------------------------------- */

/**
 * Paso banda de Butterworth de orden 6 para la octava [fc/√2, fc·√2].
 * Prototipo paso bajo de orden 3 → transformación paso banda → bilineal con
 * predistorsión. Devuelve 3 biquads [b0, b1, b2, a1, a2].
 */
function disenaOctava(fc, fs) {
  const w1 = 2 * fs * Math.tan(Math.PI * fc / Math.SQRT2 / fs);
  const w2 = 2 * fs * Math.tan(Math.PI * fc * Math.SQRT2 / fs);
  const B = w2 - w1, w0 = Math.sqrt(w1 * w2);
  const sos = [];
  // Polos del prototipo: -1 (real) y e^{±j2π/3}. Basta uno de cada par conjugado.
  for (const [pr, pi] of [[-1, 0], [-0.5, Math.sqrt(3) / 2]]) {
    // s² - pB·s + w0² = 0  →  s = pB/2 ± sqrt((pB/2)² - w0²)
    const ar = pr * B / 2, ai = pi * B / 2;
    const [dr, di] = raizCompleja(ar * ar - ai * ai - w0 * w0, 2 * ar * ai);
    const raices = [[ar + dr, ai + di]];
    if (pi !== 0) raices.push([ar - dr, ai - di]);
    for (const [sr, si] of raices) {
      // Bilineal: z = (2fs + s)/(2fs - s)
      const nr = 2 * fs + sr, ni = si, qr = 2 * fs - sr, qi = -si, d = qr * qr + qi * qi;
      const zr = (nr * qr + ni * qi) / d, zi = (ni * qr - nr * qi) / d;
      sos.push([1, 0, -1, -2 * zr, zr * zr + zi * zi]);   // ceros en z = ±1
    }
  }
  // Ganancia unidad en la frecuencia central
  const wc = 2 * Math.atan(w0 / (2 * fs));
  const g = Math.pow(respuestaSOS(sos, wc), -1 / 3);
  for (const q of sos) { q[0] *= g; q[2] *= g; }
  return sos;
}
function raizCompleja(a, b) {
  const m = Math.hypot(a, b), r = Math.sqrt((m + a) / 2), i = Math.sqrt((m - a) / 2);
  return [r, b < 0 ? -i : i];
}
/** |H(e^{jw})| de una cascada de biquads. */
function respuestaSOS(sos, w) {
  let m = 1;
  for (const [b0, b1, b2, a1, a2] of sos) {
    const c1 = Math.cos(w), s1 = -Math.sin(w), c2 = Math.cos(2 * w), s2 = -Math.sin(2 * w);
    m *= Math.hypot(b0 + b1 * c1 + b2 * c2, b1 * s1 + b2 * s2)
       / Math.hypot(1 + a1 * c1 + a2 * c2, a1 * s1 + a2 * s2);
  }
  return m;
}
/** Filtra x con la cascada de biquads (forma directa II traspuesta). */
function filtraSOS(sos, x) {
  const y = Float64Array.from(x);
  for (const [b0, b1, b2, a1, a2] of sos) {
    let d1 = 0, d2 = 0;
    for (let n = 0; n < y.length; n++) {
      const v = y[n], o = b0 * v + d1;
      d1 = b1 * v - a1 * o + d2;
      d2 = b2 * v - a2 * o;
      y[n] = o;
    }
  }
  return y;
}

/* ---------- 5. Schroeder, ruido de fondo y regresión ---------------------- */

/** Recta y = a + b·t por mínimos cuadrados; r² mide lo recta que es la caída. */
function regresion(y, i0, i1, dt) {
  let n = 0, st = 0, sy = 0, stt = 0, sty = 0, syy = 0;
  for (let i = i0; i <= i1; i++) {
    const t = i * dt; n++; st += t; sy += y[i]; stt += t * t; sty += t * y[i]; syy += y[i] * y[i];
  }
  const D = n * stt - st * st, b = (n * sty - st * sy) / D, a = (sy - b * st) / n;
  const r2 = Math.pow(n * sty - st * sy, 2) / (D * (n * syy - sy * sy));
  return { a, b, r2, n };
}

/**
 * Ruido de fondo y punto de corte de la integración (Lundeby simplificado):
 *  1) energía media en bloques de 10 ms; 2) ruido = media del último 10 %;
 *  3) recta sobre la caída hasta 10 dB por encima del ruido;
 *  4) corte = cruce de la recta con el ruido; 5) se repite con el ruido medido
 *  después del cruce.
 */
function puntoCorte(e, n0, fs) {
  const M = Math.round(0.01 * fs), nb = Math.floor((e.length - n0) / M);
  const dB = new Float64Array(nb), lin = new Float64Array(nb);
  for (let i = 0; i < nb; i++) {
    let s = 0; for (let n = 0; n < M; n++) s += e[n0 + i * M + n];
    lin[i] = s / M; dB[i] = 10 * Math.log10(s / M + 1e-300);
  }
  let iMax = 0; for (let i = 1; i < nb; i++) if (dB[i] > dB[iMax]) iMax = i;
  const media = i0 => { let s = 0; for (let i = i0; i < nb; i++) s += lin[i]; return s / (nb - i0); };
  let ruido = media(Math.floor(nb * 0.9)), corte = nb, recta = null;
  for (let it = 0; it < 6; it++) {
    const lim = 10 * Math.log10(ruido + 1e-300) + 10;
    let i1 = iMax; while (i1 < nb - 1 && dB[i1 + 1] > lim) i1++;
    if (i1 - iMax < 4) break;
    // se deja fuera la parte inicial de la caída, dominada por el directo
    const i0 = iMax + Math.floor((i1 - iMax) / 4);
    const r = regresion(dB, i0, i1, M / fs);
    if (!(r.b < 0)) break;
    recta = r;
    const c = Math.min(nb, Math.max(i1, Math.round((lim - 10 - r.a) / r.b * fs / M)));
    if (c === corte) break;
    corte = c;
    // ruido: desde 5 dB de caída después del cruce, usando al menos el último 10 %
    ruido = media(Math.min(Math.floor(nb * 0.9), corte + Math.ceil(-5 / r.b * fs / M)));
  }
  return { ruido, corte: Math.min(e.length, n0 + corte * M), recta, nivel: dB[iMax] };
}

/**
 * Curva de Schroeder de una banda: E[n] = Σ_{m>=n} h²[m], normalizada, en dB.
 * Se resta el ruido medio, se integra hasta el punto de corte y se suma la
 * energía que falta suponiendo que la caída sigue siendo exponencial.
 */
function schroeder(hb, n0, fs) {
  const e = new Float64Array(hb.length);
  for (let n = 0; n < e.length; n++) e[n] = hb[n] * hb[n];
  const pc = puntoCorte(e, n0, fs), fin = pc.corte;
  let acum = 0;
  if (pc.recta) {                             // energía de la cola que no se ve
    const alfa = -pc.recta.b * Math.LN10 / 10;                       // 1/s
    acum = Math.pow(10, (pc.recta.a + pc.recta.b * (fin - n0) / fs) / 10) / alfa * fs;
  }
  const E = new Float64Array(fin - n0);
  for (let n = fin - 1; n >= n0; n--) { acum += e[n] - pc.ruido; E[n - n0] = acum; }
  const E0 = E[0];
  for (let i = 0; i < E.length; i++) E[i] = E[i] > 0 ? 10 * Math.log10(E[i] / E0) : -200;
  return { curva: E, rango: pc.nivel - 10 * Math.log10(pc.ruido + 1e-300), corte: fin, ruido: pc.ruido };
}

/** Tiempo de reverberación a partir del tramo [sup, inf] dB de la curva. */
function tiempoCaida(curva, sup, inf, fs) {
  let i0 = 0; while (i0 < curva.length && curva[i0] > sup) i0++;
  let i1 = i0; while (i1 < curva.length && curva[i1] > inf) i1++;
  if (i1 >= curva.length || i1 - i0 < 8) return null;
  const r = regresion(curva, i0, i1, 1 / fs);
  return { T: -60 / r.b, a: r.a, b: r.b, r2: r.r2, t0: i0 / fs, t1: i1 / fs };
}

/** C50 (dB) y D50 (0..1): energía de los primeros 50 ms frente al resto. */
function claridad(hb, n0, fin, fs, ruido) {
  const n50 = n0 + Math.round(0.05 * fs);
  let tem = 0, tar = 0;
  for (let n = n0; n < fin; n++) { const v = hb[n] * hb[n] - ruido; if (n < n50) tem += v; else tar += v; }
  // si, al restar el ruido, una de las dos energías queda negativa, la banda es solo ruido
  if (!(tem > 0) || !(tar > 0)) return { C50: null, D50: null };
  return { C50: 10 * Math.log10(tem / tar), D50: tem / (tem + tar) };
}

const BANDAS = [63, 125, 250, 500, 1000, 2000, 4000, 8000];

/**
 * Análisis completo de h[n] por bandas.
 * omite: segundos tras el sonido directo que NO entran en la curva de caída.
 *   Con un solo móvil el altavoz está a pocos cm del micrófono y el directo
 *   tapa la caída de la sala; quitándolo se evalúa solo el campo reverberante.
 */
function analizaBandas(h, n0, fs, omite, bandas) {
  return (bandas || BANDAS).filter(fc => fc * Math.SQRT2 < fs / 2).map(fc => {
    const hb = filtraSOS(disenaOctava(fc, fs), h);
    const nIni = n0 + Math.round((omite || 0) * fs);
    const S = schroeder(hb, nIni, fs);
    // sin 25 dB de margen la caída de -5 a -25 dB no existe: mejor sin dato que un número absurdo
    const t20 = S.rango >= 25 ? tiempoCaida(S.curva, -5, -25, fs) : null;
    const t30 = S.rango >= 45 ? tiempoCaida(S.curva, -5, -35, fs) : null;
    // con menos de 20 dB de margen, EDT y C50 son ruido: no se dan
    const edt = S.rango >= 20 ? tiempoCaida(S.curva, 0, -10, fs) : null;
    const { C50, D50 } = S.rango >= 20 ? claridad(hb, n0, S.corte, fs, S.ruido) : { C50: null, D50: null };
    const BT = t20 ? fc / Math.SQRT2 * t20.T : 0;                   // B = fc/√2
    return {
      fc, T20: t20 && t20.T, r2: t20 && t20.r2, recta: t20, T30: t30 && t30.T,
      EDT: edt && edt.T, C50, D50, rango: S.rango, BT, curva: S.curva,
      // criterios de ISO 3382-2: 35 dB de margen y B·T > 16; además, caída recta (r² ≥ 0,95)
      valida: !!t20 && S.rango >= 35 && BT > 16 && t20.r2 >= 0.95,
      // en pantalla solo se enseña un T20 que al menos sea una recta y más lento que el filtro
      visible: !!t20 && BT > 16 && t20.r2 >= 0.95
    };
  });
}

/* ---------- 6. Respuesta en frecuencia y distorsión ------------------------ */

/** |H(f)| en dB suavizada en 1/`frac` de octava, con `puntos` en escala log. */
function respuestaFrecuencia(h, fs, f1, f2, puntos, frac) {
  const N = sigPot2(h.length), re = new Float64Array(N), im = new Float64Array(N);
  re.set(h); fft(re, im);
  const ac = new Float64Array(N / 2 + 1);     // suma acumulada de |H|²
  for (let k = 0; k < N / 2; k++) ac[k + 1] = ac[k] + re[k] * re[k] + im[k] * im[k];
  const f = [], dB = [], g = Math.pow(2, 1 / (2 * frac));
  for (let i = 0; i < puntos; i++) {
    const fi = f1 * Math.pow(f2 / f1, i / (puntos - 1));
    const k0 = Math.max(0, Math.round(fi / g * N / fs));
    const k1 = Math.min(N / 2, Math.max(k0 + 1, Math.round(fi * g * N / fs)));
    f.push(fi); dB.push(10 * Math.log10((ac[k1] - ac[k0]) / (k1 - k0) + 1e-300));
  }
  return { f, dB };
}

/**
 * Nivel de los armónicos 2..kMax respecto al lineal (dB), para fundamentales
 * entre fa y fb. El armónico k está Le·ln(k) ANTES de la respuesta lineal.
 */
function distorsion(hTotal, n0, p, fa, fb, kMax) {
  const espectro = (ini, largo, g0, g1) => {
    const N = sigPot2(Math.max(largo, 8192)), re = new Float64Array(N), im = new Float64Array(N);
    for (let n = 0; n < largo; n++) re[n] = hTotal[ini + n] || 0;
    fft(re, im);
    let s = 0, c = 0;
    for (let k = Math.ceil(g0 * N / p.fs); k <= g1 * N / p.fs; k++) { s += re[k] * re[k] + im[k] * im[k]; c++; }
    return s / c;
  };
  const pre = Math.round(0.002 * p.fs), out = [];
  // misma ventana para todos: lo que cabe entre los dos armónicos más próximos
  const largo = Math.round(Math.min(0.1, adelantoArmonico(p, kMax + 1) - adelantoArmonico(p, kMax)) * p.fs) - pre;
  const E1 = espectro(n0 - pre, largo, fa, fb);
  for (let k = 2; k <= kMax; k++) {
    const ini = n0 - Math.round(adelantoArmonico(p, k) * p.fs) - pre;
    if (ini < 0 || k * fb > p.f2) continue;
    out.push({ k, dB: 10 * Math.log10(espectro(ini, largo, k * fa, k * fb) / E1) });
  }
  return out;
}

/* ---------- 7. Cadena completa --------------------------------------------- */

/** y[n] + parámetros del barrido → todos los resultados. */
function procesa(y, p, op) {
  op = Object.assign({ cola: 2, omite: 0 }, op);
  const ahora = () => (root.performance || Date).now(), t0 = ahora();
  const hTotal = deconvoluciona(y, p);
  const t1 = ahora();
  const { h, n0, n0Total } = recorta(hTotal, p, op.cola, y.length);
  const bandas = analizaBandas(h, n0, p.fs, op.omite);
  const t2 = ahora();
  const b = f => bandas.find(q => q.fc === f);
  const medias = [500, 1000, 2000].map(b);
  return {
    p, op, h, n0, bandas,
    // T medio de 500, 1000 y 2000 Hz: el que se compara con el CTE DB-HR
    Tm: medias.every(q => q && q.T20) ? medias.reduce((s, q) => s + q.T20, 0) / 3 : null,
    TmValida: medias.every(q => q && q.valida),
    H: respuestaFrecuencia(h, p.fs, Math.max(20, p.f1), Math.min(20000, p.f2), 240, 6),
    arm: distorsion(hTotal, n0Total, p, 500, 2000, 4),
    NFFT: sigPot2(y.length + Math.round(p.T * p.fs) - 1),
    msDeconv: t1 - t0, msTotal: t2 - t0
  };
}

/* ---------- 8. Sala sintética (para validar) ------------------------------- */

/** Ruido gaussiano reproducible (generador congruencial + Box-Muller). */
function gauss(semilla) {
  let s = semilla >>> 0 || 1;
  const u = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  return () => Math.sqrt(-2 * Math.log(u() + 1e-12)) * Math.cos(2 * Math.PI * u());
}

/**
 * h[n] sintética: directo + ruido filtrado por octavas con caída e^{-6,91 t/T60}.
 * T60: objeto {banda: segundos}.  nivelRev: energía reverberante respecto al directo (dB).
 */
function salaSintetica(T60, fs, o) {
  o = Object.assign({ dur: 2.5, nivelRev: 3, semilla: 7, retardo: 0.003 }, o);
  const L = Math.round(o.dur * fs), h = new Float64Array(L), nr = Math.round(o.retardo * fs);
  const ruido = gauss(o.semilla);
  for (const fc of BANDAS) {
    if (!T60[fc]) continue;
    const w = new Float64Array(L + fs);
    for (let n = 0; n < w.length; n++) w[n] = ruido();
    const b = filtraSOS(disenaOctava(fc, fs), w).subarray(fs);       // sin transitorio
    // la potencia de ruido por banda crece con fc: se deja espectro blanco como el directo
    for (let n = nr; n < L; n++) h[n] += b[n - nr] * Math.exp(-6.9078 * (n - nr) / fs / T60[fc]);
  }
  let E = 0; for (let n = 0; n < L; n++) E += h[n] * h[n];
  const g = Math.sqrt(Math.pow(10, o.nivelRev / 10) / E);
  for (let n = 0; n < L; n++) h[n] *= g;
  h[0] += 1;
  return h;
}

/** Simula la grabación: latencia + barrido (con distorsión) * sala + ruido. */
function simulaGrabacion(h, p, o) {
  o = Object.assign({ latencia: 0.15, snr: 50, d2: 0.02, d3: 0.01, cola: 2, semilla: 99 }, o);
  const x = generaESS(p);
  for (let n = 0; n < x.length; n++) x[n] += o.d2 * x[n] * x[n] + o.d3 * x[n] * x[n] * x[n];
  const s = convolucionRapida(x, h);
  const nl = Math.round(o.latencia * p.fs), Ly = nl + x.length + Math.round(o.cola * p.fs);
  const y = new Float64Array(Ly);
  let E = 0;
  for (let n = 0; n < s.length && n + nl < Ly; n++) { y[n + nl] = s[n]; E += s[n] * s[n]; }
  const sigma = Math.sqrt(E / x.length) * Math.pow(10, -o.snr / 20), g = gauss(o.semilla);
  let m = 0;
  for (let n = 0; n < Ly; n++) { y[n] += sigma * g(); m = Math.max(m, Math.abs(y[n])); }
  for (let n = 0; n < Ly; n++) y[n] *= 0.5 / m;
  return y;
}

const API = {
  fft, ifft, sigPot2, convolucionRapida, generaESS, filtroInverso, adelantoArmonico, deconvoluciona,
  inicioDirecto, recorta, disenaOctava, respuestaSOS, filtraSOS, regresion, puntoCorte, schroeder,
  tiempoCaida, claridad, analizaBandas, respuestaFrecuencia, distorsion, procesa, BANDAS,
  salaSintetica, simulaGrabacion
};
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.DSP = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* ============================================================================
 * app.js - Interfaz: une la captura (audio.js), el procesado (dsp.js) y las gráficas
 * ========================================================================== */
(function () {
'use strict';
const $ = id => document.getElementById(id), num = (v, d) => v == null || !isFinite(v) ? '–' : v.toFixed(d).replace('.', ',').replace('-', '−');
const F1 = 20, F2 = 20000;                    // extremos del barrido (Hz)
const COLA = 2;                               // s de h[n] que se analizan
const OMITE_UN_MOVIL = 0.02;                  // s tras el directo que se descartan con un solo móvil
const CLAVE = 'medidor-salas-v1';
let ultimo = null, banda = 1000, ocupado = false, parar = null, cancelar = null;
let guardadas = []; try { guardadas = JSON.parse(localStorage.getItem(CLAVE)) || []; } catch (e) { /* sin almacenamiento */ }

const espera = ms => new Promise(r => setTimeout(r, ms));
const valor = n => document.querySelector(`input[name=${n}]:checked`).value;
const param = fs => ({ fs, T: +valor('dur'), f1: F1, f2: Math.min(F2, 0.45 * fs) });
function estado(t, mal) { $('estado').textContent = t; $('estado').classList.toggle('mal', !!mal); }

/* ---------- navegación ---------- */
function ver(v) {
  for (const s of ['medir', 'res', 'pos', 'val']) $('v-' + s).hidden = s !== v;
  document.querySelectorAll('nav button').forEach(b => b.dataset.v === v ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current'));
  if (v === 'res') pinta(); if (v === 'pos') pintaMedia(); scrollTo(0, 0);
}
document.querySelectorAll('nav button').forEach(b => b.onclick = () => ver(b.dataset.v));
$('modo').onchange = () => { document.querySelectorAll('[data-modo]').forEach(p => p.hidden = p.dataset.modo !== valor('modo')); estado(''); };
$('r-sim').oninput = e => $('o-sim').textContent = num(+e.target.value, 2) + ' s';
$('r-snr').oninput = e => $('o-snr').textContent = e.target.value + ' dB';

/* ---------- medida ---------- */
/** Envuelve cada acción: evita dobles pulsaciones, muestra errores y limpia al acabar. */
function accion(id, f) {
  $(id).onclick = async () => {
    if (ocupado) return; ocupado = true;
    document.querySelectorAll('#v-medir button').forEach(b => b.disabled = !['b-parar', 'b-cancelar'].includes(b.id));
    const mic = new AUDIO.Micro(); let reloj = null;
    const nivel = () => {                    // vúmetro
      $('medidor').hidden = false;
      reloj = setInterval(() => {
        const d = 20 * Math.log10(mic.nivel + 1e-6); $('vu').style.width = Math.max(0, Math.min(100, (d + 60) / 60 * 100)) + '%';
        $('vut').textContent = 'Nivel del micrófono: ' + num(d, 0) + ' dB' + (mic.nivel > 0.98 ? ' (satura: baja el volumen)' : '');
      }, 60);
    };
    try { AUDIO.pantalla(true); await f(mic, nivel); }
    catch (e) {
      if (e.message === 'cancelado') estado('');
      else estado(e.name === 'NotAllowedError' ? 'No hay permiso para el micrófono. En Safari: botón de la barra de direcciones → Ajustes del sitio web → Micrófono → Permitir.' : e.message, true);
      if (e.message !== 'cancelado') console.error(e);
    }
    finally {
      clearInterval(reloj); await mic.cierra(); AUDIO.sesion('auto'); AUDIO.pantalla(false);
      $('medidor').hidden = $('b-parar').hidden = $('b-cancelar').hidden = true; parar = cancelar = null; ocupado = false;
      document.querySelectorAll('#v-medir button').forEach(b => b.disabled = false);
    }
  };
}
$('b-parar').onclick = () => parar && parar();
$('b-cancelar').onclick = () => cancelar && cancelar();
const cancelable = () => { $('b-cancelar').hidden = false; return new Promise((_, no) => { cancelar = () => no(new Error('cancelado')); }); };

accion('b-uno', async (mic, nivel) => {
  estado('Preparando…'); const corta = cancelable(); corta.catch(() => {});
  await mic.abre('play-and-record'); nivel();
  const p = param(mic.fs), x = DSP.generaESS(p);
  for (let i = 0; i < x.length; i++) x[i] *= 0.8;          // margen para no saturar el altavoz
  await Promise.race([espera(600), corta]);                // el micrófono tarda en estabilizarse
  mic.empieza(); estado('Midiendo. Silencio, por favor.');
  const r = AUDIO.reproduce(mic.ctx, x, 0.2);
  await Promise.race([r.fin, espera((p.T + 3) * 1000), corta]);
  await Promise.race([espera((COLA + 0.5) * 1000), corta]);
  await analiza(mic.termina(), p, { omite: OMITE_UN_MOVIL, modo: 'un móvil', pico: mic.pico, ajustes: mic.ajustes });
});

accion('b-emitir', async () => {
  AUDIO.sesion('playback');
  const ctx = new (window.AudioContext || window.webkitAudioContext)(); await ctx.resume();
  const corta = cancelable(); corta.catch(() => {});
  try {
    const p = param(ctx.sampleRate), x = DSP.generaESS(p); for (let i = 0; i < x.length; i++) x[i] *= 0.9;
    const r = AUDIO.reproduce(ctx, x, 1.5);
    estado('Emitiendo el barrido de ' + p.T + ' s. Volumen al máximo.');
    await Promise.race([r.fin, espera((p.T + 6) * 1000), corta]);
    estado('Barrido emitido. Espera 2 s y pulsa «Parar y analizar» en el otro móvil.');
  } finally { ctx.close(); }
});

accion('b-grabar', async (mic, nivel) => {
  estado('Preparando…'); const corta = cancelable(); corta.catch(() => {});
  await mic.abre('play-and-record'); nivel();
  const p = param(mic.fs); await Promise.race([espera(500), corta]); mic.empieza();
  estado('Grabando. Pulsa «Este emite» en el otro móvil (' + p.T + ' s).'); $('b-parar').hidden = false;
  await Promise.race([new Promise(r => { parar = r; }), espera((p.T + 25) * 1000), corta]);
  await analiza(mic.termina(), p, { omite: 0, modo: 'dos móviles', pico: mic.pico, ajustes: mic.ajustes });
});

accion('b-vol', async (mic, nivel) => {
  estado('Preparando…'); const corta = cancelable(); corta.catch(() => {});
  await mic.abre('play-and-record'); nivel();
  const x = new Float64Array(4 * mic.fs); let b = 0;       // ruido coloreado, menos molesto que el blanco
  for (let i = 0; i < x.length; i++) { b = 0.9 * b + 0.1 * (2 * Math.random() - 1); x[i] = 1.6 * b * Math.min(1, i / 4800, (x.length - i) / 4800); }
  mic.empieza(); estado('Sube el volumen mientras suena.');
  await Promise.race([AUDIO.reproduce(mic.ctx, x, 0.1).fin, espera(6000), corta]);
  const d = 20 * Math.log10(mic.pico + 1e-9), a = mic.ajustes;
  estado(d < -80 ? 'El micrófono no capta nada. Cierra la pestaña, ábrela y prueba otra vez.' : `Nivel máximo: ${num(d, 0)} dB. ` + (d > -1 ? 'Satura: baja el volumen.' : d < -30 ? 'Bajo: sube el volumen.' : 'Bien.') +
    ` fs = ${mic.fs} Hz, cancelación de eco: ${a.echoCancellation === false ? 'desactivada' : a.echoCancellation ? 'ACTIVADA' : 'sin dato'}.`, d < -80);
});

accion('b-sim', async () => {
  estado('Simulando…'); await espera(40);
  const p = param(48000), T = +$('r-sim').value, T60 = {};
  const forma = { 63: 1.5, 125: 1.35, 250: 1.2, 500: 1.1, 1000: 1, 2000: 0.95, 4000: 0.8, 8000: 0.6 };
  for (const f of DSP.BANDAS) T60[f] = T * forma[f];
  const semilla = 1 + Math.floor(Math.random() * 1e6);
  const y = DSP.simulaGrabacion(DSP.salaSintetica(T60, p.fs, { semilla, dur: COLA + 1 }), p, { snr: +$('r-snr').value, semilla: semilla + 1, cola: COLA + 0.5 });
  await analiza(y, p, { omite: 0, modo: 'simulación', pico: 0.5, T60 });
});

$('f-wav').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    estado('Leyendo ' + f.name + '…'); const buf = await f.arrayBuffer();
    let w = WAV.leeWav(buf);
    if (!w) {                                // m4a, mp3...: lo decodifica el navegador
      const c = new (window.AudioContext || window.webkitAudioContext)(), a = await c.decodeAudioData(buf);
      w = { x: Float64Array.from(a.getChannelData(0)), fs: a.sampleRate }; c.close();
    }
    let pico = 0; for (const v of w.x) pico = Math.max(pico, Math.abs(v));
    await analiza(w.x, param(w.fs), { omite: 0, modo: 'archivo ' + f.name, pico });
  } catch (err) { console.error(err); estado('No se ha podido usar el archivo: ' + err.message, true); }
};
$('b-ess').onclick = () => {
  const p = param(48000), x = DSP.generaESS(p), y = new Float64Array(x.length + p.fs);
  for (let i = 0; i < x.length; i++) y[i + p.fs / 2] = 0.8 * x[i];
  WAV.guarda(`barrido_${p.T}s.wav`, WAV.escribeWav(y, p.fs), 'audio/wav');
};

/** Comprueba la grabación, la procesa y pasa a Resultados. */
async function analiza(y, p, info) {
  if (info.pico < 1e-4) throw new Error('La grabación está en silencio. Cierra la pestaña, ábrela y repite la medida.');
  if (y.length < p.T * p.fs) throw new Error(`La grabación dura ${num(y.length / p.fs, 1)} s, menos que el barrido. Deja que termine antes de parar.`);
  estado('Calculando…'); await espera(40);
  const r = DSP.procesa(y, p, { cola: COLA, omite: info.omite });
  const dim = ['d-l', 'd-a', 'd-h'].map(i => parseFloat($(i).value.replace(',', '.')));
  ultimo = { r, y, info, sala: $('sala').value.trim() || 'Sala', fecha: new Date(), dim: dim.every(v => v > 0) ? dim : null, guardada: false };
  estado(''); ver('res');
}

/* ---------- resultados ---------- */
/** Modos propios de una sala rectangular: f = (c/2)·sqrt((nx/L)²+(ny/A)²+(nz/H)²). */
function modos([L, A, H], fmax) {
  const m = [];
  for (let a = 0; a < 12; a++) for (let b = 0; b < 12; b++) for (let c = 0; c < 12; c++) {
    if (a + b + c === 0) continue;
    const f = 171.5 * Math.hypot(a / L, b / A, c / H);
    if (f <= fmax) m.push({ f, n: `${a}${b}${c}`, axial: (a > 0) + (b > 0) + (c > 0) === 1 });
  }
  return m.sort((x, y) => x.f - y.f);
}

function pinta() {
  $('vacio').hidden = !!ultimo; $('res').hidden = !ultimo; if (!ultimo) return;
  const { r, info, sala, fecha, dim } = ultimo, lim = +$('lim').value, V = dim && dim[0] * dim[1] * dim[2];
  $('r-tit').textContent = `${sala} · ${info.modo} · barrido de ${r.p.T} s · ${fecha.toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}` + (V ? ` · ${num(V, 0)} m³` : '');
  // el T medio solo tiene sentido si las tres bandas centrales dan una caída recta
  const centrales = [500, 1000, 2000].map(f => r.bandas.find(b => b.fc === f));
  if (!centrales.every(b => b && b.visible)) r.Tm = null;
  $('r-t').textContent = r.Tm ? num(r.Tm, 2) + ' s' : 'Sin dato';
  // el DB-HR se comprueba con una cifra decimal
  const cumple = r.Tm && Math.round(r.Tm * 10) / 10 <= lim + 1e-9;
  $('r-ver').textContent = !lim || !r.Tm ? '' : !r.TmValida ? 'Medida poco fiable' : (cumple ? '✓ Cumple: ' : '✗ No cumple: ') + num(r.Tm, 1) + (cumple ? ' ≤ ' : ' > ') + num(lim, 1) + ' s';
  const av = [];
  if (info.pico > 0.98) av.push('La grabación satura. Baja el volumen y repite la medida.');
  if (info.ajustes && info.ajustes.echoCancellation) av.push('El navegador no ha desactivado la cancelación de eco: el resultado no es fiable.');
  if (!r.TmValida) av.push('Poco margen sobre el ruido en 500–2000 Hz. Sube el volumen, usa un barrido más largo o espera a que haya silencio.');
  if (r.h.length / r.p.fs < 0.8) av.push('Se paró la grabación demasiado pronto y falta parte de la cola. Espera 2 s después del barrido.');
  if (V > 350 && (lim === 0.7 || lim === 0.5)) av.push('La sala supera los 350 m³: estos límites no se le aplican.');
  $('avisos').replaceChildren(...av.map(t => Object.assign(document.createElement('div'), { className: 'aviso', textContent: t })));
  GRAF.barras($('g-t'), r.bandas.map(b => ({ fc: b.fc, v: b.visible ? b.T20 : 0, ok: b.valida })), lim);
  $('chips').replaceChildren(...r.bandas.map(b => {
    const c = document.createElement('button'); c.textContent = b.fc >= 1000 ? b.fc / 1000 + 'k' : b.fc; c.setAttribute('aria-pressed', b.fc === banda);
    c.onclick = () => { banda = b.fc; pintaCaida(); [...$('chips').children].forEach(k => k.setAttribute('aria-pressed', k === c)); }; return c;
  }));
  pintaCaida(); pintaH(); pintaF();
  const un = info.omite > 0, C = b => un ? '–' : num(b.C50, 1), D = b => un || b.D50 == null ? '–' : num(100 * b.D50, 0);
  $('tab').innerHTML = '<tr><th>Hz</th><th>T20 (s)</th><th>EDT (s)</th><th>T30 (s)</th><th>C50 (dB)</th><th>D50 (%)</th><th>Margen (dB)</th><th>r²</th></tr>' +
    r.bandas.map(b => `<tr class="${b.valida ? '' : 'no'}"><td>${b.fc}</td><td>${num(b.visible ? b.T20 : null, 2)}</td><td>${num(b.visible ? b.EDT : null, 2)}</td><td>${num(b.T30, 2)}</td><td>${C(b)}</td><td>${D(b)}</td><td>${num(b.rango, 0)}</td><td>${num(b.r2, 4)}</td></tr>`).join('');
  $('n-d').textContent = (r.arm.length ? 'Distorsión armónica (0,5–2 kHz): ' + r.arm.map(a => `armónico ${a.k}, ${num(a.dB, 0)} dB`).join('; ') + '. ' : '') +
    `FFT de 2^${Math.log2(r.NFFT)} puntos; deconvolución en ${num(r.msDeconv, 0)} ms y análisis completo en ${num(r.msTotal, 0)} ms.`;
  $('b-guardar').disabled = ultimo.guardada; $('b-guardar').textContent = ultimo.guardada ? 'Añadida a la media' : 'Añadir a la media de la sala';
}
function pintaCaida() {
  const { r } = ultimo, fs = r.p.fs, b = r.bandas.find(q => q.fc === banda) || r.bandas[0];
  const hb = DSP.filtraSOS(DSP.disenaOctava(b.fc, fs), r.h), n0 = r.n0 + Math.round(r.op.omite * fs), M = Math.round(fs * 0.005);
  const x = [], e = []; let max = 0;                       // energía media cada 5 ms
  for (let n = n0; n + M <= hb.length; n += M) { let s = 0; for (let i = 0; i < M; i++) s += hb[n + i] ** 2; x.push((n - n0) / fs); e.push(s / M); max = Math.max(max, s / M); }
  const sx = [], sy = []; for (let i = 0; i < b.curva.length; i += 240) { sx.push(i / fs); sy.push(b.curva[i]); }
  const tmax = Math.min((hb.length - n0) / fs, Math.max(0.3, (b.visible ? b.T20 : 1) * 1.3)), rc = b.visible ? b.recta : null;
  GRAF.lineas($('g-s'), { x: [0, tmax], y: [-70, 0], tx: pasos(tmax), ty: [0, -20, -40, -60], ex: 'Tiempo (s)', ey: 'Nivel (dB)',
    series: [{ x, y: e.map(v => 10 * Math.log10(v / max + 1e-12)), color: GRAF.C.claro, ancho: 1 }, { x: sx, y: sy, color: GRAF.C.azul, ancho: 2.5 },
      ...(rc ? [{ x: [0, tmax], y: [rc.a, rc.a + rc.b * tmax], color: GRAF.C.oro, ancho: 2, raya: [6, 4] }] : [])] });
  $('n-s').textContent = `Banda de ${b.fc} Hz. Azul claro: energía de h[n]. Azul oscuro: integral de Schroeder. Naranja: recta entre −5 y −25 dB` + (rc ? `, pendiente ${num(rc.b, 1)} dB/s, T20 = ${num(b.T20, 2)} s.` : ': el ruido no deja ver 25 dB de caída.');
}
const pasos = t => { const p = t > 1.5 ? 0.5 : t > 0.6 ? 0.2 : 0.1, v = []; for (let i = 0; i <= t + 1e-9; i += p) v.push(+i.toFixed(1)); return v; };
function pintaH() {
  const { r } = ultimo, fs = r.p.fs, t = Math.min(0.5, (r.h.length - r.n0) / fs), x = [], y = [];
  let m = 0; for (const v of r.h) m = Math.max(m, Math.abs(v));
  const M = 24; for (let n = 0; n + M < r.n0 + t * fs; n += M) { let a = 0, b = 0; for (let i = 0; i < M; i++) { a = Math.max(a, r.h[n + i]); b = Math.min(b, r.h[n + i]); } const q = (n - r.n0) / fs; x.push(q, q); y.push(a / m, b / m); }
  GRAF.lineas($('g-h'), { x: [-0.01, t], y: [-1, 1], tx: pasos(t), ty: [-1, 0, 1], ex: 'Tiempo desde el sonido directo (s)', ey: 'Amplitud normalizada', series: [{ x, y, color: GRAF.C.azul, ancho: 1 }], alto: 200 });
}
function pintaF() {
  const { r, dim } = ultimo, graves = valor('rf') === 'graves', fs = r.p.fs;
  const H = graves ? DSP.respuestaFrecuencia(r.h, fs, 20, 300, 400, 48) : r.H;
  const ref = r.H.dB.reduce((m, v, i) => r.H.f[i] > 500 && r.H.f[i] < 2000 ? Math.max(m, v) : m, -300);
  const y = H.dB.map(v => v - ref), ms = graves && dim ? modos(dim, 300).filter(m => m.axial) : [];
  GRAF.lineas($('g-f'), { log: true, x: graves ? [20, 300] : [20, 20000], y: [-60, 20], tx: graves ? [20, 50, 100, 200] : [50, 100, 500, 1000, 5000, 10000], ty: [20, 0, -20, -40, -60], ex: 'Frecuencia (Hz)', ey: 'dB respecto al máximo en 0,5–2 kHz',
    series: [{ x: H.f, y, color: GRAF.C.azul }], v: ms.map(m => ({ x: m.f })) });
  $('n-f').textContent = !graves ? 'Suavizada en 1/6 de octava. Incluye la respuesta del altavoz y del micrófono.' :
    dim ? 'Suavizada en 1/48 de octava. En naranja, modos axiales teóricos: ' + ms.slice(0, 6).map(m => num(m.f, 0) + ' Hz').join(', ') + '.' : 'Para ver los modos propios teóricos, escribe las dimensiones de la sala en Medir antes de medir. El altavoz del móvil no llega a estas frecuencias: usa uno externo.';
}
$('lim').onchange = pinta; $('rangof').onchange = pintaF;
let anchoPrev = innerWidth; addEventListener('resize', () => { if (innerWidth !== anchoPrev) { anchoPrev = innerWidth; if (!$('v-res').hidden) pinta(); if (!$('v-pos').hidden) pintaMedia(); } });

/* ---------- exportación ---------- */
const limpio = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '_').replace(/^_|_$/g, '') || 'sala';
document.querySelectorAll('[data-exp]').forEach(b => b.onclick = () => {
  const { r, y, sala, info, fecha } = ultimo, n = `${limpio(sala)}_${r.p.T}s`, c = v => v == null ? '' : String(+v.toFixed(5)).replace('.', ',');
  const campos = ['fc', 'T20', 'EDT', 'T30', 'C50', 'D50', 'rango', 'r2', 'BT'];
  if (b.dataset.exp === 'h') WAV.guarda('h_' + n + '.wav', WAV.escribeWav(r.h, r.p.fs), 'audio/wav');
  if (b.dataset.exp === 'y') WAV.guarda('y_' + n + '.wav', WAV.escribeWav(y, r.p.fs), 'audio/wav');
  if (b.dataset.exp === 'csv') WAV.guarda(n + '.csv', '\ufeffBanda (Hz);T20 (s);EDT (s);T30 (s);C50 (dB);D50;Margen (dB);r2;BT;Fiable\r\n' + r.bandas.map(q => campos.map(k => c(q[k])).join(';') + ';' + (q.valida ? 'sí' : 'no')).join('\r\n'), 'text/csv');
  if (b.dataset.exp === 'json') WAV.guarda('datos_' + n + '.json', JSON.stringify({ sala, fecha, modo: info.modo, param: r.p, omite: r.op.omite, cola: r.op.cola, n0: r.n0, Tm: r.Tm, pico: info.pico, ajustes: info.ajustes, T60_real: info.T60, NFFT: r.NFFT, msDeconv: r.msDeconv, msTotal: r.msTotal, armonicos: r.arm, navegador: navigator.userAgent,
    bandas: r.bandas.map(q => Object.fromEntries([...campos, 'valida'].map(k => [k, q[k]]))) }, null, 1), 'application/json');
});

/* ---------- media de posiciones ---------- */
const persiste = () => { try { localStorage.setItem(CLAVE, JSON.stringify(guardadas)); } catch (e) { /* sin almacenamiento */ } };
$('b-guardar').onclick = () => { guardadas.push({ sala: ultimo.sala, modo: ultimo.info.modo, T: ultimo.r.p.T, Tm: ultimo.r.Tm, b: ultimo.r.bandas.map(q => ({ fc: q.fc, T20: q.T20, ok: q.valida })) }); ultimo.guardada = true; persiste(); pinta(); };
/** Media y desviación típica de T20 por banda, solo con las medidas fiables. */
function media() {
  return DSP.BANDAS.map(fc => {
    const v = guardadas.map(g => g.b.find(q => q.fc === fc)).filter(q => q && q.ok).map(q => q.T20), n = v.length, m = n ? v.reduce((a, b) => a + b) / n : 0;
    return { fc, v: m, s: n > 1 ? Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (n - 1)) : 0, n, ok: n > 0 };
  });
}
function pintaMedia() {
  GRAF.barras($('g-m'), media(), 0);
  $('lista').replaceChildren(...guardadas.map((g, i) => {
    const d = Object.assign(document.createElement('div'), { className: 'fila' }), s = document.createElement('span'), q = Object.assign(document.createElement('button'), { className: 'enl', textContent: 'Quitar' });
    s.textContent = `${g.sala} · ${g.modo} · ${g.T} s · T = ${num(g.Tm, 2)} s`; q.onclick = () => { guardadas.splice(i, 1); persiste(); pintaMedia(); }; d.append(s, q); return d;
  }));
  if (!guardadas.length) $('lista').textContent = 'Añade medidas desde Resultados.';
  $('b-csvm').disabled = $('b-borra').disabled = !guardadas.length;
}
$('b-borra').onclick = () => { guardadas = []; persiste(); pintaMedia(); };
$('b-csvm').onclick = () => WAV.guarda('media_posiciones.csv', '\ufeffBanda (Hz);T20 medio (s);Desviación (s);Posiciones\r\n' + media().map(b => [b.fc, b.v.toFixed(4), b.s.toFixed(4), b.n].join(';').replace(/\./g, ',')).join('\r\n'), 'text/csv');

/* ---------- comprobación en el propio móvil ---------- */
$('b-val').onclick = async () => {
  const filas = [], b = $('b-val'), muestra = () => { $('val').innerHTML = '<div class="tabla"><table><tr><th>Prueba</th><th>Resultado</th></tr>' + filas.map(f => `<tr><td style="white-space:normal">${f[0]}</td><td>${f[1]}</td></tr>`).join('') + '</table></div>'; };
  b.disabled = true; $('val').textContent = 'Calculando…'; await espera(40);
  { // FFT propia frente a la DFT calculada por definición
    const N = 512, re = new Float64Array(N).map(() => Math.random() - 0.5), im = new Float64Array(N), a = Float64Array.from(re), c = new Float64Array(N); DSP.fft(a, c); let e = 0;
    for (let k = 0; k < N; k++) { let r = 0, i = 0; for (let n = 0; n < N; n++) { const w = 2 * Math.PI * ((k * n) % N) / N; r += re[n] * Math.cos(w); i -= re[n] * Math.sin(w); } e = Math.max(e, Math.hypot(a[k] - r, c[k] - i)); }
    filas.push(['FFT de 512 puntos frente a la DFT directa: error máximo', e.toExponential(1).replace('.', ',')]); muestra(); await espera(20);
  }
  { // barrido * filtro inverso = impulso plano en la banda
    const p = { fs: 48000, T: 5, f1: F1, f2: F2 }, x = DSP.generaESS(p), H = DSP.respuestaFrecuencia(DSP.convolucionRapida(x, DSP.filtroInverso(x, p)), 48000, 63, 12000, 60, 6);
    filas.push(['Rizado de x[n] * x<sub>inv</sub>[n] entre 63 Hz y 12 kHz', num(Math.max(...H.dB) - Math.min(...H.dB), 3) + ' dB']); muestra(); await espera(20);
  }
  { // sala de T conocido: media de 6 realizaciones
    const p = { fs: 48000, T: 1, f1: F1, f2: F2 }, T60 = Object.fromEntries(DSP.BANDAS.map(f => [f, 0.8])), v = [];
    for (let s = 1; s <= 6; s++) { v.push(DSP.procesa(DSP.simulaGrabacion(DSP.salaSintetica(T60, 48000, { semilla: 31 * s }), p, { semilla: s }), p).Tm); await espera(5); }
    filas.push(['Sala sintética con T = 0,80 s (6 casos): T medido', num(v.reduce((a, c) => a + c) / 6, 2) + ' s']); muestra(); await espera(20);
  }
  for (let q = 14; q <= 21; q++) {
    const N = 2 ** q, a = new Float64Array(N).map(() => Math.random()), c = new Float64Array(N); DSP.fft(new Float64Array(N), new Float64Array(N));
    const t = performance.now(), veces = q < 18 ? 8 : 2; for (let i = 0; i < veces; i++) DSP.fft(a, c);
    filas.push([`FFT de 2<sup>${q}</sup> puntos: tiempo`, num((performance.now() - t) / veces, q < 18 ? 1 : 0) + ' ms']); muestra(); await espera(20);
  }
  b.disabled = false;
};
})();

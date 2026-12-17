/* wav.js - Lectura y escritura de ficheros .wav y utilidades de descarga */
(function (root) {
'use strict';

/** Escribe un WAV mono en coma flotante de 32 bits (formato 3). */
function escribeWav(x, fs) {
  const b = new ArrayBuffer(44 + 4 * x.length), v = new DataView(b);
  const txt = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + 4 * x.length, true); txt(8, 'WAVEfmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 3, true); v.setUint16(22, 1, true);
  v.setUint32(24, fs, true); v.setUint32(28, 4 * fs, true); v.setUint16(32, 4, true); v.setUint16(34, 32, true);
  txt(36, 'data'); v.setUint32(40, 4 * x.length, true);
  for (let n = 0; n < x.length; n++) v.setFloat32(44 + 4 * n, x[n], true);
  return b;
}

/** Lee un WAV PCM (16/24/32 bits) o float32. Devuelve el primer canal. */
function leeWav(buf) {
  const v = new DataView(buf), id = o => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
  if (buf.byteLength < 44 || id(0) !== 'RIFF' || id(8) !== 'WAVE') return null;
  let o = 12, f = null;
  while (o + 8 <= buf.byteLength) {
    const t = id(o), n = v.getUint32(o + 4, true);
    if (t === 'fmt ') {
      f = { tipo: v.getUint16(o + 8, true), can: v.getUint16(o + 10, true), fs: v.getUint32(o + 12, true),
            paso: v.getUint16(o + 20, true), bits: v.getUint16(o + 22, true) };
      if (f.tipo === 0xFFFE) f.tipo = v.getUint16(o + 32, true);     // WAVE_FORMAT_EXTENSIBLE
    } else if (t === 'data' && f) {
      const ini = o + 8, L = Math.floor(Math.min(n, buf.byteLength - ini) / f.paso), x = new Float64Array(L);
      for (let i = 0; i < L; i++) {
        const q = ini + i * f.paso;
        if (f.tipo === 3 && f.bits === 32) x[i] = v.getFloat32(q, true);
        else if (f.tipo === 1 && f.bits === 16) x[i] = v.getInt16(q, true) / 32768;
        else if (f.tipo === 1 && f.bits === 24) x[i] = (v.getUint8(q) | v.getUint8(q + 1) << 8 | v.getInt8(q + 2) << 16) / 8388608;
        else if (f.tipo === 1 && f.bits === 32) x[i] = v.getInt32(q, true) / 2147483648;
        else return null;
      }
      return { x, fs: f.fs };
    }
    o += 8 + n + (n & 1);
  }
  return null;
}

/** En el móvil abre la hoja de compartir (Guardar en Archivos, AirDrop...); en el PC descarga. */
async function guarda(nombre, datos, tipo) {
  const file = new File([datos], nombre, { type: tipo });
  const movil = navigator.maxTouchPoints > 0 && navigator.canShare && navigator.canShare({ files: [file] });
  if (movil) {
    try { await navigator.share({ files: [file] }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = nombre; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

const API = { escribeWav, leeWav, guarda };
if (typeof module !== 'undefined' && module.exports) module.exports = API; else root.WAV = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);

/* graficas.js - Gráficas en canvas, sin librerías */
(function (root) {
'use strict';
const C = { tinta: '#14202b', gris: '#5d6b78', red: '#dfe5ea', azul: '#004379', claro: '#a9c1d6', oro: '#d98200', rojo: '#b3261e' };

function prepara(cv, alto) {
  const w = cv.parentElement.clientWidth - 2, r = root.devicePixelRatio || 1;
  cv.style.width = w + 'px'; cv.style.height = alto + 'px'; cv.width = w * r; cv.height = alto * r;
  const g = cv.getContext('2d'); g.scale(r, r); g.clearRect(0, 0, w, alto); g.font = '12px -apple-system, system-ui, sans-serif';
  return { g, w, h: alto };
}
/**
 * Gráfica de líneas.
 * o: {x:[min,max], y:[min,max], log, tx, ty, ex, ey (textos de ejes), series:[{x,y,color,ancho,raya}], v:[{x,t}]}
 */
function lineas(cv, o) {
  const { g, w, h } = prepara(cv, o.alto || 230), I = 46, D = 10, A = 22, B = 36;
  const fx = v => I + (w - I - D) * (o.log ? Math.log(v / o.x[0]) / Math.log(o.x[1] / o.x[0]) : (v - o.x[0]) / (o.x[1] - o.x[0]));
  const fy = v => A + (h - A - B) * (o.y[1] - v) / (o.y[1] - o.y[0]);
  g.lineWidth = 1; g.strokeStyle = C.red; g.fillStyle = C.gris;
  g.textAlign = 'right'; g.textBaseline = 'middle';
  for (const t of o.ty) { g.beginPath(); g.moveTo(I, fy(t)); g.lineTo(w - D, fy(t)); g.stroke(); g.fillText(String(t).replace('-', '−').replace('.', ','), I - 6, fy(t)); }
  g.textAlign = 'center'; g.textBaseline = 'top';
  for (const t of o.tx) { g.beginPath(); g.moveTo(fx(t), A); g.lineTo(fx(t), h - B); g.stroke(); g.fillText(t >= 1000 && o.log ? t / 1000 + 'k' : String(t).replace('.', ','), fx(t), h - B + 5); }
  g.fillText(o.ex, (I + w - D) / 2, h - 15);
  g.textAlign = 'left'; g.fillText(o.ey, 4, 4);
  g.save(); g.beginPath(); g.rect(I, A, w - I - D, h - A - B); g.clip();
  for (const v of o.v || []) {
    g.strokeStyle = C.oro; g.setLineDash([3, 3]); g.beginPath(); g.moveTo(fx(v.x), A); g.lineTo(fx(v.x), h - B); g.stroke(); g.setLineDash([]);
  }
  for (const s of o.series) {
    g.strokeStyle = s.color; g.lineWidth = s.ancho || 2; g.lineJoin = 'round'; g.setLineDash(s.raya || []);
    g.beginPath();
    for (let i = 0; i < s.x.length; i++) i ? g.lineTo(fx(s.x[i]), fy(s.y[i])) : g.moveTo(fx(s.x[i]), fy(s.y[i]));
    g.stroke(); g.setLineDash([]);
  }
  g.restore();
}
/** Barras de T20 por banda con el límite normativo. */
function barras(cv, bandas, limite) {
  const { g, w, h } = prepara(cv, 220), I = 40, D = 8, A = 24, B = 36;
  const max = Math.max(limite || 0, ...bandas.map(b => b.v + (b.s || 0)), 0.2) * 1.18, fy = v => A + (h - A - B) * (1 - v / max);
  const paso = max > 4 ? 1 : max > 1.6 ? 0.5 : 0.2;
  g.fillStyle = C.gris; g.strokeStyle = C.red; g.textBaseline = 'middle'; g.textAlign = 'right';
  for (let t = 0; t <= max + 1e-9; t += paso) { g.beginPath(); g.moveTo(I, fy(t)); g.lineTo(w - D, fy(t)); g.stroke(); g.fillText(t.toFixed(1).replace('.', ','), I - 6, fy(t)); }
  const an = (w - I - D) / bandas.length, bw = Math.min(30, an * 0.62);
  bandas.forEach((b, i) => {
    const x = I + an * (i + 0.5); g.textAlign = 'center';
    if (b.v) {
      g.fillStyle = b.ok ? C.azul : C.claro;
      g.beginPath(); if (g.roundRect) g.roundRect(x - bw / 2, fy(b.v), bw, fy(0) - fy(b.v), [4, 4, 0, 0]); else g.rect(x - bw / 2, fy(b.v), bw, fy(0) - fy(b.v)); g.fill();
      if (b.s) { g.strokeStyle = C.tinta; g.beginPath(); g.moveTo(x, fy(b.v - b.s)); g.lineTo(x, fy(b.v + b.s)); g.stroke(); }
    } else { g.fillStyle = C.gris; g.textBaseline = 'bottom'; g.fillText('–', x, fy(0) - 3); }
    g.fillStyle = C.gris; g.textBaseline = 'top'; g.fillText(b.fc >= 1000 ? b.fc / 1000 + 'k' : b.fc, x, h - B + 5);
  });
  if (limite) { g.strokeStyle = C.rojo; g.lineWidth = 1.5; g.setLineDash([6, 4]); g.beginPath(); g.moveTo(I, fy(limite)); g.lineTo(w - D, fy(limite)); g.stroke(); g.setLineDash([]); }
  // etiquetas al final, con halo blanco para que el límite no las tape
  g.textAlign = 'center'; g.textBaseline = 'bottom'; g.strokeStyle = '#fff'; g.lineWidth = 4; g.lineJoin = 'round'; g.fillStyle = C.tinta;
  bandas.forEach((b, i) => { if (!b.v) return; const t = b.v.toFixed(2).replace('.', ','), x = I + an * (i + 0.5), y = fy(b.v + (b.s || 0)) - 3; g.strokeText(t, x, y); g.fillText(t, x, y); });
  g.fillStyle = C.gris; g.textAlign = 'center'; g.textBaseline = 'top'; g.fillText('Banda de octava (Hz)', (I + w - D) / 2, h - 15);
  g.textAlign = 'left'; g.fillText('T20 (s)', 4, 4);
}
root.GRAF = { lineas, barras, C };
})(globalThis);

/* ============================================================================
 * audio.js - Entrada y salida de audio (Web Audio API), pensada para iPhone
 * ========================================================================== */
(function (root) {
'use strict';

/** iOS: 'playback' suena a todo volumen; con micrófono hace falta 'play-and-record'. */
function sesion(tipo) { try { if (navigator.audioSession) navigator.audioSession.type = tipo; } catch (e) { /* no disponible */ } }

/** Evita que la pantalla se apague (y corte el audio) durante la medida. */
let bloqueo = null;
async function pantalla(on) {
  try {
    if (on && navigator.wakeLock) bloqueo = await navigator.wakeLock.request('screen');
    else if (bloqueo) { await bloqueo.release(); bloqueo = null; }
  } catch (e) { /* no disponible */ }
}

/** Programa la reproducción de x[n]. Devuelve la fuente y una promesa con el final. */
function reproduce(ctx, x, retardo) {
  const buf = ctx.createBuffer(1, x.length, ctx.sampleRate);
  buf.copyToChannel(Float32Array.from(x), 0);
  const f = ctx.createBufferSource(); f.buffer = buf; f.connect(ctx.destination);
  const fin = new Promise(r => { f.onended = r; });
  f.start(ctx.currentTime + (retardo || 0));
  return { fuente: f, fin };
}

/** Micrófono "en crudo": sin cancelación de eco, supresión de ruido ni AGC. */
class Micro {
  async abre(tipoSesion) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia)
      throw new Error('El navegador no deja usar el micrófono. La página tiene que abrirse por HTTPS y en Safari o Chrome, no dentro de otra app.');
    sesion(tipoSesion || 'play-and-record');
    const AC = root.AudioContext || root.webkitAudioContext;
    this.ctx = new AC({ latencyHint: 'playback' });
    const reanuda = this.ctx.resume();       // dentro del gesto del usuario
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }
    });
    await reanuda; if (this.ctx.state !== 'running') await this.ctx.resume();
    this.fs = this.ctx.sampleRate;
    this.ajustes = this.stream.getAudioTracks()[0].getSettings();
    this.origen = this.ctx.createMediaStreamSource(this.stream);
    this.mudo = this.ctx.createGain(); this.mudo.gain.value = 0;     // no se devuelve al altavoz
    this.mudo.connect(this.ctx.destination);
    this.bloques = []; this.graba = false; this.nivel = 0; this.pico = 0;
    const llega = b => {
      let m = 0; for (let i = 0; i < b.length; i++) m = Math.max(m, Math.abs(b[i]));
      this.nivel = Math.max(m, this.nivel * 0.98);
      if (this.graba) { this.bloques.push(b); this.pico = Math.max(this.pico, m); }
    };
    try {
      await this.ctx.audioWorklet.addModule('js/grabador.js');
      this.nodo = new AudioWorkletNode(this.ctx, 'grabador');
      this.nodo.port.onmessage = e => llega(e.data);
    } catch (e) {                            // navegadores antiguos o página abierta como fichero
      this.nodo = this.ctx.createScriptProcessor(4096, 1, 1);
      this.nodo.onaudioprocess = ev => llega(ev.inputBuffer.getChannelData(0).slice());
    }
    this.origen.connect(this.nodo); this.nodo.connect(this.mudo);
    return this;
  }
  empieza() { this.bloques = []; this.pico = 0; this.graba = true; }
  segundos() { return this.bloques.reduce((s, b) => s + b.length, 0) / this.fs; }
  termina() {
    this.graba = false;
    const L = this.bloques.reduce((s, b) => s + b.length, 0), y = new Float64Array(L);
    let o = 0; for (const b of this.bloques) { y.set(b, o); o += b.length; }
    this.bloques = []; return y;
  }
  async cierra() {
    try { this.stream && this.stream.getTracks().forEach(t => t.stop()); } catch (e) { /* ya cerrado */ }
    try { this.ctx && await this.ctx.close(); } catch (e) { /* ya cerrado */ }
  }
}
root.AUDIO = { Micro, reproduce, sesion, pantalla };
})(globalThis);

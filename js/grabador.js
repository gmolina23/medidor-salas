/* grabador.js - AudioWorklet: copia cada bloque de 128 muestras del micrófono (float32) */
class Grabador extends AudioWorkletProcessor {
  process(entradas) {
    const canal = entradas[0] && entradas[0][0];
    if (canal) this.port.postMessage(canal.slice());
    return true;
  }
}
registerProcessor('grabador', Grabador);

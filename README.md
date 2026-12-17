# Medidor acústico de salas

Aplicación web que mide la respuesta al impulso y el tiempo de reverberación de una sala con el móvil.
Trabajo de Tratamiento Digital de Señal Aplicado (UCAM, 2026/27). Jaime Tovar Moral y Guillermo Molina Abellán.

## Abrirla en Visual Studio Code

1. *Archivo → Abrir carpeta* y elegir `medidor-salas`.
2. Instalar la extensión recomendada **Live Server** (VS Code la propone al abrir la carpeta).
3. Pulsar **Go Live**, abajo a la derecha. La app se abre en `http://127.0.0.1:5500`, y ahí el micrófono del ordenador funciona.

## Publicarla en GitHub Pages (el iPhone solo da el micrófono por HTTPS)

1. En VS Code: icono *Control de código fuente* → **Publicar en GitHub** → repositorio **público** `medidor-salas`.
2. En github.com, en el repositorio: *Settings → Pages → Branch:* `main`, carpeta `/ (root)` → *Save*.
3. En uno o dos minutos funciona en `https://USUARIO.github.io/medidor-salas/`. Abrirla en Safari.

También se puede crear el repositorio en github.com y arrastrar los archivos con *uploading an existing file*.

## Medir con dos iPhone (recomendado)

1. Abrir la página en los dos, con la misma duración (5 s). Separarlos al menos 2 m.
2. En el que emite, volumen al máximo.
3. En uno, **Este graba**. Después, en el otro, **Este emite**.
4. Dos segundos después de acabar el barrido, **Parar y analizar**.

## Validar en MATLAB

Requiere Signal Processing Toolbox.

1. En la app, en *Resultados*, guardar **Datos .json**, **Grabación .wav** y **h[n] .wav**.
2. Copiar los tres archivos en `matlab/datos` (ya hay un ejemplo con una sala simulada).
3. En MATLAB, ir a la carpeta `matlab` y ejecutar `valida_tda`.
4. `sala_sintetica_tda` comprueba el método con 20 salas de T conocido.

## Archivos

| Archivo | Contenido |
|---|---|
| `js/dsp.js` | Todo el procesado: FFT radix-2, barrido y filtro inverso, deconvolución, octavas, Schroeder, regresión |
| `js/audio.js`, `js/grabador.js` | Reproducción y captura del micrófono |
| `js/wav.js` | Lectura y escritura de .wav |
| `js/graficas.js`, `js/app.js` | Gráficas e interfaz |
| `matlab/` | Validación: `valida_tda.m`, `sala_sintetica_tda.m` y sus funciones |
| `validacion/` | Pruebas de la memoria: `node experimentos.js`, `python3 figuras.py` y `python3 sala_real.py` |

La app no usa ninguna librería.

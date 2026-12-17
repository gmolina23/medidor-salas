function R = analiza_tda(y, p, omite, cola, bandas)
% ANALIZA_TDA  Calcula h[n] y T20 por bandas con las funciones de MATLAB.
%   Es una implementación independiente de la app (fft, butter y sosfilt en
%   lugar del código propio) y con un tratamiento del ruido más sencillo:
%   se resta el ruido medio y se corta donde la caída llega a 3 dB de él.
%   omite: s tras el sonido directo que no se evalúan (0,02 con un solo móvil)
if nargin < 3, omite = 0; end
if nargin < 4, cola = 2; end
if nargin < 5, bandas = [63 125 250 500 1000 2000 4000 8000]; end
fs = p.fs;

% 1) Deconvolución: h = y * xinv mediante FFT
[~, xinv] = genera_ess(p);
N = 2^nextpow2(length(y) + length(xinv) - 1);
H = real(ifft(fft(y(:), N).*fft(xinv, N)));
H = H(1:length(y) + length(xinv) - 1);

% 2) Sonido directo: primera muestra a menos de 20 dB del máximo
[m, pico] = max(abs(H));
v  = max(1, pico - round(0.02*fs)):pico;
n0 = v(find(abs(H(v)) >= m/10, 1));

% 3) Recorte: 10 ms antes y 'cola' segundos después
pre = round(0.01*fs);
h   = H(max(1, n0-pre) : min([length(y), length(H), n0 - 1 + round(cola*fs)]));
nd  = n0 - max(1, n0-pre) + 1;                 % posición del directo en h
nf  = round(pre/2);
h(1:nf) = h(1:nf).*(0.5 - 0.5*cos(pi*(0:nf-1).'/nf));

% 4) Octavas + Schroeder + regresión
R.h = h;  R.fc = bandas;  R.T20 = nan(size(bandas));  R.curva = cell(size(bandas));
for k = 1:numel(bandas)
    fc = bandas(k);
    if fc*sqrt(2) >= fs/2, continue, end
    sos = octava_tda(fc, fs);
    hb  = sosfilt(sos, h);
    e   = hb(nd + round(omite*fs):end).^2;
    ruido = mean(e(round(0.9*length(e)):end));
    M   = round(0.01*fs);                      % energía media cada 10 ms
    em  = mean(reshape(e(1:M*floor(length(e)/M)), M, []), 1);
    ini = find(em == max(em), 1);
    fin = find(em(ini:end) < 2*ruido, 1);
    if isempty(fin), fin = numel(em) - ini + 1; end
    fin = (ini + fin - 1)*M;
    E   = flipud(cumsum(flipud(e(1:fin) - ruido)));            % Schroeder
    EdB = 10*log10(max(E, eps(E(1)))/E(1));
    i1  = find(EdB <= -5, 1);  i2 = find(EdB <= -25, 1);
    if 10*log10(max(em)/ruido) >= 25 && ~isempty(i2)
        t = (i1-1:i2-1).'/fs;
        c = polyfit(t, EdB(i1:i2), 1);
        R.T20(k) = -60/c(1);
    end
    R.curva{k} = EdB;
end
end

% SALA_SINTETICA_TDA  Comprueba el método con una sala de T conocido.
%   h[n] = directo + ruido con caída e^{-6,91·t/T60}. Se simula la grabación
%   y se mira si el análisis recupera T60 (media y desviación de 20 casos).
clear; close all; clc
p = struct('fs', 48000, 'T', 5, 'f1', 20, 'f2', 20000);
T60 = 0.8;  casos = 20;  snr = 40;             % s, realizaciones, dB
bandas = [125 250 500 1000 2000 4000];
x = genera_ess(p);  n = (0:round(2.5*p.fs)-1).';
T = zeros(casos, numel(bandas));
for c = 1:casos
    h = randn(size(n)).*exp(-log(1000)*n/p.fs/T60);
    h = h*sqrt(2/sum(h.^2));  h(1) = h(1) + 1;
    Lt = length(x) + 2*p.fs;  N = 2^nextpow2(length(x) + length(h));
    s = real(ifft(fft(x, N).*fft(h, N)));  s = s(1:Lt);
    y = [zeros(7200, 1); s];                   % 150 ms de latencia
    y = y + 10^(-snr/20)*rms(s)*randn(size(y));
    R = analiza_tda(y, p, 0, 2, bandas);
    T(c, :) = R.T20;
end
fprintf('T60 real = %.2f s\n%8s %10s %12s %14s\n', T60, 'fc (Hz)', 'Media (s)', 'Sesgo (%)', 'Desv. típ. (%)');
fprintf('%8d %10.3f %12.1f %14.1f\n', [bandas; mean(T); 100*(mean(T)/T60 - 1); 100*std(T)/T60]);

% Filtros de octava y límite B·T: el propio filtro tarda en apagarse
figure; hold on
for fc = bandas
    [H, f] = freqz_sos(octava_tda(fc, p.fs), 2^16, p.fs);
    plot(f, 20*log10(abs(H) + eps));
end
set(gca, 'XScale', 'log'); xlim([50 12000]); ylim([-60 5]); grid on
xlabel('Frecuencia (Hz)'); ylabel('|H(f)| (dB)'); title('Banco de octavas (Butterworth de orden 6)');

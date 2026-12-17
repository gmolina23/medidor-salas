% VALIDA_TDA  Compara los resultados de la app con los de MATLAB.
%   Copiad en la carpeta 'datos' los tres archivos que exporta la app en cada
%   medida (datos_X.json, y_X.wav y h_X.wav) y ejecutad este script.
%   Requiere Signal Processing Toolbox.
clear; close all; clc
carpeta = fullfile(fileparts(mfilename('fullpath')), 'datos');
lista = dir(fullfile(carpeta, 'datos_*.json'));
if isempty(lista), error('No hay ningún datos_*.json en la carpeta datos.'); end

for i = 1:numel(lista)
    nombre = lista(i).name(7:end-5);
    J  = jsondecode(fileread(fullfile(carpeta, lista(i).name)));
    y  = audioread(fullfile(carpeta, ['y_' nombre '.wav']));
    hA = audioread(fullfile(carpeta, ['h_' nombre '.wav']));
    p  = J.param;
    R  = analiza_tda(y, p, J.omite, J.cola);

    % --- h[n]: misma grabación, dos programas ---
    L   = min(length(hA), length(R.h));
    err = max(abs(hA(1:L) - R.h(1:L)))/max(abs(R.h));
    fprintf('\n=== %s (%s, barrido de %g s) ===\n', nombre, J.modo, p.T);
    fprintf('Error máximo de h[n] respecto al pico: %.1e (%.0f dB)\n', err, 20*log10(err));

    % --- T20 por bandas ---
    fprintf('%8s %12s %12s %10s\n', 'fc (Hz)', 'App (s)', 'MATLAB (s)', 'Dif. (%)');
    fc = [J.bandas.fc];  T = nan(size(fc));
    for k = 1:numel(fc)
        if ~isempty(J.bandas(k).T20), T(k) = J.bandas(k).T20; end
        Tm = R.T20(R.fc == fc(k));
        fprintf('%8d %12.3f %12.3f %10.2f\n', fc(k), T(k), Tm, 100*(T(k)/Tm - 1));
    end

    % --- Figuras ---
    figure('Name', nombre);
    subplot(2,1,1); t = (0:L-1)/p.fs - 0.01;
    plot(t, hA(1:L)/max(abs(hA))); grid on; xlim([-0.01 0.3]);
    xlabel('Tiempo (s)'); ylabel('h[n] normalizada'); title(strrep(nombre, '_', ' '));
    subplot(2,1,2); c = R.curva{R.fc == 1000};
    plot((0:length(c)-1)/p.fs, c, 'LineWidth', 1.5); grid on; ylim([-60 0]);
    xlabel('Tiempo (s)'); ylabel('Nivel (dB)'); title('Curva de Schroeder, 1 kHz');
end

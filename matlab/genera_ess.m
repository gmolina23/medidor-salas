function [x, xinv] = genera_ess(p)
% GENERA_ESS  Barrido senoidal exponencial x[n] y su filtro inverso.
%   p.fs, p.T, p.f1, p.f2: frecuencia de muestreo, duración y extremos.
L  = round(p.T*p.fs);
n  = (0:L-1).';
Le = p.T/log(p.f2/p.f1);                       % constante de tiempo del barrido (s)
x  = sin(2*pi*p.f1*Le*(exp(n/p.fs/Le) - 1));

% Fundidos de media ventana de Hann: 50 ms al entrar y 10 ms al salir
nin = round(0.05*p.fs);  nout = round(0.01*p.fs);
x(1:nin) = x(1:nin).*(0.5 - 0.5*cos(pi*(0:nin-1).'/nin));
x(end-nout+1:end) = x(end-nout+1:end).*(0.5 - 0.5*cos(pi*(nout-1:-1:0).'/nout));

% Filtro inverso: x[L-1-n]·e^{-n/(fs·Le)}, escalado para 0 dB en la banda
xinv = 4*p.f2/(p.fs^2*Le) * flipud(x) .* exp(-n/p.fs/Le);
end

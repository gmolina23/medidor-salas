function [H, f] = freqz_sos(sos, N, fs)
% FREQZ_SOS  Respuesta en frecuencia de una cascada de biquads.
H = ones(N, 1);
for k = 1:size(sos, 1)
    [Hk, f] = freqz(sos(k, 1:3), sos(k, 4:6), N, fs);
    H = H.*Hk;
end
end

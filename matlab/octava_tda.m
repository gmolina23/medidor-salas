function sos = octava_tda(fc, fs)
% OCTAVA_TDA  Paso banda de Butterworth de orden 6 para [fc/sqrt(2), fc*sqrt(2)].
%   butter(3, [w1 w2]) da un paso banda de orden 2*3 = 6: tres biquads.
[z, p, k] = butter(3, fc*[1/sqrt(2) sqrt(2)]/(fs/2));
[sos, g]  = zp2sos(z, p, k);
sos(1, 1:3) = sos(1, 1:3)*g;                   % la ganancia va en la primera sección
end

import { mqAdcToVaout, mqVaoutToRs } from '../../utils/ppmConverter';

// MQ ADC -> AOUT voltage -> Rs (Ohm), shared by the Data Collection page and its panels.
export function adcToVout(adc) {
  return mqAdcToVaout(adc);
}

export function voutToResistance(vout, channelKey) {
  return Math.round(mqVaoutToRs(vout, channelKey));
}

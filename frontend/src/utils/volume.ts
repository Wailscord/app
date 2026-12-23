export function volumeSetting(percent: number) {
  const ratio = percent / 100;
  return 100 * (ratio < 1 ? ratio ** 2.8 : 10 ** ((ratio - 1) * 6 / 20));
}

export function volumePercent(volume: number) {
  const gain = volume / 100;
  return 100 * (gain < 1 ? gain ** (1 / 2.8) : 1 + 20 * Math.log10(gain) / 6);
}

// Rates are stored as fractions (0.05) and shown as percentages (5%).
// Rounded: 0.07 * 100 is 7.000000000000001
export const toPercent = (rate: number) => Math.round(rate * 10000) / 100
export const fromPercent = (percent: number) => Math.round(percent * 100) / 10000
export const ratePercent = (rate: number) => `${toPercent(rate)}%`

/**
 * Platform MoMo Withdrawal Fee Schedule:
 * - Below GHS 100.00 (1 – 99.99): Flat GHS 1.00
 * - GHS 100.00 and above: 1% of transaction amount
 */
export function calculateMoMoWithdrawalFeeGHS(amountGHS: number): number {
  if (!Number.isFinite(amountGHS) || amountGHS <= 0) return 0;
  if (amountGHS < 100) return 1.0;
  return Math.round(amountGHS * 0.01 * 100) / 100;
}

export function calculateMoMoWithdrawalFeePesewas(amountPesewas: number): number {
  if (!Number.isFinite(amountPesewas) || amountPesewas <= 0) return 0;
  if (amountPesewas < 10000) return 100;
  return Math.round(amountPesewas * 0.01);
}

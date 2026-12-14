/**
 * Official MTN Ghana MoMo Cash-Out (Withdrawal) Fee Schedule:
 * - GHS 0.01 – 50.00: Flat GHS 0.50
 * - GHS 50.01 – 1,999.99: 1% of transaction amount
 * - GHS 2,000.00+: Capped at GHS 20.00
 * (E-Levy is 0.00% / repealed.)
 */
export function calculateMoMoWithdrawalFeeGHS(amountGHS: number): number {
  if (!Number.isFinite(amountGHS) || amountGHS <= 0) return 0;
  if (amountGHS <= 50) return 0.5;
  if (amountGHS >= 2000) return 20.0;
  return Math.round(amountGHS * 0.01 * 100) / 100;
}

export function calculateMoMoWithdrawalFeePesewas(amountPesewas: number): number {
  if (!Number.isFinite(amountPesewas) || amountPesewas <= 0) return 0;
  if (amountPesewas <= 5000) return 50;
  if (amountPesewas >= 200000) return 2000;
  return Math.round(amountPesewas * 0.01);
}

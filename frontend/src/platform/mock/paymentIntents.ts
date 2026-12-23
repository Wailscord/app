export const mockPaymentSecret = (paymentId: string): string => `pi_mock${paymentId}_secret_offline`;
export const mockPaymentId = (secret: string): string | undefined => /^pi_mock(\d+)_secret_offline$/.exec(secret)?.[1];

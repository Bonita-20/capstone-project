import { DomainError } from '../domain/errors.js';
import { newId } from '../domain/ids.js';

export function createMockPaymentGateway() {
  const charges = [];
  const refunds = [];

  return {
    async charge({ amountCents, bookingReference, cardToken = 'tok_visa_ok', shouldDecline = false }) {
      if (!Number.isInteger(amountCents) || amountCents < 0) {
        throw new DomainError('VALIDATION', 'amountCents must be a non-negative integer');
      }

      if (shouldDecline === true || cardToken === 'tok_decline') {
        throw new DomainError(
          'PAYMENT_DECLINED',
          'Payment was declined by the card issuer. Please try again.',
        );
      }

      const record = {
        paymentId: `pay_${newId().replace(/-/g, '').slice(0, 16)}`,
        bookingReference,
        amountCents,
        status: 'succeeded',
        createdAt: new Date().toISOString(),
      };
      charges.push(record);
      return { ...record };
    },

    async refund({ paymentId, amountCents, bookingReference }) {
      if (!Number.isInteger(amountCents) || amountCents < 0) {
        throw new DomainError('VALIDATION', 'amountCents must be a non-negative integer');
      }
      const record = {
        refundId: `ref_${newId().replace(/-/g, '').slice(0, 16)}`,
        paymentId,
        bookingReference,
        amountCents,
        status: 'refunded',
        createdAt: new Date().toISOString(),
      };
      refunds.push(record);
      return { ...record };
    },

    getCharges() {
      return charges.map((c) => ({ ...c }));
    },

    getRefunds() {
      return refunds.map((r) => ({ ...r }));
    },
  };
}

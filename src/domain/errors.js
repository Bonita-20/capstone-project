export class DomainError extends Error {
  constructor(code, message, details = undefined) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    if (details !== undefined) {
      this.details = details;
    }
  }
}

export const ERROR_STATUS_MAP = Object.freeze({
  VALIDATION: 400,
  INVALID: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  PAYMENT_DECLINED: 402,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  SOLD_OUT: 409,
  INVALID_STATE: 409,
  INVALID_TRANSITION: 409,
  EMAIL_TAKEN: 409,
  BOOKING_EXPIRED: 409,
  EVENT_STARTED: 409,
  NOT_SOLD_OUT: 409,
  ALREADY_ON_WAITLIST: 409,
  OFFER_EXPIRED: 409,
  DUPLICATE_SCAN: 409,
  WRONG_EVENT: 409,
  RATE_LIMITED: 429,
});

export function statusForErrorCode(code) {
  return ERROR_STATUS_MAP[code] ?? 500;
}

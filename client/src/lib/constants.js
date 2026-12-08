export const SERVICE_PACKAGES = {
  // Dengan driver dijual per 12 jam & 24 jam (paket 4 jam sudah tidak dijual).
  WITH_DRIVER: ['HOURS_12', 'HOURS_24'],
  SELF_DRIVE: ['DAILY', 'MONTHLY', 'YEARLY'],
};

export const PACKAGE_PRICE_FIELD = {
  HOURS_4: 'priceDriver4h',
  HOURS_12: 'priceDriver12h',
  HOURS_24: 'priceDriver24h',
  DAILY: 'priceDaily',
  MONTHLY: 'priceMonthly',
  YEARLY: 'priceYearly',
};

export const MAX_QTY = { HOURS_4: 14, HOURS_12: 14, HOURS_24: 14, DAILY: 30, MONTHLY: 12, YEARLY: 3 };

export const STATUS_TONE = {
  PENDING_PAYMENT: 'amber',
  PAID: 'blue',
  CONFIRMED: 'brand',
  ONGOING: 'violet',
  COMPLETED: 'slate',
  EXPIRED: 'slate',
  CANCELLED: 'red',
  REFUNDED: 'slate',
};

export const ACTIVE_STATUSES = ['PENDING_PAYMENT', 'PAID', 'CONFIRMED', 'ONGOING'];

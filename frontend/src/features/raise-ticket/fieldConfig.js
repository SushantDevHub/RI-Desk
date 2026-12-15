/**
 * Field configuration and helper options for the Raise Ticket module.
 */

export const DESCRIPTION_MAX_LENGTH = 250;

export function getCategoryProviderType(category = '') {
  const normalized = String(category || '').trim().toLowerCase();
  if (!normalized) return null;
  if (
    normalized.includes('mobile') ||
    normalized === 'recharge' ||
    normalized.includes('phone recharge')
  ) {
    return 'mobile';
  }
  if (normalized.includes('dth')) return 'dth';
  if (normalized.includes('gateway') || normalized.includes('payment')) return 'payment';
  if (
    normalized.includes('electric') ||
    normalized.includes('power board') ||
    normalized.includes('bijli')
  ) {
    return 'electricity';
  }
  return null;
}

export const CATEGORY_PROVIDERS = {
  mobile: {
    label: 'Mobile Operator',
    searchPlaceholder: 'Search mobile operator (e.g. Jio, Airtel, Vi)...',
    options: ['Jio', 'Airtel', 'Vi', 'BSNL', 'Other'],
  },
  dth: {
    label: 'DTH Service Provider',
    searchPlaceholder: 'Search DTH provider (e.g. Tata Play, Airtel Digital TV)...',
    options: ['Tata Play', 'Airtel Digital TV', 'Dish TV', 'Sun Direct', 'd2h', 'Other'],
  },
  payment: {
    label: 'Payment Gateway / App',
    searchPlaceholder: 'Search payment gateway (e.g. PhonePe, Google Pay)...',
    options: ['PhonePe', 'Google Pay', 'BharatPe', 'HDFC Vyapar', 'Other'],
  },
  electricity: {
    label: 'Electricity Board / Provider',
    searchPlaceholder: 'Search electricity board (e.g. Adani, Tata Power, BESCOM, Mahavitaran)...',
    options: [
      'Adani Electricity Mumbai',
      'Tata Power (Mumbai / Delhi)',
      'BSES Rajdhani (Delhi)',
      'BSES Yamuna (Delhi)',
      'Mahavitaran (MSEDCL - Maharashtra)',
      'BEST Undertaking (Mumbai)',
      'Torrent Power (Gujarat / Maharashtra / UP)',
      'BESCOM (Bangalore, Karnataka)',
      'HESCOM (Hubli, Karnataka)',
      'GESCOM (Gulbarga, Karnataka)',
      'MESCOM (Mangalore, Karnataka)',
      'CESC (Mysore, Karnataka)',
      'TANGEDCO (Tamil Nadu)',
      'WBSEDCL (West Bengal)',
      'CESC (Kolkata)',
      'UPPCL (Uttar Pradesh - Urban / Rural)',
      'PSPCL (Punjab)',
      'DHBVN (Haryana)',
      'UHBVN (Haryana)',
      'JVVNL (Jaipur, Rajasthan)',
      'AVVNL (Ajmer, Rajasthan)',
      'JDVVNL (Jodhpur, Rajasthan)',
      'APEPDCL (Andhra Pradesh)',
      'APSPDCL (Andhra Pradesh)',
      'TSSPDCL (Telangana)',
      'TSNPDCL (Telangana)',
      'SBPDCL (South Bihar)',
      'NBPDCL (North Bihar)',
      'DGVCL (Gujarat)',
      'MGVCL (Gujarat)',
      'PGVCL (Gujarat)',
      'UGVCL (Gujarat)',
      'MPPKVVCL (Madhya Pradesh)',
      'CSPDCL (Chhattisgarh)',
      'KSEB (Kerala)',
      'JBVNL (Jharkhand)',
      'TPCODL (Odisha)',
      'Other',
    ],
  },
};

export const OPERATORS = [
  ...new Set([
    'Jio',
    'Paytm',
    ...CATEGORY_PROVIDERS.mobile.options,
    ...CATEGORY_PROVIDERS.dth.options,
    ...CATEGORY_PROVIDERS.payment.options,
    ...CATEGORY_PROVIDERS.electricity.options,
  ]),
];

/**
 * Checks if the selected category is transaction/payment-related
 * so transaction fields (Transaction ID, Amount) should be shown.
 */
export function isTransactionCategory(category = '') {
  if (!category) return false;
  const normalized = category.trim().toLowerCase();
  return (
    normalized.includes('recharge') ||
    normalized.includes('payment') ||
    normalized.includes('gateway') ||
    normalized.includes('wallet') ||
    normalized.includes('dth') ||
    normalized.includes('electric') ||
    normalized.includes('fastag')
  );
}

/**
 * Initial empty form values for Clients.
 */
export const INITIAL_FORM_VALUES = {
  name: '',
  mobileNumber: '',
  email: '',
  userType: 'client',
  category: '',
  provider: '',
  customProvider: '',
  subject: '',
  description: '',
  transactionId: '',
  amount: '',
  operator: '',
  screenshot: null,
};

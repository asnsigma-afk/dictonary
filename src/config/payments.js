/*
 * Lexicon payment settings.
 *
 * `price` is the public API price: 100 requests for $1 (USD). The same value
 * must be set on the Polar product for this checkout.
 *
 * `donateUrl` is the link opened by the small Donate button in the app.
 * Leave it empty until the donation page exists, or paste the Polar checkout
 * link for your donation product.
 *
 * Payouts are sent by Polar to the payout account in your Polar dashboard
 * (Finance -> Account). The value below is a placeholder label only. Change
 * it when you connect your real payout account. Never put card numbers or
 * bank details in this file.
 */
(function initLexiconPayments(root, factory) {
  const config = factory();
  if (typeof module === 'object' && module.exports) module.exports = config;
  else root.LEXICON_PAYMENTS = config;
})(typeof globalThis !== 'undefined' ? globalThis : this, function buildPaymentsConfig() {
  return {
    version: '1.1',
    price: {
      amountUsd: 1,
      requests: 100,
    },
    // Paste your Polar donation product checkout link here.
    donateUrl: '',
    // Placeholder payout destination. Change this in the Polar dashboard.
    payout: {
      placeholder: true,
      accountLabel: 'Placeholder card — replace before launch',
    },
  };
});

package paymentprivacy

const Policy = "payment-sdk-v1"

const RuleList = `[
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?www[.]paypal[.]com[.]?(:[0-9]+)?/xoplatform/logger/api/logger([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?c[.]paypal[.]com[.]?(:[0-9]+)?/da/r/fb[.]js([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?b[.]stats[.]paypal[.]com[.]?(:[0-9]+)?/counter[.]cgi([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?assets[.]braintreegateway[.]com[.]?(:[0-9]+)?/data([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?assets[.]braintreegateway[.]com[.]?(:[0-9]+)?/sandbox/data([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?assets[.]qa[.]braintreepayments[.]com[.]?(:[0-9]+)?/data([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?checkoutshopper-[a-z-]+[.]adyen[.]com[.]?(:[0-9]+)?/checkoutshopper/images/analytics[.]png([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?checkoutshopper-[a-z-]+[.]adyen[.]com[.]?(:[0-9]+)?/checkoutshopper/v2/analytics/id([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?checkoutshopper-[a-z-]+[.]adyen[.]com[.]?(:[0-9]+)?/checkoutshopper/v2/analytics/log([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?checkoutshopper-[a-z-]+[.]adyen[.]com[.]?(:[0-9]+)?/checkoutshopper/assets/html/[^/?#]+/dfp[.]1[.]0[.]0[.]html([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?r[.]stripe[.]com[.]?(:[0-9]+)?/0([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?r[.]stripe[.]com[.]?(:[0-9]+)?/b([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?q[.]stripe[.]com[.]?(:[0-9]+)?/([?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?errors[.]stripe[.]com[.]?(:[0-9]+)?/", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?m[.]stripe[.]com[.]?(:[0-9]+)?/", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?m[.]stripe[.]network[.]?(:[0-9]+)?/", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?api[.]stripe[.]com[.]?(:[0-9]+)?/v1/radar/session/[^/?#]+/advanced_fraud_signals_upload([/?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?api[.]stripe[.]com[.]?(:[0-9]+)?/v1/radar/session/?([?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  },
  {
    "trigger": {"url-filter": "^https?://([^/@]+@)?api[.]stripe[.]com[.]?(:[0-9]+)?/v1/radar/saved_payment_method_session/?([?#].*)?$", "url-filter-is-case-sensitive": false},
    "action": {"type": "block"}
  }
]`

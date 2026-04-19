# Self-review: June to November 2025 (level L2)

## Summary

This period I delivered the single quote contract end to end and removed two sources of customer and cost pain: duplicate charges and a paid rates API. My strongest dimensions were technical execution and customer impact; written design work and latency are the gaps I name below. [[ev:github:northwind/pricing-api#412]] [[ev:github:northwind/web-app#2210]] [[ev:github:northwind/pricing-api#377]]

## Impact by dimension

### Technical execution

- Built the quote contract that checkout, receipts and the mobile app all call; about 6 pricing paths across 3 surfaces became one contract. [[ev:github:northwind/pricing-api#412]]
- Made checkout submission safe to retry; duplicate-charge reports fell from about 30/week to 2/week. [[ev:github:northwind/web-app#2210]]

### Customer and business impact

- Built the cache layer that replaced live calls to a paid exchange-rate API; third-party spend fell from $90/day to $0 (~$33K/yr run rate). This was a team result and I built the cache layer. [[ev:github:northwind/pricing-api#377]]
- Proposed one plain-language message per payment failure with a clear retry; checkout abandonment after a payment error dropped from 41% to 33%. [[ev:figma:K8dX2/checkout-error-states]]

### Technical decision-making

- Compared a shared library, a quote service and per-surface adapters, and recommended the service; the team adopted it and dropped the library option before any code was written. [[ev:confluence:PRICING/quote-contract-design]]

### Code review and mentoring

- Caught a tax-rounding change that would have shifted multi-item totals by a cent; the author adopted per-invoice rounding. [[ev:github:northwind/pricing-api#390]]
- Paired with a new hire through their first on-call week; they ran their first shift alone without escalating. [[ev:manual:2025-09-30-first-oncall-mentoring]]

### Reliability and operations

- Wrote the failover runbook for the quote service; the next incident was handled by the on-call engineer without escalation. [[ev:confluence:OPS/quote-failover-runbook]]
- Added a p95 latency alert and bounded retries; p95 latency went from 760 ms to 590 ms. [[ev:github:northwind/pricing-api#431]]

## Praise received

- Aiko Tanaka, Support Lead: "Double-charge tickets basically stopped. Thank you for chasing this down properly." [[ev:slack:C04SUPPORT/1758100000]]
- Jordan Lee, Engineering Manager: "The rollout was the calmest cutover we have had. Everyone knew what was changing and when." [[ev:slack:C04ENG/1761200000]]

## Unsupported or conflicting evidence

- The 500 ms p95 latency target was missed at 590 ms; I count this as unfinished, not as a win. [[ev:jira:PRICE-95]]
- The mid-year review asked for more written design thinking; the design document above is the only written design in this period. [[ev:manual:2025-06-20-mid-year-review]]

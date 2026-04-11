# Promotion case: L2 to L3

## Summary

I already work at L3 on the criteria that most separate the levels: delivering large, ambiguous work across teams, making and documenting tradeoffs that shape a system, and moving a customer or business metric. The quote contract is the clearest example, and the evidence below also names where I am still growing. [[ev:github:northwind/pricing-api#412]] [[ev:confluence:PRICING/quote-contract-design]]

## Case by criterion

### Technical execution (L3: delivers large, ambiguous work and unblocks others)

- Delivered the quote contract across checkout, receipts and the mobile app, collapsing about 6 pricing paths across 3 surfaces into one contract. [[ev:github:northwind/pricing-api#412]]
- Ran the migration of legacy accounts to the new sign-in service with a rollback path per batch; about 80K users migrated with no forced password resets. This was a multi-team result and I wrote and ran the batch step. [[ev:jira:PLAT-310]]

### Technical decision-making (L3: makes and documents tradeoffs that shape a system)

- Compared three options, recommended a quote service because it removes divergence at the source, and the team adopted it. [[ev:confluence:PRICING/quote-contract-design]]
- Presented the design and rollout lessons at the engineering all-hands; two other teams asked to adopt the pattern. [[ev:manual:2025-11-05-internal-talk-quote-contract]]

### Cross-team collaboration (L3: leads multi-team work and aligns stakeholders)

- Agreed the staged rollout with the mobile and receipts teams, including the order surfaces would switch over. [[ev:slack:C04PRICING/1759745000]]
- Worked with design on checkout error states; abandonment after a payment error dropped from 41% to 33%. [[ev:figma:K8dX2/checkout-error-states]]

### Customer and business impact (L3: moves a customer or business metric measurably)

- Duplicate-charge reports fell from about 30/week to 2/week after making checkout submission retry-safe. [[ev:github:northwind/web-app#2210]]
- Third-party spend fell from $90/day to $0 (~$33K/yr run rate). This was a team result and I built the cache layer. [[ev:github:northwind/pricing-api#377]]

## Future direction

- At L3 I will own the next stage of the quote contract, starting with caching tax lookups to close the latency gap, and I will keep coaching new engineers through on-call using the runbook. [[ev:jira:PRICE-95]] [[ev:manual:2025-09-30-first-oncall-mentoring]]

## Praise received

- Jordan Lee, Engineering Manager: "The rollout was the calmest cutover we have had. Everyone knew what was changing and when." [[ev:slack:C04ENG/1761200000]]

## Unsupported or conflicting evidence

- Quote latency improved to 590 ms but the 500 ms target was not met. [[ev:jira:PRICE-95]]
- Written design work was a stated gap at mid-year; only one design document exists since. [[ev:manual:2025-06-20-mid-year-review]]

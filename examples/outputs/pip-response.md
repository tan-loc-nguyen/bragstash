# Response to the performance improvement plan

## Concerns raised

- Concern 1: duplicate charge incidents in checkout.
- Concern 2: communication with other teams during rollouts.
- Concern 3: latency targets for quote delivery.

## Point-by-point response

### Concern 1: duplicate charge incidents in checkout

- On 3 September 2025 I shipped retry-safe checkout submission; duplicate-charge reports fell from about 30/week to 2/week. [[ev:github:northwind/web-app#2210]]
- The support lead wrote on 17 September: "Double-charge tickets basically stopped." [[ev:slack:C04SUPPORT/1758100000]]

### Concern 2: communication with other teams during rollouts

- On 6 October 2025 I agreed the staged rollout of the quote contract with the mobile and receipts teams, including the switch-over order. [[ev:slack:C04PRICING/1759745000]]
- The mid-year review asked for earlier cross-team communication; I accept that it was a fair request at the time. [[ev:manual:2025-06-20-mid-year-review]]
- On 23 October my manager wrote that the rollout was the calmest cutover the team had had. [[ev:slack:C04ENG/1761200000]]

### Concern 3: latency targets for quote delivery

- p95 quote latency went from 760 ms to 590 ms after the alert and bounded retries shipped on 22 October. [[ev:github:northwind/pricing-api#431]]
- The 500 ms target was not met, and the ticket closed on 10 November at 590 ms. I will close the remaining gap by caching tax lookups before the deadline. [[ev:jira:PRICE-95]]

This document is career guidance, not legal advice.

## Unsupported or conflicting evidence

- I have no record that shows how earlier rollouts, before June 2025, were communicated.

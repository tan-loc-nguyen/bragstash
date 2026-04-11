# Interview stories

## Stories

### One price everywhere

- **Situation:** Customers saw different totals at checkout and on receipts because each surface calculated prices on its own, and support was handling refund disputes as a result. [[ev:jira:PRICE-88]]
- **Task:** Make every surface show the same total, without a risky big-bang release. [[ev:jira:PRICE-88]]
- **Action:** I compared three designs, recommended a central quote service, built it, and agreed a staged rollout with the mobile and receipts teams. [[ev:confluence:PRICING/quote-contract-design]] [[ev:github:northwind/pricing-api#412]] [[ev:slack:C04PRICING/1759745000]]
- **Result:** About 6 pricing paths across 3 surfaces became one contract, and my manager called it the calmest cutover the team had had. [[ev:github:northwind/pricing-api#412]] [[ev:slack:C04ENG/1761200000]]

### Stopping double charges

- **Situation:** A double click or a network retry at checkout could charge a customer twice, and support was fielding the complaints. [[ev:github:northwind/web-app#2210]]
- **Task:** Make checkout submission safe to repeat. [[ev:github:northwind/web-app#2210]]
- **Action:** I added idempotency keys to the submission path so a repeated request could not create a second charge. [[ev:github:northwind/web-app#2210]]
- **Result:** Duplicate-charge reports fell from about 30/week to 2/week. [[ev:github:northwind/web-app#2210]]

### Removing a paid dependency

- **Situation:** The service paid per call for live exchange rates, and the spend was growing with traffic. [[ev:github:northwind/pricing-api#377]]
- **Task:** Remove the spend without making prices stale. [[ev:github:northwind/pricing-api#377]]
- **Action:** On a team effort, I built the cache layer and daily refresh job that served rates from a cached feed. [[ev:github:northwind/pricing-api#377]]
- **Result:** Third-party spend for that dependency went to zero. [[ev:github:northwind/pricing-api#377]]

## Unsupported or conflicting evidence

- The latency goal for quotes was not fully met, so I do not tell a latency story. [[ev:jira:PRICE-95]]

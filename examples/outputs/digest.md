# Digest: 1 October to 30 November 2025

## Summary

- The quote contract shipped and checkout totals now match receipts, which closed the refund-dispute driver behind the ticket. [[ev:github:northwind/pricing-api#412]] [[ev:jira:PRICE-88]]
- Log volume on the request path dropped from ~90 statements per request to ~10, and incidents became searchable. [[ev:github:northwind/web-app#2301]]
- Quote latency improved by about 22% but missed the 500 ms target. [[ev:github:northwind/pricing-api#431]] [[ev:jira:PRICE-95]]

## Work by period

### 2026-W41

- Shipped the quote contract that checkout, receipts and the mobile app all call. About 6 pricing paths across 3 surfaces became one contract, and the rollout was agreed with the mobile and receipts teams. [[ev:github:northwind/pricing-api#412]] [[ev:slack:C04PRICING/1759745000]]

### October, later weeks

- Added a p95 latency alert and bounded retries to the quote service; p95 latency went from 760 ms to 590 ms in a controlled benchmark. [[ev:github:northwind/pricing-api#431]]
- Fixed keyboard focus order in the checkout form. [[ev:github:northwind/web-app#2255]]

### November

- Cut request logging to the useful events: ~90 log statements per request became ~10. [[ev:github:northwind/web-app#2301]]
- Gave an engineering talk on the quote contract; two other teams asked to adopt the same pattern. [[ev:manual:2025-11-05-internal-talk-quote-contract]]

## Praise received

- Jordan Lee, Engineering Manager: "The rollout was the calmest cutover we have had. Everyone knew what was changing and when." [[ev:slack:C04ENG/1761200000]]

## Unsupported or conflicting evidence

- The 500 ms p95 latency target was not met; the ticket closed at 590 ms. [[ev:jira:PRICE-95]]

## Anything the tools missed?

Is there work, praise or context from this period that the connected tools could not see, such as a conversation, a mentoring session or a decision made offline? Tell me and I will record it with `/bragstash:log`.

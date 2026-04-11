# Case study: clearer checkout error states

## Problem

Customers who hit a payment error at checkout often left instead of retrying, because the messages were technical and offered no clear next step. [[ev:figma:K8dX2/checkout-error-states]]

[IMAGE: the old error message beside a customer's likely reaction]

## Role

I partnered with a product designer as the engineer on the project, proposing one plain-language message per failure and a single retry action. [[ev:figma:K8dX2/checkout-error-states]]

## Process

- We grouped payment failures into the few cases a customer can act on and wrote one message for each. [[ev:figma:K8dX2/checkout-error-states]]
- I made checkout submission safe to retry, so offering a retry button could not create a second charge. [[ev:github:northwind/web-app#2210]]

[IMAGE: the final error states for the three most common failures]

## Outcome

Abandonment after a payment error dropped from 41% to 33%, and duplicate-charge reports fell from about 30/week to 2/week. [[ev:figma:K8dX2/checkout-error-states]] [[ev:github:northwind/web-app#2210]]

## Unsupported or conflicting evidence

- The abandonment figure comes from one record and has no separate baseline period noted.

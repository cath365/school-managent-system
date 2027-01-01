# School fees through Bila Platforms

Bila gives every school its own balance under SchoolDesk's one account, one key, one webhook and one fixed address. Bila's guides: [build a platform](https://docs.usebila.com/docs/platforms/build-a-platform), [test and go live](https://docs.usebila.com/docs/platforms/testing).

```
Parent pays K1,500 ─→ school's own balance at Bila: K1,470 ─→ Bila pays the school's mobile money or bank account
                   └→ SchoolDesk's wallet: K30 (2%)          Bila's fee (1%) is added on top for the parent
```

## How it works in SchoolDesk

1. The owner ticks **Let schools take fees by phone** in Platform → Settings → Mobile money.
2. A school's administrator opens **Online payments**, saves the business name, then gives the school's details. `addMerchant` (`src/lib/merchants.ts`) makes its balance at Bila.
3. The administrator is sent to Bila's own page for the terms, the ID, the papers and the payout account. SchoolDesk never sees those. The link works once, for ten minutes, and is never kept.
4. Bila checks the school. SchoolDesk asks Bila for the status when the page is opened, when an invoice is opened, and on the `merchant.*` notices.
5. Only when the status is `ready` can parents pay. Each payment carries the school in the `Bila-Merchant` header. `send` in `src/app/actions/momo.ts` refuses a fee without it.

If Bila ever puts a school's fees in the platform's wallet, the payment says so, the owner is told, and Settings lists what must be paid on to the school.

## Commission

- Bila takes one percentage of the whole payment, at most 5% and K5,000 a payment. `percentAtOnce` gives the percentage to ask for: the agreement's own, or 0 when the agreement is a fixed amount, covers only some kinds of charge, or has a largest commission.
- What Bila kept is saved on the payment (`momo_payments.taken`) and the commission record (`platform_commissions.collected`). Monthly statements bill only the rest, so a school never pays twice.
- On a platform Bila doesn't give commission back when a parent is refunded. SchoolDesk's agreement does, so the school gets it as credit on its next statement.
- The percentage is set when the school is added. After that it can only be changed in the Bila dashboard, under Merchants. Settings shows when the two differ.

## Bila's limits to begin with

| | |
|---|---|
| Schools | 20 |
| What a new school can receive | K50,000 in total, until 30 days after its first payment |
| Commission | 5%, and K5,000 on one payment |

Email support@usebila.com to raise them. Ask **before** the first week of term.

## To go live

1. **Update the relay first** (`docs/bila-relay.md`).
2. SchoolDesk's Bila account must be a **registered business**. A "Just me" account can only test; the business needs its own account, with another email.
3. In that account: Bila Platforms → **Start application**, and wait for approval.
4. Make a live key with: View accounts, Create collections, View collections, Add merchants, View your merchants, Open money pages. Older keys don't get the last three by themselves.
5. Add the relay's address to the **live** list of allowed IP addresses.
6. Add the webhook `https://<site>/momo/bila` for `payment.completed`, `payment.failed`, `merchant.ready`, `merchant.needs_something`, `merchant.rejected` and `merchant.paused`. If the dashboard doesn't offer the merchant events, add the webhook through Bila's API with a key that can **Manage webhooks**.
7. Save the new key, wallet ID and signing secret in SchoolDesk, and tick **Let schools take fees by phone**.
8. Add one school, make one small real payment, and follow it to the school's payout.

## To test

Bila's sandbox needs a test key and the caller's address on the **Test** list. Run SchoolDesk on your own computer with an empty `DATABASE_URL`, save the `sk_test_` key with Real payments unticked, and add a school. The code on Bila's test pages is always `000000`. A payment reference with `fail` in it fails; others pay by themselves within a few minutes.

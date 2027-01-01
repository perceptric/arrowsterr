# Creator program

Creators send us customers with their own link and earn 20% of what each one pays for their plan, for 12 months. The page people read is arrowsterr.com/partners/creators/, so keep these rules and that page the same.

## Add a creator

Pick a short code (small letters, numbers and dashes), then run this in Supabase → SQL Editor:

```sql
insert into public.creators (code, name, email, payout_to)
values ('anna', 'Anna Reed', 'anna@example.com', 'PayPal: anna@example.com');
```

Their link is `https://arrowsterr.com/?via=anna`. It works on every page of the website, so `https://arrowsterr.com/pricing/?via=anna` counts too. Use the email they'd sign up with, so their own workspace doesn't count.

To stop new customers counting, and keep paying for the ones they already sent:

```sql
update public.creators set active = false where code = 'anna';
```

## Pay creators each month

An email arrives in the first hours of each month with who to pay and how much. It goes to `CREATOR_PAYOUTS_EMAIL`, or `FREE_ALERT_EMAIL` when that isn't set. You can also see it any time:

```sql
select * from public.creator_payouts;
```

`held` was paid in the last 30 days, `owed` is ready, and `due` is what to send now (nothing until `owed` reaches $50).

Send the money yourself, then mark it as paid. The amount has to match `owed`, so a payment that became ready in the meantime is never marked by mistake:

```sql
select public.creator_paid('anna', 62.40);
```

To check who a creator's customers are, for example when you suspect someone referred their own company:

```sql
select r.creator, w.name, u.email, r.at, w.plan, w.plan_status
from public.referrals r
join public.workspaces w on w.id = r.workspace_id
left join auth.users u on u.id = w.created_by
where r.creator = 'anna';
```

Deleting a row from `referrals` stops future payments from counting. To cancel what was already added, set its rows in `creator_earnings` to `void`.

## How it works

1. **The click.** The website reads `?via=`. If the visitor accepts cookies, it keeps the code for 30 days (`aw_via`), and a newer creator's link replaces it. If they don't, it saves nothing and passes the code along in the links they click, so it counts while they're on the site.
2. **The signup.** The app keeps the code for a week (`aw_via_signup`) and on the new account. When someone new gets their first workspace, `claim_referral` saves the creator. People who already had an account, people who join a team, and the creator's own email don't count.
3. **The payment.** Stripe's `invoice.paid` adds a row to `creator_earnings`: the plan's price after discounts and before tax. Add-ons and task packs don't count.
4. **The hold.** After 30 days, the hourly job asks Stripe about the payment. A part refund lowers the share, and a full refund or a dispute voids it.

AppSumo licenses aren't Stripe subscriptions, so they don't count.

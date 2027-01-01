# School management system for rent

Schools sign up, use every part free for 30 days, then rent it by the month, term or year. You run all the schools from your own owner panel.

## Start it on your computer

Open this folder in a terminal and type:

```
npm install
npm run dev
```

Then open http://localhost:3000. Press Ctrl+C in the terminal to stop it.

## Try it with the demo school

`npm run seed` fills an empty system with demo schools. Every demo password is `demo1234`.

| Who | Login |
|---|---|
| You, the platform owner | owner@demo.local |
| School administrator | admin@demo.local |
| Teacher | teacher@demo.local |
| Accountant | accountant@demo.local |
| Proprietor (the school's money only) | proprietor@demo.local |
| Librarian | librarian@demo.local |
| Receptionist | receptionist@demo.local |
| Hostel manager | hostel@demo.local |
| Parent | parent@demo.local |
| Driver (support staff see the same) | driver@demo.local |
| Student | 0001@greenhill-academy |
| A school whose trial has ended | admin@hilltop.local |
| A school that pays | admin@riverside.local |

## Before real schools use it

1. Stop the app and delete the `.data` folder. This removes the demo schools and their well-known passwords.
2. Create your own owner login: `npm run create-owner -- you@example.com "Your Name"`. It prints a password. Run it again if you ever forget yours.
3. Sign in and open **Settings**: change the system's name, your contact details, the currency and how schools should pay you. The payment details there are only an example.
4. Open **Plans and prices**: the prices are examples too. Set your own.

## How renting works

- A new school gets 30 days with everything open and no student limit. You can change the number of days in Settings.
- The school chooses a plan and pays you in one of two ways:
  - **By phone**, once you set up mobile money (below): a payment request comes to their phone, they enter their PIN, and their time is added by itself.
  - **By hand**: they pay by bank or mobile money and type in the payment reference. You see it under **Payments**. Confirm it and the school's time is added.
- Paying early never loses days.
- When a trial ends without payment, the school closes but its records are kept. It can still pay, ask for help and download its data.
- A school that has paid before gets 5 extra days before it closes.
- You can also extend a trial, record a cash payment, pause a school, or sign in to help (the school sees this in its activity log).

## Backups

`scripts/backup.ts` saves the whole online database and every uploaded file to a folder on your computer. It only reads, checks the copy it wrote, and keeps the newest 30. If it can't finish, it leaves a note on the desktop.

    node scripts/run.mjs tsx scripts/backup.ts --env .env --out C:/Users/you/SchoolBackups

`scripts/restore.ts` puts a backup into an **empty** database, and refuses one that is in use. With `DATABASE_URL` empty it fills a local copy that you can open and look at:

    node scripts/run.mjs tsx --require ./tests/setup.cjs scripts/restore.ts C:/Users/you/SchoolBackups/school-backup-....gz

The backups hold personal details and login data, so keep the folder private.

## Social media posters

The administrator and the receptionist make posters for Facebook, WhatsApp and Instagram under **Communication → Social media posters**. There are 208 ready designs: 52 occasions (admissions, open day, exams, results, graduation, sports, PTA meetings, fees reminders, Christmas, Independence Day and more), each in four looks from 18 designs, 14 colour sets and 5 letter styles. The school changes the words, the design, the colours (or its own colour), the letters, the size (square, tall or WhatsApp status) and adds a photo. The school's name, logo, phone, email and website address are filled in. The picture is drawn in the browser and downloaded as a PNG, or shared straight to WhatsApp or Facebook on a phone; photos never leave the device and nothing is saved on the server. The designs are in `src/lib/posters.ts` and the drawing in `src/components/poster-draw.ts`. Test: `node tests/posters.mjs <url>`.

## Boarding and bus fares

What a boarder pays is the room's **Cost per term** (Hostel rooms), and what a bus rider pays is the route's **Fare per term** (Transport routes). **Bill a whole class** adds them to each boarder's and rider's invoice, unless the box is unticked. **Bill boarding and bus fares** on Create invoices bills the students who started boarding or riding later, or whose class was billed without them. A student pays each once a term, for the latest place they had in the term. Students who left, places that ended before the term, and rooms or routes without a cost are left out. Boarding is its own kind of charge, **Boarding (hostel)**. Commission agreements that covered every kind of charge were extended to cover it too, and agreements limited to some kinds were left as they were.

## Where is the bus

The driver signs in on their phone, opens **Drive the bus** and starts the trip (morning pick-up or afternoon drop-off). While the page stays open, the phone sends where the bus is every 10 seconds and keeps the screen on. Parents see their own child's bus on a map under **Where is the bus**, with about how many minutes it is from the pick-up point. The administrator, the receptionist and the proprietor see every bus of the school. Teachers, accountants and the platform owner don't see the buses. When the bus comes within 1 km of a child's pick-up point, the family is told once a trip in the app and on the phone, and also by SMS if **Text parents when the bus is near** is ticked on the SMS page (one SMS each time). Pick-up points are set on a map by the school (**Pick-up points**) or by the parent, or saved by the driver standing at the spot. Link a vehicle to the driver's login (**Driver's login** on the vehicle) to have the driver's own route chosen first. A trip nobody ended stops showing after 2 hours. The maps come from OpenStreetMap, which is free; with many schools, move to a paid map service. A phone with the screen locked or the page closed stops sending, because web pages can't share where they are in the background. Test: `node tests/bus.mjs <url> http://127.0.0.1:54500`, started as for SMS.

**GPS trackers** keep the bus on the map without the driver's page: the free Traccar Client app on a phone that stays in the bus, or a tracker box wired in, through a Traccar server (the tracker relay, `TRACKER_KEY`). The administrator sets them under **Where is the bus → GPS trackers**. A bus with a tracker starts its trip by itself when it drives off on a school day and ends it after standing still for 20 minutes. Positions come in at `/tracker`. With `MAPBOX_TOKEN` or `ROUTING_URL` (an OSRM server), the minutes are worked out along the roads, and with `MAPBOX_TOKEN` the driver is shown the best way past the traffic. The bus is watched and driven on a 3D map from behind the bus, with a flat map a tap away; where a place is chosen the map has **Satellite** pictures (Esri's; `NEXT_PUBLIC_ARCGIS_KEY` for a live site). How to set each one up: `docs/gps-tracker.md`. Test: `node tests/gps.mjs <url> http://127.0.0.1:54510`, started as that guide says.

## Bursaries, sibling discounts and payment plans

**Bursaries** (Fees and accounts → Bursaries) are a student's standing discount: a bursary, scholarship or staff child's place, as a percentage of the fees or a fixed amount each term, from a date and until a date if it ends. It comes off school fees only, or every charge including boarding and bus fares. **Sibling discounts** are set once for the school: a percentage for the second child, the third, and the fourth and later. Brothers and sisters are the children linked to the same parent record, among the students still at the school; the eldest (highest class, then date of birth) pays in full. A child with a bursary gets only the larger of the two, unless the school ticks that both apply. They come off when invoices are made with **Take off bursaries and sibling discounts** ticked (on by default on Create invoices). Invoices made before stay as they were. The invoice shows each discount on its own line, and commission is worked out on what was really charged on each kind of line. The Sibling discounts page shows every family with more than one child and what each child gets, and what bursaries and sibling discounts took off this term.

**Payment plans**: on an invoice, **Pay in parts** splits what is still owed into up to eight parts with their own dates (three monthly parts to start with, which can be changed). The parts must add up to the balance. Payments on the invoice pay the parts in order. The family sees the plan on the invoice and is told in the app 3 days before each part is due, and once if one is missed; by SMS too when **Text parents before a payment plan part is due** is ticked on the SMS page. The administrator and accountant are told when parts are missed. The invoice is due on the last part's date while the plan lasts; ending the plan gives back its own due date. Unpaid fees counts only missed parts as overdue. **Payment plans** lists every plan, the parts due this week and who is behind. The proprietor sees plans and discounts and changes none of them. There is no clock that runs by itself: reminders are looked for at most once an hour while anyone of the school has the app open, and **Send reminders now** sends them straight away. Test: `node tests/fee-plans.mjs <url> http://127.0.0.1:54500`, started as for SMS, on fresh demo data.

## PAYE, NAPSA and NHIMA

Payslips take off PAYE for ZRA, NAPSA (pension) and NHIMA (health insurance). This is on by itself for a school that charges fees in ZMW, and any school can switch it **On** or **Off** under **PAYE, NAPSA and NHIMA** on the Payroll page. PAYE is worked out band by band on basic salary plus allowances. In 2026 the bands are nothing up to K5,100 a month, 20% to K7,100, 30% to K9,200 and 37% above. From January 2027 there is also 39.5% above K37,000. NAPSA is 5% of the same pay up to the monthly ceiling, K37,236 for 2026. NHIMA is 1% of basic salary. The school pays the same NAPSA and NHIMA again on top, and the payslip shows that share in small print. A worker's staff record has their NRC, TPIN, NAPSA and NHIMA numbers, and tick boxes for a worker who is exempt from one of them. The Payroll page shows what to send ZRA, NAPSA and NHIMA for the month and when it is due (NAPSA and NHIMA by the 10th of the next month, PAYE by the 14th). **Download for the returns** gives one line per worker to fill in the returns. Paying ZRA, NAPSA and NHIMA is recorded as an expense, like any other payment; the money reports keep counting take-home pay as salaries. When the budget or NAPSA changes a rate, the platform owner corrects it, or adds a new year, under **Payroll tax rates** in the owner panel. Schools use the new rate from the next payroll they prepare, and payslips already prepared change only when they are worked out again. The rates are built in from what ZRA, NAPSA and NHIMA published. Check them each January, especially the NAPSA ceiling, which NAPSA sets each year. Test: `node tests/payroll.mjs <url>`, on fresh demo data.

## AI assistant and teacher tools

Staff open **AI assistant** in the menu and ask about their school in plain words: who owes fees, who was absent most this week, how a class did in its exams, or ask for a letter, SMS or notice to check and send themselves. The assistant looks things up in the school's own records, and only what that person can already see in the app: a teacher sees their own classes, an accountant fees and money, the proprietor totals but no pupils' names. Nobody's phone number, medical notes or pay is sent. It only reads and drafts; it never sends, saves or changes anything. Teachers also get: **Plan a lesson with AI** (saved to Lesson plans), **Write questions with AI** on an online exam's questions page (before anyone writes it), **Suggest marks with AI** on a pupil's written answers (marks never above the question's points, with why under each), and **Report comments with AI** for a whole class from Report cards (it writes only the empty boxes, from first names and results). The teacher reads and changes everything before saving. The pupil's name is never sent with an exam answer.

It goes through Vercel AI Gateway. On Vercel it works by itself, signed in as the project, and the cost goes on the Vercel team's bill (AI Gateway, pay as you go; add credit under AI Gateway in the Vercel dashboard). Off Vercel, make a key in the dashboard under **AI Gateway → API keys** and add it as `AI_GATEWAY_API_KEY`. The providers are told not to train on what schools send. The platform owner chooses the model under **Settings → AI assistant** (Claude Opus 5.6 by default, for the best answers; Claude Sonnet 5.6 or GPT-6.2 Sol cost half; Claude Haiku 5.5 a fortieth) and each school's monthly allowance in US dollars (US$5 to start: a question usually costs 3 to 6 US cents on Opus, so about a hundred questions a month, or thousands on Haiku). A school's page has its own allowance and this month's use, and 0 stops it. When a school uses its allowance, AI stops there until the 1st. The school's administrator sees every question asked and its cost under **AI use**. Each person can ask up to 60 times an hour. It is a part of the plan, like the library: trials have it, and the owner ticks **AI assistant and teacher tools** on the plans that include it. Test: start the app with `AI_TEST_URL=http://127.0.0.1:54520` next to `node tests/ai-stub.mjs 54520`, then `node tests/ai.mjs <url> http://127.0.0.1:54520`, on fresh demo data.

## School websites

Every school has its own website at `/s/<school>`. The administrator fills it in under **School website**: colour, photos, headline, facilities, programmes, numbers, comments from parents and contact details. Parts left empty are not shown, and student numbers appear only after the school agrees. News comes from notices marked "Everyone and the school's website"; the photo section shows gallery items ticked for the website. Photos are made smaller in the browser before they are sent.

**On the school's own address.** A school that buys its own address (a domain), such as sunriseschool.com, can have its website open there. The platform owner types the address on the school's page (Platform → Schools → the school → **The school's own website address**), adds it to the project in Vercel, and presses **Check** once the school has entered the records Vercel shows. The steps are in [docs/own-address.md](docs/own-address.md). `APP_URL` must be set to the platform's own address first; until then every address shows the platform. On a school's address people see only that school's website: signing in, the app and every other page lead to the platform's address. The usual address `/s/<school>` keeps working. Test: start the app with `APP_URL=http://localhost:3231 DOMAIN_TEST_URL=http://127.0.0.1:54710`, then `node tests/domain.mjs http://localhost:3231`, on fresh demo data.

## Fees through Flutterwave

Each school can paste its own Flutterwave secret key under **Online payments**. Parents then pay an invoice on Flutterwave's page with MTN, Airtel, Zamtel or a card, and come back to a receipt made by itself. Flutterwave's fee (asked from Flutterwave each time) is added on top, so the school gets the whole amount. The money goes straight to the school's Flutterwave account; the owner sees each school's monthly total and the commission owed under **Payments** (see Platform commission below). Payments are checked with Flutterwave itself; the optional webhook (`/momo/flutterwave`) only says which payment to check. Tests: `node tests/flw-stub.mjs 54600`, start the app with `FLW_TEST_URL=http://127.0.0.1:54600`, then `node tests/flutterwave.mjs <url>`.

## Fees through Lenco

A school can choose **Lenco** in its mobile money settings and paste its Lenco Pay API token (a sandbox token while testing, a live one with **Real payments** ticked). The parent types an MTN, Airtel or Zamtel number on the invoice and approves the request on the phone. Lenco's fee is added on top for the parent, so the school gets the whole amount, and the fee is shown next to the payment. The money goes to the school's Lenco account; the owner sees each school's monthly total and the commission owed under **Payments** (see Platform commission below). Payments are checked with Lenco itself; the optional webhook (`/momo/lenco`) only says which payment to check. Tests: `node tests/lenco-stub.mjs 54700`, start the app with `MOMO_TEST_URL=http://127.0.0.1:54700`, then `node tests/lenco.mjs <url>`.

## Payments through Bila

**Bila** (usebila.com) works like Lenco: MTN, Airtel and Zamtel in Kwacha, a request to the payer's phone, and Bila's fee added on top for the payer.
- **The owner** can use it for subscriptions and extras, under Platform → Settings → Mobile money.
- **A school** can use its own Bila account for fees.

The settings are the secret API key (`sk_test_` with Real payments unticked, `sk_live_` with it ticked), the wallet ID, and the webhook signing secret.

Bila only takes calls from addresses on the account's IP allowlist, so the calls go through the payment relay (`scripts/bila-relay.mjs`) on a server with a fixed address. Set `BILA_RELAY_URL` and `BILA_RELAY_KEY` on Vercel; setup is in [docs/bila-relay.md](docs/bila-relay.md).

Bila's webhook (`/momo/bila`, one per Bila account) is checked against the signing secret, and the payment is then checked with Bila itself before it is recorded.

### Platform commission

School money always goes straight to the school's own account. The platform never holds it. The owner sets the platform's commission under **Commission** in the owner area: one agreement for every school, and any school can have its own. An agreement is a percentage, a fixed amount a payment, or both, with an optional smallest and largest amount a payment, for chosen kinds of charge (school fees, exams, transport and so on, set on each fee type and invoice line). An agreement starts on a day and stays in force until a newer one starts or it is ended.

Every online payment (Lenco, Flutterwave, Stripe, MTN, Airtel, M-Pesa) gets exactly one commission record, worked out in whole cents under the school's agreement for that day. Payments recorded by hand count only if the agreement says so. Practice payments get none. Payments made with test keys or sandboxes are recorded but not owed. Cancelling a receipt reverses its record. Money paid beyond what the invoice still owed is marked on the invoice as paid more than owed (to refund, or keep as credit) and earns no commission. **Work out commission on past payments** adds the records for older payments once, however often it is pressed. The first agreement, 1% for every school, comes with migration 0017 and can be changed on the page.

### Platform revenue

**Revenue** in the owner area shows what the platform earns, read only from the commission records: commission earned (recorded, less reversed), owed, settled and reversed, kept apart from the school money it was earned on (payment volume, successful payments, schools taking part, average commission). It has daily, weekly, monthly, termly and annual figures (terms follow Zambia's school year: January to April, May to August, September to December), and breakdowns by school, by way of paying and by kind of charge. A list of payments can be searched, filtered by school, way of paying, kind of charge, dates, commission status and receipt status, and paged. Test payments are counted apart and never as revenue. Amounts in different currencies are never added together: each currency has its own tab. Four CSV exports follow the filters: platform revenue by period, revenue by school, payments (all, or one school's) and the monthly commission report. Only the platform owner can open the page or its exports, and each export is noted in the activity log. Commission counts as settled once the monthly statement that billed it is paid in full. Earned and owed figures leave out commission given back for refunds.

### Refunds

The school pays money back itself (mobile money, bank, cash or cheque), then records it on the invoice under **Refund a payment**. The system never asks Lenco, Flutterwave or Stripe to move money back: Lenco has no refund in its API, and a refund through the others would move real money. A refund comes off what the invoice has been paid, so the balance shows again, and it uses up first any money paid beyond what was owed. The platform gives back the matching part of its commission: what is kept is the commission times the share of the invoice part still kept, so a full refund gives the whole commission back, fixed amount and smallest commission included. Only the administrator can record or cancel a refund; the accountant sees them under **Refunds**. A receipt with refunds can't be cancelled; cancel its refunds first. The same form sent twice is recorded once. The school's books and its dashboard count fees less refunds, on the day they were paid back.

### Payment checks

**Payment checks** (schools: Fees and accounts; owner: the owner area) asks the payment service about each online payment made in the chosen days, read-only, and checks that receipts, invoices, refunds and commission records add up. It lists what needs a look: paid but not recorded, recorded but the service says not paid, a different amount, no answer from the service, paid online with no receipt, an invoice or receipt that doesn't add up, a commission record that doesn't match its receipt (owner only), and money paid beyond what was owed that wasn't refunded. A payment paid but not recorded is recorded after the service confirms it again. An invoice that doesn't add up can be set to its receipts by the administrator. Anything else is closed with a note, and stays closed unless its amount changes. Problems that are fixed close by themselves at the next check. The only changes a check makes by itself are adding a missing commission record and noting the Lenco fee. At most 300 payments are asked about a check, and three months at a time. Checks run when someone presses the button; running them every day needs a schedule on the server.

### The proprietor and the school's money controls

A school's **proprietor** is a login that belongs to that school alone, apart from you, the platform owner. The administrator creates it under **Logins** (Proprietor), with an email or phone number. The proprietor lands on the **Proprietor dashboard** and sees everything about the school's money as it is recorded, with no report to send: fees collected, owed, partly paid and overdue; payments by way of paying and by how far they can be checked; expenses by status, category and department; income, expenditure and the current position, for today, this month, this term and this year; and alerts. They see nothing of pupils, staff records or other schools, can't add or change records, and don't record payments.

**Expense approvals** are off until the school turns them on under **Approval limits and alerts**, so schools work as before: a new expense is recorded as paid. Turned on, a new expense is a draft until it is sent for approval. The amount decides who approves it: the accountant up to the accountant's limit, the administrator up to theirs, and the proprietor above it. The school sets the limits itself. The proprietor sets them once there is one, the administrator until then, and platform support never can. A lower level may recommend; nobody approves what they asked for themselves unless the school allows it. Turning down needs a reason. Approved is not paid: an expense counts as money out only once an accountant or administrator records its payment, with a reference unless it was cash. A paid expense is corrected by reversing it (a new entry with the amount taken back), never by changing its amount or date, and only drafts can be removed. Every step keeps who, as what, the amount, the decision, the reason and the time.

**Purchasing** records what the school needs to buy, the suppliers' quotations side by side (the lowest marked), and sends the chosen one for approval at the level its price needs. An approved purchase becomes an approved expense, paid the usual way, and counts against its **budget** (spent, approved but not paid, left).

**Financial reports** give daily, monthly, termly and annual figures, fees by class and by way of paying, outstanding balances, expenses by category and department, income and expenditure, payment reconciliation (receipts matched to a payment service, codes reported by parents, money recorded by hand, cancellations, overpayments, refunds, and the problems the payment checks left open) and cash flow. Each part prints and downloads as CSV. Fees are counted less refunds, on the day they were paid back, as in the school's books.

**Financial activity** lists every receipt, expense and other income with who made it, when it was made and last changed, its approval and reconciliation, and the full history of changes, before and after. That history and the approval decisions can't be changed or removed in the database itself. The proprietor is told when a paid expense or other income is changed or removed, and alerts follow thresholds the school chooses: large and unusually high expenses (compared with at least five paid expenses of the same category), approvals waiting, payments not checked, failed online payments, overdue fees and changes to money records. Migration 0020 adds this; expenses already recorded become paid.

### Monthly statements

Once a month has ended, the owner makes the statements under **Statements** in the owner area: one for each school with commission to bill, in each currency it was paid in, with a due date the owner chooses. Each school's administrator and accountant are told, and find it under **Platform statements** (Settings), ready to print.

- A statement bills each commission record once, at what it earns then (the commission less any given back for refunds). Test payments are never billed. A record missed in an earlier month is caught up on the next statement.
- An issued statement never changes. A refund, a cancelled refund or a cancelled receipt after that shows on the next statement as an adjustment.
- Money paid beyond what a statement asked for, or a statement that comes to less than nothing, is credit for the next statement.
- A statement is paid by the school from its phone to the platform's own mobile money account (it counts once the service confirms it), by a payment the owner records (bank, cash, a transfer), or by one the school reports and the owner confirms. A page saying it was paid is never enough.
- Paid in full, the statement and its commission records are settled, and the revenue page shows them as settled.
- The owner can take back a payment recorded by mistake, and cancel a statement while nothing was paid on it and no later statement follows it. Everything goes back as it was, and its payments can be billed again.
- Statements go month by month for each school, and making them twice for the same month does nothing. They are made when the owner presses the button; making them on the 1st of each month by themselves needs a schedule on the server. Lists and statements can be downloaded as CSV.

## SMS

Schools text parents through Zambox (zambox.zambrite.com), which reaches MTN, Airtel and Zamtel. You keep one Zambox account: set `ZAMBOX_API_KEY`, and `ZAMBOX_SENDER` once your sender name is approved there (ours is `SCHOOLDESK`). Schools buy SMS bundles from you (prices in Settings), and each message part they send is counted against what they bought. A message Zambox refuses costs nothing. Schools can also switch on absence alerts and fee receipts by SMS. Without a key the system records messages without sending them on your own computer, and refuses to send online.

**Following up families who asked about a place.** On plans with the front office, the administrator and the receptionist also see the families who enquired or applied under **Send to**: everyone who enquired, enquiries not answered yet, applicants waiting for an answer, and admitted applicants, from the last 30 days up to any time. The **Text them** button on the Enquiries and Applications lists opens the right group. There are ready messages to start from (open day, places still available, completing the application, welcome), each one SMS long. A phone number written two ways is texted once, closed enquiries and turned-down applicants never, and the enquiries texted are marked as contacted unless the box is unticked. Test: start the app as above, then `node tests/followup.mjs <url> http://127.0.0.1:54500`.

When a school creates a login or gives a new password, the login and password can also go to the person's phone by SMS (for a child without a phone, to the parent). It is ticked by itself when the school has SMS left. The list of sent messages keeps the message with `******` in place of the password.

## Extras that open by themselves

Premium certificate designs, the date stamp's months and SMS bundles can be paid by phone or card straight from the page where they are bought. A request comes to the phone (or Stripe's card page opens), and as soon as the payment goes through the extra is the school's, with nobody to confirm it. This uses your own payment services from **Settings → Mobile money** (Lenco, MTN, Airtel or M-Pesa with **Real payments** ticked) and your Stripe key, the same ones schools pay their subscription with. Lenco is the easiest in Zambia: paste your Lenco Pay API token, and Lenco's fee is added on top for the school, so you receive the whole amount. A school can still send the money by hand and type in the transaction number; those you confirm under **Payments**. Tests: `node tests/lenco-stub.mjs 54700` and `node tests/sms-stub.mjs 54500`, start the app with `MOMO_TEST_URL=http://127.0.0.1:54700 ZAMBOX_API_KEY=testkey SMS_TEST_URL=http://127.0.0.1:54500`, then `node tests/purchases.mjs <url> http://127.0.0.1:54500`.

## Mobile money

The system works with **M-Pesa** (Safaricom Daraja), **MTN Mobile Money** (MoMo Collections) and **Airtel Money** (Airtel Africa). The payer types their number, a request comes to their phone, they enter their PIN, and the payment is recorded by itself.

- **Your rent:** in the owner panel, open **Settings → Mobile money**. MTN, Airtel and M-Pesa each have their own box, and you can use them together. Add the number schools send money to and the name on the account: schools see it on their Subscription page, send the money and type in the transaction number, and you confirm it under **Payments**. With a merchant account, also add its keys and tick **Real payments**: schools then see **Pay now with mobile money** and choose their network. The account's currency must match the currency you charge in. Practice mode and test keys never extend a school's time online.
- **School fees:** each school's administrator opens **Fees and accounts → Mobile money** and enters the school's own keys. Parents then see **Pay with mobile money** on every unpaid invoice, and the accountant can send the request from the invoice too. The school can also list numbers parents send money to by themselves. A parent then types the transaction code, and the accountant confirms it on the Mobile money page.
- **Keys:** each service gives you keys on its developer website. Leave **Real payments** unticked while you use its test keys, and tick it when you get the live ones. The account's currency must match the currency you charge in (M-Pesa is KES only).
- **Practice mode** lets you try everything without real money: you answer the "phone" on the screen. Turn it off before real use, because practice payments count as paid.
- **Online:** set `APP_URL` to your https address (for example `https://school.example.com`), so the services can report back when a payment finishes. Without it the system still asks the service every few seconds while the page is open.

## Google and Facebook

Schools can sign up, and everyone can sign in, with Google or Facebook. Each button appears once its two keys are set (in `.env`, or in the host's settings when online). `APP_URL` must be the site's real address.

- **Google:** in [Google Cloud Console](https://console.cloud.google.com/auth/clients) create an OAuth client of type "Web application". Add `<your address>/auth/google/callback` as an authorised redirect URI, and publish the app under Audience. Keys: `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
- **Facebook:** in [Meta for Developers](https://developers.facebook.com/apps) create an app with Facebook Login. Add `<your address>/auth/facebook/callback` as a valid OAuth redirect URI, give `<your address>/privacy` as the privacy policy and `<your address>/privacy#google-facebook` for data deletion, then publish it. Keys: `FACEBOOK_APP_ID` and `FACEBOOK_APP_SECRET`.

Someone new gets the sign-up form with their name and email filled in. If the email already has a login, they type that login's password once and the two are connected. Staff, parents and students connect theirs under My account. A password reset by the school also disconnects Google and Facebook.

## Notifications

When someone gets a message, homework, an online exam, a class to teach, or a leave request or answer, a card pops up on whatever page they are on and **rings until they open it or tap Later** (Later brings it back after ten minutes). Homework and exams go to the students of the class and their parents. The bell in the top bar lists everything and has a switch for the sound.

- **When the site is closed:** each person turns on **Also ring when this site is closed** once on their own phone or computer. This needs an https address. On iPhones the site must first be added to the home screen.
- Nothing needs setting up: the site makes its own keys. Signing out stops notifications on that device.
- Browsers allow sound only after the person has touched the page once. Until then the card only pops up.

## Emails to parents

When something happens with a child, the parent on the child's record gets an email in the school's name: homework given and marked, online exams, live classes, study material, absence and lateness, exam results, invoices, payments, behaviour, health visits, library books, hostel and transport places, and messages from the school. Parents need an email address on their record, but not a login.

- **Set it up once** in the owner panel under **Settings → Emails to parents**. A normal Gmail account with an app password is enough to start (about 500 people a day). Resend or any other mail service works too. The page sends a test email before it saves anything.
- **Who can switch it off:** you for everyone, each school in its settings, and each parent from the link in any email.
- Several pieces of news at once become one email. Emails that can't be sent are tried again for a day. Health details are never put in an email.

## Card payments

Cards go through **Stripe**. The payer types the card on Stripe's own page, so card numbers never reach this system, and the payment is recorded when they come back.

- **Your rent:** set `STRIPE_SECRET_KEY` on the host (Vercel's Stripe integration does this). Schools then see **Pay by card** on their Subscription page. With a test key (`sk_test_`) this works only on your own computer: online, a test card would give schools free time, so the button stays hidden until you use your live key.
- **School fees:** each school's administrator pastes the school's own Stripe secret key under **Fees and accounts → Online payments**. The money goes straight to the school's Stripe account.
- **Optional:** in each Stripe account, add a webhook to `https://your-address/momo/card` for `checkout.session.completed` and `checkout.session.expired`. Payments are then recorded even if the payer closes the browser before coming back.
- Stripe only opens live accounts for businesses in the countries it supports. Check yours before you rely on it.

## Put it online

You need a host that runs Node.js (version 22 or newer) and a PostgreSQL database. Most hosts offer both.

1. Set `DATABASE_URL` on the host to the address of the PostgreSQL database (see `.env.example`). The tables are created by themselves.
2. Run `npm install`, `npm run build`, then `npm start`.
3. Create your owner login with `npm run create-owner`, using the same `DATABASE_URL`.
4. Use an https address, and turn on daily backups at your database provider.

Without `DATABASE_URL` the data stays in the `.data` folder, which is right for one computer but not for a real service.

## Not included yet

These need an account with an outside company:

- Mobile money services other than M-Pesa, MTN and Airtel. For those, parents send the transaction code and the school confirms it.
- Sending SMS. Passwords are still given out by an administrator, not by email.

## For a developer

Next.js, React, TypeScript, Drizzle ORM and PostgreSQL (PGlite when running locally).

| Command | What it does |
|---|---|
| `npm test` | Checks rental rules, money, grades, expense approvals, and that schools can't reach each other's data |
| `npm run typecheck` | Checks the code |
| `npm run texts` | Lists text that is missing in French or Swahili |
| `npm run db:generate` | Makes a migration after a change in `src/db/schema.ts` |
| `node tests/flows.mjs http://localhost:3000` | Plays through a school's first term in Chrome. Needs fresh demo data |
| `node tests/forms.mjs http://localhost:3000` | Saves, edits and removes every kind of record. Needs fresh demo data |
| `node tests/emails.mjs http://localhost:3000` | Checks the emails to parents with a stand-in mail server (run `node tests/mail-stub.mjs 2525` first). Needs fresh demo data |
| `node tests/alerts.mjs http://localhost:3000` | Checks that messages and homework pop up and ring for the right people. Needs fresh demo data |
| `node tests/push.mjs http://localhost:3000` | Checks a real notification with the site closed. Opens a Chrome window |
| `STRIPE_TEST_KEY=sk_test_... node tests/cards.mjs http://localhost:3000` | Pays fees and rent by card on Stripe's test system. The app must run with the same key in `STRIPE_SECRET_KEY`. Needs fresh demo data |
| `node tests/momo.mjs http://localhost:3000` | Pays fees and rent by mobile money in practice mode. Needs fresh demo data |
| `node tests/commission.mjs http://localhost:3000` | Sets commission agreements as the owner and checks the records. Run it after `tests/lenco.mjs` on the same data |
| `node tests/revenue.mjs http://localhost:3000 [folder for pictures]` | The owner's revenue page, its filters and exports, and that no one else can open them. Run it after `tests/lenco.mjs`, on data where it hasn't run yet |
| `node tests/proprietor.mjs http://localhost:3000 [folder for pictures]` | The proprietor's pages and an expense through every approval level to paid, and that teachers and other schools can't see them. Needs fresh demo data |
| `node tests/crawl.mjs http://localhost:3000 [role] [phone]` | Opens every page as every role in Chrome |

Most record screens come from one list, `src/lib/resources.ts`. Add a record type there and it gets its list, form, search and export. Every table has a `school_id`, and every query must use it.

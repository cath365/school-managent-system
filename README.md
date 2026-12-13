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
- The school chooses a plan, pays you by bank or mobile money, and types in the payment reference.
- You see it under **Payments**. Confirm it and the school's time is added. Paying early never loses days.
- When a trial ends without payment, the school closes but its records are kept. It can still pay, ask for help and download its data.
- A school that has paid before gets 5 extra days before it closes.
- You can also extend a trial, record a cash payment, pause a school, or sign in to help (the school sees this in its activity log).

## Put it online

You need a host that runs Node.js (version 22 or newer) and a PostgreSQL database. Most hosts offer both.

1. Set `DATABASE_URL` on the host to the address of the PostgreSQL database (see `.env.example`). The tables are created by themselves.
2. Run `npm install`, `npm run build`, then `npm start`.
3. Create your owner login with `npm run create-owner`, using the same `DATABASE_URL`.
4. Use an https address, and turn on daily backups at your database provider.

Without `DATABASE_URL` the data stays in the `.data` folder, which is right for one computer but not for a real service.

## Not included yet

These need an account with an outside company:

- Automatic card or mobile-money payments. You confirm payments by hand.
- Sending email or SMS. Messages and notices are read inside the system, and an administrator gives out new passwords.

## For a developer

Next.js, React, TypeScript, Drizzle ORM and PostgreSQL (PGlite when running locally).

| Command | What it does |
|---|---|
| `npm test` | Checks rental rules, money, grades, and that schools can't reach each other's data |
| `npm run typecheck` | Checks the code |
| `npm run texts` | Lists text that is missing in French or Swahili |
| `npm run db:generate` | Makes a migration after a change in `src/db/schema.ts` |
| `node tests/flows.mjs http://localhost:3000` | Plays through a school's first term in Chrome. Needs fresh demo data |
| `node tests/forms.mjs http://localhost:3000` | Saves, edits and removes every kind of record. Needs fresh demo data |
| `node tests/crawl.mjs http://localhost:3000 [role] [phone]` | Opens every page as every role in Chrome |

Most record screens come from one list, `src/lib/resources.ts`. Add a record type there and it gets its list, form, search and export. Every table has a `school_id`, and every query must use it.

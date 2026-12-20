# Shaadi Seating Solver

Seat 400 guests at a winter wedding. Grandparents get warm seats away from the draught, wheelchair users get aisle tables with a chair taken out, two feuding uncles sit at least three tables apart, and a last-minute RSVP is fitted in by moving as few guests as possible.

Built on **AWS Amplify**, **AWS Step Functions** and **AWS Lambda**.

**Live on AWS Amplify:** https://main.d3b6ycz37t5ktw.amplifyapp.com · Admin site: https://main.d3b6ycz37t5ktw.amplifyapp.com/admin.html

**Halls:** a fresh install starts with two sample halls, *SHAADI Grand Hall* (500 guests) and *SHAADI Garden Pavilion* (200 guests), added the first time the admin opens the admin site. Their prices are samples. The admin adds more with **Add a new hall** on the dashboard or the Halls page.

[![Deploy to AWS Amplify](https://oneclick.amplifyapp.com/button.svg)](https://console.aws.amazon.com/amplify/home#/deploy?repo=https://github.com/lakshansurenthiran7-Batman/shaadi-seating-solver)

The whole backend is an **AWS Amplify Gen 2** app in [`amplify/`](amplify/): Amplify Auth (sign-in, Admin and Client roles), Amplify Data (halls, bookings, guests, payments, seating plans), Amplify Storage (hall photos), Amplify Functions (10 Lambda functions) and the Step Functions seating workflow. Amplify Hosting builds and serves the site from [`amplify.yml`](amplify.yml). The button above deploys all of it into your own AWS account.

On top of the 3D story sits a full wedding-hall booking system: customer sign-up and login (email and password, plus optional Google, Apple, Facebook and Amazon sign-in), halls with photos and a free-dates calendar, booking requests that cannot overlap, admin approval, payments (manual or Razorpay test mode, verified on the server) with PDF receipts, guest lists with CSV/Excel import, the seating planner on real guests, email notifications, a dashboard with charts, and an audit log.

## Where AWS fits

| Service | Job |
|---|---|
| **AWS Amplify** | Hosts the site and deploys the backend from this repo (`amplify.yml`) |
| **AWS Step Functions** | `ReseatWorkflow`: score the hall, repair or re-solve, check every rule, publish or stop |
| **AWS Lambda** | 6 seating steps, `hallOps` (bookings, approvals, payments, hall admins, dashboard), `razorpayWebhook`, daily `weddingReminders`, Cognito `postConfirmation` |
| Amazon Cognito | Accounts, email verification, password reset, social sign-in, roles: `SUPER_ADMIN`, `HALL_ADMIN`, `CUSTOMER` |
| Amazon DynamoDB (via AppSync) | Halls, bookings, weddings, guests, seating plans, payments, invoices, notifications, audit logs, slot locks |
| Amazon S3 | Hall photos |
| Amazon SES | Emails (sandbox: verify the sender and recipients first) |

## Architecture

```
Website (Amplify Hosting)
   │  GraphQL over HTTPS (API key)
   ▼
Amplify Data / AppSync ── reseat(payload) ──────────► Lambda startReseat ──► Step Functions: ReseatWorkflow
                       └─ reseatStatus(executionArn) ► Lambda getReseat  ◄── execution status + history

ReseatWorkflow (Standard state machine)
  ScoreHall (Lambda) ─► RepairOrSolve (Choice)
        small change ─► RepairPlan (Lambda) ──┐   NoRoom ─► FullSolve
        otherwise    ─► FullSolve (Lambda) ───┤
                                              ▼
                                   CheckRules (Lambda) ─► RulesHold (Choice)
                                        valid ─► PublishPlan (Succeed)
                                        else  ─► RulesBroken (Fail)
```

| Piece | Where |
|---|---|
| Seating engine (scoring, solve, repair, rule checks) | `amplify/functions/shared/solver.ts` |
| Lambda functions | `amplify/functions/*/handler.ts` |
| Step Functions workflow | `amplify/backend.ts` (CDK) |
| API (AppSync custom mutation and query) | `amplify/data/resource.ts` |
| Website (3D scroll story, floor plan, live AWS demo) | `public/` |

## Hard rules

1. Families and friend groups sit together, never more than 10 seats at a table.
2. Grandparents only at the 16 warmest tables, away from the doors and old windows.
3. Wheelchair users only at aisle tables; each wheelchair uses two seat slots.
4. The two uncles sit at least 3 tables apart (grid distance).

After the hard rules, everyone gets the warmest seat left. A late RSVP is first **repaired** (seat the family, moving at most two small groups). If no local fix exists the workflow falls back to a **full solve**, and if even that breaks a rule it stops at **RulesBroken** so the planner can add a table.

## Booking portal

`web/app/` (TypeScript, bundled to `public/app/` by `npm run build:app`) opens over the 3D home page on names such as `#halls`, `#login`, `#my`, `#admin`. It talks to AWS through `web/app/aws-store.ts`. The same pages also run inside a Claude artifact through `web/app/art-store.ts`.

Optional settings in the Amplify console (environment variables):

| Variable | Effect |
|---|---|
| `SUPER_ADMIN_EMAIL` | Account that becomes super admin on sign-up |
| `FROM_EMAIL` | SES sender address |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Turns on online payments (test keys) |
| `SOCIAL_PROVIDERS`, `SITE_URL` + provider secrets | Turns on Google / Apple / Facebook / Amazon sign-in (see `amplify/auth/resource.ts`) |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` | Adds WhatsApp messages next to emails |

## Run it on your computer, no AWS account

`npm run local` runs the Lambda functions with **AWS SAM CLI** and the workflow with **AWS Step Functions Local** (Docker), and serves the site at http://localhost:4000. See [local/README.md](local/README.md).

## Deploy

1. Push this repo to GitHub.
2. In the AWS console open **AWS Amplify → Create new app → GitHub**, pick this repo and the `main` branch, and deploy. `amplify.yml` builds the backend (`ampx pipeline-deploy`) and then the website.
3. Open the app URL and use **Live on AWS → Send to AWS**. Each run appears in the Step Functions console.

Local development: `npm install`, then `npx ampx sandbox` (needs AWS credentials) and `npm run build`.

## Test

```
npm test              # runs the workflow path locally with the real Lambda handlers
npm run typecheck     # backend and portal
npm run test:portal   # end-to-end portal run in a browser (Playwright)
```

The hall, guests and families are sample data.

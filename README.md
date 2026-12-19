# Shaadi Seating Solver

Seat 400 guests at a winter wedding. Grandparents get warm seats away from the draught, wheelchair users get aisle tables with a chair taken out, two feuding uncles sit at least three tables apart, and a last-minute RSVP is fitted in by moving as few guests as possible.

Built on **AWS Amplify**, **AWS Step Functions** and **AWS Lambda**.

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

## Deploy

1. Push this repo to GitHub.
2. In the AWS console open **AWS Amplify → Create new app → GitHub**, pick this repo and the `main` branch, and deploy. `amplify.yml` builds the backend (`ampx pipeline-deploy`) and then the website.
3. Open the app URL and use **Live on AWS → Send to AWS**. Each run appears in the Step Functions console.

Local development: `npm install`, then `npx ampx sandbox` (needs AWS credentials) and `npm run build`.

## Test

```
npm test        # runs the workflow path locally with the real Lambda handlers
npm run typecheck
```

The hall, guests and families are sample data.

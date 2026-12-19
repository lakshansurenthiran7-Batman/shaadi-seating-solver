# Run SHAADI's AWS backend on your own computer (no AWS account)

This runs the real **AWS Lambda** functions and the real **AWS Step Functions** seating workflow on your laptop with AWS's own free tools:

| AWS tool | What it does here |
|---|---|
| **AWS SAM CLI** | Runs the 4 seating Lambda functions (`ScoreHall`, `SolvePlan`, `RepairPlan`, `CheckRules`) in Docker, exactly as Lambda does |
| **AWS Step Functions Local** | Runs the `ShaadiReseat` workflow from `reseat-workflow.asl.json`, the same definition that AWS Amplify deploys |
| `template.yaml` (AWS SAM) | Describes the functions and the workflow. The same file deploys to AWS with `sam deploy --guided` |

The website's **Live on AWS** section and `npm run local:demo` both talk to this local workflow.

## One-time setup on a Mac

In **Terminal**:

```
/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"   # only if you don't have Homebrew
brew install --cask docker
brew install aws-sam-cli node git
open -a Docker
```

Wait until Docker Desktop says **Engine running**. On an Apple Silicon Mac (M1–M4), the Lambda and Step Functions Local images run through Docker's built-in Intel emulation, so the first run is a little slower.

## One-time setup (Windows, macOS or Linux)

1. **Docker Desktop**: https://www.docker.com/products/docker-desktop/ — install it and start it.
2. **AWS SAM CLI**: https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html (on Windows, the 64-bit MSI installer).
3. **Node.js 20 or newer**: https://nodejs.org
4. **Git**: https://git-scm.com

Then, in a terminal:

```
git clone https://github.com/lakshansurenthiran7-Batman/shaadi-seating-solver.git
cd shaadi-seating-solver
npm install
```

## Run it

```
npm run local
```

The first run downloads the Lambda and Step Functions Local images (about 1 GB), so give it a few minutes. When it says **SHAADI is running**, open:

- **http://localhost:4000/#live**: press **Send to AWS** and watch the workflow light up step by step: ScoreHall → RepairOrSolve → RepairPlan (or FullSolve) → CheckRules → PublishPlan.
- In a **second terminal**: `npm run local:demo` seats the 400-guest sample wedding, then fits in a last-minute RSVP, printing every Step Functions step.

Press **Ctrl+C** in the first terminal to stop everything.

## If something goes wrong

- *"Docker is not running"*: open Docker Desktop and wait until it says it is running.
- *"AWS SAM CLI is not installed"*: install it (step 2), then close and reopen the terminal.
- *Port already in use*: close other programs using ports 3001, 8083 or 4000, or run `set PORT=4100` (Windows) / `PORT=4100 npm run local` (macOS, Linux).

## Where AWS fits (for the demo video)

1. **AWS Amplify**: `amplify/` defines the whole cloud backend (Cognito login, DynamoDB data, S3 photos, the Lambda functions and the Step Functions workflow), and `amplify.yml` builds and hosts the site. Show these files; with an AWS account, connecting the repo in the Amplify console deploys it all.
2. **AWS Step Functions**: the re-seat workflow (`amplify/backend.ts`, exported to `local/reseat-workflow.asl.json`). Show it running in `npm run local:demo` and on the website.
3. **AWS Lambda**: the seating steps in `amplify/functions/*/handler.ts`, run by SAM CLI. Show the SAM CLI logs in the first terminal as each function runs.


## Test payments with Razorpay (Test Mode, no real money)

1. Create a free account at razorpay.com and switch the dashboard to **Test Mode**.
2. In Test Mode go to **Account & Settings → API Keys → Generate Test Key**.
3. In the project folder: `cp .env.example .env`, then open `.env` and paste the Key ID (`rzp_test_…`) and the Key Secret. `.env` is git-ignored.
4. `npm run local`, then open **http://localhost:4000/pay.html**.
5. Pay with UPI `success@razorpay` (or `failure@razorpay` to show a failure), or a Razorpay test card with any future expiry and any CVV.

How it is checked: this computer's server creates the order (the amount is fixed on the server), then after checkout it checks the HMAC signature with the secret **and** asks Razorpay's API that the payment is captured for that exact order and amount. Only then is a receipt issued and saved to `local/payments.json`. Live keys (`rzp_live_…`) are refused.

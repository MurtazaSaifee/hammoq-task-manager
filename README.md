# Task Manager

A personal Kanban board. No sign-up: each browser gets an anonymous owner cookie, and your tasks stay with that browser (ADR-0002).

Workspaces: `shared` (task contract and rules), `server` (Express API), `client` (React + Vite), `infra` (AWS CDK stack).

## Run locally

Requirements: Node.js and npm. Tested with Node 26.

```sh
npm install
npm run dev
```

Then open http://localhost:5173. `npm run dev` starts the API on port 3001 and Vite on port 5173, and Vite forwards `/api` to the API.

- With no `MONGO_URI` set, the API starts an in-memory MongoDB replica set. Data is lost when you stop it. The first run downloads a MongoDB binary (mongodb-memory-server), so it needs internet access once.
- To use your own MongoDB, set `MONGO_URI` to a replica-set connection string (transactions need a replica set).

Other commands, from the repo root:

```sh
npm test          # every workspace (Vitest)
npm run typecheck # TypeScript, strict, every workspace
npm run build     # client bundle (client/dist) and server bundle (server/dist)
```

## Deploy

The app is served at https://tasks.murtazasaifee.com from one CDK stack in us-east-1: a private S3 bucket for the client, CloudFront (with WAF) in front of it, and an HTTP API that runs the server on Lambda. The stack is `HammoqTaskStack`. See ADR-0001 and ADR-0006 for the cost and security choices.

### One-time setup (human steps)

1. Run `scripts/setup-aws.sh`. The wizard walks you through an IAM admin user (stop using root), logs the CLI in with the `hammoq` profile, bootstraps CDK, and asks for the budget alert email (written to `.env` as `BUDGET_ALERT_EMAIL`). It also generates the origin secret and stores it in SSM.
2. MongoDB Atlas, in the browser:
   - Create a free M0 cluster, or open your existing one.
   - Database Access: add a database user with a strong generated password (readWrite on your database).
   - Network Access: add `0.0.0.0/0`. This is a known limitation: Lambda has no fixed egress IP, so the Atlas allow-list cannot be narrowed (ADR-0001).
   - Connect, then Drivers: copy the `mongodb+srv://` string and replace `<password>` with the user's password.
   - The wizard asks for this string with hidden input and stores it at SSM `/hammoq-task/mongo-uri`. It is never written to `.env`, a template, or `cdk.out`.

Until `/hammoq-task/mongo-uri` exists, the static site loads but the API returns a generic 500.

### Run the deploy

```sh
npm run deploy -w infra
```

This builds the client and server bundles, then runs `cdk deploy` with the `hammoq` profile (or `AWS_PROFILE`). It needs `AWS_ACCOUNT_ID`, `HOSTED_ZONE_ID`, `DOMAIN_NAME` and `BUDGET_ALERT_EMAIL` in `.env`. Each deploy uploads the client build and invalidates `/*` in the CloudFront cache.

The stack outputs `SiteUrl`, `DistributionId`, `DistributionArn`, `WebAclArn` and `RawApiUrl`. Use `DistributionArn` and `WebAclArn` in the next step.

Other infra scripts, from the repo root: `npm run synth -w infra` (builds, then `cdk synth`) and `npm run typecheck -w infra`.

### First deploy: CloudFront Free plan (manual)

CloudFormation cannot subscribe a distribution to the CloudFront flat-rate plan, so do this once after the first deploy:

```sh
aws pricing-plan-manager create-subscription \
  --plan-family CloudFront --plan-tier FREE \
  --resource-arns <DistributionArn> <WebAclArn> \
  --profile hammoq --region us-east-1
```

Before you delete the stack, cancel this subscription first. Deleting a distribution that is still on the plan may fail.

### Rotating the origin secret

CloudFront sends the origin secret to the API as `X-Origin-Verify`. The `OriginSecret` custom resource reads `/hammoq-task/origin-secret` from SSM only on create or update. A plain redeploy will not pick up a new value. To rotate it:

1. Overwrite the SSM parameter (`aws ssm put-parameter --type SecureString --overwrite`, from a file, never on the command line).
2. Change a property of the `OriginSecret` custom resource so CloudFormation runs its update, then run `npm run deploy -w infra`.

### Smoke check

After a deploy, check that `SiteUrl` loads over HTTPS, creating a task works and sets the owner cookie, and that a direct call to `RawApiUrl` returns 403. The 403 depends on the origin-verify middleware (ticket 07), so it only holds once that ticket has landed.

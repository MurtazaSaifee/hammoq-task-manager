# ADR-0001: MERN in TypeScript, deployed serverless on AWS

- **Status:** Accepted. Amended by ADR-0006 (CloudFront Free plan + WAF, SSM secrets, simplified caching).
- **Date:** 2026-10-29

## Context

The assignment (`docs/source-of-truth/ASSIGNMENT.md`) asks for a working Task Manager plus its source code within 24 hours. The JD (`docs/source-of-truth/JOB_DESCRIPTION.md`) is for a Senior MERN role and calls out TypeScript, building and testing REST APIs, AWS/GCP, and DevOps. Reviewers need a link they can open.

## Decision

**Application:** classic MERN, TypeScript end to end, in npm workspaces:

- `client/`: React + Vite
- `server/`: Express + Mongoose. `app` is exported separately from the Lambda handler, so local dev and tests run plain Express.
- `shared/`: Zod schemas and inferred types. Validation is written once and used by both the form and the API.

**Deployment:** serverless on AWS under `tasks.murtazasaifee.com` (Route 53 hosted zone), defined in **AWS CDK (TypeScript)**:

- S3 (private, Origin Access Control) holds the React build
- CloudFront serves `/*` from S3 and `/api/*` from API Gateway → Lambda (Express via `serverless-http`), so everything is on one origin and there's no CORS
- ACM certificate in `us-east-1`, DNS-validated through Route 53
- MongoDB Atlas free tier (M0)

**Testing:** Vitest + Supertest for the API against `mongodb-memory-server`, and React Testing Library for the key UI flows.

## Consequences

- One URL and one CDK deploy. The frontend and API always ship the same version.
- Costs almost nothing at this traffic, and nothing runs while idle.
- Lambda cold starts add latency to the first request after idle. The Mongoose connection is cached outside the handler so warm requests reuse it.
- **Known limitation:** Lambda has no fixed egress IP, so Atlas network access is `0.0.0.0/0`, protected only by credentials. The fix is a VPC + NAT gateway with a static IP, or Atlas PrivateLink, at about $32+/month. This is the candidate for "one more day."
- AWS CLI credentials still need to be configured on the dev machine before the first deploy.

## Alternatives considered

- **Next.js full-stack:** faster to build, but hides the Express/REST work the JD emphasises.
- **Render single service:** simplest deploy, but sleeps on the free tier and doesn't use AWS.
- **S3 static hosting alone:** can't run the API.
- **SAM / SST:** less code for the same setup, but CDK keeps the infrastructure in TypeScript too and better supports the DevOps line in the JD.

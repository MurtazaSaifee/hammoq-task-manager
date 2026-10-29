# ADR-0006: Security hardening within a $2/month budget

- **Status:** Accepted
- **Date:** 2026-10-29
- **Amends:** ADR-0001 (secrets, CloudFront pricing plan, caching)

## Context

The user wants the public demo hardened against bots and attackers, and has a **budget of under $1 a month, with a $2 alert**. Nothing is "hacker proof". The goal is several layers of defence that make attacks expensive and limit what one can damage.

## Decision

**Edge: CloudFront Free flat-rate plan ($0).** It includes a WAF web ACL (5 rules), DDoS protection, TLS and the Route 53 hosted-zone fee, with no overage charges, and blocked traffic doesn't count toward the 1M requests / 100 GB monthly allowance. You subscribe through the console or CLI after the first `cdk deploy`; this is **not** possible with CloudFormation. WAF rules:
1. Rate-based rule on `/api/*` (for example 300 requests per 5 minutes per IP)
2. AWS Core Rule Set. Its `SizeRestrictions_BODY` rule is overridden to `count`, so the app's own 16 KB body limit decides, and answers with a 413 in the ADR-0005 error shape. The WAF's size rule would otherwise block with a bare 403 and ignore the app's limit.
3. Known Bad Inputs
4. Amazon IP Reputation List
5. Kept in reserve. The anonymous-IP list is deliberately skipped, because it blocks reviewers on corporate VPNs.

The Free plan has no Bot Control, CAPTCHA, custom cache policies or custom response-header policies. So bot protection means "rate limited, reputation filtered and size capped", and the app uses only managed CloudFront policies (`CachingOptimized`, `CachingDisabled`, `SecurityHeadersPolicy`).

**API Gateway:** stage throttling (about 20 req/s, burst 40). This is configuration only.

**Origin lock:** CloudFront adds `X-Origin-Verify: <secret>`, and the API rejects requests without it with a 403 `FORBIDDEN`. The Lambda checks this before it connects to Mongo, so a raw `execute-api` request is refused even when the database configuration is broken. Closing the direct `execute-api` URL is what stops it bypassing WAF.

**Inside the app:**
- strict Zod schemas that reject unknown keys, which blocks mass assignment and NoSQL operator injection
- `ownerId` taken only from the cookie
- a 16 KB body limit, and JSON required on writes
- `helmet` on API responses
- the Content-Security-Policy for the SPA as a `<meta>` tag
- generic 500s
- no `dangerouslySetInnerHTML`

The Zod and ownership rules each get an API test.

**Secrets:** the Mongo URI and the origin-verify secret live in **SSM Parameter Store `SecureString`** (standard tier, free). Lambda reads the origin secret first and caches it, then reads the Mongo URI and caches the connection, once per cold start. They never appear in CloudFormation templates, `cdk.out/` or the Lambda console.

**Caching:** no custom headers. CDK refreshes the CloudFront cache (`/*`) on deploy, `/api/*` uses `CachingDisabled`, and TanStack Query uses its defaults. The server caches only the Mongo connection and SSM values.

**Cost guard:** an AWS Budget of **$2/month** with email alerts, defined in CDK. Lambda log retention is 1 week.

## Consequences

- The expected bill is about $0 a month. After 12 months, API Gateway costs about $1 per million requests.
- A one-time manual step is needed after deploy: subscribe the distribution to the Free plan. To delete the distribution later, cancel the plan first.
- **Known limitation (from ADR-0001):** Atlas M0 network access is `0.0.0.0/0`, protected only by credentials.

## Pushback recorded

- The AI recommended keeping caching as originally specced (cache headers for each file type). **The user asked for the simplest version**, which is what's described above.
- The AI recommended **Secrets Manager**. **The user's budget ruled it out** (about $0.80/month), and the AI then proposed SSM Parameter Store at $0, which was accepted.
- The AI priced **WAF Bot Control and challenges** as optional. Under the budget, the Free plan's WAF is the ceiling.

## Alternatives considered

- Pay-as-you-go WAF: about $9–10/month.
- Rate limiting per IP in Express: needs a shared store (Redis or DynamoDB).
- A private API Gateway custom domain: more certificate and DNS work than the header check.
- Lambda environment variables for secrets: they'd be visible in plain text in templates and the console.

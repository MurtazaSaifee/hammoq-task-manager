# ADR-0006: Security hardening within a $2/month budget

- **Status:** Accepted. Amended 2026-10-29: the WAF and the CloudFront Free plan are dropped (see the amendment at the end).
- **Date:** 2026-10-29
- **Amends:** ADR-0001 (secrets, CloudFront pricing plan, caching)

## Context

The user wants the public demo hardened against bots and attackers, and has a **budget of under $1 a month, with a $2 alert**. Nothing is "hacker proof". The goal is several layers of defence that make attacks expensive and limit what one can damage.

## Decision

**Edge: CloudFront Free flat-rate plan ($0).** *Superseded by the amendment of 2026-10-29: the WAF is dropped and the Free plan is not subscribed.* It includes a WAF web ACL (5 rules), DDoS protection, TLS and the Route 53 hosted-zone fee, with no overage charges, and blocked traffic doesn't count toward the 1M requests / 100 GB monthly allowance. You subscribe through the console or CLI after the first `cdk deploy`; this is **not** possible with CloudFormation. WAF rules (superseded, see the amendment):
1. Rate-based rule on `/api/*` (for example 300 requests per 5 minutes per IP)
2. AWS Core Rule Set. Its `SizeRestrictions_BODY` rule is overridden to `count`, so the app's own 16 KB body limit decides, and answers with a 413 in the ADR-0005 error shape. The WAF's size rule would otherwise block with a bare 403 and ignore the app's limit.
3. Known Bad Inputs
4. Amazon IP Reputation List
5. Kept in reserve. The anonymous-IP list is deliberately skipped, because it blocks reviewers on corporate VPNs.

*Superseded (2026-10-29).* The Free plan has no Bot Control, CAPTCHA, custom cache policies or custom response-header policies. So bot protection means "rate limited, reputation filtered and size capped", and the app uses only managed CloudFront policies (`CachingOptimized`, `CachingDisabled`, `SecurityHeadersPolicy`).

**API Gateway:** stage throttling (about 20 req/s, burst 40). This is configuration only.

**Origin lock:** CloudFront adds `X-Origin-Verify: <secret>`, and the API rejects requests without it with a 403 `FORBIDDEN`. The Lambda checks this before it connects to Mongo, so a raw `execute-api` request is refused even when the database configuration is broken. Closing the direct `execute-api` URL is what stops it bypassing CloudFront. (Before the amendment, that also meant bypassing the WAF.)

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
- *Superseded (2026-10-29):* the one-time step to subscribe the distribution to the Free plan is gone, and so is the plan. See the amendment.
- **Known limitation (from ADR-0001):** Atlas M0 network access is `0.0.0.0/0`, protected only by credentials.

## Pushback recorded

- The AI recommended keeping caching as originally specced (cache headers for each file type). **The user asked for the simplest version**, which is what's described above.
- The AI recommended **Secrets Manager**. **The user's budget ruled it out** (about $0.80/month), and the AI then proposed SSM Parameter Store at $0, which was accepted.
- The AI priced **WAF Bot Control and challenges** as optional. Under the budget, the Free plan's WAF is the ceiling.
- **The user dropped the WAF on 2026-10-29** rather than pay about $9 a month for pay-as-you-go, after the Free plan proved impossible on the apex domain. The user chose the trade-off knowingly: no per-IP rate limit and no managed-rule filtering. See the amendment.

## Alternatives considered

- Pay-as-you-go WAF: about $9–10/month.
- Rate limiting per IP in Express: needs a shared store (Redis or DynamoDB).
- A private API Gateway custom domain: more certificate and DNS work than the header check.
- Lambda environment variables for secrets: they'd be visible in plain text in templates and the console.

## Amendment (2026-10-29): WAF dropped

**Why.** The CloudFront Free plan could not be attached to the distribution. The apex domain `murtazasaifee.com` is already on the Free plan of the existing `murtazasaifee.com` distribution, and an apex domain can be on one Free plan only. Pay-as-you-go WAF costs about $9 a month (about $0.30 a day), which breaks the under-$1 budget. The user decided to drop the WAF.

**What changes in the code.** The `CfnWebACL`, the distribution's `webAclId`, the `WebAclArn` output and the helpers only the WAF used are removed from `infra/lib/hammoq-stack.ts`. The infra tests assert that no `AWS::WAFv2::WebACL` is deployed and that the distribution has no `WebACLId`. There is no Free-plan subscription step any more. The superseded parts of the Decision above are the Free plan, the WAF rules and that subscription step.

**What protects the API now.**
- **API Gateway stage throttling:** about 20 requests a second with a burst of 40, on the `$default` stage. This limit is shared by all callers. It is **not per IP**.
- **Origin lock:** CloudFront adds `X-Origin-Verify`, and the API rejects requests without it with a 403. The Lambda checks this before it connects to Mongo, so a raw `execute-api` request gets a 403 without touching the database.
- **CloudFront Shield Standard:** DDoS protection that comes with every CloudFront distribution at no charge.
- **Strict Zod validation:** unknown keys are rejected, which blocks mass assignment and NoSQL operator injection.
- **16 KB body limit,** with JSON required on writes, answered in the ADR-0005 error shape.
- **Owner scoping:** every query filters on the `ownerId` taken from the cookie.
- **helmet on API responses** and the Content-Security-Policy for the SPA.

**Cost.** $0 a month. There is no WAF charge and no Free-plan subscription. The $2 budget alert stays in place.

**Trade-off.** The app gives up these protections:
- **No per-IP rate limit.** The throttle is global, so one noisy client can use the whole 20 requests a second. A flood can make real users get 429 responses while it lasts.
- **No managed-rule filtering.** The Core Rule Set, Known Bad Inputs and the IP reputation list do not run, so scanners and known-bad payloads reach the API. Validation and the 403 origin lock still reject them, but only after they reach the API Gateway and Lambda.
- Requests to the raw `execute-api` URL still cost an API Gateway request and a Lambda invocation. They never reach Mongo.

**Revisit if** the budget grows to cover a WAF, or the app moves to its own apex domain where a Free plan can be attached.

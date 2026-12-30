import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as cdk from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { beforeAll, describe, expect, it } from 'vitest'
import { CONTENT_SECURITY_POLICY, HammoqStack } from '../lib/hammoq-stack'

/** Fake build outputs: the stack only needs these paths to exist when it packages assets. */
function fixtureBuilds() {
  const root = mkdtempSync(join(tmpdir(), 'hammoq-infra-test-'))
  const client = join(root, 'client-dist')
  const server = join(root, 'server-dist')
  mkdirSync(client)
  mkdirSync(server)
  writeFileSync(join(client, 'index.html'), '<!doctype html>')
  writeFileSync(join(server, 'lambda.mjs'), 'export const handler = async () => ({ statusCode: 500 })')
  return { client, server }
}

describe('HammoqStack', () => {
  let template: Template

  beforeAll(() => {
    const builds = fixtureBuilds()
    const app = new cdk.App()
    const stack = new HammoqStack(app, 'TestStack', {
      env: { account: '123456789012', region: 'us-east-1' },
      hostedZoneId: 'Z0TESTZONE',
      zoneName: 'example.com',
      budgetAlertEmail: 'owner@example.com',
      clientBuildPath: builds.client,
      serverBundlePath: builds.server,
    })
    template = Template.fromStack(stack)
  })

  describe('edge: no WAF (ADR-0006, amendment 2026-10-29)', () => {
    it('deploys no WAF web ACL', () => {
      template.resourceCountIs('AWS::WAFv2::WebACL', 0)
    })

    it('does not attach a web ACL to the CloudFront distribution', () => {
      const distributions = template.findResources('AWS::CloudFront::Distribution')
      expect(Object.keys(distributions)).toHaveLength(1)
      for (const distribution of Object.values(distributions)) {
        expect(distribution.Properties.DistributionConfig).not.toHaveProperty('WebACLId')
      }
    })
  })

  describe('edge: CloudFront origins', () => {
    it('sends the X-Origin-Verify header to the API origin, with the value read from SSM at deploy time', () => {
      template.hasResourceProperties('AWS::CloudFront::Distribution', {
        DistributionConfig: Match.objectLike({
          Origins: Match.arrayWith([
            Match.objectLike({
              OriginCustomHeaders: [
                {
                  HeaderName: 'X-Origin-Verify',
                  // A reference into the custom resource, not a literal: the secret never enters the template.
                  HeaderValue: { 'Fn::GetAtt': [Match.stringLikeRegexp('OriginSecret'), 'Parameter.Value'] },
                },
              ],
            }),
          ]),
        }),
      })
    })

    it('routes /api/* to the API with caching disabled and forwards CloudFront-Viewer-Address', () => {
      template.hasResourceProperties('AWS::CloudFront::OriginRequestPolicy', {
        OriginRequestPolicyConfig: Match.objectLike({
          CookiesConfig: { CookieBehavior: 'all' },
          QueryStringsConfig: { QueryStringBehavior: 'all' },
          HeadersConfig: {
            HeaderBehavior: 'whitelist',
            Headers: Match.arrayWith(['CloudFront-Viewer-Address']),
          },
        }),
      })

      template.hasResourceProperties('AWS::CloudFront::Distribution', {
        DistributionConfig: Match.objectLike({
          CacheBehaviors: [
            Match.objectLike({
              PathPattern: '/api/*',
              CachePolicyId: Match.anyValue(),
              OriginRequestPolicyId: { Ref: Match.stringLikeRegexp('ApiOriginRequestPolicy') },
              ViewerProtocolPolicy: 'https-only',
            }),
          ],
        }),
      })
    })

    it('keeps the site bucket private', () => {
      template.hasResourceProperties('AWS::S3::Bucket', {
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true,
          BlockPublicPolicy: true,
          IgnorePublicAcls: true,
          RestrictPublicBuckets: true,
        },
      })
    })

    it('attaches a custom edge security headers policy with CSP and X-Frame-Options DENY', () => {
      template.hasResourceProperties('AWS::CloudFront::ResponseHeadersPolicy', {
        ResponseHeadersPolicyConfig: {
          SecurityHeadersConfig: {
            ContentSecurityPolicy: {
              ContentSecurityPolicy: CONTENT_SECURITY_POLICY,
              Override: true,
            },
            FrameOptions: {
              FrameOption: 'DENY',
              Override: true,
            },
            ContentTypeOptions: {
              Override: true,
            },
            ReferrerPolicy: {
              ReferrerPolicy: 'strict-origin-when-cross-origin',
              Override: true,
            },
            StrictTransportSecurity: Match.objectLike({
              AccessControlMaxAgeSec: 31536000,
              IncludeSubdomains: true,
              Preload: true,
              Override: true,
            }),
          },
        },
      })

      template.hasResourceProperties('AWS::CloudFront::Distribution', {
        DistributionConfig: Match.objectLike({
          DefaultCacheBehavior: Match.objectLike({
            ResponseHeadersPolicyId: { Ref: Match.stringLikeRegexp('SecurityHeadersPolicy') },
          }),
          CacheBehaviors: [
            Match.objectLike({
              PathPattern: '/api/*',
              ResponseHeadersPolicyId: { Ref: Match.stringLikeRegexp('SecurityHeadersPolicy') },
            }),
          ],
        }),
      })
    })
  })

  describe('edge: API Gateway and Lambda', () => {
    it('throttles the HTTP API stage to about 20 rps with a burst of 40', () => {
      template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
        StageName: '$default',
        AutoDeploy: true,
        DefaultRouteSettings: { ThrottlingRateLimit: 20, ThrottlingBurstLimit: 40 },
      })
    })

    it('runs the API on Node 24 arm64 with one week of log retention', () => {
      template.hasResourceProperties('AWS::Lambda::Function', {
        Runtime: 'nodejs24.x',
        Architectures: ['arm64'],
        Handler: 'lambda.handler',
        Environment: {
          Variables: Match.objectLike({
            MONGO_URI_PARAM: '/hammoq-task/mongo-uri',
            ORIGIN_SECRET_PARAM: '/hammoq-task/origin-secret',
          }),
        },
      })
      template.hasResourceProperties('AWS::Logs::LogGroup', { RetentionInDays: 7 })
    })

    it('lets the Lambda read only the two SSM parameters', () => {
      template.hasResourceProperties('AWS::IAM::Policy', {
        PolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({
              Action: 'ssm:GetParameter',
              Effect: 'Allow',
              Resource: [
                Match.objectLike({ 'Fn::Join': Match.anyValue() }),
                Match.objectLike({ 'Fn::Join': Match.anyValue() }),
              ],
            }),
          ]),
        },
      })
    })

    it('routes /api/{proxy+} to the Lambda through the HTTP API', () => {
      template.hasResourceProperties('AWS::ApiGatewayV2::Route', { RouteKey: 'ANY /api/{proxy+}' })
    })
  })

  describe('edge: DNS, certificate and budget', () => {
    it('issues an ACM certificate for tasks.<zone> and aliases it in Route 53', () => {
      template.hasResourceProperties('AWS::CertificateManager::Certificate', {
        DomainName: 'tasks.example.com',
        ValidationMethod: 'DNS',
      })
      template.hasResourceProperties('AWS::Route53::RecordSet', {
        Name: 'tasks.example.com.',
        Type: 'A',
        HostedZoneId: 'Z0TESTZONE',
      })
    })

    it('has a $2 monthly cost budget that emails the alert address', () => {
      template.hasResourceProperties('AWS::Budgets::Budget', {
        Budget: Match.objectLike({
          BudgetType: 'COST',
          TimeUnit: 'MONTHLY',
          BudgetLimit: { Amount: 2, Unit: 'USD' },
        }),
        NotificationsWithSubscribers: Match.arrayWith([
          Match.objectLike({ Subscribers: [{ SubscriptionType: 'EMAIL', Address: 'owner@example.com' }] }),
        ]),
      })
    })
  })

  describe('edge: deploy and outputs', () => {
    it('refreshes the CloudFront cache for /* when the site is deployed', () => {
      template.hasResourceProperties('Custom::CDKBucketDeployment', {
        DistributionPaths: ['/*'],
      })
    })

    it('exports the site URL, distribution ID and ARN and raw API URL', () => {
      template.hasOutput('SiteUrl', { Value: 'https://tasks.example.com' })
      template.hasOutput('DistributionId', Match.anyValue())
      template.hasOutput('DistributionArn', Match.anyValue())
      template.hasOutput('RawApiUrl', Match.anyValue())
    })
  })
})

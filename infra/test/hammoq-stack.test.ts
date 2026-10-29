import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as cdk from 'aws-cdk-lib'
import { Match, Template } from 'aws-cdk-lib/assertions'
import { beforeAll, describe, expect, it } from 'vitest'
import { HammoqStack } from '../lib/hammoq-stack'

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

  describe('edge: WAF web ACL', () => {
    it('has the four rules: rate limit on /api/*, Core Rule Set, Known Bad Inputs, IP Reputation', () => {
      template.hasResourceProperties('AWS::WAFv2::WebACL', {
        Scope: 'CLOUDFRONT',
        DefaultAction: { Allow: {} },
        Rules: Match.arrayWith([
          Match.objectLike({
            Name: 'ApiRateLimit',
            Action: { Block: {} },
            Statement: {
              RateBasedStatement: Match.objectLike({
                Limit: 300,
                AggregateKeyType: 'IP',
                EvaluationWindowSec: 300,
                ScopeDownStatement: {
                  ByteMatchStatement: Match.objectLike({ SearchString: '/api/', PositionalConstraint: 'STARTS_WITH' }),
                },
              }),
            },
          }),
        ]),
      })

      const acl = template.findResources('AWS::WAFv2::WebACL')
      const rules = Object.values(acl)[0]?.Properties.Rules as { Name: string }[]
      expect(rules.map((rule) => rule.Name).sort()).toEqual(
        [
          'ApiRateLimit',
          'AWSManagedRulesCommonRuleSet',
          'AWSManagedRulesKnownBadInputsRuleSet',
          'AWSManagedRulesAmazonIpReputationList',
        ].sort(),
      )
    })

    it('counts, not blocks, SizeRestrictions_BODY in the Core Rule Set, so the app enforces its own 16 KB limit', () => {
      template.hasResourceProperties('AWS::WAFv2::WebACL', {
        Rules: Match.arrayWith([
          Match.objectLike({
            Name: 'AWSManagedRulesCommonRuleSet',
            Statement: {
              ManagedRuleGroupStatement: Match.objectLike({
                VendorName: 'AWS',
                Name: 'AWSManagedRulesCommonRuleSet',
                RuleActionOverrides: [{ Name: 'SizeRestrictions_BODY', ActionToUse: { Count: {} } }],
              }),
            },
          }),
        ]),
      })
    })

    it('is attached to the CloudFront distribution', () => {
      template.hasResourceProperties('AWS::CloudFront::Distribution', {
        DistributionConfig: Match.objectLike({ WebACLId: Match.anyValue() }),
      })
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

    it('routes /api/* to the API with caching disabled and the all-viewer-except-host origin request policy', () => {
      template.hasResourceProperties('AWS::CloudFront::Distribution', {
        DistributionConfig: Match.objectLike({
          CacheBehaviors: [
            Match.objectLike({
              PathPattern: '/api/*',
              CachePolicyId: Match.anyValue(),
              OriginRequestPolicyId: Match.anyValue(),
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
  })

  describe('edge: API Gateway and Lambda', () => {
    it('throttles the HTTP API stage to about 20 rps with a burst of 40', () => {
      template.hasResourceProperties('AWS::ApiGatewayV2::Stage', {
        StageName: '$default',
        AutoDeploy: true,
        DefaultRouteSettings: { ThrottlingRateLimit: 20, ThrottlingBurstLimit: 40 },
      })
    })

    it('runs the API on Node 22 arm64 with one week of log retention', () => {
      template.hasResourceProperties('AWS::Lambda::Function', {
        Runtime: 'nodejs22.x',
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

    it('exports the site URL, distribution ID and ARN, web ACL ARN and raw API URL', () => {
      template.hasOutput('SiteUrl', { Value: 'https://tasks.example.com' })
      template.hasOutput('DistributionId', Match.anyValue())
      template.hasOutput('DistributionArn', Match.anyValue())
      template.hasOutput('WebAclArn', Match.anyValue())
      template.hasOutput('RawApiUrl', Match.anyValue())
    })
  })
})

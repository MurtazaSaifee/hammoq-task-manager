import * as cdk from 'aws-cdk-lib'
import * as acm from 'aws-cdk-lib/aws-certificatemanager'
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2'
import * as budgets from 'aws-cdk-lib/aws-budgets'
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront'
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins'
import * as cr from 'aws-cdk-lib/custom-resources'
import * as iam from 'aws-cdk-lib/aws-iam'
import * as lambda from 'aws-cdk-lib/aws-lambda'
import * as logs from 'aws-cdk-lib/aws-logs'
import * as route53 from 'aws-cdk-lib/aws-route53'
import * as targets from 'aws-cdk-lib/aws-route53-targets'
import * as s3 from 'aws-cdk-lib/aws-s3'
import * as s3deploy from 'aws-cdk-lib/aws-s3-deployment'
import * as wafv2 from 'aws-cdk-lib/aws-wafv2'
import type { Construct } from 'constructs'

/** SSM SecureString names. The secrets are created by hand or by scripts/setup-aws.sh, never by this stack. */
export const MONGO_URI_PARAM = '/hammoq-task/mongo-uri'
export const ORIGIN_SECRET_PARAM = '/hammoq-task/origin-secret'

/** The header CloudFront adds to API requests and the API checks (ticket 07). */
export const ORIGIN_HEADER = 'X-Origin-Verify'

export interface HammoqStackProps extends cdk.StackProps {
  /** Route 53 hosted zone for the domain, from .env (HOSTED_ZONE_ID). */
  hostedZoneId: string
  /** The apex domain of that zone, for example murtazasaifee.com. The site lives at tasks.<zone>. */
  zoneName: string
  /** Address for the $2 budget alert. */
  budgetAlertEmail: string
  /** Absolute path to the client build (client/dist). */
  clientBuildPath: string
  /** Absolute path to the server build directory that contains lambda.mjs (server/dist). */
  serverBundlePath: string
}

/**
 * One stack holds the whole app: a private S3 site, the HTTP API and Lambda behind CloudFront,
 * the WAF, the certificate and DNS, and the cost alert. Everything is in us-east-1, which
 * CloudFront and its WAF and ACM certificate require.
 */
export class HammoqStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: HammoqStackProps) {
    super(scope, id, props)

    if (!cdk.Token.isUnresolved(this.region) && this.region !== 'us-east-1') {
      throw new Error(`HammoqStack must deploy to us-east-1 (CloudFront, WAF and ACM need it), not ${this.region}`)
    }

    const siteDomain = `tasks.${props.zoneName}`
    const zone = route53.HostedZone.fromHostedZoneAttributes(this, 'Zone', {
      hostedZoneId: props.hostedZoneId,
      zoneName: props.zoneName,
    })

    // ── Origin secret ───────────────────────────────────────────────────────
    // CloudFront needs the literal header value, but a SecureString cannot be a CloudFormation
    // dynamic reference for this property. A custom resource reads it at deploy time, and the
    // template only holds a GetAtt to its response. The value never lands in cdk.out.
    // The SSM response carries the secret, so its data is kept out of the custom resource's logs.
    const getOriginSecret: cr.AwsSdkCall = {
      service: 'SSM',
      action: 'getParameter',
      parameters: { Name: ORIGIN_SECRET_PARAM, WithDecryption: true },
      physicalResourceId: cr.PhysicalResourceId.of(ORIGIN_SECRET_PARAM),
      logging: cr.Logging.withDataHidden(),
    }
    const originSecretParameter = new cr.AwsCustomResource(this, 'OriginSecret', {
      onCreate: getOriginSecret,
      onUpdate: getOriginSecret,
      policy: cr.AwsCustomResourcePolicy.fromStatements([
        new iam.PolicyStatement({
          actions: ['ssm:GetParameter'],
          resources: [this.parameterArn(ORIGIN_SECRET_PARAM)],
        }),
      ]),
    })
    const originSecretValue = originSecretParameter.getResponseField('Parameter.Value')

    // ── Site bucket (private, read through CloudFront OAC) ──────────────────
    const siteBucket = new s3.Bucket(this, 'SiteBucket', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    })

    // ── API: HTTP API, Lambda and logs ──────────────────────────────────────
    const apiLogGroup = new logs.LogGroup(this, 'ApiLogs', {
      retention: logs.RetentionDays.ONE_WEEK,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    })

    const apiFunction = new lambda.Function(this, 'ApiFunction', {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: lambda.Architecture.ARM_64,
      handler: 'lambda.handler',
      code: lambda.Code.fromAsset(props.serverBundlePath),
      memorySize: 512,
      timeout: cdk.Duration.seconds(10),
      logGroup: apiLogGroup,
      environment: {
        MONGO_URI_PARAM,
        ORIGIN_SECRET_PARAM,
      },
    })
    apiFunction.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['ssm:GetParameter'],
        resources: [this.parameterArn(MONGO_URI_PARAM), this.parameterArn(ORIGIN_SECRET_PARAM)],
      }),
    )

    const httpApi = new apigwv2.CfnApi(this, 'HttpApi', {
      name: 'hammoq-task-api',
      protocolType: 'HTTP',
    })
    const integration = new apigwv2.CfnIntegration(this, 'ApiIntegration', {
      apiId: httpApi.ref,
      integrationType: 'AWS_PROXY',
      integrationUri: apiFunction.functionArn,
      payloadFormatVersion: '2.0',
    })
    new apigwv2.CfnRoute(this, 'ApiRoute', {
      apiId: httpApi.ref,
      routeKey: 'ANY /api/{proxy+}',
      target: `integrations/${integration.ref}`,
    })
    new apigwv2.CfnStage(this, 'ApiStage', {
      apiId: httpApi.ref,
      stageName: '$default',
      autoDeploy: true,
      defaultRouteSettings: {
        throttlingRateLimit: 20,
        throttlingBurstLimit: 40,
      },
    })
    apiFunction.addPermission('HttpApiInvoke', {
      principal: new iam.ServicePrincipal('apigateway.amazonaws.com'),
      sourceArn: this.formatArn({ service: 'execute-api', resource: httpApi.ref, resourceName: '*/*/*' }),
    })

    // ── WAF (CloudFront scope, covered by the Free plan) ────────────────────
    const webAcl = new wafv2.CfnWebACL(this, 'WebAcl', {
      name: 'hammoq-task-web-acl',
      scope: 'CLOUDFRONT',
      defaultAction: { allow: {} },
      visibilityConfig: visibility('hammoqTaskWebAcl'),
      rules: [
        {
          name: 'ApiRateLimit',
          priority: 0,
          action: { block: {} },
          statement: {
            rateBasedStatement: {
              limit: 300,
              evaluationWindowSec: 300,
              aggregateKeyType: 'IP',
              scopeDownStatement: {
                byteMatchStatement: {
                  searchString: '/api/',
                  fieldToMatch: { uriPath: {} },
                  textTransformations: [{ priority: 0, type: 'NONE' }],
                  positionalConstraint: 'STARTS_WITH',
                },
              },
            },
          },
          visibilityConfig: visibility('ApiRateLimit'),
        },
        // SizeRestrictions_BODY is counted, not blocked: the app's own 16 KB limit answers with a 413
        // in the ADR-0005 error shape (ADR-0006).
        managedRule('AWSManagedRulesCommonRuleSet', 1, ['SizeRestrictions_BODY']),
        managedRule('AWSManagedRulesKnownBadInputsRuleSet', 2),
        managedRule('AWSManagedRulesAmazonIpReputationList', 3),
      ],
    })

    // ── CloudFront: /* from S3, /api/* from the HTTP API ────────────────────
    const apiDomain = cdk.Fn.select(2, cdk.Fn.split('/', httpApi.attrApiEndpoint))
    const distribution = new cloudfront.Distribution(this, 'SiteDistribution', {
      comment: 'Hammoq task manager',
      defaultRootObject: 'index.html',
      domainNames: [siteDomain],
      certificate: new acm.Certificate(this, 'SiteCertificate', {
        domainName: siteDomain,
        validation: acm.CertificateValidation.fromDns(zone),
      }),
      webAclId: webAcl.attrArn,
      minimumProtocolVersion: cloudfront.SecurityPolicyProtocol.TLS_V1_2_2021,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(siteBucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        allowedMethods: cloudfront.AllowedMethods.ALLOW_GET_HEAD,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
      },
      additionalBehaviors: {
        '/api/*': {
          origin: new origins.HttpOrigin(apiDomain, {
            protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
            customHeaders: { [ORIGIN_HEADER]: originSecretValue },
          }),
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.HTTPS_ONLY,
          allowedMethods: cloudfront.AllowedMethods.ALLOW_ALL,
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.ALL_VIEWER_EXCEPT_HOST_HEADER,
          responseHeadersPolicy: cloudfront.ResponseHeadersPolicy.SECURITY_HEADERS,
        },
      },
    })

    new route53.ARecord(this, 'SiteAlias', {
      zone,
      recordName: 'tasks',
      target: route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(distribution)),
    })

    // Uploads the client build, then invalidates /* so the new files are served at once.
    new s3deploy.BucketDeployment(this, 'DeploySite', {
      sources: [s3deploy.Source.asset(props.clientBuildPath)],
      destinationBucket: siteBucket,
      distribution,
      distributionPaths: ['/*'],
    })

    // ── Cost guard: $2 a month, alerts at 50% actual and 100% forecast ──────
    new budgets.CfnBudget(this, 'MonthlyBudget', {
      budget: {
        budgetName: 'hammoq-task-monthly',
        budgetType: 'COST',
        timeUnit: 'MONTHLY',
        budgetLimit: { amount: 2, unit: 'USD' },
      },
      notificationsWithSubscribers: [
        {
          notification: {
            notificationType: 'ACTUAL',
            comparisonOperator: 'GREATER_THAN',
            threshold: 50,
            thresholdType: 'PERCENTAGE',
          },
          subscribers: [{ subscriptionType: 'EMAIL', address: props.budgetAlertEmail }],
        },
        {
          notification: {
            notificationType: 'FORECASTED',
            comparisonOperator: 'GREATER_THAN',
            threshold: 100,
            thresholdType: 'PERCENTAGE',
          },
          subscribers: [{ subscriptionType: 'EMAIL', address: props.budgetAlertEmail }],
        },
      ],
    })

    // ── Outputs ─────────────────────────────────────────────────────────────
    new cdk.CfnOutput(this, 'SiteUrl', { value: `https://${siteDomain}` })
    new cdk.CfnOutput(this, 'DistributionId', { value: distribution.distributionId })
    new cdk.CfnOutput(this, 'DistributionArn', { value: distribution.distributionArn })
    new cdk.CfnOutput(this, 'WebAclArn', { value: webAcl.attrArn })
    new cdk.CfnOutput(this, 'RawApiUrl', { value: httpApi.attrApiEndpoint })
  }

  private parameterArn(name: string): string {
    return this.formatArn({ service: 'ssm', resource: 'parameter', resourceName: name.replace(/^\//, '') })
  }
}

function visibility(metricName: string) {
  return { cloudWatchMetricsEnabled: true, metricName, sampledRequestsEnabled: true }
}

/**
 * A managed rule group. `countRules` lists rules inside the group that should count instead of
 * taking their default action (so they are logged but not enforced by the WAF).
 */
function managedRule(name: string, priority: number, countRules: string[] = []): wafv2.CfnWebACL.RuleProperty {
  const ruleActionOverrides = countRules.map((ruleName) => ({ name: ruleName, actionToUse: { count: {} } }))
  return {
    name,
    priority,
    overrideAction: { none: {} },
    statement: {
      managedRuleGroupStatement: {
        vendorName: 'AWS',
        name,
        ...(ruleActionOverrides.length > 0 ? { ruleActionOverrides } : {}),
      },
    },
    visibilityConfig: visibility(name),
  }
}

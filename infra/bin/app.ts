#!/usr/bin/env node
/**
 * CDK entry point. Account, hosted zone, domain and budget email come from the repo's .env
 * (ENV_FILE overrides the path); variables already set in the shell win over the file.
 */
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import * as cdk from 'aws-cdk-lib'
import { loadInfraConfig } from '../lib/config'
import { HammoqStack } from '../lib/hammoq-stack'

const envFile = process.env.ENV_FILE ?? resolve(__dirname, '../../.env')
if (existsSync(envFile)) {
  process.loadEnvFile(envFile)
}

const config = loadInfraConfig(process.env)
const repoRoot = resolve(__dirname, '../..')

const app = new cdk.App()
new HammoqStack(app, 'HammoqTaskStack', {
  env: { account: config.accountId, region: 'us-east-1' },
  description: 'Hammoq task manager: S3 site, CloudFront, WAF, HTTP API and Lambda',
  hostedZoneId: config.hostedZoneId,
  zoneName: config.zoneName,
  budgetAlertEmail: config.budgetAlertEmail,
  clientBuildPath: resolve(repoRoot, 'client/dist'),
  serverBundlePath: resolve(repoRoot, 'server/dist'),
})

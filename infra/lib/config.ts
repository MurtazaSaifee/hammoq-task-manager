/** Values the stack needs from the environment (the repo's .env, written by scripts/setup-aws.sh). */
export interface InfraConfig {
  accountId: string
  hostedZoneId: string
  zoneName: string
  budgetAlertEmail: string
}

const REQUIRED = ['AWS_ACCOUNT_ID', 'HOSTED_ZONE_ID', 'DOMAIN_NAME', 'BUDGET_ALERT_EMAIL'] as const

export function loadInfraConfig(env: Record<string, string | undefined>): InfraConfig {
  const missing = REQUIRED.filter((key) => !env[key])
  if (missing.length > 0) {
    throw new Error(
      `Missing ${missing.join(', ')}. Set them in the repo's .env (run scripts/setup-aws.sh, then add BUDGET_ALERT_EMAIL).`,
    )
  }
  return {
    accountId: env.AWS_ACCOUNT_ID!,
    hostedZoneId: env.HOSTED_ZONE_ID!,
    zoneName: env.DOMAIN_NAME!,
    budgetAlertEmail: env.BUDGET_ALERT_EMAIL!,
  }
}

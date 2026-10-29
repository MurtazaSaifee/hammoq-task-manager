import { describe, expect, it } from 'vitest'
import { loadInfraConfig } from '../lib/config'

const complete = {
  AWS_ACCOUNT_ID: '123456789012',
  HOSTED_ZONE_ID: 'Z0TESTZONE',
  DOMAIN_NAME: 'murtazasaifee.com',
  BUDGET_ALERT_EMAIL: 'owner@example.com',
}

describe('loadInfraConfig', () => {
  it('reads the account, zone, domain and budget email from the environment', () => {
    expect(loadInfraConfig(complete)).toEqual({
      accountId: '123456789012',
      hostedZoneId: 'Z0TESTZONE',
      zoneName: 'murtazasaifee.com',
      budgetAlertEmail: 'owner@example.com',
    })
  })

  it('names every missing value and points at the setup', () => {
    const { BUDGET_ALERT_EMAIL: _omit, HOSTED_ZONE_ID: _alsoOmit, ...partial } = complete

    expect(() => loadInfraConfig(partial)).toThrow(/HOSTED_ZONE_ID.*BUDGET_ALERT_EMAIL|BUDGET_ALERT_EMAIL.*HOSTED_ZONE_ID/)
  })
})

import { GetParameterCommand, SSMClient } from '@aws-sdk/client-ssm'

/** Names of the SSM SecureString parameters the Lambda reads (set by the CDK stack). */
export interface SecretNames {
  mongoUri: string
  originSecret: string
}

export interface RuntimeSecrets {
  mongoUri: string
  originSecret: string
}

/** Returns the decrypted value of an SSM parameter, or undefined when it does not exist. */
export type ReadParameter = (name: string) => Promise<string | undefined>

export function ssmParameterReader(client: SSMClient = new SSMClient({})): ReadParameter {
  return async (name) => {
    const out = await client.send(new GetParameterCommand({ Name: name, WithDecryption: true }))
    return out.Parameter?.Value
  }
}

/**
 * Reads both secrets. Throws, naming the parameter, when one is missing or empty; the handler
 * turns that into the generic 500 and retries on the next request.
 */
export async function loadSecrets(names: SecretNames, read: ReadParameter): Promise<RuntimeSecrets> {
  const [mongoUri, originSecret] = await Promise.all([required(read, names.mongoUri), required(read, names.originSecret)])
  return { mongoUri, originSecret }
}

async function required(read: ReadParameter, name: string): Promise<string> {
  const value = await read(name)
  if (!value) throw new Error(`SSM parameter ${name} is missing or empty`)
  return value
}

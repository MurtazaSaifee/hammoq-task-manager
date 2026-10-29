import { GetParameterCommand, ParameterNotFound, SSMClient } from '@aws-sdk/client-ssm'

/** Returns the decrypted value of an SSM parameter, or undefined when the parameter does not exist. */
export type ReadParameter = (name: string) => Promise<string | undefined>

/**
 * Reads SSM SecureString parameters. A missing parameter is reported as undefined (SSM throws
 * ParameterNotFound for it), so the caller can say which one is missing. Any other failure, such as
 * AccessDenied, propagates unchanged.
 */
export function ssmParameterReader(client: SSMClient = new SSMClient({})): ReadParameter {
  return async (name) => {
    try {
      const out = await client.send(new GetParameterCommand({ Name: name, WithDecryption: true }))
      return out.Parameter?.Value
    } catch (err) {
      if (err instanceof ParameterNotFound) return undefined
      throw err
    }
  }
}

/**
 * Reads a required parameter. Throws, naming the parameter, when it is missing or empty; the Lambda
 * handler turns that into the generic 500 and retries on the next request.
 */
export async function requiredParameter(read: ReadParameter, name: string): Promise<string> {
  const value = await read(name)
  if (!value) throw new Error(`SSM parameter ${name} is missing or empty`)
  return value
}

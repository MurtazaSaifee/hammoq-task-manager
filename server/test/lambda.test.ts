import express from 'express'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLambdaHandler } from '../src/lambda/handler'
import { loadSecrets, type ReadParameter } from '../src/lambda/secrets'

/** A minimal API Gateway HTTP API (payload format 2.0) event. */
function httpApiEvent(method: string, path: string) {
  return {
    version: '2.0',
    routeKey: `${method} ${path}`,
    rawPath: path,
    rawQueryString: '',
    headers: { host: 'tasks.example.com' },
    isBase64Encoded: false,
    requestContext: {
      accountId: '123456789012',
      apiId: 'test',
      domainName: 'test.execute-api.us-east-1.amazonaws.com',
      domainPrefix: 'test',
      requestId: 'req-1',
      routeKey: `${method} ${path}`,
      stage: '$default',
      time: '01/Jan/2026:00:00:00 +0000',
      timeEpoch: 0,
      http: { method, path, protocol: 'HTTP/1.1', sourceIp: '127.0.0.1', userAgent: 'vitest' },
    },
  }
}

function pingApp() {
  const app = express()
  app.get('/api/ping', (_req, res) => {
    res.json({ ok: true })
  })
  return app
}

describe('Lambda handler', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('answers through the app once it is ready', async () => {
    const handler = createLambdaHandler(async () => pingApp())

    const response = (await handler(httpApiEvent('GET', '/api/ping'), {})) as {
      statusCode: number
      body: string
    }

    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.body)).toEqual({ ok: true })
  })

  it('returns the generic 500 JSON instead of throwing when the app cannot start', async () => {
    const handler = createLambdaHandler(async () => {
      throw new Error('SSM parameter /hammoq-task/mongo-uri is missing or empty')
    })

    const response = (await handler(httpApiEvent('GET', '/api/tasks'), {})) as {
      statusCode: number
      headers: Record<string, string>
      body: string
    }

    expect(response.statusCode).toBe(500)
    expect(response.headers['content-type']).toContain('application/json')
    expect(JSON.parse(response.body)).toEqual({
      error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' },
    })
    expect(response.body).not.toContain('mongo-uri')
  })

  it('builds the app once per cold start and reuses it', async () => {
    const build = vi.fn(async () => pingApp())
    const handler = createLambdaHandler(build)

    await handler(httpApiEvent('GET', '/api/ping'), {})
    await handler(httpApiEvent('GET', '/api/ping'), {})

    expect(build).toHaveBeenCalledTimes(1)
  })

  it('retries initialisation after a failure instead of caching it', async () => {
    const build = vi
      .fn<() => Promise<express.Express>>()
      .mockRejectedValueOnce(new Error('SSM unavailable'))
      .mockImplementation(async () => pingApp())
    const handler = createLambdaHandler(build)

    const first = (await handler(httpApiEvent('GET', '/api/ping'), {})) as { statusCode: number }
    const second = (await handler(httpApiEvent('GET', '/api/ping'), {})) as { statusCode: number }

    expect(first.statusCode).toBe(500)
    expect(second.statusCode).toBe(200)
    expect(build).toHaveBeenCalledTimes(2)
  })
})

describe('loadSecrets', () => {
  it('reads the Mongo URI and origin secret by name', async () => {
    const read = vi.fn<ReadParameter>(async (name) =>
      ({ '/hammoq-task/mongo-uri': 'mongodb://example', '/hammoq-task/origin-secret': 'abc' })[name],
    )

    const secrets = await loadSecrets(
      { mongoUri: '/hammoq-task/mongo-uri', originSecret: '/hammoq-task/origin-secret' },
      read,
    )

    expect(secrets).toEqual({ mongoUri: 'mongodb://example', originSecret: 'abc' })
    expect(read).toHaveBeenCalledWith('/hammoq-task/mongo-uri')
    expect(read).toHaveBeenCalledWith('/hammoq-task/origin-secret')
  })

  it('fails and names the parameter when a value is missing', async () => {
    const read: ReadParameter = async (name) => (name === '/hammoq-task/origin-secret' ? 'abc' : undefined)

    await expect(
      loadSecrets({ mongoUri: '/hammoq-task/mongo-uri', originSecret: '/hammoq-task/origin-secret' }, read),
    ).rejects.toThrow('/hammoq-task/mongo-uri')
  })
})

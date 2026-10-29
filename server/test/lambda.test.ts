import express from 'express'
import { ParameterNotFound, SSMClient } from '@aws-sdk/client-ssm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createLambdaHandler } from '../src/lambda/handler'
import { requiredParameter, ssmParameterReader, type ReadParameter } from '../src/lambda/secrets'

const SECRET = 'origin-secret-value'

/** A minimal API Gateway HTTP API (payload format 2.0) event. */
function httpApiEvent(method: string, path: string, headers: Record<string, string> = {}) {
  return {
    version: '2.0',
    routeKey: `${method} ${path}`,
    rawPath: path,
    rawQueryString: '',
    headers: { host: 'tasks.example.com', ...headers },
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

/** The request as CloudFront sends it: the origin header carries the shared secret. */
const viaCloudFront = (method: string, path: string) =>
  httpApiEvent(method, path, { 'x-origin-verify': SECRET })

function pingApp() {
  const app = express()
  app.get('/api/ping', (_req, res) => {
    res.json({ ok: true })
  })
  return app
}

type Response = { statusCode: number; headers: Record<string, string>; body: string }

describe('Lambda handler', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('answers through the app once it is ready', async () => {
    const handler = createLambdaHandler({ loadOriginSecret: async () => SECRET, buildApp: async () => pingApp() })

    const response = (await handler(viaCloudFront('GET', '/api/ping'), {})) as Response

    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.body)).toEqual({ ok: true })
  })

  describe('origin check (ADR-0006)', () => {
    it('returns 403 FORBIDDEN without building the app when the origin header is missing', async () => {
      const buildApp = vi.fn(async () => pingApp())
      const handler = createLambdaHandler({ loadOriginSecret: async () => SECRET, buildApp })

      const response = (await handler(httpApiEvent('GET', '/api/ping'), {})) as Response

      expect(response.statusCode).toBe(403)
      expect(JSON.parse(response.body)).toEqual({ error: { code: 'FORBIDDEN', message: 'Forbidden' } })
      expect(buildApp).not.toHaveBeenCalled()
    })

    it('returns 403 when the origin header has the wrong value', async () => {
      const buildApp = vi.fn(async () => pingApp())
      const handler = createLambdaHandler({ loadOriginSecret: async () => SECRET, buildApp })

      const response = (await handler(
        httpApiEvent('GET', '/api/ping', { 'x-origin-verify': 'guess' }),
        {},
      )) as Response

      expect(response.statusCode).toBe(403)
      expect(buildApp).not.toHaveBeenCalled()
    })

    it('finds the origin header whatever the case of its name', async () => {
      const handler = createLambdaHandler({ loadOriginSecret: async () => SECRET, buildApp: async () => pingApp() })

      const response = (await handler(
        httpApiEvent('GET', '/api/ping', { 'X-Origin-Verify': SECRET }),
        {},
      )) as Response

      expect(response.statusCode).toBe(200)
    })

    it('returns 403, not 500, for a raw execute-api request even when Mongo cannot be reached', async () => {
      const buildApp = vi.fn(async () => {
        throw new Error('SSM parameter /hammoq-task/mongo-uri is missing or empty')
      })
      const handler = createLambdaHandler({ loadOriginSecret: async () => SECRET, buildApp })

      const response = (await handler(httpApiEvent('GET', '/api/tasks'), {})) as Response

      expect(response.statusCode).toBe(403)
      expect(JSON.parse(response.body)).toEqual({ error: { code: 'FORBIDDEN', message: 'Forbidden' } })
      expect(buildApp).not.toHaveBeenCalled()
    })

    it('returns the generic 500 and never builds the app when the origin secret cannot be loaded', async () => {
      const buildApp = vi.fn(async () => pingApp())
      const handler = createLambdaHandler({
        loadOriginSecret: async () => {
          throw new Error('SSM parameter /hammoq-task/origin-secret is missing or empty')
        },
        buildApp,
      })

      const response = (await handler(viaCloudFront('GET', '/api/ping'), {})) as Response

      expect(response.statusCode).toBe(500)
      expect(response.body).not.toContain('origin-secret')
      expect(buildApp).not.toHaveBeenCalled()
    })

    it('reads the origin secret once and reuses it on warm invocations', async () => {
      const loadOriginSecret = vi.fn(async () => SECRET)
      const handler = createLambdaHandler({ loadOriginSecret, buildApp: async () => pingApp() })

      await handler(viaCloudFront('GET', '/api/ping'), {})
      await handler(viaCloudFront('GET', '/api/ping'), {})

      expect(loadOriginSecret).toHaveBeenCalledTimes(1)
    })

    it('retries loading the origin secret after a failure instead of caching it', async () => {
      const loadOriginSecret = vi
        .fn<() => Promise<string>>()
        .mockRejectedValueOnce(new Error('SSM unavailable'))
        .mockImplementation(async () => SECRET)
      const handler = createLambdaHandler({ loadOriginSecret, buildApp: async () => pingApp() })

      const first = (await handler(viaCloudFront('GET', '/api/ping'), {})) as Response
      const second = (await handler(viaCloudFront('GET', '/api/ping'), {})) as Response

      expect(first.statusCode).toBe(500)
      expect(second.statusCode).toBe(200)
    })
  })

  it('returns the generic 500 JSON instead of throwing when the app cannot start', async () => {
    const handler = createLambdaHandler({
      loadOriginSecret: async () => SECRET,
      buildApp: async () => {
        throw new Error('SSM parameter /hammoq-task/mongo-uri is missing or empty')
      },
    })

    const response = (await handler(viaCloudFront('GET', '/api/tasks'), {})) as Response

    expect(response.statusCode).toBe(500)
    expect(response.headers['content-type']).toContain('application/json')
    expect(JSON.parse(response.body)).toEqual({
      error: { code: 'INTERNAL', message: 'Something went wrong. Please try again.' },
    })
    expect(response.body).not.toContain('mongo-uri')
  })

  it('builds the app once per cold start, passing it the origin secret', async () => {
    const buildApp = vi.fn(async (_secret: string) => pingApp())
    const handler = createLambdaHandler({ loadOriginSecret: async () => SECRET, buildApp })

    await handler(viaCloudFront('GET', '/api/ping'), {})
    await handler(viaCloudFront('GET', '/api/ping'), {})

    expect(buildApp).toHaveBeenCalledTimes(1)
    expect(buildApp).toHaveBeenCalledWith(SECRET)
  })

  it('retries initialisation after a failure instead of caching it', async () => {
    const buildApp = vi
      .fn<(secret: string) => Promise<express.Express>>()
      .mockRejectedValueOnce(new Error('SSM unavailable'))
      .mockImplementation(async () => pingApp())
    const handler = createLambdaHandler({ loadOriginSecret: async () => SECRET, buildApp })

    const first = (await handler(viaCloudFront('GET', '/api/ping'), {})) as { statusCode: number }
    const second = (await handler(viaCloudFront('GET', '/api/ping'), {})) as { statusCode: number }

    expect(first.statusCode).toBe(500)
    expect(second.statusCode).toBe(200)
    expect(buildApp).toHaveBeenCalledTimes(2)
  })
})

describe('requiredParameter', () => {
  it('returns the value of a present parameter', async () => {
    const read = vi.fn<ReadParameter>(async (name) => (name === '/hammoq-task/mongo-uri' ? 'mongodb://example' : undefined))

    await expect(requiredParameter(read, '/hammoq-task/mongo-uri')).resolves.toBe('mongodb://example')
    expect(read).toHaveBeenCalledWith('/hammoq-task/mongo-uri')
  })

  it('fails and names the parameter when it is missing or empty', async () => {
    await expect(requiredParameter(async () => undefined, '/hammoq-task/mongo-uri')).rejects.toThrow(
      '/hammoq-task/mongo-uri is missing or empty',
    )
    await expect(requiredParameter(async () => '', '/hammoq-task/mongo-uri')).rejects.toThrow(
      '/hammoq-task/mongo-uri is missing or empty',
    )
  })
})

describe('ssmParameterReader', () => {
  /** A stand-in SSM client whose GetParameter call fails with the given error. */
  function clientFailingWith(error: unknown): SSMClient {
    return { send: vi.fn(async () => Promise.reject(error)) } as unknown as SSMClient
  }

  it('returns undefined for a parameter that does not exist, so the caller can report it clearly', async () => {
    const notFound = new ParameterNotFound({ message: 'Parameter not found', $metadata: {} })
    const read = ssmParameterReader(clientFailingWith(notFound))

    await expect(read('/hammoq-task/mongo-uri')).resolves.toBeUndefined()
  })

  it('rethrows any other SSM failure', async () => {
    const read = ssmParameterReader(clientFailingWith(new Error('AccessDenied')))

    await expect(read('/hammoq-task/mongo-uri')).rejects.toThrow('AccessDenied')
  })
})

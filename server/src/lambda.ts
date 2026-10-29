/**
 * Lambda entry point (bundled to dist/lambda.mjs). Not used by local dev or tests.
 *
 * Secrets come from SSM SecureString parameters whose names the CDK stack passes in as env vars.
 * The origin secret is read first and checked on every request (ADR-0006). The Mongo URI is read
 * and the connection opened only once a request has passed that check, once per cold start.
 */
import mongoose from 'mongoose'
import { createApp } from './app'
import { createLambdaHandler } from './lambda/handler'
import { requiredParameter, ssmParameterReader } from './lambda/secrets'
import { createTaskService } from './tasks/service'

const names = {
  mongoUri: process.env.MONGO_URI_PARAM ?? '/hammoq-task/mongo-uri',
  originSecret: process.env.ORIGIN_SECRET_PARAM ?? '/hammoq-task/origin-secret',
}
const readParameter = ssmParameterReader()

export const handler = createLambdaHandler({
  loadOriginSecret: () => requiredParameter(readParameter, names.originSecret),

  buildApp: async (originSecret) => {
    const mongoUri = await requiredParameter(readParameter, names.mongoUri)

    const connection = mongoose.createConnection(mongoUri, { serverSelectionTimeoutMS: 5000 })
    try {
      await connection.asPromise()
    } catch (err) {
      await connection.close().catch(() => {})
      throw err
    }

    return createApp({
      secureCookie: true,
      tasks: createTaskService(connection),
      originSecret,
    })
  },
})

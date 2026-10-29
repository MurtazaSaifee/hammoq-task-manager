/**
 * Lambda entry point (bundled to dist/lambda.mjs). Not used by local dev or tests.
 *
 * Secrets come from SSM SecureString parameters whose names the CDK stack passes in as env vars.
 * Everything is loaded and connected once per cold start, then reused by warm invocations.
 */
import mongoose from 'mongoose'
import { createApp } from './app'
import { createLambdaHandler } from './lambda/handler'
import { loadSecrets, ssmParameterReader } from './lambda/secrets'
import { createTaskService } from './tasks/service'

const names = {
  mongoUri: process.env.MONGO_URI_PARAM ?? '/hammoq-task/mongo-uri',
  originSecret: process.env.ORIGIN_SECRET_PARAM ?? '/hammoq-task/origin-secret',
}
const readParameter = ssmParameterReader()

export const handler = createLambdaHandler(async () => {
  const secrets = await loadSecrets(names, readParameter)

  const connection = mongoose.createConnection(secrets.mongoUri, { serverSelectionTimeoutMS: 5000 })
  try {
    await connection.asPromise()
  } catch (err) {
    await connection.close().catch(() => {})
    throw err
  }

  return createApp({
    secureCookie: true,
    tasks: createTaskService(connection),
    originSecret: secrets.originSecret,
  })
})

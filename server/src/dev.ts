/**
 * Local development entry point. Not part of the Lambda bundle.
 *
 * - MONGO_URI set: connects to that MongoDB (it must be a replica set once transactions arrive).
 * - MONGO_URI unset: starts an in-memory MongoDB replica set. Data is lost on restart.
 * - PORT defaults to 3001; the Vite dev server proxies /api to it.
 */
import mongoose from 'mongoose'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { createApp } from './app'
import { createTaskService } from './tasks/service'

const port = Number(process.env.PORT ?? 3001)

async function main() {
  let uri = process.env.MONGO_URI
  if (!uri) {
    const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
    uri = replSet.getUri()
    console.log(`No MONGO_URI set, using in-memory MongoDB at ${uri}`)
  }

  const connection = await mongoose.createConnection(uri).asPromise()
  const app = createApp({
    secureCookie: false, // plain HTTP locally
    tasks: createTaskService(connection),
  })

  app.listen(port, () => {
    console.log(`API listening on http://localhost:${port}`)
  })
}

main().catch((err) => {
  console.error('Failed to start the API', err)
  process.exit(1)
})

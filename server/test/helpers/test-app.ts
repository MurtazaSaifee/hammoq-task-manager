import type { Express } from 'express'
import mongoose, { type Model } from 'mongoose'
import request from 'supertest'
import { MongoMemoryReplSet } from 'mongodb-memory-server'
import { createApp, type AppConfig } from '../../src/app'
import { createTaskService, type TaskService } from '../../src/tasks/service'
import { taskModel, type TaskRecord } from '../../src/tasks/model'

/**
 * API test seam: the real Express app wired to a real (in-memory) MongoDB replica set.
 * Tests drive it only through HTTP, via Supertest. One harness per test file.
 */
export interface TestHarness {
  app: Express
  /**
   * The Task model on the harness connection. Tests use it only to force a failure inside a
   * write (for example `vi.spyOn(model, 'create')`); assertions still go through HTTP.
   */
  model: Model<TaskRecord>
  /** Removes every task, so each test starts from an empty database. */
  reset(): Promise<void>
  /**
   * Sets a task's rank directly. Racing creates can leave two tasks with the same rank, which the
   * API cannot produce on demand, so tie tests arrange it here and assert through HTTP.
   */
  setRank(taskId: string, rank: string): Promise<void>
  stop(): Promise<void>
}

export interface HarnessOptions {
  /** Defaults to false so the Secure cookie flag is off over plain HTTP in tests. */
  secureCookie?: boolean
  /** Lets a test replace a collaborator, for example to simulate a database failure. */
  wrapService?: (real: TaskService) => TaskService
  /** Overrides the active-task cap, so cap tests don't create 500 tasks. Defaults to the real 500. */
  activeTaskLimit?: number
  /** Turns on origin verification (ADR-0006). Omitted means the check is skipped, as in local dev. */
  originSecret?: string
  /** Rate limiting configuration. Defaults to false in test harnesses so cap tests can send 500 writes. */
  rateLimit?: AppConfig['rateLimit']
}

export async function startTestHarness(options: HarnessOptions = {}): Promise<TestHarness> {
  const replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } })
  const connection = await mongoose.createConnection(replSet.getUri()).asPromise()
  const real = createTaskService(connection, { activeTaskLimit: options.activeTaskLimit })
  const tasks = options.wrapService ? options.wrapService(real) : real
  const config: AppConfig = {
    secureCookie: options.secureCookie ?? false,
    tasks,
    originSecret: options.originSecret,
    rateLimit: options.rateLimit ?? false,
  }
  const app = createApp(config)

  const model = taskModel(connection)
  return {
    app,
    model,
    async reset() {
      await model.deleteMany({})
    },
    async setRank(taskId, rank) {
      await model.updateOne({ _id: taskId }, { $set: { rank } })
    },
    async stop() {
      await connection.close()
      await replSet.stop()
    },
  }
}

/** A separate browser: Supertest agents keep their own cookie jar, so each agent is one owner. */
export function browserFor(app: Express) {
  return request.agent(app)
}

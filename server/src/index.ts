// Public surface of the API package. The Lambda entry (lambda.ts) builds the app with createApp.
export { createApp, type AppConfig } from './app'
export { createTaskService, type TaskService } from './tasks/service'
export { AppError } from './errors'

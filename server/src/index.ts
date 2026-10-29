// Public surface of the API package. The Lambda entry (ticket 08) wraps createApp.
export { createApp, type AppConfig } from './app'
export { createTaskService, type TaskService } from './tasks/service'
export { AppError } from './errors'

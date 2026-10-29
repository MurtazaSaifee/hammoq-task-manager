import {
  apiErrorBodySchema,
  taskMoveResponseSchema,
  taskResponseSchema,
  taskUpdateResponseSchema,
  tasksResponseSchema,
  type Task,
  type TaskDraft,
  type TaskMove,
  type TaskMoveResponse,
  type TaskPatch,
  type TaskUpdateResponse,
  type TaskView,
} from '@task-manager/shared'

export const GENERIC_ERROR_MESSAGE = 'Something went wrong. Please try again.'

/** A failed request, with the ADR-0005 code and a message that is safe to show. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

/** The one place the client talks to the API. Every response is parsed with the shared schemas. */
async function request(
  path: string,
  init?: { method: 'POST' | 'PATCH' | 'DELETE'; body?: unknown },
): Promise<unknown> {
  const url = new URL(path, window.location.origin)
  const hasBody = init?.body !== undefined
  const res = await fetch(url, {
    method: init?.method ?? 'GET',
    headers: hasBody ? { 'Content-Type': 'application/json' } : undefined,
    body: hasBody ? JSON.stringify(init.body) : undefined,
    credentials: 'same-origin',
  })
  const body: unknown = await res.json().catch(() => undefined)

  if (!res.ok) {
    const parsed = apiErrorBodySchema.safeParse(body)
    if (parsed.success) {
      throw new ApiError(res.status, parsed.data.error.code, parsed.data.error.message, parsed.data.error.details)
    }
    throw new ApiError(res.status, 'INTERNAL', GENERIC_ERROR_MESSAGE)
  }
  return body
}

/** Lists one view: the board, the Archive or the Trash (ticket 05). */
export async function fetchTasks(view: TaskView): Promise<Task[]> {
  const body = await request(`/api/tasks?view=${view}`)
  return tasksResponseSchema.parse(body).tasks
}

export async function fetchBoard(): Promise<Task[]> {
  return fetchTasks('board')
}

export async function createTask(draft: TaskDraft): Promise<Task> {
  const body = await request('/api/tasks', { method: 'POST', body: draft })
  return taskResponseSchema.parse(body).task
}

export async function moveTask(taskId: string, move: TaskMove): Promise<TaskMoveResponse> {
  const body = await request(`/api/tasks/${encodeURIComponent(taskId)}/move`, { method: 'POST', body: move })
  return taskMoveResponseSchema.parse(body)
}

/**
 * Saves a task. `patch.version` is the version this client read; a stale one gets a CONFLICT.
 * Moving a repeating task into Done also returns the occurrence it spawned (ticket 04).
 */
export async function updateTask(id: string, patch: TaskPatch): Promise<TaskUpdateResponse> {
  const body = await request(`/api/tasks/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch })
  return taskUpdateResponseSchema.parse(body)
}

/** Each lifecycle call returns the task as it now is. */
async function taskAction(path: string, method: 'POST' | 'DELETE'): Promise<Task> {
  const body = await request(path, { method })
  return taskResponseSchema.parse(body).task
}

const taskPath = (id: string, suffix = '') => `/api/tasks/${encodeURIComponent(id)}${suffix}`

export const archiveTask = (id: string) => taskAction(taskPath(id, '/archive'), 'POST')
export const unarchiveTask = (id: string) => taskAction(taskPath(id, '/unarchive'), 'POST')
export const trashTask = (id: string) => taskAction(taskPath(id), 'DELETE')
export const restoreTask = (id: string) => taskAction(taskPath(id, '/restore'), 'POST')

/** Archives every done task. Returns them in board order, so Undo can put them back in order. */
export async function archiveDoneTasks(): Promise<Task[]> {
  const body = await request('/api/tasks/archive-done', { method: 'POST' })
  return tasksResponseSchema.parse(body).tasks
}

/** Removes a task from the Trash for good. Only works on a task that is in the Trash. */
export async function deleteTaskForever(id: string): Promise<void> {
  await request(taskPath(id, '/permanent'), { method: 'DELETE' })
}

/** True when the server refused a save because the task changed since it was read (ADR-0005). */
export function isConflict(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'CONFLICT'
}

/** Message to show for any failed call. Network failures get the generic message. */
export function errorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : GENERIC_ERROR_MESSAGE
}

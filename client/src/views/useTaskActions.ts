import { useQueryClient } from '@tanstack/react-query'
import type { Task } from '@task-manager/shared'
import {
  archiveDoneTasks,
  archiveTask,
  deleteTaskForever,
  errorMessage,
  restoreTask,
  trashTask,
  unarchiveTask,
} from '../api/client'
import { useToast } from '../ui/Toaster'

/**
 * Archive, delete and restore (ticket 05). Each action saves through the API, then refetches every task
 * view so the board, the counts and any open Archive or Trash list agree. Archive, Archive all and Delete
 * show an Undo toast. A failure shows an error toast instead of throwing.
 */
export function useTaskActions() {
  const queryClient = useQueryClient()
  const toast = useToast()

  async function attempt(work: () => Promise<void>) {
    try {
      await work()
    } catch (error) {
      toast.show({ text: errorMessage(error), tone: 'error' })
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['tasks'] })
    }
  }

  return {
    archive(task: Task) {
      return attempt(async () => {
        await archiveTask(task.id)
        toast.show({
          text: `Archived "${task.title}"`,
          action: { label: 'Undo', run: () => attempt(() => unarchiveTask(task.id).then(() => undefined)) },
        })
      })
    },

    /** Archives every done task. Undo unarchives them last-first, so each lands back on top in its order. */
    archiveDone() {
      return attempt(async () => {
        const archived = await archiveDoneTasks()
        if (archived.length === 0) return
        toast.show({
          text: archived.length === 1 ? 'Archived 1 done task' : `Archived ${archived.length} done tasks`,
          action: {
            label: 'Undo',
            run: () =>
              attempt(async () => {
                for (const task of [...archived].reverse()) await unarchiveTask(task.id)
              }),
          },
        })
      })
    },

    trash(task: Task) {
      return attempt(async () => {
        await trashTask(task.id)
        toast.show({
          text: `Deleted "${task.title}"`,
          action: { label: 'Undo', run: () => attempt(() => restoreTask(task.id).then(() => undefined)) },
        })
      })
    },

    unarchive(task: Task) {
      return attempt(() => unarchiveTask(task.id).then(() => undefined))
    },

    restore(task: Task) {
      return attempt(() => restoreTask(task.id).then(() => undefined))
    },

    deleteForever(task: Task) {
      return attempt(() => deleteTaskForever(task.id))
    },
  }
}

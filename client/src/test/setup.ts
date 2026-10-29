import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach, beforeAll } from 'vitest'
import { fakeApi, mswServer } from './msw'

// Unhandled requests fail the test, so a missing fake handler is never silently ignored.
beforeAll(() => mswServer.listen({ onUnhandledRequest: 'error' }))

afterEach(() => {
  cleanup()
  mswServer.resetHandlers()
  fakeApi.reset()
  // The open task lives in the URL (?task=), so each test starts from a clean address.
  window.history.replaceState(null, '', '/')
})

afterAll(() => mswServer.close())

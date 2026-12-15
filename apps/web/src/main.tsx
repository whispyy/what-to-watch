import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App.tsx'
import { isAuthError } from './api/client.ts'
import { queryKeys } from './api/queries.ts'

const container = document.getElementById('root')
if (!container) throw new Error('#root element missing from index.html')

// Any 401 from an authenticated call (revoked token, expired session) sends the user back to sign-in.
const onError = (error: unknown) => {
  if (isAuthError(error)) queryClient.setQueryData(queryKeys.session, null)
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({
    onError: (error) => {
      // A wrong password is a 401 too, but there is no session to drop.
      if (!(error instanceof Error && 'code' in error && error.code === 'invalid_credentials'))
        onError(error)
    },
  }),
  defaultOptions: {
    queries: { retry: (count, error) => !isAuthError(error) && count < 2 },
  },
})

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)

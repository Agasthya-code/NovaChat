import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { ErrorBoundary } from './components/ErrorBoundary'
import { watchForErrors } from './lib/reportError'

// One code base, two websites. The build keeps only one of these lines, so the chat website
// contains no part of the admin portal.
const Site = __ADMIN_SITE__ ? lazy(() => import('./admin/AdminApp')) : lazy(() => import('./App'))
const place = __ADMIN_SITE__ ? 'admin website' : 'chat website'
watchForErrors(place)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary place={place}>
      <Suspense><Site /></Suspense>
    </ErrorBoundary>
  </StrictMode>,
)

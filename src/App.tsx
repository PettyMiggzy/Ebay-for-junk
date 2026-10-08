import { Link, Navigate, Route, Routes } from 'react-router-dom'
import Layout, { Splash } from './components/Layout'
import { useApp } from './lib/store'
import { useSeo } from './lib/seo'
import { lazy, Suspense } from 'react'
import Welcome from './pages/Welcome'
const Browse = lazy(() => import('./pages/Browse'))
const JobDetail = lazy(() => import('./pages/JobDetail'))
const Post = lazy(() => import('./pages/Post'))
const MyListing = lazy(() => import('./pages/MyListing'))
const Dashboard = lazy(() => import('./pages/Dashboard'))
const Pricing = lazy(() => import('./pages/Pricing'))
const Account = lazy(() => import('./pages/Account'))
const Haulers = lazy(() => import('./pages/Haulers'))
const HaulerProfile = lazy(() => import('./pages/Haulers').then((m) => ({ default: m.HaulerProfile })))
const Terms = lazy(() => import('./pages/Legal').then((m) => ({ default: m.Terms })))
const Privacy = lazy(() => import('./pages/Legal').then((m) => ({ default: m.Privacy })))
const Dumpsters = lazy(() => import('./pages/Dumpsters'))
const DumpsterProfile = lazy(() => import('./pages/Dumpsters').then((m) => ({ default: m.DumpsterProfile })))
const City = lazy(() => import('./pages/City'))

function Gate({ children }: { children: React.ReactNode }) {
  const { profile } = useApp()
  return profile ? <>{children}</> : <Welcome />
}

function NotFound() {
  useSeo('Page not found', 'That page could not be found.', { noindex: true })
  return <div className="card empty"><h3 className="stencil">Dead end</h3><p className="dim">That page got hauled away.</p><Link className="btn" to="/">Back to jobs</Link></div>
}

export default function App() {
  return (
    <>
      <Splash />
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Gate><HomeRoute /></Gate>} />
          <Route path="job/:id" element={<Gate><JobDetail /></Gate>} />
          <Route path="post" element={<Gate><Post /></Gate>} />
          <Route path="my/:id" element={<Gate><MyListing /></Gate>} />
          <Route path="dashboard" element={<Gate><Dashboard /></Gate>} />
          <Route path="account" element={<Gate><Account /></Gate>} />
          <Route path="haulers" element={<Haulers />} />
          <Route path="hauler/:id" element={<HaulerProfile />} />
          <Route path="pricing" element={<Pricing />} />
          <Route path="dumpsters" element={<Dumpsters />} />
          <Route path="dumpsters/:id" element={<DumpsterProfile />} />
          <Route path="junk-removal/:slug" element={<City />} />
          <Route path="terms" element={<Terms />} />
          <Route path="privacy" element={<Privacy />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </>
  )
}

function HomeRoute() {
  const { profile, state } = useApp()
  if (profile!.role === 'hauler') return <Browse />
  if (profile!.role === 'dumpster') return <Navigate to="/dashboard" replace />
  const hasJobs = state.listings.some((l) => l.ownerId === profile!.id)
  return <Navigate to={hasJobs ? '/dashboard' : '/post'} replace />
}

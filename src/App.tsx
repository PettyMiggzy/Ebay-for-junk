import { Link, Navigate, Route, Routes } from 'react-router-dom'
import Layout, { Splash } from './components/Layout'
import { useApp } from './lib/store'
import Welcome from './pages/Welcome'
import Browse from './pages/Browse'
import JobDetail from './pages/JobDetail'
import Post from './pages/Post'
import MyListing from './pages/MyListing'
import Dashboard from './pages/Dashboard'
import Pricing from './pages/Pricing'
import Account from './pages/Account'
import Haulers, { HaulerProfile } from './pages/Haulers'
import { Privacy, Terms } from './pages/Legal'

function Gate({ children }: { children: React.ReactNode }) {
  const { profile } = useApp()
  return profile ? <>{children}</> : <Welcome />
}

function NotFound() {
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
  const hasJobs = state.listings.some((l) => l.ownerId === profile!.id)
  return <Navigate to={hasJobs ? '/dashboard' : '/post'} replace />
}

import { Link, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import { REMOTE } from './lib/api'
import { useSeo } from './lib/seo'
import { lazy, Suspense } from 'react'
import Welcome from './pages/Welcome'
import SignIn from './pages/SignIn'
import DumpOptions from './pages/DumpOptions'
import { ResetPassword, VerifyEmail } from './pages/AuthLinks'
import Home from './pages/Home'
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
const DeleteAccountHelp = lazy(() => import('./pages/Legal').then((m) => ({ default: m.DeleteAccountHelp })))
const Dumpsters = lazy(() => import('./pages/Dumpsters'))
const DumpsterProfile = lazy(() => import('./pages/Dumpsters').then((m) => ({ default: m.DumpsterProfile })))
const City = lazy(() => import('./pages/City'))
const ForHaulers = lazy(() => import('./pages/ForHaulers'))
const GetBids = lazy(() => import('./pages/GetBids'))

function NotFound() {
  useSeo('Page not found', 'That page could not be found.', { noindex: true })
  return <div className="card empty"><h3 className="stencil">Dead end</h3><p className="dim">That page got hauled away.</p><Link className="btn" to="/">Back to jobs</Link></div>
}

export default function App() {
  return (
    <>
      <Routes>
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="jobs" element={<Browse />} />
          <Route path="join" element={REMOTE ? <SignIn /> : <Welcome />} />
          <Route path="signin" element={<SignIn />} />
          <Route path="verify" element={<VerifyEmail />} />
          <Route path="reset" element={<ResetPassword />} />
          <Route path="job/:id" element={<JobDetail />} />
          <Route path="post" element={<Post />} />
          <Route path="my/:id" element={<MyListing />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="account" element={<Account />} />
          <Route path="haulers" element={<Haulers />} />
          <Route path="hauler/:id" element={<HaulerProfile />} />
          <Route path="pricing" element={<Pricing />} />
          <Route path="for-haulers" element={<ForHaulers />} />
          <Route path="get-bids" element={<GetBids />} />
          <Route path="dumpsters" element={<Dumpsters />} />
          <Route path="dumpsters/:id" element={<DumpsterProfile />} />
          <Route path="junk-removal/:slug" element={<City />} />
          <Route path="dump-sites/:slug" element={<DumpOptions />} />
          <Route path="terms" element={<Terms />} />
          <Route path="privacy" element={<Privacy />} />
          <Route path="delete-account" element={<DeleteAccountHelp />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </>
  )
}


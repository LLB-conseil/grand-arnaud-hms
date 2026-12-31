import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ErrorBoundary } from './components/ErrorBoundary'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import './index.css'
import { AuthProvider, useAuth } from './lib/auth'
import { Layout } from './components/Layout'
import { NAV, canSee, type NavItem } from './lib/nav'
import { Loading } from './components/ui'
import Login from './pages/Login'
import ClientQuote from './pages/ClientQuote'
import RequestForm from './pages/RequestForm'
import Dashboard from './pages/Dashboard'
import Planning from './pages/Planning'
import Reservations from './pages/Reservations'
import Channels from './pages/Channels'
import Guests from './pages/Guests'
import Housekeeping from './pages/Housekeeping'
import Maintenance from './pages/Maintenance'
import Settings from './pages/Settings'
import ComingSoon from './pages/ComingSoon'
import MfaSettings, { MfaChallenge } from './pages/Mfa'
import SetPassword from './pages/SetPassword'
import Crm from './pages/Crm'
import Companies from './pages/Companies'
import Events from './pages/Events'
import { Invoices, Quotes } from './pages/QuotesInvoices'
import SpacesPlanning from './pages/SpacesPlanning'
import FunctionSheets from './pages/FunctionSheets'
import PrintDoc from './pages/PrintDoc'
import SupplierInvoices from './pages/SupplierInvoices'
import OperatingAccount from './pages/OperatingAccount'
import Revenue from './pages/Revenue'
import Reports from './pages/Reports'
import RoomingLists from './pages/RoomingLists'
import DayClose from './pages/DayClose'

function Guard({ item, children }: { item: NavItem; children: JSX.Element }) {
  const { can } = useAuth()
  if (!canSee(item, can)) {
    return <div className="card p-6 text-sm">Votre profil n'a pas accès à ce module. Contactez l'administrateur si nécessaire.</div>
  }
  return children
}

function AppRoutes() {
  const { session, loading, roles, recovery, clearRecovery, mfaPending } = useAuth()
  const location = useLocation()
  if (loading) return <div className="p-8"><Loading /></div>
  if (!session) return <Login />
  if (recovery) return <SetPassword standalone onDone={clearRecovery} />
  if (mfaPending) return <MfaChallenge />
  if (roles.length === 0) {
    return (
      <div className="mx-auto mt-24 max-w-md card p-6 text-sm">
        Votre compte est créé mais aucun rôle ne lui est encore attribué. L'administrateur doit vous en donner un.
      </div>
    )
  }
  const pages: Record<string, JSX.Element> = {
    '/reservations': <Reservations />,
    '/planning': <Planning />,
    '/canaux': <Channels />,
    '/clients': <Guests />,
    '/menage': <Housekeeping />,
    '/maintenance': <Maintenance />,
    '/parametres': <Settings />,
    '/crm': <Crm />,
    '/mariages': <Events activity="mariage" />,
    '/seminaires': <Events activity="seminaire" />,
    '/societes': <Companies />,
    '/devis': <Quotes />,
    '/factures': <Invoices />,
    '/planning-salles': <SpacesPlanning />,
    '/fiches-fonction': <FunctionSheets />,
    '/factures-fournisseurs': <SupplierInvoices />,
    '/compte-exploitation': <OperatingAccount />,
    '/revenue': <Revenue />,
    '/rapports': <Reports />,
    '/rooming-lists': <RoomingLists />,
    '/cloture': <DayClose />,
  }
  return (
    <Routes location={location}>
      <Route path="imprimer/:kind/:id" element={<PrintDoc />} />
      <Route element={<Layout />}>
        <Route index element={<Dashboard />} />
        <Route path="securite" element={<MfaSettings />} />
        <Route path="mot-de-passe" element={<SetPassword onDone={() => history.back()} />} />
        {NAV.filter((n) => n.to !== '/').map((n) => (
          <Route key={n.to} path={n.to.slice(1)} element={<Guard item={n}>{pages[n.to] ?? <ComingSoon item={n} />}</Guard>} />
        ))}
        {/* anciennes adresses encore présentes dans des favoris ou des alertes */}
        <Route path="devis-factures" element={<Navigate to="/devis" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <Routes>
          {/* Pages des clients : hors connexion, et sans charger le reste du logiciel */}
          <Route path="/votre-devis" element={<ClientQuote />} />
          <Route path="/demande" element={<RequestForm />} />
          <Route path="*" element={<AuthProvider><AppRoutes /></AuthProvider>} />
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
)

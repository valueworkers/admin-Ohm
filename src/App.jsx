import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import ProtectedRoute from './components/ProtectedRoute'
import RequireFeature from './components/RequireFeature'
import RequireOpsAccess from './components/RequireOpsAccess'
import RequireSelectedTenant from './components/RequireSelectedTenant'
import RequireSuperAdmin from './components/RequireSuperAdmin'
import RequireTenantOwner from './components/RequireTenantOwner'
import AttendanceMasterPage from './pages/AttendanceMasterPage'
import AttendancePage from './pages/AttendancePage'
import OpsBookingPage from './pages/OpsBookingPage'
import OpsLobbyPage from './pages/OpsLobbyPage'
import PlatformBookingsPage from './pages/PlatformBookingsPage'
import Dashboard from './pages/Dashboard'
import SuperTablePage from './pages/SuperTablePage'
import UnmappedPaymentsPage from './pages/UnmappedPaymentsPage'
import EmployeesPage from './pages/EmployeesPage'
import LocationsPage from './pages/LocationsPage'
import PackagesPage from './pages/PackagesPage'
import LeadsPage from './pages/LeadsPage'
import Lobby from './pages/Lobby'
import Login from './pages/Login'
import DocumentManagerPage from './pages/DocumentManagerPage'
import ModulePlaceholder from './pages/ModulePlaceholder'
import MyTenants from './pages/MyTenants'
import PatientsPage from './pages/PatientsPage'
import Profile from './pages/Profile'
import QuoteEditorPage from './pages/QuoteEditorPage'
import InvoiceCreatePage from './pages/InvoiceCreatePage'
import InvoiceDetailPage from './pages/InvoiceDetailPage'
import InvoicesPage from './pages/InvoicesPage'
import PaymentDetailPage from './pages/PaymentDetailPage'
import PaymentsPage from './pages/PaymentsPage'
import QuotationsPage from './pages/QuotationsPage'
import InventoryManagementPage from './pages/InventoryManagementPage'
import ResourcesPage from './pages/ResourcesPage'
import Roles from './pages/Roles'
import ServicesPage from './pages/ServicesPage'
import SettingsPage from './pages/SettingsPage'
import ExpensesPage from './pages/ExpensesPage'
import PaymentMasterPage from './pages/PaymentMasterPage'
import PayrollPage from './pages/PayrollPage'
import StaffForHirePage from './pages/StaffForHirePage'
import StaffPayoutsPage from './pages/StaffPayoutsPage'
import TenantDetail from './pages/TenantDetail'
import Tenants from './pages/Tenants'
import VenuesPage from './pages/VenuesPage'
import { PlatformAnalytics, PlatformOffboarded } from './pages/platform/PlatformPages'
import PlatformPermissions from './pages/platform/PlatformPermissions'
import SubscriptionPlans from './pages/platform/SubscriptionPlans'
import TenantSubscriptions from './pages/platform/TenantSubscriptions'
import TenantInvoicesPage from './pages/tenant/TenantInvoicesPage'
import TenantPaymentsPage from './pages/tenant/TenantPaymentsPage'
import TenantQuotesPage from './pages/tenant/TenantQuotesPage'
import { useAccess } from './hooks/useAccess'

const ByRole = ({ sa, tenant }) => (useAccess().isSuperAdmin ? sa : tenant)

const SuperOnly = ({ to, children }) =>
  useAccess().isSuperAdmin ? children : <Navigate to={to} replace />

const App = () => (
  <BrowserRouter>
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route index element={<Dashboard />} />

          <Route element={<RequireTenantOwner />}>
            <Route path="my-tenants" element={<MyTenants />} />
            <Route path="profile" element={<Profile />} />
          </Route>

          <Route path="roles" element={<Roles />} />
          <Route path="platform/roles" element={<Navigate to="/roles" replace />} />

          <Route element={<RequireSuperAdmin />}>
            <Route path="table" element={<SuperTablePage />} />
            <Route path="bug-report" element={<Navigate to="/table" replace />} />
            <Route path="lobby" element={<Lobby />} />
            <Route path="tenants" element={<Tenants />} />
            <Route path="tenants/offboarded" element={<PlatformOffboarded />} />
            <Route path="tenants/:tenantId" element={<TenantDetail />} />
            <Route path="platform/analytics" element={<PlatformAnalytics />} />
            <Route path="platform/permissions" element={<PlatformPermissions />} />
            <Route path="platform/subscription-plans" element={<SubscriptionPlans />} />
            <Route path="platform/tenant-subscriptions" element={<TenantSubscriptions />} />
          </Route>

          <Route path="settings" element={<SettingsPage mode="account" />} />

          <Route element={<RequireOpsAccess />}>
            <Route path="ops/leads" element={<LeadsPage />} />
            <Route path="ops/quotations/new" element={<SuperOnly to="/ops/quotations"><QuoteEditorPage /></SuperOnly>} />
            <Route path="ops/quotations/:quoteId" element={<SuperOnly to="/ops/quotations"><QuoteEditorPage /></SuperOnly>} />
            <Route path="ops/quotations" element={<ByRole sa={<QuotationsPage />} tenant={<TenantQuotesPage />} />} />
            <Route
              path="ops/booking"
              element={<ByRole sa={<PlatformBookingsPage />} tenant={<OpsBookingPage />} />}
            />
            <Route
              path="ops/lobby"
              element={<ByRole sa={<Navigate to="/ops/booking" replace />} tenant={<OpsLobbyPage />} />}
            />
            <Route path="ops/customer-lobby" element={<Navigate to="/ops/lobby" replace />} />
            <Route path="ops/invoices/new" element={<SuperOnly to="/ops/invoices"><InvoiceCreatePage /></SuperOnly>} />
            <Route path="ops/invoices/:invoiceId/edit" element={<SuperOnly to="/ops/invoices"><InvoiceCreatePage /></SuperOnly>} />
            <Route
              path="ops/invoices/:invoiceId"
              element={<SuperOnly to="/ops/invoices"><InvoiceDetailPage /></SuperOnly>}
            />
            <Route
              path="ops/invoices"
              element={<ByRole sa={<InvoicesPage />} tenant={<TenantInvoicesPage />} />}
            />
            <Route path="ops/payments/:paymentId" element={<SuperOnly to="/ops/payments"><PaymentDetailPage /></SuperOnly>} />
            <Route
              path="ops/payments"
              element={<ByRole sa={<PaymentsPage />} tenant={<TenantPaymentsPage />} />}
            />
            <Route path="ops/expenses" element={<ExpensesPage />} />
          </Route>

          <Route element={<RequireSelectedTenant />}>
            <Route element={<RequireTenantOwner />}>
              <Route path="ops/settings" element={<SettingsPage mode="tenant" />} />
            </Route>
            <Route element={<RequireFeature />}>
              <Route path="ops/venues" element={<VenuesPage />} />
              <Route path="ops/services" element={<ServicesPage />} />
              <Route path="ops/resources" element={<ResourcesPage />} />
              <Route path="ops/emr" element={<DocumentManagerPage />} />
              <Route path="ops/analytics/attendance-master" element={<AttendanceMasterPage />} />
              <Route path="ops/analytics/reminders" element={<ModulePlaceholder />} />
              <Route path="ops/analytics/payment-master" element={<PaymentMasterPage />} />
              <Route path="ops/analytics/unmapped-payments" element={<UnmappedPaymentsPage />} />
              <Route path="ops/staff/employees" element={<EmployeesPage />} />
              <Route path="ops/staff/attendance" element={<AttendancePage />} />
              <Route path="ops/staff/payroll" element={<PayrollPage />} />
              <Route path="ops/staff/payouts" element={<StaffPayoutsPage />} />
              <Route path="ops/staff/for-hire" element={<StaffForHirePage />} />
              <Route path="ops/customers" element={<PatientsPage />} />
              <Route path="ops/bookings" element={<Navigate to="/ops/booking" replace />} />
              <Route path="ops/inventory-management" element={<InventoryManagementPage />} />
              <Route path="ops/location-packages" element={<PackagesPage />} />
              <Route path="ops/locations" element={<Navigate to="/ops/location-packages" replace />} />
              <Route path="ops/packages" element={<Navigate to="/ops/location-packages" replace />} />
              <Route path="ops/n8n-templates" element={<ModulePlaceholder />} />
            </Route>
          </Route>
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  </BrowserRouter>
)

export default App

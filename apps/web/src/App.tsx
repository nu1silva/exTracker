import { Navigate, Route, Routes } from 'react-router';
import { AccountsPage } from './AccountsPage.tsx';
import { AnalyticsPage } from './AnalyticsPage.tsx';
import { BudgetsPage } from './BudgetsPage.tsx';
import { DashboardPage } from './DashboardPage.tsx';
import { LoginPage } from './LoginPage.tsx';
import { RecordsPage } from './RecordsPage.tsx';
import { RequireUser } from './RequireUser.tsx';
import { SettingsPage } from './SettingsPage.tsx';
import { SignupPage } from './SignupPage.tsx';

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route element={<RequireUser />}>
        <Route index element={<DashboardPage />} />
        {/* The add and edit forms are drawers over the page, each with its own address. */}
        <Route path="accounts" element={<AccountsPage />} />
        <Route path="accounts/new" element={<AccountsPage drawer="add" />} />
        <Route path="accounts/:id" element={<AccountsPage />} />
        <Route path="accounts/:id/edit" element={<AccountsPage drawer="edit" />} />
        {/* The record form is a drawer over any page, opened by search parameters (RecordForm.tsx). */}
        <Route path="records" element={<RecordsPage />} />
        <Route path="records/:id" element={<RecordsPage />} />
        {/* The budget forms are drawers over the page, each with its own address. */}
        <Route path="budgets" element={<BudgetsPage />} />
        <Route path="budgets/new" element={<BudgetsPage drawer="add" />} />
        <Route path="budgets/:id" element={<BudgetsPage />} />
        <Route path="budgets/:id/edit" element={<BudgetsPage drawer="edit" />} />
        <Route path="analytics" element={<AnalyticsPage />} />
        {/* Each section of Settings is a page. The category drawers are over Categories. */}
        <Route path="settings" element={<Navigate to="/settings/profile" replace />} />
        <Route path="settings/profile" element={<SettingsPage section="profile" />} />
        <Route path="settings/appearance" element={<SettingsPage section="appearance" />} />
        <Route path="settings/categories" element={<SettingsPage section="categories" />} />
        <Route path="settings/categories/new" element={<SettingsPage section="categories" drawer="add" />} />
        <Route path="settings/categories/:id/new" element={<SettingsPage section="categories" drawer="add-subcategory" />} />
        <Route path="settings/categories/:id/edit" element={<SettingsPage section="categories" drawer="edit" />} />
        <Route path="settings/security" element={<SettingsPage section="security" />} />
        <Route path="settings/data" element={<SettingsPage section="data" />} />
        <Route path="settings/system" element={<SettingsPage section="system" />} />
        <Route path="settings/*" element={<Navigate to="/settings/profile" replace />} />
      </Route>
      {/* No other pages yet. Signed-out people then go on to sign in. */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

import { Navigate, Route, Routes } from 'react-router';
import { AccountsPage } from './AccountsPage.tsx';
import { DashboardPage } from './DashboardPage.tsx';
import { LoginPage } from './LoginPage.tsx';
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
        <Route path="settings" element={<SettingsPage />} />
        <Route path="settings/categories/new" element={<SettingsPage drawer="add" />} />
        <Route path="settings/categories/:id/new" element={<SettingsPage drawer="add-subcategory" />} />
        <Route path="settings/categories/:id/edit" element={<SettingsPage drawer="edit" />} />
      </Route>
      {/* No other pages yet. Signed-out people then go on to sign in. */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

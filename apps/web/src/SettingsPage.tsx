import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { categoriesQuery } from './categories.ts';
import { CategorySettings } from './CategorySettings.tsx';
import { DeleteUserSettings } from './DeleteUserSettings.tsx';
import { ProfileSettings } from './ProfileSettings.tsx';
import { useCurrentUser } from './RequireUser.tsx';
import { SecuritySettings } from './SecuritySettings.tsx';
import { ThemeSettings } from './ThemeSettings.tsx';

/** The sections that exist, in the order of the page. Each has an id on its card. */
export const SETTINGS_SECTIONS = [
  { id: 'profile', label: 'Profile' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'categories', label: 'Categories' },
  { id: 'security', label: 'Security' },
  { id: 'data', label: 'Your data' },
] as const;

/**
 * The Settings tab, at /settings. The user comes from `me`. The categories are the only data the page
 * loads, and a failure shows inside their card, so the other sections keep working.
 */
export function SettingsPage() {
  const user = useCurrentUser();
  const categories = useQuery(categoriesQuery);
  return (
    <SettingsView>
      <ProfileSettings user={user} />
      <ThemeSettings />
      <CategorySettings
        status={categories.data ? 'ready' : categories.error ? 'error' : 'loading'}
        fetching={categories.isFetching}
        locale={user.locale}
        categories={categories.data?.categories}
        onRetry={() => void categories.refetch()}
      />
      <SecuritySettings email={user.email} />
      <DeleteUserSettings />
    </SettingsView>
  );
}

/** The heading, the links to the sections and the sections themselves, from props only. */
export function SettingsView({ children }: { children: ReactNode }) {
  return (
    <main className="page">
      <title>Settings · exTracker</title>
      <h1 className="h1">Settings</h1>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {SETTINGS_SECTIONS.map((section) => (
            <a className="row" href={`#${section.id}`} key={section.id}>
              {section.label}
            </a>
          ))}
        </nav>
        <div className="settings-sections">{children}</div>
      </div>
    </main>
  );
}

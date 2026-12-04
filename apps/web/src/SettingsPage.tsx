import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate, useParams } from 'react-router';
import { categoriesQuery } from './categories.ts';
import { CategoryFormDrawer } from './CategoryForm.tsx';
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
 * loads, and a failure shows inside their card, so the other sections keep working. Adding and
 * editing a category are drawers over the page, each with its own address, so the Back button closes
 * it: `add` at /settings/categories/new, `add-subcategory` at …/:id/new and `edit` at …/:id/edit.
 */
export function SettingsPage({ drawer }: { drawer?: 'add' | 'add-subcategory' | 'edit' }) {
  const user = useCurrentUser();
  const { id } = useParams();
  const categories = useQuery(categoriesQuery);
  const list = categories.data?.categories;
  const target = id ? list?.find((candidate) => candidate.id === id) : undefined;

  // A category that is gone, deleted in another tab for example, has no drawer. Neither has a
  // subcategory that is given as the place to add a subcategory.
  if (list && id && (!target || (drawer === 'add-subcategory' && target.parentId !== null))) {
    return <Navigate to="/settings" replace />;
  }

  return (
    <SettingsView>
      <ProfileSettings user={user} />
      <ThemeSettings />
      <CategorySettings
        status={list ? 'ready' : categories.error ? 'error' : 'loading'}
        fetching={categories.isFetching}
        locale={user.locale}
        categories={list}
        onRetry={() => void categories.refetch()}
      />
      <SecuritySettings email={user.email} />
      <DeleteUserSettings />
      {list && drawer === 'add' && <CategoryFormDrawer key="add" mode="add" categories={list} />}
      {list && drawer === 'add-subcategory' && target && (
        <CategoryFormDrawer key={`add-${target.id}`} mode="add" categories={list} parent={target} />
      )}
      {list && drawer === 'edit' && target && (
        <CategoryFormDrawer key={target.id} mode="edit" categories={list} category={target} />
      )}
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

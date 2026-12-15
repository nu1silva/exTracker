import type { ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Navigate, NavLink, useParams } from 'react-router';
import { categoriesQuery } from './categories.ts';
import { categoriesPath } from './category-paths.ts';
import { CategoryFormDrawer } from './CategoryForm.tsx';
import { CategorySettings } from './CategorySettings.tsx';
import { DeleteUserSettings } from './DeleteUserSettings.tsx';
import { ProfileSettings } from './ProfileSettings.tsx';
import { useCurrentUser } from './RequireUser.tsx';
import { SecuritySettings } from './SecuritySettings.tsx';
import { SystemSettings } from './SystemSettings.tsx';
import { ThemeSettings } from './ThemeSettings.tsx';

/** The sections that exist, in the order of the menu. Each is a page of its own, at /settings/<id>. */
export const SETTINGS_SECTIONS = [
  { id: 'profile', label: 'Profile' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'categories', label: 'Categories' },
  { id: 'security', label: 'Security' },
  { id: 'data', label: 'Your data' },
  { id: 'system', label: 'System status' },
] as const;

export type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number]['id'];

export const settingsSectionPath = (id: SettingsSectionId) => `/settings/${id}`;

/**
 * One page of Settings, at /settings/<section>. The user comes from `me`. Only Categories loads
 * data, and a failure shows inside its card. Adding and editing a category are drawers over that
 * page, each with its own address, so the Back button closes it: `add` at /settings/categories/new,
 * `add-subcategory` at …/:id/new and `edit` at …/:id/edit.
 */
export function SettingsPage({
  section,
  drawer,
}: {
  section: SettingsSectionId;
  drawer?: 'add' | 'add-subcategory' | 'edit';
}) {
  const user = useCurrentUser();
  const { id } = useParams();
  // The other sections have no use for the list, so they do not ask for it.
  const categories = useQuery({ ...categoriesQuery, enabled: section === 'categories' });
  const list = categories.data?.categories;
  const target = id ? list?.find((candidate) => candidate.id === id) : undefined;

  // A category that is gone, deleted in another tab for example, has no drawer. Neither has a
  // subcategory, or an archived category, given as the place to add a subcategory.
  if (list && id && (!target || (drawer === 'add-subcategory' && (target.parentId !== null || target.archived)))) {
    return <Navigate to={categoriesPath} replace />;
  }

  return (
    <SettingsView>
      {section === 'profile' && <ProfileSettings user={user} />}
      {section === 'appearance' && <ThemeSettings />}
      {section === 'categories' && (
        <CategorySettings
          status={list ? 'ready' : categories.error ? 'error' : 'loading'}
          fetching={categories.isFetching}
          locale={user.locale}
          categories={list}
          onRetry={() => void categories.refetch()}
        />
      )}
      {section === 'security' && <SecuritySettings email={user.email} />}
      {section === 'data' && <DeleteUserSettings />}
      {section === 'system' && <SystemSettings />}
      {list && drawer === 'add' && <CategoryFormDrawer key="add" mode="add" locale={user.locale} categories={list} />}
      {list && drawer === 'add-subcategory' && target && (
        <CategoryFormDrawer key={`add-${target.id}`} mode="add" locale={user.locale} categories={list} parent={target} />
      )}
      {list && drawer === 'edit' && target && (
        <CategoryFormDrawer key={target.id} mode="edit" locale={user.locale} categories={list} category={target} />
      )}
    </SettingsView>
  );
}

/** The heading, the menu of pages and the page's section, from props only. */
export function SettingsView({ children }: { children: ReactNode }) {
  return (
    <main className="page">
      <title>Settings · exTracker</title>
      <h1 className="h1">Settings</h1>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label="Settings sections">
          {SETTINGS_SECTIONS.map((section) => (
            <NavLink className="row" to={settingsSectionPath(section.id)} key={section.id}>
              {section.label}
            </NavLink>
          ))}
        </nav>
        <div className="settings-sections">{children}</div>
      </div>
    </main>
  );
}

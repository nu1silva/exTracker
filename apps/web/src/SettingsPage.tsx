import type { ReactNode } from 'react';
import { DeleteUserSettings } from './DeleteUserSettings.tsx';
import { ProfileSettings } from './ProfileSettings.tsx';
import { useCurrentUser } from './RequireUser.tsx';
import { SecuritySettings } from './SecuritySettings.tsx';
import { ThemeSettings } from './ThemeSettings.tsx';

/** The sections that exist, in the order of the page. Each has an id on its card. */
export const SETTINGS_SECTIONS = [
  { id: 'profile', label: 'Profile' },
  { id: 'appearance', label: 'Appearance' },
  { id: 'security', label: 'Security' },
  { id: 'data', label: 'Your data' },
] as const;

/** The Settings tab, at /settings. The user comes from `me`, so the page loads nothing of its own. */
export function SettingsPage() {
  const user = useCurrentUser();
  return (
    <SettingsView>
      <ProfileSettings user={user} />
      <ThemeSettings />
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

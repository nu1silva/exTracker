import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ApiRequestError, UnauthorizedError } from '../src/api.ts';
import { currencyOptions } from '../src/account-form.ts';
import { AuthRequestError } from '../src/auth-actions.ts';
import { DeleteUserSettingsView, type DeleteUserSettingsViewProps } from '../src/DeleteUserSettings.tsx';
import { LoginView } from '../src/LoginPage.tsx';
import { localeOptions } from '../src/locale-options.ts';
import { emptyPasswordForm } from '../src/password-form.ts';
import { SecuritySettingsView, type SecuritySettingsViewProps } from '../src/SecuritySettings.tsx';
import { ProfileSettingsView, type ProfileSettingsViewProps } from '../src/ProfileSettings.tsx';
import { SettingsView } from '../src/SettingsPage.tsx';
import {
  messageForDeleteUserError,
  messageForPasswordChangeError,
  messageForProfileError,
  messageForSignOutOthersError,
} from '../src/settings-errors.ts';
import { SystemSettingsView } from '../src/SystemSettings.tsx';
import { ThemeSettingsView } from '../src/ThemeSettings.tsx';

function render(node: ReactNode) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('SettingsView', () => {
  const html = render(
    <SettingsView>
      <p>sections</p>
    </SettingsView>,
  );

  it('has the heading and a link to each of the six pages, with Categories after Appearance', () => {
    expect(html).toContain('<h1 class="h1">Settings</h1>');
    expect(html).toContain('<title>Settings · exTracker</title>');
    expect(html).toMatch(/<nav class="settings-nav" aria-label="Settings sections">/);
    for (const [id, label] of [['profile', 'Profile'], ['appearance', 'Appearance'], ['categories', 'Categories'], ['security', 'Security'], ['data', 'Your data'], ['system', 'System status']]) {
      expect(html).toMatch(new RegExp(`<a class="row"[^>]*href="/settings/${id}"[^>]*>${label}</a>`));
    }
    expect(html.match(/<a class="row"/g)).toHaveLength(6);
    expect(html.indexOf('href="/settings/appearance"')).toBeLessThan(html.indexOf('href="/settings/categories"'));
    expect(html.indexOf('href="/settings/categories"')).toBeLessThan(html.indexOf('href="/settings/security"'));
    expect(html).toContain('<p>sections</p>');
  });

  it('leaves out what the app cannot do yet', () => {
    for (const text of ['Currencies', 'Two-step', 'Export']) expect(html).not.toContain(text);
  });

  it('uses classes and no inline style, which the Content-Security-Policy refuses', () => {
    expect(html).not.toMatch(/\sstyle=/);
  });
});

describe('ProfileSettingsView', () => {
  const props: ProfileSettingsViewProps = {
    email: 'sam@example.com',
    values: { name: 'Sam de Vries', baseCurrency: 'EUR', locale: 'en-IE' },
    errors: {},
    serverError: null,
    saved: false,
    pending: false,
    currencies: currencyOptions('EUR', 'en-IE'),
    locales: localeOptions('en-IE'),
    onChange: () => {},
    onSubmit: () => {},
  };

  it('has labelled fields, with the email read-only and not part of the changes', () => {
    const html = render(<ProfileSettingsView {...props} />);

    expect(html).toMatch(/<label class="label">Name<input[^>]*name="name"[^>]*value="Sam de Vries"/);
    expect(html).toMatch(/autoComplete="name"|autocomplete="name"/i);
    expect(html).toMatch(/<label class="label">Email<input[^>]*type="email"[^>]*readOnly=""[^>]*value="sam@example.com"|<label class="label">Email<input[^>]*readonly=""/i);
    expect(html).toContain("You sign in with this email. It can&#x27;t be changed yet.");
    expect(html).toMatch(/Base currency/);
    expect(html).toMatch(/Number and date format/);
    expect(html).toContain('Save profile');
  });

  it('lists the base currency first, then selects the form’s value', () => {
    const html = render(<ProfileSettingsView {...props} values={{ ...props.values, baseCurrency: 'USD' }} />);
    const select = html.match(/<select[^>]*name="baseCurrency"[^>]*>(.*?)<\/select>/)?.[1] ?? '';

    expect(select.match(/<option[^>]*value="([A-Z]{3})"/)?.[1]).toBe('EUR');
    expect(select).toMatch(/<option value="USD" selected="">/);
  });

  it('shows what amounts and dates will look like, for the selected locale and currency', () => {
    const html = render(<ProfileSettingsView {...props} values={{ ...props.values, baseCurrency: 'USD', locale: 'de-DE' }} />);

    expect(html).toContain('Amounts and dates look like this: 1.234,56\u00a0$ · 4. Dez. 2026. The app&#x27;s text stays in English.');
  });

  it('links a field’s error to the field with aria-describedby', () => {
    const html = render(<ProfileSettingsView {...props} errors={{ name: 'Enter your name' }} />);

    // React writes attributes in its own order, so look at the tag and not at the order.
    const nameInput = html.match(/<input[^>]*name="name"[^>]*>/)?.[0] ?? '';
    expect(nameInput).toContain('aria-invalid="true"');
    expect(nameInput).toContain('aria-describedby="profile-name-error"');
    expect(html).toContain('<p class="form-error" id="profile-name-error">Enter your name</p>');
  });

  it('keeps the server error in an alert region, which is in the page even when empty', () => {
    expect(render(<ProfileSettingsView {...props} />)).toContain('<p class="form-error" role="alert"></p>');
    expect(render(<ProfileSettingsView {...props} serverError="Cannot reach exTracker." />)).toContain(
      '<p class="form-error" role="alert">Cannot reach exTracker.</p>',
    );
  });

  it('says "Profile saved" in a live region only after a save', () => {
    expect(render(<ProfileSettingsView {...props} />)).toContain('<span class="saved-note" aria-live="polite"></span>');
    expect(render(<ProfileSettingsView {...props} saved />)).toContain(
      '<span class="saved-note" aria-live="polite">Profile saved</span>',
    );
  });

  it('disables Save while a save is running', () => {
    expect(render(<ProfileSettingsView {...props} pending />)).toMatch(/<button[^>]*disabled=""[^>]*>Saving…<\/button>/);
  });

  it('checks the fields itself: the form has no browser validation', () => {
    expect(render(<ProfileSettingsView {...props} />)).toMatch(/<form[^>]*noValidate=""|<form[^>]*novalidate=""/i);
  });
});

describe('ThemeSettingsView', () => {
  it('has a group labelled Theme, with the current choice pressed', () => {
    const light = render(<ThemeSettingsView theme="light" onChange={() => {}} />);
    const dark = render(<ThemeSettingsView theme="dark" onChange={() => {}} />);

    expect(light).toContain('role="group" aria-label="Theme"');
    expect(light).toMatch(/aria-pressed="true">Light<\/button><button[^>]*aria-pressed="false">Dark<\/button>/);
    expect(dark).toMatch(/aria-pressed="false">Light<\/button><button[^>]*aria-pressed="true">Dark<\/button>/);
  });

  it('says it applies on this device', () => {
    expect(render(<ThemeSettingsView theme="light" onChange={() => {}} />)).toContain('Applies on this device.');
  });
});

describe('messageForProfileError', () => {
  const api = (status: number, code?: string) => new ApiRequestError(status, code ? { code, message: 'x' } : undefined);

  it('says the session ended for a 401', () => {
    expect(messageForProfileError(new UnauthorizedError())).toBe('Your session has ended. Sign in again.');
  });

  it('explains INVALID_INPUT as a disagreement between the form and the API', () => {
    expect(messageForProfileError(api(400, 'INVALID_INPUT'))).toBe('Some of the details are not valid. Check them and try again.');
  });

  it('uses the sign-in messages for a wrong origin and for too many requests', () => {
    expect(messageForProfileError(api(403, 'INVALID_ORIGIN'))).toContain('APP_URL');
    expect(messageForProfileError(api(429))).toBe('Too many attempts. Wait a minute, then try again.');
  });

  it('says the network is down for the TypeError fetch rejects with, and falls back for anything else', () => {
    expect(messageForProfileError(new TypeError('Failed to fetch'))).toBe('Cannot reach exTracker. Check your connection and try again.');
    expect(messageForProfileError(api(500, 'INTERNAL_SERVER_ERROR'))).toBe('Something went wrong. Try again.');
    expect(messageForProfileError(new Error('boom'))).toBe('Something went wrong. Try again.');
  });
});

describe('SecuritySettingsView', () => {
  const props: SecuritySettingsViewProps = {
    email: 'sam@example.com',
    open: false,
    values: emptyPasswordForm,
    errors: {},
    passwordError: null,
    passwordPending: false,
    passwordChanged: false,
    devicesPending: false,
    devicesSignedOut: false,
    devicesError: null,
    onToggle: () => {},
    onChange: () => {},
    onSubmit: () => {},
    onSignOutOthers: () => {},
  };

  it('is closed at first: the button says it is collapsed and the form is not there', () => {
    const html = render(<SecuritySettingsView {...props} />);

    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*>Change password<\/button>/);
    expect(html).not.toContain('<form');
    expect(html).toContain('Sign out other devices');
    expect(html).toContain('Sign out every other browser and device signed in as you.');
  });

  it('opens a form with three password fields that password managers can tell apart', () => {
    const html = render(<SecuritySettingsView {...props} open />);

    expect(html).toMatch(/<button[^>]*aria-expanded="true"[^>]*>Change password<\/button>/);
    expect(html).toContain('<form');
    const inputs = html.match(/<input[^>]*type="password"[^>]*>/g) ?? [];
    expect(inputs).toHaveLength(3);
    expect(inputs.map((input) => /autoComplete="([^"]+)"/.exec(input)?.[1])).toEqual(['current-password', 'new-password', 'new-password']);
    // The hidden username field, so the manager updates the right entry.
    const username = html.match(/<input[^>]*name="username"[^>]*>/)?.[0] ?? '';
    expect(username).toContain('autoComplete="username"');
    expect(username).toContain('value="sam@example.com"');
    expect(username).toContain('readOnly');
    expect(html).toContain('At least 12 characters. A few unrelated words make a strong one.');
  });

  it('links a field’s error to the field, and keeps the server error in an alert region', () => {
    const html = render(
      <SecuritySettingsView {...props} open errors={{ repeatPassword: 'The passwords do not match' }} passwordError="Your current password is wrong." />,
    );
    const repeat = html.match(/<input[^>]*name="repeatPassword"[^>]*>/)?.[0] ?? '';

    expect(repeat).toContain('aria-invalid="true"');
    expect(repeat).toContain('aria-describedby="password-repeatPassword-error"');
    expect(html).toContain('<p class="form-error" id="password-repeatPassword-error">The passwords do not match</p>');
    expect(html).toContain('<p class="form-error" role="alert">Your current password is wrong.</p>');
  });

  it('says what happened after a change and after signing the others out', () => {
    expect(render(<SecuritySettingsView {...props} passwordChanged />)).toContain('Password changed. Other devices are signed out.');
    expect(render(<SecuritySettingsView {...props} devicesSignedOut />)).toContain('Other devices are signed out.');
    expect(render(<SecuritySettingsView {...props} />)).not.toContain('Other devices are signed out.');
  });

  it('shows an error from signing out the other devices', () => {
    expect(render(<SecuritySettingsView {...props} devicesError="Cannot reach exTracker." />)).toContain(
      '<p class="form-error" role="alert">Cannot reach exTracker.</p>',
    );
  });

  it('is not red: red is only for over the limit and for deleting', () => {
    expect(render(<SecuritySettingsView {...props} open />)).not.toContain('btn-danger');
  });
});

describe('DeleteUserSettingsView', () => {
  const props: DeleteUserSettingsViewProps = {
    confirming: false,
    password: '',
    fieldError: undefined,
    error: null,
    pending: false,
    onOpen: () => {},
    onCancel: () => {},
    onChange: () => {},
    onSubmit: () => {},
  };

  it('talks about the sign-in and never offers to "Delete account"', () => {
    const html = render(<DeleteUserSettingsView {...props} />);

    expect(html).toContain('Delete your sign-in and data');
    expect(html).toContain('Removes your sign-in and all your accounts, categories and records. This cannot be undone.');
    expect(html).toMatch(/<button[^>]*class="btn btn-danger"[^>]*>Delete sign-in and data<\/button>/);
    expect(html).not.toContain('Delete account');
    expect(html).not.toContain('<form');
  });

  it('asks for the password in a confirmation, with a red button only for deleting', () => {
    const html = render(<DeleteUserSettingsView {...props} confirming />);

    expect(html).toContain('<form');
    const password = html.match(/<input[^>]*type="password"[^>]*>/)?.[0] ?? '';
    expect(password).toContain('autoComplete="current-password"');
    expect(html).toContain('Every device is signed out.');
    expect(html).toMatch(/<button type="submit" class="btn btn-danger">Delete everything<\/button>/);
    expect(html).toMatch(/<button type="button" class="btn">Cancel<\/button>/);
  });

  it('shows a field error and a server error', () => {
    const html = render(
      <DeleteUserSettingsView {...props} confirming fieldError="Enter your password" error="That password is wrong." />,
    );

    expect(html).toContain('<p class="form-error" id="delete-password-error">Enter your password</p>');
    expect(html).toContain('<p class="form-error" role="alert">That password is wrong.</p>');
    expect(html.match(/<input[^>]*type="password"[^>]*>/)?.[0]).toContain('aria-describedby="delete-password-error delete-password-hint"');
  });

  it('disables both buttons while deleting', () => {
    const html = render(<DeleteUserSettingsView {...props} confirming pending />);

    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Deleting…<\/button>/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Cancel<\/button>/);
  });
});

describe('LoginView', () => {
  const props = { signUpEnabled: false, error: null, pending: false, onSubmit: () => {} };

  it('shows a notice as a status above the form', () => {
    const html = render(<LoginView {...props} notice="Your sign-in and data were deleted." />);

    expect(html).toContain('<p class="form-notice" role="status">Your sign-in and data were deleted.</p>');
    expect(html.indexOf('form-notice')).toBeLessThan(html.indexOf('<form'));
  });

  it('shows no notice without one', () => {
    expect(render(<LoginView {...props} />)).not.toContain('form-notice');
  });
});

describe('the messages for the password actions', () => {
  const auth = (status: number, code?: string) => new AuthRequestError({ status, code });

  it('names the password that was wrong, for each action', () => {
    expect(messageForPasswordChangeError(auth(400, 'INVALID_PASSWORD'))).toBe('Your current password is wrong.');
    expect(messageForDeleteUserError(auth(400, 'INVALID_PASSWORD'))).toBe('That password is wrong.');
    // The sign-in page's "The email or password is wrong." would not fit anywhere here.
    expect(messageForPasswordChangeError(auth(400, 'INVALID_PASSWORD'))).not.toContain('email');
  });

  it('asks for the password when the API found none', () => {
    expect(messageForDeleteUserError(auth(400, 'PASSWORD_REQUIRED'))).toBe('Enter your password.');
  });

  it('uses the length messages for the new password', () => {
    expect(messageForPasswordChangeError(auth(400, 'PASSWORD_TOO_SHORT'))).toBe('Use at least 12 characters for the password.');
    expect(messageForPasswordChangeError(auth(400, 'PASSWORD_TOO_LONG'))).toBe('Use at most 128 characters for the password.');
  });

  it.each([
    ['change', messageForPasswordChangeError],
    ['sign-out-others', messageForSignOutOthersError],
    ['delete', messageForDeleteUserError],
  ])('says too many attempts for a 429 and the origin message for a wrong origin when it is %s', (_label, message) => {
    expect(message(auth(429))).toBe('Too many attempts. Wait a minute, then try again.');
    expect(message(auth(403, 'INVALID_ORIGIN'))).toContain('APP_URL');
  });

  it.each([
    ['change', messageForPasswordChangeError],
    ['sign-out-others', messageForSignOutOthersError],
    ['delete', messageForDeleteUserError],
  ])('says the session ended for a 401, the network is down for a TypeError, and falls back, when it is %s', (_label, message) => {
    expect(message(new UnauthorizedError())).toBe('Your session has ended. Sign in again.');
    expect(message(new TypeError('Failed to fetch'))).toBe('Cannot reach exTracker. Check your connection and try again.');
    expect(message(auth(500, 'SOMETHING_NEW'))).toBe('Something went wrong. Try again.');
    expect(message(new Error('boom'))).toBe('Something went wrong. Try again.');
  });
});

describe('SystemSettingsView', () => {
  it('is the System status section with the API and database', () => {
    const html = render(<SystemSettingsView isPending={false} error={null} data={{ status: 'ok', database: 'up' }} />);
    expect(html).toMatch(/<section id="system" class="card settings-card status-card" aria-labelledby="system-title">/);
    expect(html).toContain('<h2 id="system-title" class="h2">System status</h2>');
    expect(html).toContain('<dt>Database</dt><dd>up</dd>');
  });
});

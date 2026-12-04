import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ApiRequestError, UnauthorizedError } from '../src/api.ts';
import { currencyOptions } from '../src/account-form.ts';
import { localeOptions } from '../src/locale-options.ts';
import { ProfileSettingsView, type ProfileSettingsViewProps } from '../src/ProfileSettings.tsx';
import { SettingsView } from '../src/SettingsPage.tsx';
import { messageForProfileError } from '../src/settings-errors.ts';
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

  it('has the heading and the sections that exist', () => {
    expect(html).toContain('<h1 class="h1">Settings</h1>');
    expect(html).toContain('<title>Settings · exTracker</title>');
    expect(html).toMatch(/<nav class="settings-nav" aria-label="Settings sections">/);
    expect(html).toMatch(/<a class="row" href="#profile">Profile<\/a>/);
    expect(html).toMatch(/<a class="row" href="#appearance">Appearance<\/a>/);
    expect(html).toContain('<p>sections</p>');
  });

  it('leaves out what the app cannot do yet', () => {
    for (const text of ['Categories', 'Currencies', 'Two-step', 'Export']) expect(html).not.toContain(text);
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

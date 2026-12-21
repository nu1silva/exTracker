import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AppShell, initials } from '../src/AppShell.tsx';
import { DashboardView } from '../src/DashboardPage.tsx';
import { LoginView, type LoginViewProps } from '../src/LoginPage.tsx';
import { dashboardMonth } from '../src/overview-figures.ts';
import { SignupView, type SignupViewProps } from '../src/SignupPage.tsx';

const user = {
  id: '0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e10',
  name: 'Sam de Vries',
  email: 'sam@example.com',
  baseCurrency: 'EUR',
  locale: 'en-IE',
};

function render(node: ReactNode) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const loginProps: LoginViewProps = { signUpEnabled: false, error: null, pending: false, onSubmit: () => {} };
const signupProps: SignupViewProps = {
  signUpEnabled: true,
  optionsLoading: false,
  error: null,
  pending: false,
  onSubmit: () => {},
};

describe('LoginView', () => {
  it('has labelled email and password fields with the right autocomplete values', () => {
    const html = render(<LoginView {...loginProps} />);
    expect(html).toMatch(/<label class="label">Email<input[^>]*type="email"[^>]*autoComplete="email"/);
    expect(html).toMatch(/<label class="label">Password<input[^>]*type="password"[^>]*autoComplete="current-password"/);
  });

  it('shows "Create an account" only when sign-up is open', () => {
    expect(render(<LoginView {...loginProps} signUpEnabled />)).toContain('Create an account');
    expect(render(<LoginView {...loginProps} signUpEnabled={false} />)).not.toContain('Create an account');
  });

  it('hides "Create an account" while the options load or when they failed', () => {
    expect(render(<LoginView {...loginProps} signUpEnabled={undefined} />)).not.toContain('Create an account');
  });

  it('shows an error in the alert region', () => {
    expect(render(<LoginView {...loginProps} error="The email or password is wrong." />)).toContain(
      '<p class="form-error" role="alert">The email or password is wrong.</p>',
    );
  });
});

describe('SignupView', () => {
  it('has labelled fields with the right autocomplete values', () => {
    const html = render(<SignupView {...signupProps} />);
    expect(html).toMatch(/<label class="label">Name<input[^>]*autoComplete="name"/);
    expect(html).toMatch(/<label class="label">Email<input[^>]*type="email"[^>]*autoComplete="email"/);
    expect(html).toMatch(/<label class="label">Password<input[^>]*type="password"[^>]*autoComplete="new-password"/);
  });

  it('shows an error in the alert region', () => {
    expect(render(<SignupView {...signupProps} error="Sign-up is closed on this server." />)).toContain(
      '<p class="form-error" role="alert">Sign-up is closed on this server.</p>',
    );
  });

  it('shows the closed message instead of the form when sign-up is closed', () => {
    const html = render(<SignupView {...signupProps} signUpEnabled={false} />);
    expect(html).toContain('Sign-up is closed on this server');
    expect(html).toContain('href="/login"');
    expect(html).not.toContain('<form');
  });

  it('shows the form when the options failed to load, since the server still decides', () => {
    expect(render(<SignupView {...signupProps} signUpEnabled={undefined} />)).toContain('<form');
  });
});

describe('AppShell', () => {
  it("shows the user's initials and a Sign out control", () => {
    const html = render(
      <AppShell user={user} addRecordTo="/?record=new" onSignOut={() => {}} signingOut={false} signOutError={null}>
        <p>page</p>
      </AppShell>,
    );
    expect(html).toContain('>SV</button>');
    expect(html).toContain('>Sign out</button>');
    expect(html).toContain('sam@example.com');
    // Dashboard is the current page, then Accounts, Records and Settings.
    expect(html).toMatch(
      /<nav class="tabs" aria-label="Main"><a aria-current="page"[^>]*>Dashboard<\/a><a [^>]*href="\/accounts"[^>]*>Accounts<\/a><a [^>]*href="\/records"[^>]*>Records<\/a><a [^>]*href="\/budgets"[^>]*>Budgets<\/a><a [^>]*href="\/analytics"[^>]*>Analytics<\/a><a [^>]*href="\/settings"[^>]*>Settings<\/a><\/nav>/,
    );
  });

  it('has an Add record link, before the avatar, that opens the form over the current page', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/accounts']}>
          <AppShell user={user} addRecordTo="/accounts?record=new" onSignOut={() => {}} signingOut={false} signOutError={null}>
            <p>page</p>
          </AppShell>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(html).toMatch(/<a [^>]*class="btn btn-primary"[^>]*>Add record<\/a>/);
    expect(html).toMatch(/<a [^>]*href="\/accounts\?record=new"[^>]*>Add record<\/a>/);
    expect(html.indexOf('>Add record</a>')).toBeLessThan(html.indexOf('class="avatar"'));
  });

  it('marks Settings as the current page on the settings address', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter initialEntries={['/settings']}>
          <AppShell user={user} addRecordTo="/?record=new" onSignOut={() => {}} signingOut={false} signOutError={null}>
            <p>page</p>
          </AppShell>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(html).toMatch(/<a aria-current="page"[^>]*href="\/settings"[^>]*>Settings<\/a>/);
    expect(html).not.toMatch(/<a aria-current="page"[^>]*>Dashboard<\/a>/);
  });

  it('marks Accounts as the current page on the accounts address, and on an account', () => {
    for (const path of ['/accounts', '/accounts/0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e10', '/accounts/new']) {
      const html = renderToStaticMarkup(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[path]}>
            <AppShell user={user} addRecordTo="/?record=new" onSignOut={() => {}} signingOut={false} signOutError={null}>
              <p>page</p>
            </AppShell>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(html, path).toMatch(/<a aria-current="page"[^>]*href="\/accounts"[^>]*>Accounts<\/a>/);
      expect(html, path).not.toMatch(/<a aria-current="page"[^>]*>Dashboard<\/a>/);
    }
  });

  it('marks Records as the current page on the records address, and on a record', () => {
    for (const path of ['/records', '/records?month=2026-10', '/records/0b6e9f1c-3f3a-4f43-9d2c-6a1f6b2f9e10?month=2026-10']) {
      const html = renderToStaticMarkup(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[path]}>
            <AppShell user={user} addRecordTo="/records?record=new" onSignOut={() => {}} signingOut={false} signOutError={null}>
              <p>page</p>
            </AppShell>
          </MemoryRouter>
        </QueryClientProvider>,
      );
      expect(html, path).toMatch(/<a aria-current="page"[^>]*href="\/records"[^>]*>Records<\/a>/);
      expect(html, path).not.toMatch(/<a aria-current="page"[^>]*>(Dashboard|Accounts)<\/a>/);
    }
  });

  it.each([
    ['Sam de Vries', 'SV'],
    ['sam', 'S'],
    ['  ', 'X'],
  ])('makes initials from %j', (name, expected) => {
    expect(initials(name, 'x@example.com')).toBe(expected);
  });
});

describe('DashboardView', () => {
  const shown = dashboardMonth({ month: undefined, day: undefined }, '2026-01', '2026-11-25');

  it('starts with the month’s overview as its heading, with no welcome line, and the system status is in Settings now', () => {
    const html = render(<DashboardView user={user} shown={shown} onMonth={() => {}} onDay={() => {}} />);
    expect(html).toContain('<h1 class="overview-month">November 2026</h1>');
    expect(html).toContain('Loading your overview…');
    expect(html).not.toContain('Welcome');
    expect(html).not.toContain('System status');
    expect(html.indexOf('overview-month')).toBeLessThan(html.indexOf('Where it went</h2>'));
  });

  it('has an Accounts card that waits for the accounts, with a link to the tab', () => {
    const html = render(<DashboardView user={user} shown={shown} onMonth={() => {}} onDay={() => {}} />);
    expect(html).toContain('<h2 id="accounts-card-title" class="h2">Accounts</h2>');
    expect(html).toContain('href="/accounts"');
    // Server rendering does not run the query, so it is still loading here.
    expect(html).toContain('Loading your accounts…');
  });

  it('has a Latest records card next to it that waits for the records, with a link to the tab', () => {
    const html = render(<DashboardView user={user} shown={shown} onMonth={() => {}} onDay={() => {}} />);
    expect(html).toContain('<h2 id="latest-records-title" class="h2">Latest records</h2>');
    expect(html).toContain('href="/records"');
    expect(html).toContain('Loading your records…');
    expect(html.indexOf('Accounts</h2>')).toBeLessThan(html.indexOf('Latest records</h2>'));
  });

  it('has Spending against the month before between Accounts and Latest records', () => {
    const html = render(<DashboardView user={user} shown={shown} onMonth={() => {}} onDay={() => {}} />);
    expect(html).toContain('<h2 id="spending-against-title" class="h2">Spending against October</h2>');
    expect(html).toContain('Loading your spending…');
    expect(html.indexOf('Accounts</h2>')).toBeLessThan(html.indexOf('Spending against October</h2>'));
    expect(html.indexOf('Spending against October</h2>')).toBeLessThan(html.indexOf('Latest records</h2>'));
  });

  it('has the Where it went card first, with a link to the Analytics tab', () => {
    const html = render(<DashboardView user={user} shown={shown} onMonth={() => {}} onDay={() => {}} />);
    expect(html).toContain('<h2 id="where-it-went-title" class="h2">Where it went</h2>');
    expect(html).toMatch(/href="\/analytics"[^>]*>Analytics<\/a>/);
    expect(html).toContain('Loading where your money went…');
    expect(html.indexOf('Where it went</h2>')).toBeLessThan(html.indexOf('Day-to-day budgets</h2>'));
  });

  it('has the Day-to-day budgets card next to it, before Accounts and Latest records, with a link to the tab', () => {
    const html = render(<DashboardView user={user} shown={shown} onMonth={() => {}} onDay={() => {}} />);
    expect(html).toContain('<h2 id="dashboard-budgets-title" class="h2">Day-to-day budgets</h2>');
    expect(html).toContain('href="/budgets"');
    expect(html).toContain('Loading your budgets…');
    expect(html.indexOf('Day-to-day budgets</h2>')).toBeLessThan(html.indexOf('Accounts</h2>'));
    expect(html.indexOf('Day-to-day budgets</h2>')).toBeLessThan(html.indexOf('Latest records</h2>'));
  });
});

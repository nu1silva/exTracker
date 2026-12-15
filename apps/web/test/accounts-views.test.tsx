import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Account, AccountsResponse } from '@extracker/shared';
import { currencyOptions, type AccountFormValues } from '../src/account-form.ts';
import { AccountFormView, type AccountFormViewProps } from '../src/AccountForm.tsx';
import { AccountsCardView, type AccountsCardViewProps } from '../src/AccountsCard.tsx';
import { AccountsView, type AccountsViewProps } from '../src/AccountsPage.tsx';
import { LoadError } from '../src/LoadError.tsx';

function render(node: ReactNode) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

let nextId = 0;
function account(overrides: Partial<Account>): Account {
  nextId += 1;
  const balanceMinor = overrides.balanceMinor ?? overrides.openingBalanceMinor ?? 0;
  return {
    id: `00000000-0000-4000-8000-${String(nextId).padStart(12, '0')}`,
    name: 'Account',
    institution: null,
    type: 'checking',
    currency: 'EUR',
    openingBalanceMinor: balanceMinor,
    openingDate: '2026-11-01',
    balanceMinor,
    ...overrides,
  };
}

const ing = account({ name: 'ING Checking', institution: 'ING', balanceMinor: 214000 });
const savings = account({ name: 'bunq Savings', institution: 'bunq', type: 'savings', balanceMinor: 420000 });
const travel = account({ name: 'bunq Travel', institution: 'Bunq', type: 'savings', balanceMinor: 61000 });
const wise = account({ name: 'Wise USD', institution: 'Wise', type: 'wallet', currency: 'USD', balanceMinor: 31000 });
const cash = account({ name: 'Cash', type: 'cash', balanceMinor: 9500 });

const mixed: AccountsResponse = {
  accounts: [ing, savings, travel, wise, cash],
  totals: [
    { currency: 'EUR', balanceMinor: 704500 },
    { currency: 'USD', balanceMinor: 31000 },
  ],
};
const euroOnly: AccountsResponse = {
  accounts: [ing, savings],
  totals: [{ currency: 'EUR', balanceMinor: 634000 }],
};

const viewProps: AccountsViewProps = {
  locale: 'en-IE',
  status: 'ready',
  fetching: false,
  data: mixed,
  selectedId: undefined,
  onRetry: () => {},
};

describe('AccountsView', () => {
  it('shows a loading line, under the heading', () => {
    const html = render(<AccountsView {...viewProps} status="loading" data={undefined} />);

    expect(html).toContain('<h1 class="h1">Accounts</h1>');
    expect(html).toContain('<p role="status" class="t2">Loading your accounts…</p>');
    expect(html).not.toContain('Add account');
  });

  it('shows the error with Retry, inside the page', () => {
    const html = render(<AccountsView {...viewProps} status="error" data={undefined} />);

    expect(html).toContain('<h1 class="h1">Accounts</h1>');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Cannot load your accounts');
    expect(html).toMatch(/<button type="button" class="btn">Retry<\/button>/);
  });

  it('disables Retry while it tries again', () => {
    const html = render(<AccountsView {...viewProps} status="error" data={undefined} fetching />);

    expect(html).toMatch(/<button type="button" class="btn" disabled="">Trying again…<\/button>/);
  });

  it('says there are no accounts, and offers to add one', () => {
    const html = render(<AccountsView {...viewProps} data={{ accounts: [], totals: [] }} />);

    expect(html).toContain('No accounts yet');
    expect(html).toContain('href="/accounts/new"');
    expect(html).not.toContain('Account details');
    expect(html).not.toContain('All accounts');
  });

  it('gives the totals of each currency and the count', () => {
    expect(render(<AccountsView {...viewProps} />)).toContain('€7,045.00 and US$310.00 across 5 accounts');
    expect(render(<AccountsView {...viewProps} data={euroOnly} />)).toContain('€6,340.00 across 2 accounts');
    const one = { accounts: [ing], totals: [{ currency: 'EUR', balanceMinor: 214000 }] };
    expect(render(<AccountsView {...viewProps} data={one} />)).toContain('€2,140.00 in 1 account');
  });

  it('links to adding an account from the heading', () => {
    const html = render(<AccountsView {...viewProps} />);

    expect(html).toMatch(/<a class="btn" href="\/accounts\/new"[^>]*>Add account<\/a>/);
  });

  it('groups the accounts by institution, with bunq and Bunq as one, and "Other" last', () => {
    const html = render(<AccountsView {...viewProps} />);

    const headings = [...html.matchAll(/<h2 class="t3 group-name">([^<]*)<\/h2>/g)].map((m) => m[1]);
    expect(headings).toEqual(['bunq', 'ING', 'Wise', 'Other']);
  });

  it('shows a group’s total only when it has several accounts in one currency', () => {
    const html = render(<AccountsView {...viewProps} />);

    // bunq: €4,200.00 + €610.00. ING, Wise and Other have one account each.
    expect(html).toContain('<span class="t3 tnum">€4,810.00</span>');
    expect(html.match(/<span class="t3 tnum">€/g)).toHaveLength(1);
  });

  it('shows each account as a link with its name, type and balance', () => {
    const html = render(<AccountsView {...viewProps} />);

    expect(html).toMatch(new RegExp(`<a class="row account-row"[^>]*href="/accounts/${ing.id}"[^>]*>`));
    expect(html).toContain('<span class="clip row-name">ING Checking</span><span class="t3">Checking</span>');
    expect(html).toContain('<span class="tnum row-amount">€2,140.00</span>');
    expect(html).toContain('<span class="tnum row-amount">US$310.00</span>');
    expect(html).toContain('<span class="t3">Wallet</span>');
  });

  it('shows the share of the total when every account has one currency, and not otherwise', () => {
    expect(render(<AccountsView {...viewProps} data={euroOnly} />)).toContain('34% of total');
    expect(render(<AccountsView {...viewProps} data={euroOnly} />)).toContain('66% of total');
    expect(render(<AccountsView {...viewProps} />)).not.toContain('% of total');
  });

  it('selects the first account in the list, and marks only it', () => {
    const html = render(<AccountsView {...viewProps} />);

    // bunq Savings comes first: the "bunq" group sorts before ING.
    expect(html.match(/aria-current="true"/g)).toHaveLength(1);
    expect(html).toMatch(new RegExp(`aria-current="true"[^>]*href="/accounts/${savings.id}"|href="/accounts/${savings.id}"[^>]*aria-current="true"`));
    expect(html).toMatch(/<section class="card account-detail" aria-label="Account details">[\s\S]*<h2 class="h2">bunq Savings<\/h2>/);
  });

  it('shows the account the address names', () => {
    const html = render(<AccountsView {...viewProps} selectedId={wise.id} />);

    expect(html).toMatch(/aria-label="Account details">[\s\S]*<h2 class="h2">Wise USD<\/h2>/);
    expect(html).toMatch(new RegExp(`aria-current="true"[^>]*href="/accounts/${wise.id}"|href="/accounts/${wise.id}"[^>]*aria-current="true"`));
  });

  it('shows the selected account’s balance, opening balance, date and Edit link', () => {
    const html = render(<AccountsView {...viewProps} selectedId={ing.id} />);

    expect(html).toContain('<span class="figure detail-figure tnum">€2,140.00</span>');
    expect(html).toContain('Opening balance €2,140.00 on 1 Nov 2026');
    expect(html).toContain('Checking · ING · EUR');
    expect(html).toMatch(new RegExp(`<a class="btn" href="/accounts/${ing.id}/edit"[^>]*>Edit account</a>`));
  });

  it('shows an overdrawn balance with the true minus sign', () => {
    const overdrawn = account({ name: 'Overdraft', balanceMinor: -1230 });
    const data = { accounts: [overdrawn], totals: [{ currency: 'EUR', balanceMinor: -1230 }] };

    expect(render(<AccountsView {...viewProps} data={data} />)).toContain('−€12.30');
  });

  it('says where the records will go, and has no Transfer or Reconcile button', () => {
    const html = render(<AccountsView {...viewProps} />);

    expect(html).toContain('No records yet. Until records can be added, the balance is the opening balance.');
    expect(html).not.toMatch(/Transfer|Reconcile/);
  });

  it('shows the drawer it is given', () => {
    expect(render(<AccountsView {...viewProps}><dialog id="drawer" /></AccountsView>)).toContain('<dialog id="drawer">');
  });

  it('keeps showing the accounts when a refresh failed, as the other pages do', () => {
    // The container passes "ready" whenever it has data.
    expect(render(<AccountsView {...viewProps} data={euroOnly} />)).toContain('ING Checking');
  });
});

describe('LoadError', () => {
  it('is an alert with a Retry button that waits while it retries', () => {
    expect(render(<LoadError title="Cannot load x" fetching={false} onRetry={() => {}} />)).toMatch(
      /role="alert"[\s\S]*<button type="button" class="btn">Retry<\/button>/,
    );
    expect(render(<LoadError title="Cannot load x" fetching onRetry={() => {}} />)).toContain('disabled=""');
  });
});

const formValues: AccountFormValues = {
  name: 'ING Checking',
  institution: 'ING',
  type: 'checking',
  currency: 'EUR',
  amount: '2.140,00',
  date: '2026-11-01',
};

const formProps: AccountFormViewProps = {
  mode: 'add',
  locale: 'en-IE',
  values: formValues,
  errors: {},
  serverError: null,
  pending: false,
  currencies: currencyOptions('EUR', 'en-IE'),
  institutions: ['bunq', 'ING'],
  confirmingDelete: false,
  onChange: () => {},
  onSubmit: () => {},
  onClose: () => {},
  onDeleteRequest: () => {},
  onDeleteConfirm: () => {},
  onDeleteCancel: () => {},
};

describe('AccountFormView', () => {
  it('labels every field', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html).toMatch(/<label class="label">Name<input [^>]*name="name"/);
    expect(html).toMatch(/<label class="label">Institution<input [^>]*name="institution"/);
    expect(html).toMatch(/<label class="label">Type<select [^>]*name="type"/);
    expect(html).toMatch(/<label class="label">Currency<select [^>]*name="currency"/);
    expect(html).toMatch(/<label class="label">Opening balance<span class="amount-row"><input [^>]*name="amount"/);
    expect(html).toMatch(/<label class="label">Balance on<input [^>]*type="date"[^>]*name="date"/);
  });

  it('is titled Add account, or Edit account', () => {
    expect(render(<AccountFormView {...formProps} />)).toContain('>Add account</h2>');
    expect(render(<AccountFormView {...formProps} mode="edit" />)).toContain('>Edit account</h2>');
  });

  it('has a Close button with a name', () => {
    expect(render(<AccountFormView {...formProps} />)).toMatch(/<button type="button" class="icon-btn" aria-label="Close">/);
  });

  it('takes the amount with a decimal keypad, and shows the currency beside it', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html).toMatch(/<input [^>]*inputMode="decimal"[^>]*name="amount"|<input [^>]*name="amount"[^>]*inputMode="decimal"/);
    expect(html).toContain('<span class="amount-code t2">EUR</span>');
  });

  it('shows the amount as it will be saved, and nothing for text it cannot read', () => {
    expect(render(<AccountFormView {...formProps} />)).toContain('Saved as €2,140.00');
    expect(render(<AccountFormView {...formProps} values={{ ...formValues, amount: '12,5' }} />)).toContain('Saved as €12.50');
    expect(render(<AccountFormView {...formProps} values={{ ...formValues, amount: 'abc' }} />)).not.toContain('Saved as');
  });

  it('shows how a three-digit amount is read in the user’s locale, before saving', () => {
    const nl = { ...formProps, locale: 'nl-NL', values: { ...formValues, amount: '12.345' } };

    expect(render(<AccountFormView {...nl} />)).toMatch(/Saved as €\s12\.345,00/);
    expect(render(<AccountFormView {...formProps} values={{ ...formValues, amount: '12.345' }} />)).not.toContain('Saved as');
  });

  it('says that records start the day after the balance date (D19)', () => {
    expect(render(<AccountFormView {...formProps} />)).toContain(
      'The balance at the end of this day, as your bank shows it. Records start the day after.',
    );
  });

  describe('moving the opening date earlier', () => {
    const edit = { ...formProps, mode: 'edit' as const, accountName: 'ING Checking', savedDate: '2026-11-01' };
    const note = 'Also change the opening balance to your balance at the end of this day. Otherwise records you add before 1 Nov 2026 count twice.';

    it('says to change the opening balance too, when editing and the date is earlier than the saved one', () => {
      const html = render(<AccountFormView {...edit} values={{ ...formValues, date: '2026-10-15' }} />);

      expect(html).toContain(note);
      expect(html).toMatch(/aria-describedby="account-date-hint account-date-earlier"/);
    });

    it('says nothing for the saved date, a later date, an empty date, or an account being added', () => {
      for (const date of ['2026-11-01', '2026-11-20', '']) {
        expect(render(<AccountFormView {...edit} values={{ ...formValues, date }} />)).not.toContain('count twice');
      }
      expect(render(<AccountFormView {...formProps} values={{ ...formValues, date: '2026-10-15' }} />)).not.toContain('count twice');
      expect(render(<AccountFormView {...edit} savedDate={undefined} values={{ ...formValues, date: '2026-10-15' }} />)).not.toContain('count twice');
    });

    it('links the note and the refused-date error to the field', () => {
      const html = render(
        <AccountFormView {...edit} values={{ ...formValues, date: '2026-10-15' }} errors={{ date: 'This account has records on or before that date. Choose an earlier date.' }} />,
      );

      expect(html).toMatch(/aria-describedby="account-date-hint account-date-earlier account-date-error"/);
      expect(html).toContain('<p class="form-error" id="account-date-error">This account has records on or before that date. Choose an earlier date.</p>');
    });
  });

  it('says the balance is the one at the end of the day, and shows the date as written', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html).toContain('The balance at the end of this day, as your bank shows it');
    expect(html).toContain('>1 Nov 2026</p>');
    expect(render(<AccountFormView {...formProps} values={{ ...formValues, date: '0026-11-27' }} />)).toContain('27 Nov 0026');
    expect(render(<AccountFormView {...formProps} values={{ ...formValues, date: '' }} />)).not.toContain('Nov');
  });

  it('suggests the institutions already in use', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html).toMatch(/<input [^>]*name="institution"[^>]*list="account-institutions"|<input [^>]*list="account-institutions"[^>]*name="institution"/);
    expect(html).toContain('<datalist id="account-institutions"><option value="bunq"></option><option value="ING"></option></datalist>');
  });

  it('offers every account type', () => {
    const html = render(<AccountFormView {...formProps} />);

    for (const label of ['Checking', 'Savings', 'Wallet', 'Cash', 'Other']) expect(html).toContain(`>${label}</option>`);
  });

  it('lists the currencies with the base currency first and selected', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html).toMatch(/<select [^>]*name="currency"[^>]*><option value="EUR" selected="">EUR · Euro<\/option>/);
    expect(html).toContain('<option value="JPY">JPY · Japanese Yen</option>');
  });

  it('lets the currency be chosen when adding', () => {
    expect(render(<AccountFormView {...formProps} />)).not.toMatch(/<select [^>]*name="currency"[^>]*disabled/);
  });

  it('disables the currency when editing, and says why', () => {
    const html = render(<AccountFormView {...formProps} mode="edit" accountName="ING Checking" />);

    expect(html).toMatch(/<select [^>]*name="currency"[^>]*disabled=""/);
    expect(html).toContain('The currency can&#x27;t be changed. Delete this account and add it again instead.');
    expect(html).toMatch(/<select [^>]*aria-describedby="account-currency-hint"[^>]*name="currency"|<select [^>]*name="currency"[^>]*aria-describedby="account-currency-hint"/);
  });

  it('has no Delete button when adding', () => {
    expect(render(<AccountFormView {...formProps} />)).not.toContain('Delete account');
  });

  it('has a Delete button in the danger style when editing, which asks before it deletes', () => {
    const html = render(<AccountFormView {...formProps} mode="edit" accountName="ING Checking" />);

    expect(html).toContain('<button type="button" class="btn btn-danger">Delete account</button>');
    expect(html).not.toContain('This cannot be undone');
  });

  it('asks again inside the drawer, naming the account', () => {
    const html = render(<AccountFormView {...formProps} mode="edit" accountName="ING Checking" confirmingDelete />);

    expect(html).toContain('role="group" aria-label="Delete this account"');
    expect(html).toContain('Delete <strong>ING Checking</strong>? This cannot be undone.');
    expect(html).toContain('<button type="button" class="btn btn-danger">Delete account</button>');
    expect(html).toContain('>Keep account</button>');
  });

  it('says why the account cannot be deleted, in the place of the delete question and the Delete button', () => {
    const blocked = 'This account has records, so it cannot be deleted. Delete those records, or move them to another account, first.';
    const html = render(<AccountFormView {...formProps} mode="edit" accountName="ING Checking" deleteBlocked={blocked} />);

    expect(html).toContain(`<p class="form-error" role="alert">${blocked}</p>`);
    expect(html).not.toContain('Delete account</button>');
    expect(html).not.toContain('This cannot be undone');
    // Still asking, and blocked: the message wins, so no Delete button is left to press again.
    expect(render(<AccountFormView {...formProps} mode="edit" confirmingDelete deleteBlocked={blocked} />)).not.toContain('Keep account');
  });

  it('links a field’s error to the field with aria-describedby, and marks the field invalid', () => {
    const html = render(<AccountFormView {...formProps} errors={{ name: 'Enter a name' }} />);

    expect(html).toMatch(/<input [^>]*name="name"[^>]*aria-invalid="true"[^>]*aria-describedby="account-name-error"|<input [^>]*aria-invalid="true"[^>]*aria-describedby="account-name-error"[^>]*name="name"/);
    expect(html).toContain('<p class="form-error" id="account-name-error">Enter a name</p>');
  });

  it('describes the amount with its hint and its error', () => {
    const html = render(<AccountFormView {...formProps} errors={{ amount: 'Enter an amount, such as 2140.50' }} />);

    expect(html).toContain('aria-describedby="account-amount-hint account-amount-error"');
    expect(html).toContain('<p class="form-error" id="account-amount-error">Enter an amount, such as 2140.50</p>');
  });

  it('has no error text and no invalid marks when all is well', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html).not.toContain('aria-invalid');
    // No field error paragraph: only the empty alert region for errors that belong to no field.
    expect(html).not.toMatch(/id="account-\w+-error"/);
    expect(html).not.toMatch(/aria-describedby="[^"]*-error/);
  });

  it('shows an error that belongs to no field in the alert region', () => {
    const html = render(<AccountFormView {...formProps} serverError="This account no longer exists." />);

    expect(html).toContain('<p class="form-error" role="alert">This account no longer exists.</p>');
    expect(render(<AccountFormView {...formProps} />)).toContain('<p class="form-error" role="alert"></p>');
  });

  it('disables Save while it saves', () => {
    expect(render(<AccountFormView {...formProps} />)).toContain('<button type="submit" class="btn btn-primary">Add account</button>');
    expect(render(<AccountFormView {...formProps} pending />)).toContain('<button type="submit" class="btn btn-primary" disabled="">Saving…</button>');
    expect(render(<AccountFormView {...formProps} mode="edit" />)).toContain('>Save changes</button>');
  });

  it('limits the name and the institution to the length the API accepts', () => {
    const html = render(<AccountFormView {...formProps} />);

    expect(html.match(/maxLength="100"/g)).toHaveLength(2);
  });

  it('leaves checking to the shared schema', () => {
    expect(render(<AccountFormView {...formProps} />)).toContain('<form class="drawer-body" noValidate="">');
  });
});

const cardProps: AccountsCardViewProps = {
  locale: 'en-IE',
  status: 'ready',
  fetching: false,
  data: mixed,
  onRetry: () => {},
};

describe('AccountsCardView', () => {
  it('lists the accounts with their balances, each linking to its page', () => {
    const html = render(<AccountsCardView {...cardProps} />);

    expect(html).toContain('<h2 id="accounts-card-title" class="h2">Accounts</h2>');
    expect(html).toMatch(new RegExp(`<a class="row account-row" href="/accounts/${ing.id}"[^>]*>`));
    expect(html).toContain('<span class="clip row-name">ING Checking</span>');
    expect(html).toContain('<span class="tnum row-amount">€2,140.00</span>');
    expect(html).toContain('<span class="tnum row-amount">US$310.00</span>');
    expect(html).toContain('<span class="t3 clip">Savings</span>');
  });

  it('links to the Accounts tab', () => {
    expect(render(<AccountsCardView {...cardProps} />)).toMatch(/<a class="card-link" href="\/accounts"[^>]*>All accounts<\/a>/);
  });

  it('links to adding the first account when there are none', () => {
    const html = render(<AccountsCardView {...cardProps} data={{ accounts: [], totals: [] }} />);

    expect(html).toContain('No accounts yet.');
    expect(html).toMatch(/<a class="text-link" href="\/accounts\/new"[^>]*>Add your first account<\/a>/);
    expect(html).not.toContain('row account-row');
  });

  it('shows the loading line, and keeps the heading and link', () => {
    const html = render(<AccountsCardView {...cardProps} status="loading" data={undefined} />);

    expect(html).toContain('<p role="status" class="t2">Loading your accounts…</p>');
    expect(html).toContain('All accounts');
  });

  it('shows the error with Retry inside the card', () => {
    const html = render(<AccountsCardView {...cardProps} status="error" data={undefined} />);

    expect(html).toContain('Cannot load your accounts');
    expect(html).toMatch(/<button type="button" class="btn">Retry<\/button>/);
  });
});

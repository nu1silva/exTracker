import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import type { Account, Category, MoneyRecord } from '@extracker/shared';
import { RecordFormView, type RecordFormFields, type RecordFormViewProps } from '../src/RecordForm.tsx';
import type { RecordFormValues } from '../src/record-form.ts';

function render(node: ReactNode) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function account(n: number, overrides: Partial<Account>): Account {
  return {
    id: id(n),
    name: 'Account',
    institution: null,
    type: 'checking',
    currency: 'EUR',
    openingBalanceMinor: 0,
    openingDate: '2026-11-01',
    balanceMinor: 0,
    archived: false,
    ...overrides,
  };
}
const ing = account(1, { name: 'ING Checking', balanceMinor: 348615 });
const cash = account(2, { name: 'Cash', type: 'cash', balanceMinor: 9500 });
const wise = account(3, { name: 'Wise USD', currency: 'USD', balanceMinor: 84240, openingDate: '2026-11-10' });

const food: Category = { id: id(101), parentId: null, name: 'Food', kind: 'expense', color: 'orange', archived: false };
const groceries: Category = { id: id(102), parentId: food.id, name: 'Groceries', kind: 'expense', color: null, archived: false };
const shopping: Category = { id: id(103), parentId: null, name: 'Shopping', kind: 'expense', color: 'green', archived: false };
const other: Category = { id: id(104), parentId: shopping.id, name: 'Other', kind: 'expense', color: null, archived: false };
const salary: Category = { id: id(105), parentId: null, name: 'Salary', kind: 'income', color: null, archived: false };
const categories = [food, groceries, shopping, other, salary];

const values: RecordFormValues = {
  kind: 'expense',
  amount: '61.00',
  accountId: ing.id,
  toAccountId: '',
  toAmount: '',
  categoryId: groceries.id,
  date: '2026-11-24',
  description: 'Albert Heijn',
};

function fields(overrides: Partial<RecordFormFields> = {}): RecordFormFields {
  return {
    accounts: [ing, cash, wise],
    categories,
    locale: 'en-IE',
    values,
    errors: {},
    serverError: null,
    pending: false,
    today: '2026-11-25',
    confirmingDelete: false,
    onKind: () => {},
    onChange: () => {},
    onSubmit: () => {},
    onDeleteRequest: () => {},
    onDeleteConfirm: () => {},
    onDeleteCancel: () => {},
    ...overrides,
  };
}

function props(overrides: Partial<RecordFormViewProps> = {}, form: Partial<RecordFormFields> = {}): RecordFormViewProps {
  return {
    mode: 'add',
    status: 'ready',
    fetching: false,
    onRetry: () => {},
    onClose: () => {},
    form: fields(form),
    ...overrides,
  };
}

/** The opening tag of the field with this name. React writes attributes in its own order, so tests read them one by one. */
function field(html: string, name: string): string {
  const match = new RegExp(`<(?:input|select)[^>]*name="${name}"[^>]*>`).exec(html);
  if (!match) throw new Error(`no field named ${name}`);
  return match[0];
}

const transfer: RecordFormValues = { ...values, kind: 'transfer', categoryId: '', toAccountId: cash.id };

const archivedCash: Account = { ...cash, archived: true, balanceMinor: 0 };
const onCash: MoneyRecord = {
  id: id(501),
  kind: 'expense',
  date: '2026-11-20',
  description: 'Bakery',
  accountId: cash.id,
  amountMinor: 450,
  categoryId: groceries.id,
  toAccountId: null,
  toAmountMinor: null,
};
/** Editing a record on an archived account, which the drawer shows read-only (D5). */
const frozen = () => props({ mode: 'edit' }, { record: onCash, accounts: [ing, archivedCash, wise] });

describe('RecordFormView', () => {
  it('is titled Add record, or Edit record when editing', () => {
    expect(render(<RecordFormView {...props()} />)).toContain('>Add record</h2>');
    expect(render(<RecordFormView {...props({ mode: 'edit' })} />)).toContain('>Edit record</h2>');
  });

  it('offers the four kinds as a labelled group, with the current one pressed', () => {
    const html = render(<RecordFormView {...props()} />);
    expect(html).toMatch(/role="group" aria-label="Kind of record"/);
    for (const label of ['Expense', 'Income', 'Transfer', 'Refund']) expect(html).toContain(`>${label}</button>`);
    expect(html).toMatch(/aria-pressed="true"[^>]*>Expense<\/button>/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>Transfer<\/button>/);
  });

  it('labels every field of an expense, and fills in the values', () => {
    const html = render(<RecordFormView {...props()} />);
    for (const label of ['Amount', 'Category', 'Account', 'Date', 'Description']) {
      expect(html, label).toMatch(new RegExp(`<label[^>]*>(<span[^>]*>)?${label}[<\\s]`));
    }
    expect(field(html, 'amount')).toContain('value="61.00"');
    expect(field(html, 'description')).toContain('placeholder="Optional"');
    expect(field(html, 'description')).toContain('value="Albert Heijn"');
    expect(field(html, 'date')).toContain('value="2026-11-24"');
    expect(html).toContain('Saved as €61.00');
    // The account's currency is beside the amount.
    expect(html).toContain('<span class="record-currency">EUR</span>');
    expect(html).toContain('>Save expense</button>');
  });

  it('lists the accounts with their balances, by name, with the chosen one selected', () => {
    const html = render(<RecordFormView {...props()} />);
    expect(html).toContain('>Cash, €95.00</option>');
    expect(html).toContain('<option value="' + ing.id + '" selected="">ING Checking, €3,486.15</option>');
    expect(html.indexOf('>Cash,')).toBeLessThan(html.indexOf('>ING Checking,'));
  });

  it('lists the categories of the kind, a subcategory with its parent, with "Choose a category" first', () => {
    const html = render(<RecordFormView {...props()} />);
    const select = html.slice(html.indexOf('name="categoryId"'), html.indexOf('</select>', html.indexOf('name="categoryId"')));
    expect(select).toMatch(/Choose a category<\/option>.*>Food<\/option>.*>Food › Groceries<\/option>.*>Shopping<\/option>.*>Shopping › Other<\/option>/);
    expect(select).not.toContain('Salary');
    expect(select).toContain(`<option value="${groceries.id}" selected="">`);
  });

  it('lists the income categories for income, and the same ones as an expense for a refund', () => {
    const income = render(<RecordFormView {...props({}, { values: { ...values, kind: 'income', categoryId: '' } })} />);
    expect(income).toContain('>Salary</option>');
    expect(income).not.toContain('>Food</option>');
    expect(income).toContain('>Save income</button>');
    const refund = render(<RecordFormView {...props({}, { values: { ...values, kind: 'refund' } })} />);
    expect(refund).toContain('>Food › Groceries</option>');
    expect(refund).toContain('>Save refund</button>');
  });

  it('points to Settings when there are no categories of the kind, in place of the field', () => {
    const html = render(<RecordFormView {...props({}, { categories: [salary] })} />);
    expect(html).not.toContain('name="categoryId"');
    expect(html).toContain('You have no expense categories yet.');
    expect(html).toMatch(/href="\/settings\/categories"[^>]*>Add one in Settings, Categories<\/a>/);
    const income = render(<RecordFormView {...props({}, { categories: [food], values: { ...values, kind: 'income' } })} />);
    expect(income).toContain('You have no income categories yet.');
  });

  it('leaves archived categories out, but keeps the record’s own, labelled archived (D9)', () => {
    const archivedFood = { ...food, archived: true };
    const list = [archivedFood, groceries, shopping, other, salary];
    const add = render(<RecordFormView {...props({}, { categories: list, values: { ...values, categoryId: '' } })} />);
    expect(add).not.toContain('Groceries');
    expect(add).toContain('>Shopping › Other</option>');
    const edit = render(<RecordFormView {...props({ mode: 'edit' }, { categories: list, record: onCash, accounts: [ing, cash, wise] })} />);
    expect(edit).toContain(`<option value="${groceries.id}" selected="">Food › Groceries (archived)</option>`);
    expect(edit).not.toContain('>Food</option>');
  });

  it('says when every category of the kind is archived, and points to Settings to restore one', () => {
    const html = render(
      <RecordFormView {...props({}, { categories: categories.map((category) => ({ ...category, archived: true })) })} />,
    );
    expect(html).toContain('Your expense categories are all archived.');
    expect(html).toMatch(/href="\/settings\/categories"[^>]*>Restore one in Settings, Categories<\/a>/);
    expect(html).not.toContain('name="categoryId"');
  });

  it('shows From and To, "Amount sent" and no category for a transfer', () => {
    const html = render(<RecordFormView {...props({}, { values: transfer })} />);
    expect(html).toContain('Amount sent');
    expect(html).toMatch(/<label[^>]*>From<select/);
    expect(html).toMatch(/<label[^>]*>To<select/);
    expect(html).not.toContain('name="categoryId"');
    expect(html).not.toMatch(/<label[^>]*>Account</);
    expect(html).toContain('>Save transfer</button>');
  });

  it('leaves the first account out of the second, and asks to choose when none is chosen', () => {
    const html = render(<RecordFormView {...props({}, { values: { ...transfer, toAccountId: '' } })} />);
    const to = html.slice(html.indexOf('name="toAccountId"'), html.indexOf('</select>', html.indexOf('name="toAccountId"')));
    expect(to).toContain('>Choose an account</option>');
    expect(to).toContain('>Cash, €95.00</option>');
    expect(to).not.toContain('ING Checking');
  });

  it('asks for the amount received only between currencies, with the person’s rate', () => {
    const within = render(<RecordFormView {...props({}, { values: transfer })} />);
    expect(within).not.toContain('name="toAmount"');
    expect(within).not.toContain('Amount received');

    const between = render(
      <RecordFormView {...props({}, { values: { ...transfer, amount: '100', toAccountId: wise.id, toAmount: '107.64' } })} />,
    );
    expect(between).toContain('Amount received in USD');
    expect(field(between, 'toAmount')).toContain('value="107.64"');
    expect(between).toContain('Saved as US$107.64');
    expect(between).toContain('Your rate: 1 EUR = 1.0764 USD.');
    expect(between).not.toMatch(/ECB/);

    const waiting = render(<RecordFormView {...props({}, { values: { ...transfer, toAccountId: wise.id } })} />);
    expect(waiting).toContain('Amount received in USD');
    expect(waiting).not.toContain('Your rate: 1');
  });

  it('limits the date to a year from today', () => {
    const html = render(<RecordFormView {...props()} />);
    expect(field(html, 'date')).toContain('type="date"');
    expect(field(html, 'date')).toContain('max="2027-11-25"');
    expect(html).toContain('24 Nov 2026');
  });

  it('limits the description to 200 characters', () => {
    expect(field(render(<RecordFormView {...props()} />), 'description')).toContain('maxLength="200"');
  });

  it('offers Delete only when editing, as a danger button, and asks first', () => {
    expect(render(<RecordFormView {...props()} />)).not.toContain('Delete record');
    const editing = render(<RecordFormView {...props({ mode: 'edit' })} />);
    expect(editing).toMatch(/class="btn btn-danger"[^>]*>Delete record<\/button>/);
    const asking = render(<RecordFormView {...props({ mode: 'edit' }, { confirmingDelete: true })} />);
    expect(asking).toContain('Delete this record? This cannot be undone.');
    expect(asking).toContain('>Keep record</button>');
    expect(asking).toMatch(/role="group" aria-label="Delete this record"/);
  });

  it('shows Saving… and disables the buttons while a request runs', () => {
    const html = render(<RecordFormView {...props({}, { pending: true })} />);
    expect(html).toMatch(/<button type="submit" class="btn btn-primary" disabled="">Saving…<\/button>/);
    expect(html).toMatch(/<button type="button" class="btn" disabled="">Cancel<\/button>/);
  });

  it('links a field’s error with aria-describedby, and marks the field invalid', () => {
    const html = render(
      <RecordFormView {...props({}, { errors: { amount: 'Enter an amount above zero', categoryId: 'Choose a category' } })} />,
    );
    expect(field(html, 'amount')).toContain('aria-invalid="true"');
    expect(field(html, 'amount')).toContain('aria-describedby="record-amount-error"');
    expect(html).toContain('<p class="form-error" id="record-amount-error">Enter an amount above zero</p>');
    expect(field(html, 'categoryId')).toContain('aria-invalid="true"');
    expect(field(html, 'categoryId')).toContain('aria-describedby="record-categoryId-error"');
    expect(html).toContain('id="record-categoryId-error"');
    // A field with no error has neither.
    expect(field(html, 'date')).not.toContain('aria-invalid');
    expect(field(html, 'date')).not.toContain('aria-describedby');
  });

  it('shows an error that belongs to no field in the alert region', () => {
    const html = render(<RecordFormView {...props({}, { serverError: 'This record no longer exists.' })} />);
    expect(html).toContain('<p class="form-error" role="alert">This record no longer exists.</p>');
  });

  it('links an opening-date error to the account to edit', () => {
    const message = "ING Checking's opening balance is from 1 Nov 2026. Choose a later date.";
    const escaped = message.replace("'", '&#x27;');
    const html = render(<RecordFormView {...props({}, { values: { ...values, date: '2026-11-01' }, errors: { date: message } })} />);
    expect(html).toContain(escaped);
    expect(field(html, 'date')).toContain('aria-describedby="record-date-error"');
    expect(html).toMatch(new RegExp(`href="/accounts/${ing.id}/edit"[^>]*>Edit ING Checking</a>`));
    // Another date error, or none, has no link.
    const other = render(<RecordFormView {...props({}, { values: { ...values, date: '2027-12-30' }, errors: { date: 'Choose a date within a year from today' } })} />);
    expect(other).not.toContain('/edit');
    expect(render(<RecordFormView {...props()} />)).not.toContain('/edit');
  });

  it('names the account of a transfer whose opening date is the one in the way', () => {
    const html = render(
      <RecordFormView
        {...props(
          {},
          {
            values: { ...transfer, toAccountId: wise.id, toAmount: '5', date: '2026-11-05' },
            errors: { date: "Wise USD's opening balance is from 10 Nov 2026." },
          },
        )}
      />,
    );
    expect(html).toMatch(new RegExp(`href="/accounts/${wise.id}/edit"[^>]*>Edit Wise USD</a>`));
  });

  it('has no inline style, which the Content-Security-Policy refuses', () => {
    for (const values of [
      props(),
      props({ mode: 'edit' }, { confirmingDelete: true, errors: { amount: 'x', date: 'y' }, serverError: 'z' }),
      props({}, { values: { ...transfer, toAccountId: wise.id } }),
      props({}, { accounts: [] }),
      frozen(),
      props({}, { accounts: [archivedCash] }),
    ]) {
      expect(render(<RecordFormView {...values} />)).not.toMatch(/style=/);
    }
  });

  it('says to add an account first when there are none, and has no form', () => {
    const html = render(<RecordFormView {...props({}, { accounts: [] })} />);
    expect(html).toContain('A record belongs to an account. Add your first account, then come back.');
    expect(html).toMatch(/href="\/accounts\/new"[^>]*>Add account<\/a>/);
    expect(html).not.toContain('<form');
    expect(html).toContain('>Add record</h2>');
  });

  it('shows a record on an archived account read-only, with no form, Save or Delete (D5)', () => {
    const html = render(<RecordFormView {...frozen()} />);
    expect(html).toContain('>Record</h2>');
    expect(html).toContain('Bakery');
    expect(html).toContain('€4.50');
    expect(html).toContain('This record is on Cash, which is archived. Restore the account to change or delete this record.');
    expect(html).toMatch(new RegExp(`href="/accounts/${cash.id}"[^>]*>Go to Cash</a>`));
    expect(html).toMatch(/<button type="button" class="btn">Close<\/button>/);
    expect(html).not.toContain('<form');
    expect(html).not.toContain('Save');
    expect(html).not.toContain('Delete record');
  });

  it('shows a transfer read-only when only its other side is archived', () => {
    const html = render(
      <RecordFormView
        {...props(
          { mode: 'edit' },
          {
            record: { ...onCash, kind: 'transfer', categoryId: null, accountId: ing.id, toAccountId: cash.id, toAmountMinor: 450 },
            accounts: [ing, archivedCash, wise],
          },
        )}
      />,
    );
    expect(html).toContain('This record is on Cash, which is archived.');
    expect(html).not.toContain('<form');
  });

  it('edits a record as usual when its accounts are active', () => {
    const html = render(<RecordFormView {...props({ mode: 'edit' }, { record: onCash })} />);
    expect(html).toContain('>Edit record</h2>');
    expect(html).toContain('<form');
  });

  it('says to restore or add an account when every account is archived, and has no form', () => {
    const html = render(<RecordFormView {...props({}, { accounts: [archivedCash] })} />);
    expect(html).toContain('Your accounts are all archived. Restore one, or add an account.');
    expect(html).toMatch(/href="\/accounts"[^>]*>Go to Accounts<\/a>/);
    expect(html).toMatch(/href="\/accounts\/new"[^>]*>Add account<\/a>/);
    expect(html).not.toContain('<form');
  });

  it('leaves archived accounts out of every account list', () => {
    const add = render(<RecordFormView {...props({}, { accounts: [ing, archivedCash, wise] })} />);
    expect(add).not.toContain('>Cash,');
    expect(add).toContain('>ING Checking,');
    const transferForm = render(
      <RecordFormView
        {...props({}, { accounts: [ing, archivedCash, wise], values: { ...transfer, toAccountId: wise.id } })}
      />,
    );
    expect(transferForm).not.toContain('>Cash,');
    expect(transferForm).toContain('>Wise USD,');
  });

  it('shows a loading line, with the title and Close and no form, until everything is in', () => {
    const html = render(<RecordFormView {...props({ status: 'loading', form: undefined })} />);
    expect(html).toContain('<p role="status" class="t2">Loading…</p>');
    expect(html).toContain('>Add record</h2>');
    expect(html).toContain('aria-label="Close"');
    expect(html).not.toContain('<form');
    expect(html).not.toContain('name="amount"');
  });

  it('shows the page’s load error with Retry, and no form, after a failure', () => {
    const html = render(<RecordFormView {...props({ status: 'error', form: undefined })} />);
    expect(html).toContain('role="alert"');
    expect(html).toContain('Cannot load the form');
    expect(html).toMatch(/<button type="button" class="btn">Retry<\/button>/);
    expect(html).not.toContain('<form');
    const trying = render(<RecordFormView {...props({ status: 'error', fetching: true, form: undefined })} />);
    expect(trying).toMatch(/<button type="button" class="btn" disabled="">Trying again…<\/button>/);
  });

  it('does not draw a form that has no values yet, whatever the status says', () => {
    expect(render(<RecordFormView {...props({ form: undefined })} />)).not.toContain('<form');
  });
});

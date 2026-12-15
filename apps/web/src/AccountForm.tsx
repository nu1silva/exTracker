import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import {
  ACCOUNT_NAME_MAX_LENGTH,
  ACCOUNT_TYPES,
  INSTITUTION_MAX_LENGTH,
  type Account,
  type CreateAccountInput,
  type MeResponse,
} from '@extracker/shared';
import { archiveAccount, createAccount, deleteAccount, updateAccount, accountsQueryKey } from './accounts.ts';
import {
  ACCOUNT_FORM_FIELDS,
  currencyOptions,
  initialAccountForm,
  validateAccountForm,
  type AccountFormErrors,
  type AccountFormField,
  type AccountFormValues,
  type CurrencyOption,
} from './account-form.ts';
import { institutionNames } from './account-groups.ts';
import { isAccountInUse, isNameTaken, isRecordsBeforeOpeningDate, messageForAccountError } from './account-errors.ts';
import { accountTypeLabel } from './account-types.ts';
import { FormError } from './auth-page.tsx';
import { formatDate } from './dates.ts';
import { formatMoney, parseAmount } from './money.ts';

export interface AccountFormViewProps {
  mode: 'add' | 'edit';
  locale: string;
  values: AccountFormValues;
  errors: AccountFormErrors;
  /** An error that belongs to no field, such as the network being down. */
  serverError: string | null;
  pending: boolean;
  currencies: CurrencyOption[];
  /** The institutions already in use, as suggestions, so "bunq" stays one group. */
  institutions: string[];
  /** The account being edited, for the delete question. */
  accountName?: string | undefined;
  /** The opening date the account has now, so a date moved earlier can say what to change with it. */
  savedDate?: string | undefined;
  confirmingDelete: boolean;
  /** Why the account cannot be deleted, shown where the delete question was, with Archive below it. */
  deleteBlocked?: string | null | undefined;
  /**
   * The account being edited is archived: its opening balance and date are read-only (D8), and it
   * offers no Archive. Restore is on its details card.
   */
  archived?: boolean | undefined;
  /** An active account's balance is zero, so it can be archived (D2). */
  canArchive?: boolean | undefined;
  onChange: (field: AccountFormField, value: string) => void;
  onSubmit: () => void;
  onClose: () => void;
  onDeleteRequest: () => void;
  onDeleteConfirm: () => void;
  onDeleteCancel: () => void;
  onArchive?: (() => void) | undefined;
}

const dateHint = 'The balance at the end of this day, as your bank shows it. Records start the day after.';
const currencyHint = "The currency can't be changed. Delete this account and add it again instead.";
const archivedOpeningHint = 'Restore the account to change these.';

/** The ids that describe a field: its hint, and its error when it has one. */
function describedBy(field: AccountFormField, hint: boolean, error: string | undefined, extra?: string): string | undefined {
  const ids = [hint ? `account-${field}-hint` : '', extra ?? '', error ? `account-${field}-error` : ''].filter(Boolean);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

function FieldNote({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p className="t3 field-note" id={id}>
      {children}
    </p>
  );
}

/**
 * Archive, for an active account: the button and what it does, or, when the balance is not zero, how
 * to bring it there. Archive is not red: red is only for deleting.
 */
function ArchiveControl({ canArchive, pending, onArchive }: { canArchive: boolean; pending: boolean; onArchive: () => void }) {
  if (!canArchive) {
    return (
      <p className="t2 field-note">
        To archive this account, bring its balance to zero first: transfer what is left, or record how it was spent.
      </p>
    );
  }
  return (
    <div className="archive-control">
      <button type="button" className="btn" onClick={onArchive} disabled={pending} aria-describedby="account-archive-hint">
        Archive account
      </button>
      <p className="t3 field-note" id="account-archive-hint">
        Leaves the record form and the lists. Its records are kept.
      </p>
    </div>
  );
}

function FieldError({ field, message }: { field: AccountFormField; message: string | undefined }) {
  return message ? (
    <p className="form-error" id={`account-${field}-error`}>
      {message}
    </p>
  ) : null;
}

/** The add and edit form, from props only. AccountFormDrawer holds its state. */
export function AccountFormView(props: AccountFormViewProps) {
  const { mode, locale, values, errors, serverError, pending, currencies, institutions, confirmingDelete } = props;
  const editing = mode === 'edit';
  // An archived account keeps its opening balance and date, which would move its balance off zero (D8).
  const openingLocked = editing && props.archived === true;
  const archiveControl =
    editing && !props.archived ? (
      <ArchiveControl canArchive={props.canArchive === true} pending={pending} onArchive={() => props.onArchive?.()} />
    ) : null;

  const amount = parseAmount(values.amount, values.currency, locale);
  // What will be saved, shown while typing, so a separator read the other way round is seen early.
  const amountPreview = amount.ok ? `Saved as ${formatMoney(amount.minor, values.currency, locale)}` : '';
  const datePreview = /^\d{4}-\d{2}-\d{2}$/.test(values.date) ? formatDate(values.date, locale) : '';
  // Records are counted after the opening date (D2). A date moved earlier with the same balance
  // would count the records between the two dates twice, so the form says what to change with it.
  const movedEarlier = editing && props.savedDate !== undefined && datePreview !== '' && values.date < props.savedDate;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onSubmit();
  }

  return (
    // noValidate: the shared schema checks the fields, and its messages go in one place.
    <form className="drawer-body" onSubmit={handleSubmit} noValidate>
      <div className="drawer-head">
        <h2 id="account-form-title" className="drawer-title">
          {editing ? 'Edit account' : 'Add account'}
        </h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={props.onClose}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="m5 5 10 10M15 5 5 15" />
          </svg>
        </button>
      </div>

      <FormError message={serverError} />

      <div className="form-field">
        <label className="label">
          Name
          <input
            className="field"
            name="name"
            value={values.name}
            maxLength={ACCOUNT_NAME_MAX_LENGTH}
            autoComplete="off"
            required
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={describedBy('name', false, errors.name)}
            onChange={(event) => props.onChange('name', event.target.value)}
          />
        </label>
        <FieldError field="name" message={errors.name} />
      </div>

      <div className="form-field">
        <label className="label">
          Institution
          <input
            className="field"
            name="institution"
            list="account-institutions"
            value={values.institution}
            maxLength={INSTITUTION_MAX_LENGTH}
            autoComplete="off"
            aria-invalid={errors.institution ? true : undefined}
            aria-describedby={describedBy('institution', true, errors.institution)}
            onChange={(event) => props.onChange('institution', event.target.value)}
          />
        </label>
        <datalist id="account-institutions">
          {institutions.map((institution) => (
            <option value={institution} key={institution} />
          ))}
        </datalist>
        <FieldNote id="account-institution-hint">Optional. Accounts at the same institution are grouped.</FieldNote>
        <FieldError field="institution" message={errors.institution} />
      </div>

      <div className="form-field">
        <label className="label">
          Type
          <select
            className="field"
            name="type"
            value={values.type}
            onChange={(event) => props.onChange('type', event.target.value)}
          >
            {ACCOUNT_TYPES.map((type) => (
              <option value={type} key={type}>
                {accountTypeLabel(type)}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="form-field">
        <label className="label">
          Currency
          <select
            className="field"
            name="currency"
            value={values.currency}
            disabled={editing}
            aria-describedby={describedBy('currency', editing, undefined)}
            onChange={(event) => props.onChange('currency', event.target.value)}
          >
            {currencies.map((currency) => (
              <option value={currency.code} key={currency.code}>
                {currency.label}
              </option>
            ))}
          </select>
        </label>
        {editing && <FieldNote id="account-currency-hint">{currencyHint}</FieldNote>}
      </div>

      <div className="form-field">
        <label className="label">
          Opening balance
          <span className="amount-row">
            <input
              className="field tnum"
              name="amount"
              inputMode="decimal"
              value={values.amount}
              autoComplete="off"
              required
              readOnly={openingLocked}
              aria-invalid={errors.amount ? true : undefined}
              aria-describedby={
                openingLocked ? 'account-opening-archived' : describedBy('amount', true, errors.amount)
              }
              onChange={(event) => props.onChange('amount', event.target.value)}
            />
            <span className="amount-code t2">{values.currency}</span>
          </span>
        </label>
        {!openingLocked && <FieldNote id="account-amount-hint">Use a minus sign if the account is overdrawn.</FieldNote>}
        <p className="t3 tnum field-note" aria-live="polite">
          {amountPreview}
        </p>
        <FieldError field="amount" message={errors.amount} />
      </div>

      <div className="form-field">
        <label className="label">
          Balance on
          <input
            className="field"
            type="date"
            name="date"
            value={values.date}
            required
            readOnly={openingLocked}
            aria-invalid={errors.date ? true : undefined}
            aria-describedby={
              openingLocked
                ? 'account-opening-archived'
                : describedBy('date', true, errors.date, movedEarlier ? 'account-date-earlier' : undefined)
            }
            onChange={(event) => props.onChange('date', event.target.value)}
          />
        </label>
        {openingLocked ? (
          <FieldNote id="account-opening-archived">{archivedOpeningHint}</FieldNote>
        ) : (
          <FieldNote id="account-date-hint">{dateHint}</FieldNote>
        )}
        {movedEarlier && props.savedDate !== undefined && (
          <FieldNote id="account-date-earlier">
            Also change the opening balance to your balance at the end of this day. Otherwise records you add
            before {formatDate(props.savedDate, locale)} count twice.
          </FieldNote>
        )}
        <p className="t3 tnum field-note" aria-live="polite">
          {datePreview}
        </p>
        <FieldError field="date" message={errors.date} />
      </div>

      <div className="drawer-actions">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Saving…' : editing ? 'Save changes' : 'Add account'}
        </button>
        <button type="button" className="btn" onClick={props.onClose} disabled={pending}>
          Cancel
        </button>
      </div>

      {/* After a refused delete, Archive moves below the message that offers it. */}
      {archiveControl && !props.deleteBlocked && <div className="archive-zone">{archiveControl}</div>}

      {editing && (
        <div className="delete-zone">
          {props.deleteBlocked ? (
            <div className="delete-confirm">
              <p className="form-error" role="alert">
                {props.deleteBlocked}
              </p>
              {archiveControl}
            </div>
          ) : confirmingDelete ? (
            <div role="group" aria-label="Delete this account" className="delete-confirm">
              <p>
                Delete <strong>{props.accountName ?? 'this account'}</strong>? This cannot be undone.
              </p>
              <div className="drawer-actions">
                <button type="button" className="btn btn-danger" onClick={props.onDeleteConfirm} disabled={pending}>
                  Delete account
                </button>
                <button type="button" className="btn" onClick={props.onDeleteCancel} disabled={pending}>
                  Keep account
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-danger" onClick={props.onDeleteRequest} disabled={pending}>
              Delete account
            </button>
          )}
        </div>
      )}
    </form>
  );
}

export interface AccountFormDrawerProps {
  mode: 'add' | 'edit';
  user: MeResponse;
  /** All the user's accounts, for the institution suggestions. */
  accounts: Account[];
  /** The account being edited. */
  account?: Account;
}

/**
 * The form in a modal <dialog>, which keeps focus inside and closes on Escape with no extra code.
 * It has its own address, so closing it navigates back to the account, and the Back button closes it.
 */
export function AccountFormDrawer({ mode, user, accounts, account }: AccountFormDrawerProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const focusFirstError = useRef(false);

  const [values, setValues] = useState<AccountFormValues>(() =>
    initialAccountForm(account, user),
  );
  const [errors, setErrors] = useState<AccountFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteBlocked, setDeleteBlocked] = useState<string | null>(null);

  const currencies = useMemo(() => currencyOptions(user.baseCurrency, user.locale), [user.baseCurrency, user.locale]);
  const institutions = useMemo(() => institutionNames(accounts, user.locale), [accounts, user.locale]);
  const backTo = account ? `/accounts/${account.id}` : '/accounts';

  // StrictMode runs effects twice in development. showModal() on an open dialog throws, and a
  // close() in a cleanup would fire the close event and navigate away at once, so neither.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[name="name"]')?.focus();
  }, []);

  // After a refused submit, move to the first field with an error, so a screen reader reads it.
  // Only then: an error that clears while someone types in another field must not steal focus.
  useEffect(() => {
    if (!focusFirstError.current) return;
    focusFirstError.current = false;
    const first = ACCOUNT_FORM_FIELDS.find((field) => errors[field]);
    if (first) dialogRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  }, [errors]);

  // Waits for the list to load again, so the page finds the new account when it navigates to it.
  const refreshAccounts = () => queryClient.invalidateQueries({ queryKey: accountsQueryKey });
  const save = useMutation({
    mutationFn: (input: CreateAccountInput) => {
      if (!account) return createAccount(input);
      // The currency cannot change, and the API refuses a body that has one.
      const { currency: _currency, ...changes } = input;
      return updateAccount(account.id, changes);
    },
    onSuccess: refreshAccounts,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteAccount(id), onSuccess: refreshAccounts });
  const archive = useMutation({ mutationFn: (id: string) => archiveAccount(id), onSuccess: refreshAccounts });

  function fail(error: unknown) {
    if (isNameTaken(error)) {
      focusFirstError.current = true;
      setErrors({ name: messageForAccountError(error) });
      return;
    }
    // The account has a record on or before the new date: the date field is where to fix it.
    if (isRecordsBeforeOpeningDate(error)) {
      focusFirstError.current = true;
      setErrors({ date: messageForAccountError(error) });
      return;
    }
    // Records use the account. Nothing is out of date, so no refresh, and no dead address.
    if (isAccountInUse(error)) {
      setDeleteBlocked(messageForAccountError(error));
      return;
    }
    // The account is gone, so the list is out of date too. The page leaves the dead address.
    setServerError(messageForAccountError(error));
    void queryClient.invalidateQueries({ queryKey: accountsQueryKey });
  }

  async function submit() {
    const result = validateAccountForm(values, user.locale);
    if ('errors' in result) {
      focusFirstError.current = true;
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setServerError(null);
    try {
      const saved = await save.mutateAsync(result.input);
      await navigate(`/accounts/${saved.id}`, { replace: true });
    } catch (error) {
      fail(error);
    }
  }

  // Closes onto the account, which then shows as archived. A balance that changed in another tab
  // answers 409 ACCOUNT_NOT_EMPTY: the message goes in the alert region and the list is refreshed.
  async function confirmArchive() {
    if (!account) return;
    setServerError(null);
    try {
      await archive.mutateAsync(account.id);
      await navigate(`/accounts/${account.id}`, { replace: true });
    } catch (error) {
      setServerError(messageForAccountError(error));
      void queryClient.invalidateQueries({ queryKey: accountsQueryKey });
    }
  }

  async function confirmDelete() {
    if (!account) return;
    setServerError(null);
    try {
      await remove.mutateAsync(account.id);
      await navigate('/accounts', { replace: true });
    } catch (error) {
      setConfirmingDelete(false);
      fail(error);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="drawer"
      aria-labelledby="account-form-title"
      onClose={() => void navigate(backTo, { replace: true })}
    >
      <AccountFormView
        mode={mode}
        locale={user.locale}
        values={values}
        errors={errors}
        serverError={serverError}
        pending={save.isPending || remove.isPending || archive.isPending}
        currencies={currencies}
        institutions={institutions}
        accountName={account?.name}
        savedDate={account?.openingDate}
        confirmingDelete={confirmingDelete}
        deleteBlocked={deleteBlocked}
        archived={account?.archived}
        canArchive={account !== undefined && account.balanceMinor === 0}
        onChange={(field, value) => {
          setValues((current) => ({ ...current, [field]: value }));
          setErrors((current) => (current[field] === undefined ? current : { ...current, [field]: undefined }));
        }}
        onSubmit={() => void submit()}
        onClose={() => void navigate(backTo, { replace: true })}
        onDeleteRequest={() => setConfirmingDelete(true)}
        onDeleteConfirm={() => void confirmDelete()}
        onDeleteCancel={() => setConfirmingDelete(false)}
        onArchive={() => void confirmArchive()}
      />
    </dialog>
  );
}

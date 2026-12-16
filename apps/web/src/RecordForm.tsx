import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  DESCRIPTION_MAX_LENGTH,
  latestRecordDate,
  type Account,
  type Category,
  type MeResponse,
  type MoneyRecord,
  type RecordInput,
  type RecordKind,
} from '@extracker/shared';
import { accountsQuery, accountsQueryKey } from './accounts.ts';
import { activeAccounts } from './account-groups.ts';
import { ApiRequestError } from './api.ts';
import { FormError } from './auth-page.tsx';
import { categoriesQuery, categoriesQueryKey } from './categories.ts';
import { todayIsoDate, formatDate } from './dates.ts';
import { LoadError } from './LoadError.tsx';
import { RecordFactList } from './RecordFacts.tsx';
import {
  RECORD_FORM_FIELDS,
  KIND_OPTIONS,
  accountOptionLabel,
  archivedAccountOf,
  categoryOptions,
  changeField,
  changeKind,
  emptyRecordForm,
  formFromRecord,
  formatRate,
  needsAmountReceived,
  openingDateConflict,
  previewRecordForm,
  readDrawer,
  saveLabel,
  sortedAccounts,
  validateRecordForm,
  withoutDrawer,
  type DrawerTarget,
  type RecordFormErrors,
  type RecordFormField,
  type RecordFormValues,
} from './record-form.ts';
import { fieldForRecordError, isStaleChoice, messageForRecordError } from './record-errors.ts';
import { formatRecordAmount, kindLabel, recordAmount, recordLookups, recordTitle } from './record-list.ts';
import {
  createRecord,
  deleteRecord,
  recordQuery,
  recordsQueryKey,
  refreshAfterRecordChange,
  replaceRecord,
} from './records.ts';

/** What the form needs once the accounts and the categories have loaded. */
export interface RecordFormFields {
  /** Every account, archived ones too: a record names them. The selects offer only active ones. */
  accounts: Account[];
  categories: Category[];
  /** The record being edited. On an archived account it is shown read-only (D5). */
  record?: MoneyRecord | undefined;
  locale: string;
  values: RecordFormValues;
  errors: RecordFormErrors;
  /** An error that belongs to no field, such as the network being down. */
  serverError: string | null;
  pending: boolean;
  /** The browser's date. A record may be dated up to a year after it (D21). */
  today: string;
  confirmingDelete: boolean;
  onKind: (kind: RecordKind) => void;
  onChange: (field: RecordFormField, value: string) => void;
  onSubmit: () => void;
  onDeleteRequest: () => void;
  onDeleteConfirm: () => void;
  onDeleteCancel: () => void;
}

export interface RecordFormViewProps {
  mode: 'add' | 'edit';
  /** The accounts, the categories and, when editing, the record. Until all are in, the form is not drawn. */
  status: 'loading' | 'error' | 'ready';
  /** A request is running, so Retry waits. */
  fetching: boolean;
  onRetry: () => void;
  onClose: () => void;
  /** Only used when `status` is `ready`. */
  form?: RecordFormFields | undefined;
}

/** The ids that describe a field: its hint, and its error when it has one. */
function describedBy(field: RecordFormField, hint: boolean, error: string | undefined): string | undefined {
  const ids = [hint ? `record-${field}-hint` : '', error ? `record-${field}-error` : ''].filter(Boolean);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

function FieldError({ field, children }: { field: RecordFormField; children: ReactNode }) {
  return children ? (
    <p className="form-error" id={`record-${field}-error`}>
      {children}
    </p>
  ) : null;
}

function DrawerHead({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="drawer-head">
      <h2 id="record-form-title" className="drawer-title">
        {title}
      </h2>
      <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="m5 5 10 10M15 5 5 15" />
        </svg>
      </button>
    </div>
  );
}

/**
 * The add and edit form from props only. RecordDrawerHost holds its state. It also draws what shows
 * before there is a form: a loading line, and after a failure the page's usual error with Retry.
 */
export function RecordFormView({ mode, status, fetching, onRetry, onClose, form }: RecordFormViewProps) {
  const title = mode === 'edit' ? 'Edit record' : 'Add record';

  if (status !== 'ready' || !form) {
    return (
      <div className="drawer-body">
        <DrawerHead title={title} onClose={onClose} />
        {status === 'error' ? (
          <LoadError title="Cannot load the form" fetching={fetching} onRetry={onRetry} />
        ) : (
          <p role="status" className="t2">
            Loading…
          </p>
        )}
      </div>
    );
  }

  if (form.accounts.length === 0) {
    return (
      <div className="drawer-body">
        <DrawerHead title={title} onClose={onClose} />
        <p>A record belongs to an account. Add your first account, then come back.</p>
        <div className="drawer-actions">
          <Link to="/accounts/new" className="btn btn-primary">
            Add account
          </Link>
        </div>
      </div>
    );
  }

  const frozenBy = form.record ? archivedAccountOf(form.record, form.accounts) : undefined;
  if (form.record && frozenBy) {
    return <FrozenRecord record={form.record} account={frozenBy} form={form} onClose={onClose} />;
  }

  if (activeAccounts(form.accounts).length === 0) {
    return (
      <div className="drawer-body">
        <DrawerHead title={title} onClose={onClose} />
        <p>Your accounts are all archived. Restore one, or add an account.</p>
        <div className="drawer-actions">
          <Link to="/accounts" className="btn btn-primary">
            Go to Accounts
          </Link>
          <Link to="/accounts/new" className="btn">
            Add account
          </Link>
        </div>
      </div>
    );
  }

  return <RecordFields mode={mode} title={title} onClose={onClose} form={form} />;
}

/**
 * A record on an archived account, read-only (D5): changing or deleting it would move that account's
 * balance off zero. The way to change it is to restore the account, which its page offers.
 */
function FrozenRecord({
  record,
  account,
  form,
  onClose,
}: {
  record: MoneyRecord;
  account: Account;
  form: RecordFormFields;
  onClose: () => void;
}) {
  const lookups = recordLookups(form.accounts, form.categories);
  return (
    <div className="drawer-body">
      <DrawerHead title="Record" onClose={onClose} />
      <div className="record-details-head">
        <span className="t3">{kindLabel(record.kind)}</span>
        <p className="h2 record-details-title">{recordTitle(record, lookups)}</p>
        <span className="figure record-details-amount tnum">
          {formatRecordAmount(recordAmount(record, lookups), form.locale)}
        </span>
      </div>
      <RecordFactList record={record} lookups={lookups} locale={form.locale} />
      <p>
        This record is on {account.name}, which is archived. Restore the account to change or delete this record.
      </p>
      <div className="drawer-actions">
        <Link to={`/accounts/${account.id}`} className="btn btn-primary">
          Go to {account.name}
        </Link>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </div>
  );
}

function AccountSelect(props: {
  field: 'accountId' | 'toAccountId';
  label: string;
  value: string;
  accounts: Account[];
  locale: string;
  /** An account the choice may not be: a transfer's other side. */
  without?: string | undefined;
  error: string | undefined;
  onChange: (value: string) => void;
}) {
  const options = sortedAccounts(props.accounts, props.locale).filter((account) => account.id !== props.without);
  // A first line to stand for "none yet", or for an account that is gone from the list.
  const needsPrompt = !options.some((account) => account.id === props.value);
  return (
    <div className="form-field">
      <label className="label">
        {props.label}
        <select
          className="field"
          name={props.field}
          value={props.value}
          aria-invalid={props.error ? true : undefined}
          aria-describedby={describedBy(props.field, false, props.error)}
          onChange={(event) => props.onChange(event.target.value)}
        >
          {needsPrompt && <option value="">Choose an account</option>}
          {options.map((account) => (
            <option value={account.id} key={account.id}>
              {accountOptionLabel(account, props.locale)}
            </option>
          ))}
        </select>
      </label>
      <FieldError field={props.field}>{props.error}</FieldError>
    </div>
  );
}

function RecordFields({
  mode,
  title,
  onClose,
  form,
}: {
  mode: 'add' | 'edit';
  title: string;
  onClose: () => void;
  form: RecordFormFields;
}) {
  const { accounts, categories, locale, values, errors, serverError, pending, today, confirmingDelete } = form;
  const editing = mode === 'edit';
  // Only active accounts take records (D5). A record on an archived one never gets here.
  const choosable = activeAccounts(accounts);
  const transfer = values.kind === 'transfer';
  const from = accounts.find((account) => account.id === values.accountId);
  const to = transfer ? accounts.find((account) => account.id === values.toAccountId) : undefined;
  const received = transfer && needsAmountReceived(from, to);
  // A record keeps its category when that is archived (D9): the API allows it, and the select shows it.
  const categoryChoices = categoryOptions(categories, values.kind, locale, form.record?.categoryId);
  const categoryKind = values.kind === 'income' ? 'income' : 'expense';
  // With no choice left, whether that is because every category of the kind is archived.
  const allArchived = categoryChoices.length === 0 && categories.some((category) => category.kind === categoryKind);
  const preview = previewRecordForm(values, accounts, locale);
  const datePreview = /^\d{4}-\d{2}-\d{2}$/.test(values.date) ? formatDate(values.date, locale) : '';
  // The date is refused because of an account's opening date: the way out is that account's form.
  const conflict = errors.date ? openingDateConflict(values.date, [from, to]) : undefined;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    form.onSubmit();
  }

  return (
    // noValidate: the shared schema checks the fields, and its messages go in one place.
    <form className="drawer-body" onSubmit={handleSubmit} noValidate>
      <DrawerHead title={title} onClose={onClose} />

      <FormError message={serverError} />

      <div className="seg record-kinds" role="group" aria-label="Kind of record">
        {KIND_OPTIONS.map((option) => (
          <button
            type="button"
            key={option.kind}
            aria-pressed={values.kind === option.kind}
            onClick={() => form.onKind(option.kind)}
          >
            {option.label}
          </button>
        ))}
      </div>

      <div className="form-field">
        <label className="record-amount-box">
          <span className="t3">{transfer ? 'Amount sent' : 'Amount'}</span>
          <span className="record-amount-row">
            <input
              className="record-amount figure tnum"
              name="amount"
              inputMode="decimal"
              placeholder="0.00"
              value={values.amount}
              autoComplete="off"
              required
              aria-invalid={errors.amount ? true : undefined}
              aria-describedby={describedBy('amount', false, errors.amount)}
              onChange={(event) => form.onChange('amount', event.target.value)}
            />
            <span className="record-currency">{from?.currency}</span>
          </span>
        </label>
        <p className="t3 tnum field-note" aria-live="polite">
          {preview.amount}
        </p>
        <FieldError field="amount">{errors.amount}</FieldError>
      </div>

      {transfer ? (
        <>
          <AccountSelect
            field="accountId"
            label="From"
            value={values.accountId}
            accounts={choosable}
            locale={locale}
            error={errors.accountId}
            onChange={(value) => form.onChange('accountId', value)}
          />
          <AccountSelect
            field="toAccountId"
            label="To"
            value={values.toAccountId}
            accounts={choosable}
            locale={locale}
            without={values.accountId}
            error={errors.toAccountId}
            onChange={(value) => form.onChange('toAccountId', value)}
          />
          {received && to && (
            <div className="form-field">
              <label className="label">
                Amount received in {to.currency}
                <input
                  className="field tnum"
                  name="toAmount"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={values.toAmount}
                  autoComplete="off"
                  required
                  aria-invalid={errors.toAmount ? true : undefined}
                  aria-describedby={describedBy('toAmount', false, errors.toAmount)}
                  onChange={(event) => form.onChange('toAmount', event.target.value)}
                />
              </label>
              <p className="t3 tnum field-note" aria-live="polite">
                {preview.toAmount}
              </p>
              <p className="t3 field-note" aria-live="polite">
                {preview.rate && from
                  ? `Your rate: 1 ${from.currency} = ${formatRate(preview.rate, locale)} ${to.currency}.`
                  : 'Enter what actually arrived. Your rate is shown here.'}
              </p>
              <FieldError field="toAmount">{errors.toAmount}</FieldError>
            </div>
          )}
        </>
      ) : (
        <>
          {categoryChoices.length > 0 ? (
            <div className="form-field">
              <label className="label">
                Category
                <select
                  className="field"
                  name="categoryId"
                  value={values.categoryId}
                  aria-invalid={errors.categoryId ? true : undefined}
                  aria-describedby={describedBy('categoryId', false, errors.categoryId)}
                  onChange={(event) => form.onChange('categoryId', event.target.value)}
                >
                  <option value="">Choose a category</option>
                  {categoryChoices.map((choice) => (
                    <option value={choice.id} key={choice.id}>
                      {choice.label}
                    </option>
                  ))}
                </select>
              </label>
              <FieldError field="categoryId">{errors.categoryId}</FieldError>
            </div>
          ) : (
            <div className="form-field">
              <p className="t2 field-note" id="record-categoryId-hint">
                {allArchived
                  ? `Your ${categoryKind} categories are all archived.`
                  : `You have no ${categoryKind} categories yet.`}{' '}
                <Link to="/settings/categories" className="text-link">
                  {allArchived ? 'Restore one in Settings, Categories' : 'Add one in Settings, Categories'}
                </Link>
                .
              </p>
              <FieldError field="categoryId">{errors.categoryId}</FieldError>
            </div>
          )}
          <AccountSelect
            field="accountId"
            label="Account"
            value={values.accountId}
            accounts={choosable}
            locale={locale}
            error={errors.accountId}
            onChange={(value) => form.onChange('accountId', value)}
          />
        </>
      )}

      <div className="record-pair">
        <div className="form-field">
          <label className="label">
            Date
            <input
              className="field"
              type="date"
              name="date"
              value={values.date}
              max={latestRecordDate(today)}
              required
              aria-invalid={errors.date ? true : undefined}
              aria-describedby={describedBy('date', false, errors.date)}
              onChange={(event) => form.onChange('date', event.target.value)}
            />
          </label>
          <p className="t3 tnum field-note" aria-live="polite">
            {datePreview}
          </p>
          <FieldError field="date">{errors.date}</FieldError>
          {conflict && (
            <Link to={`/accounts/${conflict.id}/edit`} className="text-link">
              Edit {conflict.name}
            </Link>
          )}
        </div>
        <div className="form-field">
          <label className="label">
            Description
            <input
              className="field"
              name="description"
              placeholder="Optional"
              value={values.description}
              maxLength={DESCRIPTION_MAX_LENGTH}
              autoComplete="off"
              aria-invalid={errors.description ? true : undefined}
              aria-describedby={describedBy('description', false, errors.description)}
              onChange={(event) => form.onChange('description', event.target.value)}
            />
          </label>
          <FieldError field="description">{errors.description}</FieldError>
        </div>
      </div>

      <div className="drawer-actions">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Saving…' : saveLabel(values.kind)}
        </button>
        <button type="button" className="btn" onClick={onClose} disabled={pending}>
          Cancel
        </button>
      </div>

      {editing && (
        <div className="delete-zone">
          {confirmingDelete ? (
            <div role="group" aria-label="Delete this record" className="delete-confirm">
              <p>Delete this record? This cannot be undone.</p>
              <div className="drawer-actions">
                <button type="button" className="btn btn-danger" onClick={form.onDeleteConfirm} disabled={pending}>
                  Delete record
                </button>
                <button type="button" className="btn" onClick={form.onDeleteCancel} disabled={pending}>
                  Keep record
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-danger" onClick={form.onDeleteRequest} disabled={pending}>
              Delete record
            </button>
          )}
        </div>
      )}
    </form>
  );
}

/**
 * Opens the record form over whatever page is open, when the address asks for it: `?record=new`,
 * with `record-kind` and `record-account` to fill it in, or `?record=<id>` to edit (D15). The
 * page's own parameters stay in the address, so closing the form leaves the page as it was.
 */
export function RecordDrawerHost({ user }: { user: MeResponse }) {
  const [params] = useSearchParams();
  const target = readDrawer(params);
  if (!target) return null;
  // A different target is a different form, with its own first values.
  const key = target.mode === 'edit' ? `edit:${target.id}` : `new:${target.kind}:${target.accountId ?? ''}`;
  return <RecordDrawer key={key} user={user} target={target} />;
}

/**
 * The form in a modal <dialog>, which keeps focus inside and closes on Escape with no extra code.
 * It is open from the first moment, so the loading line and a failure show in it too. The form
 * mounts only once the accounts and the categories are in (and the record, when editing): it takes
 * its first values once, and they need the accounts.
 */
function RecordDrawer({ user, target }: { user: MeResponse; target: DrawerTarget }) {
  const navigate = useNavigate();
  const location = useLocation();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const editingId = target.mode === 'edit' ? target.id : undefined;
  const accounts = useQuery(accountsQuery);
  const categories = useQuery(categoriesQuery);
  const record = useQuery({ ...recordQuery(editingId ?? ''), enabled: editingId !== undefined });

  // Removes only the drawer's parameters, so the page stays with its month and filters.
  const close = useCallback(() => {
    const rest = withoutDrawer(new URLSearchParams(location.search)).toString();
    void navigate({ pathname: location.pathname, search: rest ? `?${rest}` : '' }, { replace: true });
  }, [location.pathname, location.search, navigate]);

  // StrictMode runs effects twice in development. showModal() on an open dialog throws, and a
  // close() in a cleanup would fire the close event and navigate away at once, so neither.
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    // With the lists already loaded the form mounted first, and its own focus did nothing in a
    // closed dialog: showModal() then focused Close. Otherwise the form focuses Amount when it mounts.
    dialog.querySelector<HTMLElement>('[name="amount"]')?.focus();
  }, []);

  // A record that does not exist (a stale link, or deleted elsewhere) leaves nothing to edit.
  const recordGone = record.error instanceof ApiRequestError && record.error.status === 404;
  useEffect(() => {
    if (recordGone) close();
  }, [recordGone, close]);

  const queries = [accounts, categories, ...(editingId === undefined ? [] : [record])];
  const ready = accounts.data !== undefined && categories.data !== undefined && (editingId === undefined || record.data !== undefined);
  const failed = !ready && !recordGone && queries.some((query) => query.error);
  const retry = () => {
    for (const query of queries) if (query.error) void query.refetch();
  };

  return (
    <dialog ref={dialogRef} className="drawer" aria-labelledby="record-form-title" onClose={close}>
      {ready ? (
        <RecordFormState
          user={user}
          target={target}
          accounts={accounts.data.accounts}
          categories={categories.data.categories}
          record={record.data}
          dialogRef={dialogRef}
          close={close}
        />
      ) : (
        <RecordFormView
          mode={editingId === undefined ? 'add' : 'edit'}
          status={failed ? 'error' : 'loading'}
          fetching={queries.some((query) => query.isFetching)}
          onRetry={retry}
          onClose={close}
        />
      )}
    </dialog>
  );
}

function RecordFormState(props: {
  user: MeResponse;
  target: DrawerTarget;
  accounts: Account[];
  categories: Category[];
  /** The record being edited. */
  record: MoneyRecord | undefined;
  dialogRef: RefObject<HTMLDialogElement | null>;
  close: () => void;
}) {
  const { user, target, accounts, categories, record, dialogRef } = props;
  const queryClient = useQueryClient();
  const focusFirstError = useRef(false);
  // A save or a delete closes the form after the request answers, and by then the page may have
  // moved: the list reloading can send it elsewhere. So it closes with the latest `close`, which
  // reads the address as it is then, and not the one from when the request started.
  const latestClose = useRef(props.close);
  latestClose.current = props.close;
  const close = () => latestClose.current();

  const [today] = useState(() => todayIsoDate());
  const [values, setValues] = useState<RecordFormValues>(() =>
    record
      ? formFromRecord(record, accounts, user.locale)
      : emptyRecordForm({
          accounts,
          locale: user.locale,
          today,
          kind: target.mode === 'new' ? target.kind : undefined,
          accountId: target.mode === 'new' ? target.accountId : undefined,
        }),
  );
  const [errors, setErrors] = useState<RecordFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    dialogRef.current?.querySelector<HTMLElement>('[name="amount"]')?.focus();
  }, [dialogRef]);

  // After a refused submit, move to the first field with an error, so a screen reader reads it.
  // Only then: an error that clears while someone types in another field must not steal focus.
  useEffect(() => {
    if (!focusFirstError.current) return;
    focusFirstError.current = false;
    const first = RECORD_FORM_FIELDS.find((field) => errors[field]);
    if (first) dialogRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  }, [errors, dialogRef]);

  const refresh = () => refreshAfterRecordChange(queryClient);
  const save = useMutation({
    mutationFn: (input: RecordInput) => (record ? replaceRecord(record.id, input) : createRecord(input)),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteRecord(id), onSuccess: refresh });

  function fail(error: unknown) {
    const field = fieldForRecordError(error);
    if (field) {
      focusFirstError.current = true;
      setErrors({ [field]: messageForRecordError(error) });
    } else {
      setServerError(messageForRecordError(error));
    }
    // What the form chose from is out of date: an account or category is gone, or an opening date moved.
    if (isStaleChoice(error)) {
      void queryClient.invalidateQueries({ queryKey: accountsQueryKey });
      void queryClient.invalidateQueries({ queryKey: categoriesQueryKey });
    }
    // The record itself is gone, so the lists are out of date. Not its own query: that would
    // close the drawer, and the message with it.
    if (error instanceof ApiRequestError && error.body?.code === 'NOT_FOUND') {
      void queryClient.invalidateQueries({ queryKey: recordsQueryKey, predicate: (query) => query.queryKey[1] !== 'one' });
    }
  }

  async function submit() {
    const result = validateRecordForm(values, accounts, user.locale, today);
    if ('errors' in result) {
      focusFirstError.current = true;
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setServerError(null);
    try {
      await save.mutateAsync(result.input);
      close();
    } catch (error) {
      fail(error);
    }
  }

  async function confirmDelete() {
    if (!record) return;
    setServerError(null);
    try {
      await remove.mutateAsync(record.id);
      close();
    } catch (error) {
      setConfirmingDelete(false);
      fail(error);
    }
  }

  return (
    <RecordFormView
      mode={record ? 'edit' : 'add'}
      status="ready"
      fetching={false}
      onRetry={() => undefined}
      onClose={close}
      form={{
        accounts,
        categories,
        record,
        locale: user.locale,
        values,
        errors,
        serverError,
        pending: save.isPending || remove.isPending,
        today,
        confirmingDelete,
        onKind: (kind) => {
          setValues((current) => changeKind(current, kind));
          setErrors({});
        },
        onChange: (field, value) => {
          setValues((current) => changeField(current, field, value));
          // An opening date belongs to an account, so the date's error goes when an account changes.
          const accountChanged = field === 'accountId' || field === 'toAccountId';
          setErrors((current) =>
            current[field] === undefined && !(accountChanged && current.date)
              ? current
              : { ...current, [field]: undefined, ...(accountChanged ? { date: undefined } : {}) },
          );
        },
        onSubmit: () => void submit(),
        onDeleteRequest: () => setConfirmingDelete(true),
        onDeleteConfirm: () => void confirmDelete(),
        onDeleteCancel: () => setConfirmingDelete(false),
      }}
    />
  );
}

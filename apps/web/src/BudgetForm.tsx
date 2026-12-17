import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import {
  BUDGET_NAME_MAX_LENGTH,
  BUDGET_TYPES,
  type Budget,
  type BudgetType,
  type Category,
  type CreateBudgetInput,
  type MeResponse,
} from '@extracker/shared';
import { FormError } from './auth-page.tsx';
import { budgetTarget } from './budget-address.ts';
import { isBudgetMissing, isBudgetNameTaken, isCategoryRefused, messageForBudgetError } from './budget-errors.ts';
import {
  BUDGET_FORM_FIELDS,
  categoryChoices,
  initialBudgetForm,
  nameFromFirstCategory,
  toggleCategory,
  validateBudgetForm,
  type BudgetFormErrors,
  type BudgetFormField,
  type BudgetFormValues,
  type CategoryChoice,
} from './budget-form.ts';
import { budgetsQueryKey, createBudget, deleteBudget, updateBudget } from './budgets.ts';
import { categoriesQueryKey } from './categories.ts';
import { formatMoney, parseAmount } from './money.ts';

const typeText: Record<BudgetType, { label: string; hint: string }> = {
  day_to_day: {
    label: 'Day-to-day',
    hint: 'Measured against today, like Food: the tab says whether it is ahead of the month or under it.',
  },
  fixed: {
    label: 'Fixed cost',
    hint: 'Paid once a month, like rent, so it is not measured against the day.',
  },
};

export interface BudgetFormViewProps {
  mode: 'add' | 'edit';
  locale: string;
  /** The budget's currency: the base currency for a new budget, its own when editing. It cannot change (D3). */
  currency: string;
  values: BudgetFormValues;
  errors: BudgetFormErrors;
  /** An error that belongs to no field, such as the network being down. */
  serverError: string | null;
  pending: boolean;
  choices: CategoryChoice[];
  /** The budget being edited, for the delete question. */
  budgetName?: string | undefined;
  confirmingDelete: boolean;
  onChange: (field: 'name' | 'limit', value: string) => void;
  onType: (type: BudgetType) => void;
  onToggleCategory: (id: string, on: boolean) => void;
  onSubmit: () => void;
  onClose: () => void;
  onDeleteRequest: () => void;
  onDeleteConfirm: () => void;
  onDeleteCancel: () => void;
}

/** The ids that describe a field: its hint, and its error when it has one. */
function describedBy(field: BudgetFormField, hint: boolean, error: string | undefined): string | undefined {
  const ids = [hint ? `budget-${field}-hint` : '', error ? `budget-${field}-error` : ''].filter(Boolean);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

function FieldNote({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p className="t3 field-note" id={id}>
      {children}
    </p>
  );
}

function FieldError({ field, message }: { field: BudgetFormField; message: string | undefined }) {
  return message ? (
    <p className="form-error" id={`budget-${field}-error`}>
      {message}
    </p>
  ) : null;
}

/** The New and Edit budget form, from props only. BudgetFormDrawer holds its state. */
export function BudgetFormView(props: BudgetFormViewProps) {
  const { mode, locale, currency, values, errors, serverError, pending, choices, confirmingDelete } = props;
  const editing = mode === 'edit';
  const limit = parseAmount(values.limit, currency, locale);
  // What will be saved, shown while typing, so a separator read the other way round is seen early.
  const limitPreview = limit.ok ? `Saved as ${formatMoney(limit.minor, currency, locale)} a month` : '';

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onSubmit();
  }

  return (
    // noValidate: the shared schema checks the fields, and its messages go in one place.
    <form className="drawer-body" onSubmit={handleSubmit} noValidate>
      <div className="drawer-head">
        <h2 id="budget-form-title" className="drawer-title">
          {editing ? 'Edit budget' : 'New budget'}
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
            maxLength={BUDGET_NAME_MAX_LENGTH}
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
          Monthly limit
          <span className="amount-row">
            <input
              className="field tnum"
              name="limit"
              inputMode="decimal"
              value={values.limit}
              autoComplete="off"
              required
              aria-invalid={errors.limit ? true : undefined}
              aria-describedby={describedBy('limit', true, errors.limit)}
              onChange={(event) => props.onChange('limit', event.target.value)}
            />
            <span className="amount-code t2">{currency}</span>
          </span>
        </label>
        <FieldNote id="budget-limit-hint">
          The same for every month. The budget is in {currency}, your base currency when it was made, and that does not
          change. Spending in other currencies is shown beside it and not counted.
        </FieldNote>
        <p className="t3 tnum field-note" aria-live="polite">
          {limitPreview}
        </p>
        <FieldError field="limit" message={errors.limit} />
      </div>

      <fieldset className="form-field category-fieldset">
        <legend className="label">Kind</legend>
        {BUDGET_TYPES.map((type) => (
          <label className="type-choice" key={type}>
            <input type="radio" name="type" value={type} checked={values.type === type} onChange={() => props.onType(type)} />
            <span className="type-text">
              <span className="type-name">{typeText[type].label}</span>
              <span className="t3">{typeText[type].hint}</span>
            </span>
          </label>
        ))}
        <FieldError field="type" message={errors.type} />
      </fieldset>

      <fieldset className="form-field category-fieldset" aria-describedby={describedBy('categories', true, errors.categories)}>
        <legend className="label">Categories</legend>
        {choices.length === 0 ? (
          <p className="t2">
            You have no expense categories to add. Add one in{' '}
            <Link className="text-link" to="/settings/categories">
              Settings
            </Link>
            .
          </p>
        ) : (
          <ul className="choice-list">
            {choices.map((choice) => (
              <li key={choice.id}>
                <label className={`choice-row${choice.takenBy ? ' choice-taken' : ''}`}>
                  <input
                    type="checkbox"
                    name="categories"
                    checked={values.categoryIds.includes(choice.id)}
                    disabled={choice.takenBy !== undefined}
                    onChange={(event) => props.onToggleCategory(choice.id, event.target.checked)}
                  />
                  <span className={`swatch category-swatch ${choice.className}`} aria-hidden="true" />
                  <span className="choice-name">
                    {choice.name}
                    {choice.archived && <span className="t3"> · archived</span>}
                  </span>
                  {choice.takenBy !== undefined && <span className="t3 choice-note">In {choice.takenBy}</span>}
                </label>
              </li>
            ))}
          </ul>
        )}
        {choices.length > 0 && choices.every((choice) => choice.takenBy !== undefined) && (
          <p className="t2 field-note">Every expense category is in a budget. Take one out of its budget to use it here.</p>
        )}
        <FieldNote id="budget-categories-hint">
          A category can be in one budget. Its subcategories count with it.
        </FieldNote>
        <FieldError field="categories" message={errors.categories} />
      </fieldset>

      <div className="drawer-actions">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Saving…' : editing ? 'Save changes' : 'Add budget'}
        </button>
        <button type="button" className="btn" onClick={props.onClose} disabled={pending}>
          Cancel
        </button>
      </div>

      {editing && (
        <div className="delete-zone">
          {confirmingDelete ? (
            <div role="group" aria-label="Delete this budget" className="delete-confirm">
              <p>
                Delete <strong>{props.budgetName ?? 'this budget'}</strong>? Its categories and records are not touched.
                This cannot be undone.
              </p>
              <div className="drawer-actions">
                <button type="button" className="btn btn-danger" onClick={props.onDeleteConfirm} disabled={pending}>
                  Delete budget
                </button>
                <button type="button" className="btn" onClick={props.onDeleteCancel} disabled={pending}>
                  Keep budget
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-danger" onClick={props.onDeleteRequest} disabled={pending}>
              Delete budget
            </button>
          )}
        </div>
      )}
    </form>
  );
}

export interface BudgetFormDrawerProps {
  mode: 'add' | 'edit';
  user: MeResponse;
  /** Every budget, for the categories that another one holds. */
  budgets: Budget[];
  categories: Category[];
  /** The budget being edited. */
  budget?: Budget;
  /** What the address keeps, `?month=…`, so closing returns to the month the person was on. */
  search: string;
}

/**
 * The form in a modal <dialog>, which keeps focus inside and closes on Escape with no extra code.
 * It has its own address, so closing it navigates back to the budget, and the Back button closes it.
 */
export function BudgetFormDrawer({ mode, user, budgets, categories, budget, search }: BudgetFormDrawerProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const focusFirstError = useRef(false);
  // A new budget is named after the first category chosen, until a name is typed.
  const nameTyped = useRef(mode === 'edit');

  const [values, setValues] = useState<BudgetFormValues>(() => initialBudgetForm(budget, user.locale));
  const [errors, setErrors] = useState<BudgetFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  const currency = budget?.currency ?? user.baseCurrency;
  const choices = useMemo(
    () => categoryChoices(categories, budgets, budget?.id, user.locale),
    [categories, budgets, budget?.id, user.locale],
  );
  const backTo = budgetTarget(search, { id: budget?.id });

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
    const first = BUDGET_FORM_FIELDS.find((field) => errors[field]);
    const name = first === 'type' ? 'type' : first;
    if (name) dialogRef.current?.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();
  }, [errors]);

  // Waits for the list to load again, so the page finds the new budget when it navigates to it.
  const refreshBudgets = () => queryClient.invalidateQueries({ queryKey: budgetsQueryKey });
  const save = useMutation({
    mutationFn: (input: CreateBudgetInput) => (budget ? updateBudget(budget.id, input) : createBudget(input)),
    onSuccess: refreshBudgets,
  });
  const remove = useMutation({ mutationFn: (id: string) => deleteBudget(id), onSuccess: refreshBudgets });

  function fail(error: unknown) {
    if (isBudgetNameTaken(error)) {
      focusFirstError.current = true;
      setErrors({ name: messageForBudgetError(error) });
      return;
    }
    // A category is in another budget, archived or gone: the lists the form chose from are out of date.
    if (isCategoryRefused(error)) {
      focusFirstError.current = true;
      setErrors({ categories: messageForBudgetError(error) });
      void queryClient.invalidateQueries({ queryKey: categoriesQueryKey });
      void queryClient.invalidateQueries({ queryKey: budgetsQueryKey });
      return;
    }
    // The budget is gone, so the list is out of date too. The page leaves the dead address.
    setServerError(messageForBudgetError(error));
    if (isBudgetMissing(error)) void queryClient.invalidateQueries({ queryKey: budgetsQueryKey });
  }

  async function submit() {
    const result = validateBudgetForm(values, currency, user.locale);
    if ('errors' in result) {
      focusFirstError.current = true;
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setServerError(null);
    try {
      const saved = await save.mutateAsync(result.input);
      await navigate(budgetTarget(search, { id: saved.id }), { replace: true });
    } catch (error) {
      fail(error);
    }
  }

  async function confirmDelete() {
    if (!budget) return;
    setServerError(null);
    try {
      await remove.mutateAsync(budget.id);
      await navigate(budgetTarget(search), { replace: true });
    } catch (error) {
      setConfirmingDelete(false);
      fail(error);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="drawer"
      aria-labelledby="budget-form-title"
      onClose={() => void navigate(backTo, { replace: true })}
    >
      <BudgetFormView
        mode={mode}
        locale={user.locale}
        currency={currency}
        values={values}
        errors={errors}
        serverError={serverError}
        pending={save.isPending || remove.isPending}
        choices={choices}
        budgetName={budget?.name}
        confirmingDelete={confirmingDelete}
        onChange={(field, value) => {
          if (field === 'name') nameTyped.current = true;
          setValues((current) => ({ ...current, [field]: value }));
          setErrors((current) => (current[field] === undefined ? current : { ...current, [field]: undefined }));
        }}
        onType={(type) => setValues((current) => ({ ...current, type }))}
        onToggleCategory={(id, on) => {
          const follow = !nameTyped.current;
          setValues((current) => {
            const categoryIds = toggleCategory(current.categoryIds, id, on);
            return { ...current, categoryIds, name: follow ? nameFromFirstCategory(categoryIds, choices) : current.name };
          });
          setErrors((current) =>
            current.categories === undefined && !(follow && current.name !== undefined)
              ? current
              : { ...current, categories: undefined, ...(follow ? { name: undefined } : {}) },
          );
        }}
        onSubmit={() => void submit()}
        onClose={() => void navigate(backTo, { replace: true })}
        onDeleteRequest={() => setConfirmingDelete(true)}
        onDeleteConfirm={() => void confirmDelete()}
        onDeleteCancel={() => setConfirmingDelete(false)}
      />
    </dialog>
  );
}

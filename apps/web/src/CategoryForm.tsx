import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router';
import {
  CATEGORY_COLORS,
  CATEGORY_NAME_MAX_LENGTH,
  type Category,
  type CategoryKind,
  type CreateCategoryInput,
  type UpdateCategoryInput,
} from '@extracker/shared';
import { FormError } from './auth-page.tsx';
import { categoriesQueryKey, createCategory, deleteCategory, updateCategory } from './categories.ts';
import { editCategoryPath, newSubcategoryPath, categoriesPath } from './category-paths.ts';
import { isCategoryInUse, isCategoryNameTaken, messageForCategoryError } from './category-errors.ts';
import {
  CATEGORY_FORM_FIELDS,
  emptyCategoryForm,
  formFromCategory,
  hasOwnColor,
  validateCategoryEdit,
  validateNewCategory,
  type CategoryFormErrors,
  type CategoryFormField,
  type CategoryFormValues,
} from './category-form.ts';
import { COLOR_LABELS, colorClass, suggestedColor } from './category-tree.ts';

export interface CategoryFormViewProps {
  mode: 'add' | 'edit';
  /** The category being edited, for the delete question. */
  category?: Category | undefined;
  /** The category a subcategory is in, when adding or editing one. */
  parent?: Category | undefined;
  /** The subcategories of the category being edited, as links to their own drawers. */
  subcategories: Category[];
  values: CategoryFormValues;
  errors: CategoryFormErrors;
  /** An error that belongs to no field, such as the network being down. */
  serverError: string | null;
  pending: boolean;
  confirmingDelete: boolean;
  /** Why the category cannot be deleted, shown where the delete question was. */
  deleteBlocked?: string | null | undefined;
  onChange: (field: CategoryFormField, value: string) => void;
  onSubmit: () => void;
  onClose: () => void;
  onDeleteRequest: () => void;
  onDeleteConfirm: () => void;
  onDeleteCancel: () => void;
}

const KIND_LABELS: Record<CategoryKind, string> = { expense: 'Expense', income: 'Income' };

function FieldError({ field, message }: { field: CategoryFormField; message: string | undefined }) {
  return message ? (
    <p className="form-error" id={`category-${field}-error`}>
      {message}
    </p>
  ) : null;
}

/** "Delete Food and its 2 subcategories? This cannot be undone." The count is what is lost with it. */
function deleteQuestion(name: string, subcategoryCount: number) {
  const noun = subcategoryCount === 1 ? 'subcategory' : 'subcategories';
  return subcategoryCount > 0 ? (
    <>
      Delete <strong>{name}</strong> and its {subcategoryCount} {noun}? This cannot be undone.
    </>
  ) : (
    <>
      Delete <strong>{name}</strong>? This cannot be undone.
    </>
  );
}

/** The add and edit form for a category or a subcategory, from props only. CategoryFormDrawer holds its state. */
export function CategoryFormView(props: CategoryFormViewProps) {
  const { mode, category, parent, subcategories, values, errors, serverError, pending, confirmingDelete } = props;
  const editing = mode === 'edit';
  const isSub = parent !== undefined;
  const noun = isSub ? 'subcategory' : 'category';
  // A kind to choose only when adding a top-level category. The color only when it will have one.
  const choosesKind = !editing && !isSub;
  const showsColor = !isSub && (editing ? category !== undefined && hasOwnColor(category) : values.kind === 'expense');

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onSubmit();
  }

  return (
    // noValidate: the shared schema checks the fields, and its messages go in one place.
    <form className="drawer-body" onSubmit={handleSubmit} noValidate>
      <div className="drawer-head">
        <h2 id="category-form-title" className="drawer-title">
          {editing ? 'Edit' : 'Add'} {noun}
        </h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={props.onClose}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
            <path d="m5 5 10 10M15 5 5 15" />
          </svg>
        </button>
      </div>

      <FormError message={serverError} />

      {parent && (
        <p className={`category-parent ${colorClass(parent)}`}>
          <span className="swatch category-swatch" aria-hidden="true" />
          <span>
            In <strong>{parent.name}</strong>
          </span>
        </p>
      )}

      {choosesKind && (
        <div className="form-field">
          <span className="label" id="category-kind-label">
            Kind
          </span>
          <div className="seg" role="group" aria-labelledby="category-kind-label">
            {(['expense', 'income'] as const).map((kind) => (
              <button
                type="button"
                key={kind}
                name="kind"
                aria-pressed={values.kind === kind}
                onClick={() => props.onChange('kind', kind)}
              >
                {KIND_LABELS[kind]}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="form-field">
        <label className="label">
          Name
          <input
            className="field"
            name="name"
            value={values.name}
            maxLength={CATEGORY_NAME_MAX_LENGTH}
            autoComplete="off"
            required
            aria-invalid={errors.name ? true : undefined}
            aria-describedby={errors.name ? 'category-name-error' : undefined}
            onChange={(event) => props.onChange('name', event.target.value)}
          />
        </label>
        <FieldError field="name" message={errors.name} />
      </div>

      {showsColor && (
        <fieldset className="form-field color-fieldset" aria-describedby={errors.color ? 'category-color-error' : undefined}>
          <legend className="label">Color</legend>
          <div className="color-choices">
            {CATEGORY_COLORS.map((color) => (
              <label className={`chip category-${color}`} key={color}>
                <input
                  className="visually-hidden"
                  type="radio"
                  name="color"
                  value={color}
                  checked={values.color === color}
                  onChange={() => props.onChange('color', color)}
                />
                <span className="swatch category-swatch" aria-hidden="true" />
                {COLOR_LABELS[color]}
              </label>
            ))}
          </div>
          <FieldError field="color" message={errors.color} />
        </fieldset>
      )}

      {editing && category && !isSub && (
        <div className="form-field subcategory-section">
          <h3 className="label">Subcategories</h3>
          {subcategories.length > 0 ? (
            <ul className="subcategory-list">
              {subcategories.map((sub) => (
                <li key={sub.id}>
                  <Link className="row" to={editCategoryPath(sub.id)}>
                    {sub.name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="t3 field-note">No subcategories yet.</p>
          )}
          <Link className="btn" to={newSubcategoryPath(category.id)}>
            Add subcategory
          </Link>
        </div>
      )}

      <div className="drawer-actions">
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Saving…' : editing ? 'Save changes' : `Add ${noun}`}
        </button>
        <button type="button" className="btn" onClick={props.onClose} disabled={pending}>
          Cancel
        </button>
      </div>

      {editing && (
        <div className="delete-zone">
          {props.deleteBlocked ? (
            <p className="form-error" role="alert">
              {props.deleteBlocked}
            </p>
          ) : confirmingDelete ? (
            <div role="group" aria-label={`Delete this ${noun}`} className="delete-confirm">
              <p>{deleteQuestion(category?.name ?? `this ${noun}`, subcategories.length)}</p>
              <div className="drawer-actions">
                <button type="button" className="btn btn-danger" onClick={props.onDeleteConfirm} disabled={pending}>
                  Delete {noun}
                </button>
                <button type="button" className="btn" onClick={props.onDeleteCancel} disabled={pending}>
                  Keep {noun}
                </button>
              </div>
            </div>
          ) : (
            <button type="button" className="btn btn-danger" onClick={props.onDeleteRequest} disabled={pending}>
              Delete {noun}
            </button>
          )}
        </div>
      )}
    </form>
  );
}

export interface CategoryFormDrawerProps {
  mode: 'add' | 'edit';
  /** All the user's categories, for the suggested color and the subcategory links. */
  categories: Category[];
  /** The category being edited. */
  category?: Category;
  /** The category a subcategory is being added to. */
  parent?: Category;
}

/**
 * The form in a modal <dialog>, which keeps focus inside and closes on Escape with no extra code.
 * It has its own address, so closing it navigates back, and the Back button closes it. A
 * subcategory's drawer goes back to its parent's.
 */
export function CategoryFormDrawer({ mode, categories, category, parent: addingTo }: CategoryFormDrawerProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const focusFirstError = useRef(false);

  // The category a subcategory is in: the one it is being added to, or the parent of the one edited.
  const parent = addingTo ?? categories.find((candidate) => candidate.id === category?.parentId);
  const subcategories = category ? categories.filter((candidate) => candidate.parentId === category.id) : [];

  const [values, setValues] = useState<CategoryFormValues>(() =>
    category ? formFromCategory(category) : emptyCategoryForm(suggestedColor(categories), parent?.kind),
  );
  const [errors, setErrors] = useState<CategoryFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleteBlocked, setDeleteBlocked] = useState<string | null>(null);

  const backTo = parent ? editCategoryPath(parent.id) : categoriesPath;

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
    const first = CATEGORY_FORM_FIELDS.find((field) => errors[field]);
    if (first) dialogRef.current?.querySelector<HTMLElement>(`[name="${first}"]`)?.focus();
  }, [errors]);

  // Waits for the list to load again, so the page finds the new category when it navigates.
  const refreshCategories = () => queryClient.invalidateQueries({ queryKey: categoriesQueryKey });
  const remove = useMutation({ mutationFn: (id: string) => deleteCategory(id), onSuccess: refreshCategories });
  // Wrapped: TanStack passes a second argument that createCategory would take for its fetchImpl.
  const create = useMutation({ mutationFn: (input: CreateCategoryInput) => createCategory(input), onSuccess: refreshCategories });
  const update = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateCategoryInput }) => updateCategory(id, input),
    onSuccess: refreshCategories,
  });

  function fail(error: unknown) {
    if (isCategoryNameTaken(error)) {
      focusFirstError.current = true;
      setErrors({ name: messageForCategoryError(error, parent?.name) });
      return;
    }
    // Records use the category or one of its subcategories. Nothing is out of date.
    if (isCategoryInUse(error)) {
      setDeleteBlocked(messageForCategoryError(error));
      return;
    }
    // The category is gone, so the list is out of date too. The page leaves the dead address.
    setServerError(messageForCategoryError(error, parent?.name));
    void queryClient.invalidateQueries({ queryKey: categoriesQueryKey });
  }

  async function submit() {
    // Check first, with the same schema as the API. Then save, and go back.
    const checked = category
      ? { edit: validateCategoryEdit(values, category) }
      : { add: validateNewCategory(values, parent?.id) };
    const refused = Object.values(checked).find((result) => 'errors' in result);
    if (refused && 'errors' in refused) {
      focusFirstError.current = true;
      setErrors(refused.errors);
      return;
    }
    setErrors({});
    setServerError(null);
    try {
      if (category && checked.edit && 'input' in checked.edit) {
        await update.mutateAsync({ id: category.id, input: checked.edit.input });
      } else if (checked.add && 'input' in checked.add) {
        await create.mutateAsync(checked.add.input);
      }
      await navigate(backTo, { replace: true });
    } catch (error) {
      fail(error);
    }
  }

  async function confirmDelete() {
    if (!category) return;
    setServerError(null);
    try {
      await remove.mutateAsync(category.id);
      await navigate(backTo, { replace: true });
    } catch (error) {
      setConfirmingDelete(false);
      fail(error);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="drawer"
      aria-labelledby="category-form-title"
      onClose={() => void navigate(backTo, { replace: true })}
    >
      <CategoryFormView
        mode={mode}
        category={category}
        parent={parent}
        subcategories={subcategories}
        values={values}
        errors={errors}
        serverError={serverError}
        pending={create.isPending || update.isPending || remove.isPending}
        confirmingDelete={confirmingDelete}
        deleteBlocked={deleteBlocked}
        onChange={(field, value) => {
          setValues((current) => ({ ...current, [field]: value }));
          setErrors((current) => (current[field] === undefined ? current : { ...current, [field]: undefined }));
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

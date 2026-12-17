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
import {
  archiveCategory,
  categoriesQueryKey,
  createCategory,
  deleteCategory,
  mergeCategory,
  restoreCategory,
  updateCategory,
} from './categories.ts';
import { editCategoryPath, newSubcategoryPath, categoriesPath } from './category-paths.ts';
import { isCategoryInUse, isCategoryNameTaken, isStaleMergeTarget, messageForCategoryError } from './category-errors.ts';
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
import { categoryOptions, type CategoryOption } from './record-form.ts';
import { budgetsQueryKey } from './budgets.ts';
import { recordsQueryKey } from './records.ts';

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
  /** After the API refused to delete it because of records: where they may be moved (D10). */
  move?: CategoryMove | undefined;
  onChange: (field: CategoryFormField, value: string) => void;
  onSubmit: () => void;
  onClose: () => void;
  onDeleteRequest: () => void;
  onDeleteConfirm: () => void;
  onDeleteCancel: () => void;
  onArchive: () => void;
  onRestore: () => void;
  onMoveTarget: (intoId: string) => void;
  onMoveConfirm: () => void;
  onMoveCancel: () => void;
}

/** The move panel, which takes the delete question's place after `CATEGORY_HAS_RECORDS`. */
export interface CategoryMove {
  /** The same kind's active categories in tree order, without this one and its own subcategories. */
  targets: CategoryOption[];
  /** The one chosen, or '' for none yet. */
  intoId: string;
  /** Why the last move failed. */
  error: string | null;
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

/**
 * "Food or its subcategories have records. Move every record of Food and its 2 subcategories to
 * another category, then delete them, or archive Food to keep it out of the record form." Archiving
 * is offered only where it would change something.
 */
export function moveQuestion(name: string, subcategoryCount: number, canArchive: boolean): string {
  const noun = subcategoryCount === 1 ? 'subcategory' : 'subcategories';
  const move =
    subcategoryCount > 0
      ? `${name} or its ${noun} ${subcategoryCount === 1 ? 'has' : 'have'} records. Move every record of ${name} and its ${subcategoryCount} ${noun} to another category, then delete them`
      : `${name} has records. Move them to another category, then delete it`;
  return canArchive ? `${move}, or archive ${name} to keep it out of the record form.` : `${move}.`;
}

function MovePanel(props: {
  category: Category;
  subcategoryCount: number;
  move: CategoryMove;
  canArchive: boolean;
  pending: boolean;
  onTarget: (intoId: string) => void;
  onConfirm: () => void;
  onArchive: () => void;
  onCancel: () => void;
}) {
  const { category, move, pending } = props;
  const hasTargets = move.targets.length > 0;
  return (
    <div role="group" aria-label="Move the records, then delete" className="move-panel">
      <p>{moveQuestion(category.name, props.subcategoryCount, props.canArchive)}</p>
      <FormError message={move.error} />
      {hasTargets ? (
        <div className="form-field">
          <label className="label">
            Move the records to
            <select className="field" name="intoId" value={move.intoId} onChange={(event) => props.onTarget(event.target.value)}>
              <option value="">Choose a category</option>
              {move.targets.map((target) => (
                <option value={target.id} key={target.id}>
                  {target.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      ) : (
        <p className="t2 field-note">There is no other {category.kind} category to move them to.</p>
      )}
      <div className="drawer-actions">
        {hasTargets && (
          <button
            type="button"
            className="btn btn-danger"
            onClick={props.onConfirm}
            disabled={pending || move.intoId === ''}
            aria-describedby="category-move-hint"
          >
            Move records and delete
          </button>
        )}
        {props.canArchive && (
          <button type="button" className="btn" onClick={props.onArchive} disabled={pending}>
            Archive instead
          </button>
        )}
        <button type="button" className="btn" onClick={props.onCancel} disabled={pending}>
          Cancel
        </button>
      </div>
      {hasTargets && (
        <p className="t3 field-note" id="category-move-hint">
          This cannot be undone.
        </p>
      )}
    </div>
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
  const archived = category?.archived === true;
  // A subcategory of an archived category is archived with it (D9): only restoring the parent helps.
  const parentArchived = parent?.archived === true;
  const canArchive = editing && !archived && !parentArchived;
  // Archived subcategories after the active ones: the one place where both stand side by side.
  const listed = [...subcategories.filter((sub) => !sub.archived), ...subcategories.filter((sub) => sub.archived)];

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

      {archived && (
        <p className="t2 category-archived-note">Archived. Its records are kept, and it is left out of the record form.</p>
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
          {listed.length > 0 ? (
            <ul className="subcategory-list">
              {listed.map((sub) => (
                <li key={sub.id}>
                  <Link className={sub.archived ? 'row archived-row' : 'row'} to={editCategoryPath(sub.id)}>
                    {sub.archived ? `${sub.name} (archived)` : sub.name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="t3 field-note">No subcategories yet.</p>
          )}
          {/* An archived category takes no new subcategories: the API would not find it. */}
          {!archived && (
            <Link className="btn" to={newSubcategoryPath(category.id)}>
              Add subcategory
            </Link>
          )}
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

      {editing && !props.move && (
        <div className="archive-zone">
          {parentArchived ? (
            <p className="t2 field-note">
              {parent.name} is archived. Restore it to use this subcategory again.
            </p>
          ) : archived ? (
            <button type="button" className="btn" onClick={props.onRestore} disabled={pending}>
              Restore {noun}
            </button>
          ) : (
            <div className="archive-control">
              <button type="button" className="btn" onClick={props.onArchive} disabled={pending} aria-describedby="category-archive-hint">
                Archive {noun}
              </button>
              <p className="t3 field-note" id="category-archive-hint">
                {isSub
                  ? 'Leaves the record form. Its records are kept.'
                  : 'Leaves the record form, with its subcategories. Their records are kept.'}
              </p>
            </div>
          )}
        </div>
      )}

      {editing && (
        <div className="delete-zone">
          {props.move && category ? (
            <MovePanel
              category={category}
              subcategoryCount={subcategories.length}
              move={props.move}
              canArchive={canArchive}
              pending={pending}
              onTarget={props.onMoveTarget}
              onConfirm={props.onMoveConfirm}
              onArchive={props.onArchive}
              onCancel={props.onMoveCancel}
            />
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
  /** For the order of the categories that records may move to. */
  locale: string;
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
export function CategoryFormDrawer({ mode, locale, categories, category, parent: addingTo }: CategoryFormDrawerProps) {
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
  const [move, setMove] = useState<Omit<CategoryMove, 'targets'> | null>(null);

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
  // A category that is deleted or merged leaves its budget by the table's cascade (D7), so the
  // budgets are out of date as well.
  const refreshCategoriesAndBudgets = () => Promise.all([refreshCategories(), queryClient.invalidateQueries({ queryKey: budgetsQueryKey })]);
  const remove = useMutation({ mutationFn: (id: string) => deleteCategory(id), onSuccess: refreshCategoriesAndBudgets });
  // Wrapped: TanStack passes a second argument that createCategory would take for its fetchImpl.
  const create = useMutation({ mutationFn: (input: CreateCategoryInput) => createCategory(input), onSuccess: refreshCategories });
  const update = useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateCategoryInput }) => updateCategory(id, input),
    onSuccess: refreshCategories,
  });
  const archive = useMutation({ mutationFn: (id: string) => archiveCategory(id), onSuccess: refreshCategories });
  const restore = useMutation({ mutationFn: (id: string) => restoreCategory(id), onSuccess: refreshCategories });
  // The records now name another category, so their lists are out of date as well.
  const merge = useMutation({
    mutationFn: ({ id, intoId }: { id: string; intoId: string }) => mergeCategory(id, intoId),
    onSuccess: () => Promise.all([refreshCategoriesAndBudgets(), queryClient.invalidateQueries({ queryKey: recordsQueryKey })]),
  });

  // Where the records may go: active, of the same kind, and outside the category being deleted.
  const ownIds = new Set([category?.id, ...subcategories.map((sub) => sub.id)]);
  const moveTargets = category
    ? categoryOptions(categories, category.kind, locale).filter((option) => !ownIds.has(option.id))
    : [];

  function fail(error: unknown) {
    if (isCategoryNameTaken(error)) {
      focusFirstError.current = true;
      setErrors({ name: messageForCategoryError(error, parent?.name) });
      return;
    }
    // Records use the category or one of its subcategories: offer to move them (D10).
    if (isCategoryInUse(error)) {
      setMove({ intoId: '', error: null });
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

  /** Archive or restore, then go back to the list, where the category has moved to its new place. */
  async function setArchived(archived: boolean) {
    if (!category) return;
    setServerError(null);
    try {
      await (archived ? archive : restore).mutateAsync(category.id);
      await navigate(backTo, { replace: true });
    } catch (error) {
      setMove(null);
      fail(error);
    }
  }

  async function confirmMove() {
    if (!category || !move || move.intoId === '') return;
    setMove({ ...move, error: null });
    try {
      await merge.mutateAsync({ id: category.id, intoId: move.intoId });
      await navigate(backTo, { replace: true });
    } catch (error) {
      // A target that is gone or archived leaves the list once it loads again: choose again.
      const stale = isStaleMergeTarget(error);
      setMove((current) => current && { intoId: stale ? '' : current.intoId, error: messageForCategoryError(error) });
      void refreshCategories();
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
        pending={
          create.isPending || update.isPending || remove.isPending || archive.isPending || restore.isPending || merge.isPending
        }
        confirmingDelete={confirmingDelete}
        move={move ? { ...move, targets: moveTargets } : undefined}
        onChange={(field, value) => {
          setValues((current) => ({ ...current, [field]: value }));
          setErrors((current) => (current[field] === undefined ? current : { ...current, [field]: undefined }));
        }}
        onSubmit={() => void submit()}
        onClose={() => void navigate(backTo, { replace: true })}
        onDeleteRequest={() => setConfirmingDelete(true)}
        onDeleteConfirm={() => void confirmDelete()}
        onDeleteCancel={() => setConfirmingDelete(false)}
        onArchive={() => void setArchived(true)}
        onRestore={() => void setArchived(false)}
        onMoveTarget={(intoId) => setMove((current) => current && { ...current, intoId })}
        onMoveConfirm={() => void confirmMove()}
        onMoveCancel={() => setMove(null)}
      />
    </dialog>
  );
}

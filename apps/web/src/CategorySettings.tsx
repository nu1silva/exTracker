import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { DEFAULT_CATEGORIES, type Category } from '@extracker/shared';
import { addDefaultCategories, categoriesQueryKey } from './categories.ts';
import { editCategoryPath, newCategoryPath } from './category-paths.ts';
import { categoryTree, colorClass, type CategoryNode } from './category-tree.ts';
import { isCategoryNameTaken, messageForCategoryError } from './category-errors.ts';
import { FormError } from './auth-page.tsx';
import { LoadError } from './LoadError.tsx';

export interface CategorySettingsViewProps {
  status: 'loading' | 'ready' | 'error';
  /** A request is running, for the Retry button. */
  fetching: boolean;
  locale: string;
  categories: Category[] | undefined;
  /** An error from adding the suggested categories. */
  error: string | null;
  addingDefaults: boolean;
  onRetry: () => void;
  onAddDefaults: () => void;
}

function CategoryList({ title, nodes }: { title: string; nodes: CategoryNode[] }) {
  if (nodes.length === 0) return null;
  return (
    <div className="category-group">
      <h3 className="category-group-title t3">{title}</h3>
      <ul className="category-list">
        {nodes.map(({ category, subcategories }) => (
          <li className={`category-row ${colorClass(category)}`} key={category.id}>
            {/* The name is always beside the swatch: a color is never the only signal. */}
            <span className="swatch category-swatch" aria-hidden="true" />
            <span className="category-row-text">
              <span className="category-name">{category.name}</span>
              <span className="t3">
                {subcategories.length > 0 ? subcategories.map((sub) => sub.name).join(', ') : 'No subcategories'}
              </span>
            </span>
            <Link className="btn" to={editCategoryPath(category.id)} aria-label={`Edit ${category.name}`}>
              Edit
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The Categories section, from props only. CategorySettings holds its state. */
export function CategorySettingsView(props: CategorySettingsViewProps) {
  const { status, categories, error } = props;
  const tree = categories ? categoryTree(categories, props.locale) : undefined;
  const empty = tree !== undefined && tree.expense.length === 0 && tree.income.length === 0;

  return (
    <section id="categories" className="card settings-card" aria-labelledby="categories-title">
      <div className="card-head">
        <div className="settings-row-text">
          <h2 id="categories-title" className="h2">
            Categories
          </h2>
          <span className="t2">Each category keeps its color wherever it appears.</span>
        </div>
        <Link className="btn" to={newCategoryPath}>
          Add category
        </Link>
      </div>

      {status === 'loading' && (
        <p className="t2" role="status">
          Loading your categories…
        </p>
      )}
      {status === 'error' && (
        <LoadError title="Cannot load your categories" fetching={props.fetching} onRetry={props.onRetry} />
      )}

      {empty && (
        <div className="category-empty">
          <p>No categories yet.</p>
          <p className="t2">
            The suggested set has {DEFAULT_CATEGORIES.map((category) => category.name).join(', ')}, each with
            subcategories.
          </p>
          <FormError message={error} />
          <div className="settings-actions">
            <button type="button" className="btn btn-primary" onClick={props.onAddDefaults} disabled={props.addingDefaults}>
              {props.addingDefaults ? 'Adding…' : 'Add suggested categories'}
            </button>
          </div>
        </div>
      )}

      {tree && !empty && (
        <>
          <CategoryList title="Expenses" nodes={tree.expense} />
          <CategoryList title="Income" nodes={tree.income} />
        </>
      )}
    </section>
  );
}

export interface CategorySettingsProps {
  status: 'loading' | 'ready' | 'error';
  fetching: boolean;
  locale: string;
  categories: Category[] | undefined;
  onRetry: () => void;
}

/** The Categories section with the button that adds the suggested set to an empty list. */
export function CategorySettings(props: CategorySettingsProps) {
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const addDefaults = useMutation({
    mutationFn: () => addDefaultCategories(),
    onSuccess: (data) => queryClient.setQueryData(categoriesQueryKey, data),
  });

  async function add() {
    setError(null);
    try {
      await addDefaults.mutateAsync();
    } catch (failure) {
      // A second click that raced the first: the set is there already, so show it and say nothing.
      if (isCategoryNameTaken(failure)) {
        await queryClient.invalidateQueries({ queryKey: categoriesQueryKey });
        return;
      }
      setError(messageForCategoryError(failure));
    }
  }

  return <CategorySettingsView {...props} error={error} addingDefaults={addDefaults.isPending} onAddDefaults={() => void add()} />;
}

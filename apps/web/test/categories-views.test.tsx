import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, type Category } from '@extracker/shared';
import { CategoryFormView, type CategoryFormViewProps } from '../src/CategoryForm.tsx';
import { CategorySettingsView, type CategorySettingsViewProps } from '../src/CategorySettings.tsx';

function render(node: ReactNode) {
  return renderToStaticMarkup(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{node}</MemoryRouter>
    </QueryClientProvider>,
  );
}

const ids = {
  housing: '00000000-0000-4000-8000-000000000001',
  food: '00000000-0000-4000-8000-000000000002',
  pay: '00000000-0000-4000-8000-000000000003',
};
const categories: Category[] = [
  { id: ids.food, parentId: null, name: 'Food', kind: 'expense', color: 'orange', archived: false },
  { id: ids.housing, parentId: null, name: 'Housing', kind: 'expense', color: 'purple', archived: false },
  { id: ids.pay, parentId: null, name: 'Income', kind: 'income', color: null, archived: false },
  { id: '00000000-0000-4000-8000-000000000011', parentId: ids.housing, name: 'Rent', kind: 'expense', color: null, archived: false },
  { id: '00000000-0000-4000-8000-000000000012', parentId: ids.housing, name: 'Energy', kind: 'expense', color: null, archived: false },
  { id: '00000000-0000-4000-8000-000000000013', parentId: ids.pay, name: 'Salary', kind: 'income', color: null, archived: false },
];

const props: CategorySettingsViewProps = {
  status: 'ready',
  fetching: false,
  locale: 'en-IE',
  categories,
  error: null,
  addingDefaults: false,
  onRetry: () => {},
  onAddDefaults: () => {},
};

describe('CategorySettingsView', () => {
  it('is the Categories section, with the line about colors', () => {
    const html = render(<CategorySettingsView {...props} />);

    expect(html).toMatch(/<section id="categories" class="card settings-card" aria-labelledby="categories-title">/);
    expect(html).toContain('<h2 id="categories-title" class="h2">Categories</h2>');
    expect(html).toContain('Each category keeps its color wherever it appears.');
  });

  it('shows a loading line while the list loads', () => {
    const html = render(<CategorySettingsView {...props} status="loading" categories={undefined} />);

    expect(html).toContain('role="status"');
    expect(html).toContain('Loading your categories…');
    expect(html).not.toContain('No categories yet');
  });

  it('shows LoadError with Retry inside the card when the list cannot load, so the page stays', () => {
    const html = render(<CategorySettingsView {...props} status="error" categories={undefined} />);

    expect(html).toContain('Cannot load your categories');
    expect(html).toMatch(/<button[^>]*class="btn"[^>]*>Retry<\/button>/);
    expect(html).toContain('<h2 id="categories-title" class="h2">Categories</h2>');
  });

  it('lists Expenses above Income, each category with its subcategories joined by commas', () => {
    const html = render(<CategorySettingsView {...props} />);

    expect(html.indexOf('>Expenses<')).toBeGreaterThan(-1);
    expect(html.indexOf('>Expenses<')).toBeLessThan(html.indexOf('>Income<'));
    expect(html.indexOf('>Food<')).toBeLessThan(html.indexOf('>Housing<'));
    expect(html).toContain('Energy, Rent');
    expect(html).toContain('>Salary<');
    expect(html).toContain('No subcategories');
  });

  it('puts a swatch beside every name, with the category’s color class, and hides it from screen readers', () => {
    const html = render(<CategorySettingsView {...props} />);

    expect(html.match(/<span class="swatch category-swatch" aria-hidden="true">/g)).toHaveLength(3);
    expect(html).toMatch(/<li class="category-row category-orange"[^>]*><span class="swatch[^>]*><\/span><span class="category-row-text"><span class="category-name">Food<\/span>/);
    expect(html).toMatch(/<li class="category-row category-purple"/);
    expect(html).toMatch(/<li class="category-row category-income"/);
  });

  it('sorts in the user’s locale', () => {
    const swedish: Category[] = ['Zed', 'Östen', 'Oscar'].map((name, index) => ({
      id: `00000000-0000-4000-8000-0000000001${index}0`,
      parentId: null,
      name,
      kind: 'expense',
      color: 'purple',
      archived: false,
    }));
    const html = render(<CategorySettingsView {...props} categories={swedish} locale="sv-SE" />);

    expect(html.indexOf('>Zed<')).toBeLessThan(html.indexOf('>Östen<'));
  });

  it('shows the empty state with the suggested names and a button to add them', () => {
    const html = render(<CategorySettingsView {...props} categories={[]} />);

    expect(html).toContain('No categories yet.');
    for (const { name } of DEFAULT_CATEGORIES) expect(html).toContain(name);
    expect(html).toMatch(/<button type="button" class="btn btn-primary">Add suggested categories<\/button>/);
    expect(html).not.toContain('Expenses');
  });

  it('disables the button while the set is being added, and shows an error in the alert region', () => {
    const adding = render(<CategorySettingsView {...props} categories={[]} addingDefaults />);
    const failed = render(<CategorySettingsView {...props} categories={[]} error="Cannot reach exTracker." />);

    expect(adding).toMatch(/<button[^>]*disabled=""[^>]*>Adding…<\/button>/);
    expect(failed).toContain('<p class="form-error" role="alert">Cannot reach exTracker.</p>');
  });

  it('uses classes and no inline style, which the Content-Security-Policy refuses', () => {
    for (const view of [
      <CategorySettingsView {...props} />,
      <CategorySettingsView {...props} categories={[]} />,
      <CategorySettingsView {...props} status="loading" categories={undefined} />,
    ]) {
      expect(render(view)).not.toMatch(/\sstyle=/);
    }
  });
});

describe('CategorySettingsView links', () => {
  it('has an Add category link to the add drawer, also when the list is empty', () => {
    for (const list of [categories, []]) {
      const html = render(<CategorySettingsView {...props} categories={list} />);
      expect(html).toMatch(/<a class="btn" href="\/settings\/categories\/new"[^>]*>Add category<\/a>/);
    }
  });

  it('has an Edit link on every row, labelled with the name, to that category’s drawer', () => {
    const html = render(<CategorySettingsView {...props} />);

    for (const [name, id] of [['Food', ids.food], ['Housing', ids.housing], ['Income', ids.pay]]) {
      expect(html).toMatch(new RegExp(`<a class="btn" aria-label="Edit ${name}" href="/settings/categories/${id}/edit"[^>]*>Edit</a>`));
    }
    expect(html.match(/>Edit<\/a>/g)).toHaveLength(3);
  });
});

describe('CategoryFormView', () => {
  const food = categories[0] as Category;
  const housing = categories[1] as Category;
  const pay = categories[2] as Category;
  const rent = categories[3] as Category;
  const formProps: CategoryFormViewProps = {
    mode: 'add',
    subcategories: [],
    values: { kind: 'expense', name: '', color: 'amber' },
    errors: {},
    serverError: null,
    pending: false,
    confirmingDelete: false,
    onChange: () => {},
    onSubmit: () => {},
    onClose: () => {},
    onDeleteRequest: () => {},
    onDeleteConfirm: () => {},
    onDeleteCancel: () => {},
  };

  it('adds a category: a Kind group, a labelled Name of at most 50 characters, and seven color chips', () => {
    const html = render(<CategoryFormView {...formProps} />);

    expect(html).toContain('<h2 id="category-form-title" class="drawer-title">Add category</h2>');
    expect(html).toMatch(/<div class="seg" role="group" aria-labelledby="category-kind-label">/);
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Expense<\/button>/);
    expect(html).toMatch(/<button[^>]*aria-pressed="false"[^>]*>Income<\/button>/);
    expect(html).toMatch(/<label class="label">Name<input[^>]*maxLength="50"/);
    expect(html.match(/type="radio"/g)).toHaveLength(7);
    for (const color of ['Purple', 'Orange', 'Green', 'Amber', 'Pink', 'Olive', 'Slate']) expect(html).toContain(color);
    expect(html).toMatch(/<legend class="label">Color<\/legend>/);
    expect(html).toContain('>Add category</button>');
  });

  it('checks the suggested color, and only that one, and names every color beside its swatch', () => {
    const html = render(<CategoryFormView {...formProps} />);

    expect(html.match(/checked=""/g)).toHaveLength(1);
    expect(html).toMatch(/<label class="chip category-amber"><input[^>]*type="radio"[^>]*checked=""[^>]*value="amber"[^>]*\/><span class="swatch category-swatch" aria-hidden="true"><\/span>Amber<\/label>/);
  });

  it('has no color choice for an income category', () => {
    const html = render(<CategoryFormView {...formProps} values={{ ...formProps.values, kind: 'income' }} />);

    expect(html).not.toContain('type="radio"');
    expect(html).not.toContain('>Color<');
    expect(html).toMatch(/<button[^>]*aria-pressed="true"[^>]*>Income<\/button>/);
  });

  it('adds a subcategory: "In Food" with Food’s swatch, a name, and no kind or color', () => {
    const html = render(<CategoryFormView {...formProps} parent={food} />);

    expect(html).toContain('>Add subcategory</h2>');
    expect(html).toMatch(/<p class="category-parent category-orange"><span class="swatch category-swatch" aria-hidden="true"><\/span><span>In <strong>Food<\/strong><\/span><\/p>/);
    expect(html).not.toContain('aria-labelledby="category-kind-label"');
    expect(html).not.toContain('type="radio"');
    expect(html).toContain('>Add subcategory</button>');
    expect(html).not.toContain('Delete');
  });

  it('draws an income parent in the income color', () => {
    expect(render(<CategoryFormView {...formProps} parent={pay} />)).toContain('class="category-parent category-income"');
  });

  it('edits a category: the color it has, links to its subcategories and to add one, and Save changes', () => {
    const html = render(
      <CategoryFormView {...formProps} mode="edit" category={housing} subcategories={[rent]} values={{ kind: 'expense', name: 'Housing', color: 'purple' }} />,
    );

    expect(html).toContain('>Edit category</h2>');
    expect(html).toMatch(/<input[^>]*type="radio"[^>]*checked=""[^>]*value="purple"/);
    expect(html).toMatch(new RegExp(`href="/settings/categories/${rent.id}/edit"[^>]*>Rent</a>`));
    expect(html).toMatch(new RegExp(`<a class="btn" href="/settings/categories/${housing.id}/new"[^>]*>Add subcategory</a>`));
    expect(html).toContain('>Save changes</button>');
    expect(html).toContain('>Cancel</button>');
    expect(html).not.toContain('aria-labelledby="category-kind-label"');
  });

  it('says there are no subcategories yet, and still offers to add one', () => {
    const html = render(<CategoryFormView {...formProps} mode="edit" category={food} values={{ kind: 'expense', name: 'Food', color: 'orange' }} />);

    expect(html).toContain('No subcategories yet.');
    expect(html).toMatch(/>Add subcategory<\/a>/);
  });

  it('edits a subcategory: its parent, a name, and no color, subcategories or kind', () => {
    const html = render(
      <CategoryFormView {...formProps} mode="edit" category={rent} parent={housing} values={{ kind: 'expense', name: 'Rent', color: 'purple' }} />,
    );

    expect(html).toContain('>Edit subcategory</h2>');
    expect(html).toContain('In <strong>Housing</strong>');
    expect(html).not.toContain('type="radio"');
    expect(html).not.toContain('Subcategories');
    expect(html).toContain('>Delete subcategory</button>');
  });

  it('edits an income category without a color', () => {
    const html = render(<CategoryFormView {...formProps} mode="edit" category={pay} values={{ kind: 'income', name: 'Income', color: 'purple' }} />);

    expect(html).not.toContain('type="radio"');
  });

  it('says why a category with records cannot be deleted, in the place of the delete question', () => {
    const blocked = 'This category, or one of its subcategories, has records, so it cannot be deleted. Delete those records, or move them to another category, first.';
    const html = render(<CategoryFormView {...formProps} mode="edit" category={housing} subcategories={[rent]} deleteBlocked={blocked} />);

    expect(html).toContain(`<p class="form-error" role="alert">${blocked}</p>`);
    expect(html).not.toContain('>Delete category<');
    expect(html).not.toContain('This cannot be undone');
  });

  it('has a red Delete button that asks first, naming the subcategories that go with it', () => {
    const asking = render(
      <CategoryFormView {...formProps} mode="edit" category={housing} subcategories={[rent, rent]} confirmingDelete />,
    );
    const closed = render(<CategoryFormView {...formProps} mode="edit" category={housing} subcategories={[rent]} />);

    expect(closed).toMatch(/<button type="button" class="btn btn-danger">Delete category<\/button>/);
    expect(asking).toContain('role="group" aria-label="Delete this category"');
    expect(asking).toContain('Delete <strong>Housing</strong> and its 2 subcategories? This cannot be undone.');
    expect(asking).toMatch(/<button[^>]*class="btn btn-danger"[^>]*>Delete category<\/button>/);
    expect(asking).toContain('>Keep category</button>');
  });

  it('says "1 subcategory" for one, and leaves the count out for none', () => {
    const one = render(<CategoryFormView {...formProps} mode="edit" category={housing} subcategories={[rent]} confirmingDelete />);
    const none = render(<CategoryFormView {...formProps} mode="edit" category={food} confirmingDelete />);

    expect(one).toContain('and its 1 subcategory?');
    expect(none).toContain('Delete <strong>Food</strong>? This cannot be undone.');
    expect(none).not.toContain('its 0');
  });

  it('links a field error to its field, and shows a server error in the alert region', () => {
    const html = render(<CategoryFormView {...formProps} errors={{ name: 'Enter a name' }} serverError="Cannot reach exTracker." />);

    expect(html).toMatch(/<input[^>]*aria-invalid="true"[^>]*aria-describedby="category-name-error"[^>]*name="name"/);
    expect(html).toContain('<p class="form-error" id="category-name-error">Enter a name</p>');
    expect(html).toContain('<p class="form-error" role="alert">Cannot reach exTracker.</p>');
  });

  it('disables the buttons while saving', () => {
    const html = render(<CategoryFormView {...formProps} pending />);

    expect(html).toMatch(/<button type="submit"[^>]*disabled=""[^>]*>Saving…<\/button>/);
  });

  it('uses classes and no inline style, which the Content-Security-Policy refuses', () => {
    for (const view of [
      <CategoryFormView {...formProps} />,
      <CategoryFormView {...formProps} parent={food} />,
      <CategoryFormView {...formProps} mode="edit" category={housing} subcategories={[rent]} confirmingDelete />,
    ]) {
      expect(render(view)).not.toMatch(/\sstyle=/);
    }
  });
});

import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES, type Category } from '@extracker/shared';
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
  { id: ids.food, parentId: null, name: 'Food', kind: 'expense', color: 'orange' },
  { id: ids.housing, parentId: null, name: 'Housing', kind: 'expense', color: 'purple' },
  { id: ids.pay, parentId: null, name: 'Income', kind: 'income', color: null },
  { id: '00000000-0000-4000-8000-000000000011', parentId: ids.housing, name: 'Rent', kind: 'expense', color: null },
  { id: '00000000-0000-4000-8000-000000000012', parentId: ids.housing, name: 'Energy', kind: 'expense', color: null },
  { id: '00000000-0000-4000-8000-000000000013', parentId: ids.pay, name: 'Salary', kind: 'income', color: null },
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

// The addresses of the category drawers. Each has its own, so the Back button closes it and goes
// from a subcategory to its parent and then to the Categories page.
export const newCategoryPath = '/settings/categories/new';
export const categoriesPath = '/settings/categories';
export const editCategoryPath = (id: string) => `/settings/categories/${id}/edit`;
export const newSubcategoryPath = (parentId: string) => `/settings/categories/${parentId}/new`;

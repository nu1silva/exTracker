// The addresses of the category drawers. Each has its own, so the Back button closes it and goes
// from a subcategory to its parent and then to Settings.
export const newCategoryPath = '/settings/categories/new';
export const settingsPath = '/settings';
export const editCategoryPath = (id: string) => `/settings/categories/${id}/edit`;
export const newSubcategoryPath = (parentId: string) => `/settings/categories/${parentId}/new`;

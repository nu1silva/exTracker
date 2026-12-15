import { ApiRequestError, UnauthorizedError } from './api.ts';
import { messageForAuthError, networkErrorMessage, unknownErrorMessage } from './auth-errors.ts';

/**
 * A plain sentence for an error from adding, changing or deleting a category. `parentName` is the
 * category a subcategory is in, so a name clash says whose subcategories it is about.
 */
export function messageForCategoryError(error: unknown, parentName?: string): string {
  if (error instanceof UnauthorizedError) return 'Your session has ended. Sign in again.';
  if (error instanceof ApiRequestError) {
    switch (error.body?.code) {
      case 'CATEGORY_NAME_TAKEN':
        // An archived category keeps its name (D3), so the clash may be with one that is not listed.
        return parentName === undefined
          ? 'You already have a category with that name. An archived category may have it: rename that one, or restore it.'
          : `${parentName} already has a subcategory with that name. An archived one may have it: rename that one, or restore it.`;
      case 'NOT_FOUND':
        return 'This category no longer exists.';
      case 'CATEGORY_NOT_FOUND':
        // From a merge: the category chosen to take the records is gone.
        return 'That category no longer exists. Choose another one.';
      case 'CATEGORY_ARCHIVED':
        // From a merge: the category chosen to take the records was archived in the meantime.
        return 'That category is archived now. Choose another one, or restore it first.';
      case 'CATEGORY_HAS_RECORDS':
        return 'This category, or one of its subcategories, has records. Move them to another category to delete it, or archive it instead.';
      case 'INVALID_INPUT':
        // The form checks these first, so it means the form and the API disagree.
        return 'Some of the details are not valid. Check them and try again.';
      // The phase 1.1 messages for a wrong origin, and the plain fallback.
      default:
        return messageForAuthError({ code: error.body?.code, status: error.status });
    }
  }
  // fetch rejects with a TypeError when the network is down.
  return error instanceof TypeError ? networkErrorMessage : unknownErrorMessage;
}

/** Whether the API refused to delete the category, because records use it or one of its subcategories. */
export function isCategoryInUse(error: unknown): boolean {
  return error instanceof ApiRequestError && error.body?.code === 'CATEGORY_HAS_RECORDS';
}

/** Whether the API refused the name because a category or a sibling already has it. */
export function isCategoryNameTaken(error: unknown): boolean {
  return error instanceof ApiRequestError && error.body?.code === 'CATEGORY_NAME_TAKEN';
}

/** Whether the category chosen to take the records is gone or archived: the list is out of date. */
export function isStaleMergeTarget(error: unknown): boolean {
  return (
    error instanceof ApiRequestError &&
    (error.body?.code === 'CATEGORY_NOT_FOUND' || error.body?.code === 'CATEGORY_ARCHIVED')
  );
}

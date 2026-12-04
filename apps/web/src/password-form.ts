import { changePasswordFormSchema } from '@extracker/shared';

/** What the change-password form holds, as typed. */
export interface PasswordFormValues {
  currentPassword: string;
  newPassword: string;
  repeatPassword: string;
}

export type PasswordFormField = keyof PasswordFormValues;
export type PasswordFormErrors = Partial<Record<PasswordFormField, string>>;

/** The order of the fields on the form, for finding the first one with an error. */
export const PASSWORD_FORM_FIELDS: PasswordFormField[] = ['currentPassword', 'newPassword', 'repeatPassword'];

export const emptyPasswordForm: PasswordFormValues = { currentPassword: '', newPassword: '', repeatPassword: '' };

/**
 * Checks the form with the shared schema. Better Auth checks the lengths again, but not the repeat
 * field or that the new password differs, which only the form can ask.
 */
export function validatePasswordForm(
  values: PasswordFormValues,
): { input: { currentPassword: string; newPassword: string } } | { errors: PasswordFormErrors } {
  const result = changePasswordFormSchema.safeParse(values);
  if (result.success) {
    return { input: { currentPassword: result.data.currentPassword, newPassword: result.data.newPassword } };
  }

  const errors: PasswordFormErrors = {};
  for (const issue of result.error.issues) {
    const field = PASSWORD_FORM_FIELDS.find((candidate) => candidate === issue.path[0]);
    if (field && errors[field] === undefined) errors[field] = issue.message;
  }
  // An issue the form has no field for, which means the form and the schema disagree.
  return { errors: Object.keys(errors).length > 0 ? errors : { currentPassword: 'Check the passwords and try again.' } };
}

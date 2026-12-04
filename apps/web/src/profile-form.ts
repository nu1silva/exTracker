import { updateMeInputSchema, type MeResponse, type UpdateMeInput } from '@extracker/shared';

/** What the Profile form holds. The email is shown, and not part of it: it cannot change yet. */
export interface ProfileFormValues {
  name: string;
  baseCurrency: string;
  locale: string;
}

export type ProfileFormField = keyof ProfileFormValues;
export type ProfileFormErrors = Partial<Record<ProfileFormField, string>>;

/** The order of the fields on the form, for finding the first one with an error. */
export const PROFILE_FORM_FIELDS: ProfileFormField[] = ['name', 'baseCurrency', 'locale'];

export function profileFormFrom(user: MeResponse): ProfileFormValues {
  return { name: user.name, baseCurrency: user.baseCurrency, locale: user.locale };
}

/**
 * Checks the form with the shared schema, the one the API uses, so the form refuses what the API
 * would, with the same messages.
 */
export function validateProfileForm(values: ProfileFormValues): { input: UpdateMeInput } | { errors: ProfileFormErrors } {
  const result = updateMeInputSchema.safeParse(values);
  if (result.success) return { input: result.data };

  const errors: ProfileFormErrors = {};
  for (const issue of result.error.issues) {
    const field = PROFILE_FORM_FIELDS.find((candidate) => candidate === issue.path[0]);
    if (field && errors[field] === undefined) errors[field] = issue.message;
  }
  // An issue the form has no field for, which means the form and the schema disagree.
  return { errors: Object.keys(errors).length > 0 ? errors : { name: 'Check the details and try again.' } };
}

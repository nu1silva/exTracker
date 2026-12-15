import { z } from 'zod';
import { currencyCodeSchema, localeSchema } from './settings.ts';
import { hasNoNul, noNulMessage } from './text.ts';

// There is no second factor yet, so length is the main protection. No rules about character types.
// The API, the forms and the reset command all use these numbers.
export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`);

const emailSchema = z.string().trim().pipe(z.email('Enter a valid email address'));

export const USER_NAME_MAX_LENGTH = 100;

/** A person's name. Postgres text cannot hold a NUL character: the update fails and the API answers 500. */
export const userNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter your name')
  .max(USER_NAME_MAX_LENGTH, `Use at most ${USER_NAME_MAX_LENGTH} characters`)
  .refine(hasNoNul, noNulMessage);

/** What the sign-up form sends. Better Auth checks it again on the server. */
export const signUpInputSchema = z.object({
  name: userNameSchema,
  email: emailSchema,
  password: passwordSchema,
});

/** What the sign-in form sends. */
export const signInInputSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

/**
 * What the Settings form sends to PATCH /api/me. Only the fields it contains change. A body with any
 * other key, such as `email` or `id`, is refused.
 */
export const updateMeInputSchema = z
  .strictObject({
    name: userNameSchema,
    baseCurrency: currencyCodeSchema,
    locale: localeSchema,
  })
  .partial();

/**
 * What the change-password form holds. For the form only: Better Auth gets the current and new
 * password and checks their lengths again.
 */
export const changePasswordFormSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, 'Enter your current password')
      .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`),
    newPassword: passwordSchema,
    repeatPassword: z.string(),
  })
  .refine((form) => form.newPassword === form.repeatPassword, {
    path: ['repeatPassword'],
    message: 'The passwords do not match',
  })
  .refine((form) => form.newPassword !== form.currentPassword, {
    path: ['newPassword'],
    message: 'Choose a password you are not using now',
  });

/** What deleting the user needs. The form and the API's before-hook both use it. */
export const deleteUserInputSchema = z.object({
  password: z
    .string()
    .min(1, 'Enter your password')
    .max(PASSWORD_MAX_LENGTH, `Use at most ${PASSWORD_MAX_LENGTH} characters`),
});

/** Body of GET /api/me: the signed-in user. */
export const meResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.email(),
  baseCurrency: currencyCodeSchema,
  locale: localeSchema,
});

/** Body of GET /api/auth-options. Drives the pages only; the API enforces the setting itself. */
export const authOptionsResponseSchema = z.object({
  signUpEnabled: z.boolean(),
});

/** Error body. Better Auth answers errors in this shape, so our routes do too. */
export const apiErrorSchema = z.object({
  code: z.string(),
  message: z.string(),
});

export type SignUpInput = z.infer<typeof signUpInputSchema>;
export type SignInInput = z.infer<typeof signInInputSchema>;
export type UpdateMeInput = z.infer<typeof updateMeInputSchema>;
export type ChangePasswordForm = z.infer<typeof changePasswordFormSchema>;
export type DeleteUserInput = z.infer<typeof deleteUserInputSchema>;
export type MeResponse = z.infer<typeof meResponseSchema>;
export type AuthOptionsResponse = z.infer<typeof authOptionsResponseSchema>;
export type ApiError = z.infer<typeof apiErrorSchema>;

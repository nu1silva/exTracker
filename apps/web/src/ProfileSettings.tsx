import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { USER_NAME_MAX_LENGTH, type MeResponse, type UpdateMeInput } from '@extracker/shared';
import { accountsQueryKey } from './accounts.ts';
import { currencyOptions, type CurrencyOption } from './account-form.ts';
import { FormError } from './auth-page.tsx';
import { formatSample, localeOptions, type LocaleOption } from './locale-options.ts';
import { meQueryKey, updateMe } from './me.ts';
import {
  PROFILE_FORM_FIELDS,
  profileFormFrom,
  validateProfileForm,
  type ProfileFormErrors,
  type ProfileFormField,
  type ProfileFormValues,
} from './profile-form.ts';
import { messageForProfileError } from './settings-errors.ts';

export interface ProfileSettingsViewProps {
  email: string;
  values: ProfileFormValues;
  errors: ProfileFormErrors;
  /** An error that belongs to no field, such as the network being down. */
  serverError: string | null;
  /** The last save worked and nothing was edited since. */
  saved: boolean;
  pending: boolean;
  currencies: CurrencyOption[];
  locales: LocaleOption[];
  onChange: (field: ProfileFormField, value: string) => void;
  onSubmit: () => void;
}

const emailHint = "You sign in with this email. It can't be changed yet.";
const currencyHint =
  'Comes first in totals and is preselected for new accounts. Accounts keep their own currencies, and nothing is converted.';

/** The ids that describe a field: its hint, and its error when it has one. */
function describedBy(field: ProfileFormField | 'email', hasHint: boolean, error: string | undefined): string | undefined {
  const ids = [hasHint ? `profile-${field}-hint` : '', error ? `profile-${field}-error` : ''].filter(Boolean);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

function FieldError({ field, message }: { field: ProfileFormField; message: string | undefined }) {
  return message ? (
    <p className="form-error" id={`profile-${field}-error`}>
      {message}
    </p>
  ) : null;
}

/** The Profile section, from props only. ProfileSettings holds its state. */
export function ProfileSettingsView(props: ProfileSettingsViewProps) {
  const { email, values, errors, serverError, saved, pending, currencies, locales } = props;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onSubmit();
  }

  return (
    <section id="profile" className="card settings-card" aria-labelledby="profile-title">
      <h2 id="profile-title" className="h2">
        Profile
      </h2>
      {/* noValidate: the shared schema checks the fields, and its messages go in one place. */}
      <form className="settings-form" onSubmit={handleSubmit} noValidate>
        <FormError message={serverError} />
        <div className="settings-grid">
          <div className="form-field">
            <label className="label">
              Name
              <input
                className="field"
                name="name"
                value={values.name}
                maxLength={USER_NAME_MAX_LENGTH}
                autoComplete="name"
                required
                aria-invalid={errors.name ? true : undefined}
                aria-describedby={describedBy('name', false, errors.name)}
                onChange={(event) => props.onChange('name', event.target.value)}
              />
            </label>
            <FieldError field="name" message={errors.name} />
          </div>

          <div className="form-field">
            <label className="label">
              Email
              <input
                className="field"
                type="email"
                name="email"
                value={email}
                readOnly
                autoComplete="email"
                aria-describedby={describedBy('email', true, undefined)}
              />
            </label>
            <p className="t3 field-note" id="profile-email-hint">
              {emailHint}
            </p>
          </div>

          <div className="form-field">
            <label className="label">
              Base currency
              <select
                className="field"
                name="baseCurrency"
                value={values.baseCurrency}
                aria-invalid={errors.baseCurrency ? true : undefined}
                aria-describedby={describedBy('baseCurrency', true, errors.baseCurrency)}
                onChange={(event) => props.onChange('baseCurrency', event.target.value)}
              >
                {currencies.map((currency) => (
                  <option value={currency.code} key={currency.code}>
                    {currency.label}
                  </option>
                ))}
              </select>
            </label>
            <p className="t3 field-note" id="profile-baseCurrency-hint">
              {currencyHint}
            </p>
            <FieldError field="baseCurrency" message={errors.baseCurrency} />
          </div>

          <div className="form-field">
            <label className="label">
              Number and date format
              <select
                className="field"
                name="locale"
                value={values.locale}
                aria-invalid={errors.locale ? true : undefined}
                aria-describedby={describedBy('locale', true, errors.locale)}
                onChange={(event) => props.onChange('locale', event.target.value)}
              >
                {locales.map((locale) => (
                  <option value={locale.value} key={locale.value}>
                    {locale.label}
                  </option>
                ))}
              </select>
            </label>
            <p className="t3 tnum field-note" id="profile-locale-hint" aria-live="polite">
              {`Amounts and dates look like this: ${formatSample(values.locale, values.baseCurrency)}. The app's text stays in English.`}
            </p>
            <FieldError field="locale" message={errors.locale} />
          </div>
        </div>
        <div className="settings-actions">
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {pending ? 'Saving…' : 'Save profile'}
          </button>
          <span className="saved-note" aria-live="polite">
            {saved ? 'Profile saved' : ''}
          </span>
        </div>
      </form>
    </section>
  );
}

/**
 * The name, base currency and locale of the signed-in user. A save puts the answer into the `me`
 * cache, so the header, the welcome line and every amount change at once.
 */
export function ProfileSettings({ user }: { user: MeResponse }) {
  const queryClient = useQueryClient();
  const focusFirstError = useRef(false);
  // Kept as typed when `me` refreshes in the background: the initial value is read once.
  const [values, setValues] = useState<ProfileFormValues>(() => profileFormFrom(user));
  const [errors, setErrors] = useState<ProfileFormErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  // The saved base currency leads the list, not the one being picked, or the list would reorder
  // under the pointer.
  const currencies = useMemo(() => currencyOptions(user.baseCurrency, user.locale), [user.baseCurrency, user.locale]);
  const locales = useMemo(() => localeOptions(user.locale), [user.locale]);

  const save = useMutation({ mutationFn: (input: UpdateMeInput) => updateMe(input) });

  // After a refused submit, move to the first field with an error, so a screen reader reads it.
  // Only then: an error that clears while someone types in another field must not steal focus.
  useEffect(() => {
    if (!focusFirstError.current) return;
    focusFirstError.current = false;
    const first = PROFILE_FORM_FIELDS.find((field) => errors[field]);
    if (first) document.querySelector<HTMLElement>(`#profile [name="${first}"]`)?.focus();
  }, [errors]);

  async function submit() {
    const result = validateProfileForm(values);
    if ('errors' in result) {
      focusFirstError.current = true;
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setServerError(null);
    setSaved(false);
    try {
      const updated = await save.mutateAsync(result.input);
      queryClient.setQueryData(meQueryKey, updated);
      // The name comes back trimmed.
      setValues(profileFormFrom(updated));
      setSaved(true);
      // The order of the totals comes from the server, so the list must load again.
      void queryClient.invalidateQueries({ queryKey: accountsQueryKey });
    } catch (error) {
      setServerError(messageForProfileError(error));
    }
  }

  return (
    <ProfileSettingsView
      email={user.email}
      values={values}
      errors={errors}
      serverError={serverError}
      saved={saved}
      pending={save.isPending}
      currencies={currencies}
      locales={locales}
      onChange={(field, value) => {
        setValues((current) => ({ ...current, [field]: value }));
        setErrors((current) => (current[field] === undefined ? current : { ...current, [field]: undefined }));
        setSaved(false);
      }}
      onSubmit={() => void submit()}
    />
  );
}

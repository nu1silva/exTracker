import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation } from '@tanstack/react-query';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@extracker/shared';
import { changePassword, signOutOtherDevices } from './auth-actions.ts';
import { authClient } from './auth-client.ts';
import { FormError } from './auth-page.tsx';
import {
  PASSWORD_FORM_FIELDS,
  emptyPasswordForm,
  validatePasswordForm,
  type PasswordFormErrors,
  type PasswordFormField,
  type PasswordFormValues,
} from './password-form.ts';
import { messageForPasswordChangeError, messageForSignOutOthersError } from './settings-errors.ts';

export interface SecuritySettingsViewProps {
  /** Only for the hidden username field, so a password manager updates the right entry. */
  email: string;
  /** The change-password form is open. */
  open: boolean;
  values: PasswordFormValues;
  errors: PasswordFormErrors;
  /** An error that belongs to no field, such as a wrong current password. */
  passwordError: string | null;
  passwordPending: boolean;
  /** The last change worked, and the form is closed again. */
  passwordChanged: boolean;
  devicesPending: boolean;
  devicesSignedOut: boolean;
  devicesError: string | null;
  onToggle: () => void;
  onChange: (field: PasswordFormField, value: string) => void;
  onSubmit: () => void;
  onSignOutOthers: () => void;
}

const fields: { field: PasswordFormField; label: string; autoComplete: string }[] = [
  { field: 'currentPassword', label: 'Current password', autoComplete: 'current-password' },
  { field: 'newPassword', label: 'New password', autoComplete: 'new-password' },
  { field: 'repeatPassword', label: 'Repeat new password', autoComplete: 'new-password' },
];

/** The ids that describe a field: its hint, and its error when it has one. */
function describedBy(field: PasswordFormField, error: string | undefined): string | undefined {
  const ids = [field === 'newPassword' ? 'password-newPassword-hint' : '', error ? `password-${field}-error` : ''].filter(Boolean);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

/** The Security section, from props only. SecuritySettings holds its state. */
export function SecuritySettingsView(props: SecuritySettingsViewProps) {
  const { email, open, values, errors, passwordError, passwordPending, passwordChanged } = props;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onSubmit();
  }

  return (
    <section id="security" className="card settings-card settings-card-list" aria-labelledby="security-title">
      <h2 id="security-title" className="h2">
        Security
      </h2>

      <div className="settings-row">
        <span className="settings-row-text">
          <span>Password</span>
          <span className="saved-note" role="status">
            {passwordChanged ? 'Password changed. Other devices are signed out.' : ''}
          </span>
        </span>
        <button
          type="button"
          id="change-password-toggle"
          className="btn"
          aria-expanded={open}
          aria-controls="change-password-form"
          onClick={props.onToggle}
        >
          Change password
        </button>
      </div>

      {open && (
        // noValidate: the shared schema checks the fields, and its messages go in one place.
        <form id="change-password-form" className="settings-form" aria-label="Change password" onSubmit={handleSubmit} noValidate>
          <FormError message={passwordError} />
          {/* For password managers, which look for the username beside a password field. */}
          <input
            className="visually-hidden"
            type="text"
            name="username"
            value={email}
            readOnly
            autoComplete="username"
            tabIndex={-1}
            aria-hidden="true"
          />
          <div className="settings-grid">
            {fields.map(({ field, label, autoComplete }) => (
              <div className="form-field" key={field}>
                <label className="label">
                  {label}
                  <input
                    className="field"
                    type="password"
                    name={field}
                    value={values[field]}
                    autoComplete={autoComplete}
                    maxLength={PASSWORD_MAX_LENGTH}
                    required
                    aria-invalid={errors[field] ? true : undefined}
                    aria-describedby={describedBy(field, errors[field])}
                    onChange={(event) => props.onChange(field, event.target.value)}
                  />
                </label>
                {field === 'newPassword' && (
                  <p className="t3 field-note" id="password-newPassword-hint">
                    At least {PASSWORD_MIN_LENGTH} characters. A few unrelated words make a strong one.
                  </p>
                )}
                {errors[field] && (
                  <p className="form-error" id={`password-${field}-error`}>
                    {errors[field]}
                  </p>
                )}
              </div>
            ))}
          </div>
          <div className="settings-actions">
            <button type="submit" className="btn btn-primary" disabled={passwordPending}>
              {passwordPending ? 'Saving…' : 'Save new password'}
            </button>
            <button type="button" className="btn" onClick={props.onToggle} disabled={passwordPending}>
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="settings-row">
        <span className="settings-row-text">
          <span>Other devices</span>
          <span className="t3">Sign out every other browser and device signed in as you.</span>
          <span className="saved-note" role="status">
            {props.devicesSignedOut ? 'Other devices are signed out.' : ''}
          </span>
        </span>
        <button type="button" className="btn" onClick={props.onSignOutOthers} disabled={props.devicesPending}>
          {props.devicesPending ? 'Signing out…' : 'Sign out other devices'}
        </button>
      </div>
      <FormError message={props.devicesError} />
    </section>
  );
}

/** Changing the password, and signing out the other devices, both through Better Auth. */
export function SecuritySettings({ email }: { email: string }) {
  const focusFirstError = useRef(false);
  const wasOpen = useRef(false);
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<PasswordFormValues>(emptyPasswordForm);
  const [errors, setErrors] = useState<PasswordFormErrors>({});
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordChanged, setPasswordChanged] = useState(false);
  const [devicesSignedOut, setDevicesSignedOut] = useState(false);
  const [devicesError, setDevicesError] = useState<string | null>(null);

  const change = useMutation({ mutationFn: (input: { currentPassword: string; newPassword: string }) => changePassword(authClient, input) });
  const signOutOthers = useMutation({ mutationFn: () => signOutOtherDevices(authClient) });

  // Opening the form puts the cursor in its first field. Closing it hands focus back to the
  // button, or a keyboard user would be left at the top of the page.
  useEffect(() => {
    if (open) {
      document.querySelector<HTMLElement>('#change-password-form [name="currentPassword"]')?.focus();
    } else if (wasOpen.current) {
      document.getElementById('change-password-toggle')?.focus();
    }
    wasOpen.current = open;
  }, [open]);

  // After a refused submit, move to the first field with an error, so a screen reader reads it.
  // Only then: an error that clears while someone types in another field must not steal focus.
  useEffect(() => {
    if (!focusFirstError.current) return;
    focusFirstError.current = false;
    const first = PASSWORD_FORM_FIELDS.find((field) => errors[field]);
    if (first) document.querySelector<HTMLElement>(`#change-password-form [name="${first}"]`)?.focus();
  }, [errors]);

  function reset() {
    setValues(emptyPasswordForm);
    setErrors({});
    setPasswordError(null);
  }

  function toggle() {
    reset();
    setPasswordChanged(false);
    setOpen((current) => !current);
  }

  async function submit() {
    const result = validatePasswordForm(values);
    if ('errors' in result) {
      focusFirstError.current = true;
      setErrors(result.errors);
      return;
    }
    setErrors({});
    setPasswordError(null);
    try {
      await change.mutateAsync(result.input);
    } catch (error) {
      setPasswordError(messageForPasswordChangeError(error));
      return;
    }
    reset();
    setOpen(false);
    setPasswordChanged(true);
  }

  async function signOutOtherDevicesNow() {
    setDevicesError(null);
    setDevicesSignedOut(false);
    try {
      await signOutOthers.mutateAsync();
      setDevicesSignedOut(true);
    } catch (error) {
      setDevicesError(messageForSignOutOthersError(error));
    }
  }

  return (
    <SecuritySettingsView
      email={email}
      open={open}
      values={values}
      errors={errors}
      passwordError={passwordError}
      passwordPending={change.isPending}
      passwordChanged={passwordChanged}
      devicesPending={signOutOthers.isPending}
      devicesSignedOut={devicesSignedOut}
      devicesError={devicesError}
      onToggle={toggle}
      onChange={(field, value) => {
        setValues((current) => ({ ...current, [field]: value }));
        setErrors((current) => (current[field] === undefined ? current : { ...current, [field]: undefined }));
      }}
      onSubmit={() => void submit()}
      onSignOutOthers={() => void signOutOtherDevicesNow()}
    />
  );
}

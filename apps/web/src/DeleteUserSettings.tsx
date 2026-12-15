import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { PASSWORD_MAX_LENGTH, deleteUserInputSchema } from '@extracker/shared';
import { deleteUser } from './auth-actions.ts';
import { authClient } from './auth-client.ts';
import { FormError } from './auth-page.tsx';
import { messageForDeleteUserError } from './settings-errors.ts';

export interface DeleteUserSettingsViewProps {
  /** The confirmation is open. */
  confirming: boolean;
  password: string;
  /** What the password field is refused for, before anything is sent. */
  fieldError: string | undefined;
  /** An error that belongs to no field, such as a wrong password. */
  error: string | null;
  pending: boolean;
  onOpen: () => void;
  onCancel: () => void;
  onChange: (password: string) => void;
  onSubmit: () => void;
}

/** The Your data section, from props only. DeleteUserSettings holds its state. */
export function DeleteUserSettingsView(props: DeleteUserSettingsViewProps) {
  const { confirming, password, fieldError, error, pending } = props;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    props.onSubmit();
  }

  return (
    <section id="data" className="card settings-card settings-card-list" aria-labelledby="data-title">
      <h2 id="data-title" className="h2">
        Your data
      </h2>
      <div className="settings-row">
        <span className="settings-row-text">
          <span>Delete your sign-in and data</span>
          <span className="t3">Removes your sign-in and all your accounts, categories and records. This cannot be undone.</span>
        </span>
        <button
          type="button"
          id="delete-user-toggle"
          className="btn btn-danger"
          aria-expanded={confirming}
          aria-controls="delete-user-form"
          onClick={props.onOpen}
          disabled={confirming}
        >
          Delete sign-in and data
        </button>
      </div>
      {confirming && (
        // noValidate: the shared schema checks the field, and its message goes in one place.
        <form id="delete-user-form" className="settings-form" aria-label="Delete your sign-in and data" onSubmit={handleSubmit} noValidate>
          <FormError message={error} />
          <div className="form-field">
            <label className="label">
              Your password
              <input
                className="field"
                type="password"
                name="password"
                value={password}
                autoComplete="current-password"
                maxLength={PASSWORD_MAX_LENGTH}
                required
                aria-invalid={fieldError ? true : undefined}
                aria-describedby={fieldError ? 'delete-password-error delete-password-hint' : 'delete-password-hint'}
                onChange={(event) => props.onChange(event.target.value)}
              />
            </label>
            <p className="t3 field-note" id="delete-password-hint">
              Every device is signed out.
            </p>
            {fieldError && (
              <p className="form-error" id="delete-password-error">
                {fieldError}
              </p>
            )}
          </div>
          <div className="settings-actions">
            <button type="submit" className="btn btn-danger" disabled={pending}>
              {pending ? 'Deleting…' : 'Delete everything'}
            </button>
            <button type="button" className="btn" onClick={props.onCancel} disabled={pending}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/**
 * Deleting the signed-in user, with their password. On success the cookies are cleared, so the
 * page goes to the sign-in page, which says what happened.
 */
export function DeleteUserSettings() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const wasConfirming = useRef(false);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const [fieldError, setFieldError] = useState<string | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  const remove = useMutation({ mutationFn: (typed: string) => deleteUser(authClient, typed) });

  // Opening the confirmation puts the cursor in the password field. Closing it hands focus back.
  useEffect(() => {
    if (confirming) {
      document.querySelector<HTMLElement>('#delete-user-form [name="password"]')?.focus();
    } else if (wasConfirming.current) {
      document.getElementById('delete-user-toggle')?.focus();
    }
    wasConfirming.current = confirming;
  }, [confirming]);

  function close() {
    setConfirming(false);
    setPassword('');
    setFieldError(undefined);
    setError(null);
  }

  async function submit() {
    const input = deleteUserInputSchema.safeParse({ password });
    if (!input.success) {
      setFieldError(input.error.issues[0]?.message ?? 'Enter your password');
      document.querySelector<HTMLElement>('#delete-user-form [name="password"]')?.focus();
      return;
    }
    setFieldError(undefined);
    setError(null);
    try {
      await remove.mutateAsync(input.data.password);
    } catch (failure) {
      setError(messageForDeleteUserError(failure));
      return;
    }
    // Go first and clear after, as signing out does: clearing first would make RequireUser ask
    // `me` again and send the person to /login?next=/settings, without the notice.
    await navigate('/login', { replace: true, state: { deleted: true } });
    queryClient.clear();
  }

  return (
    <DeleteUserSettingsView
      confirming={confirming}
      password={password}
      fieldError={fieldError}
      error={error}
      pending={remove.isPending}
      onOpen={() => setConfirming(true)}
      onCancel={close}
      onChange={(next) => {
        setPassword(next);
        setFieldError(undefined);
      }}
      onSubmit={() => void submit()}
    />
  );
}

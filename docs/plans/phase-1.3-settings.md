# Phase 1.3: Settings

- **Status:** Built and merged (PR #18, 2026-12-04). Steps 1 to 8 are done; see "Notes from building it". The four open questions were settled by the project owner on 2026-12-04
- **Date:** 2026-12-04
- **Branch:** `feature/settings`

## Goal

A signed-in person can open a Settings tab and change what is real today: their name, their base
currency, how amounts and dates are written, light or dark on this device, and their password.
They can sign out their other devices, and delete their sign-in together with all their data.

Phase 1.1 stored each user's base currency and locale but gave no way to change them, and left
the app light only. Phase 1.2 said Settings would change the base currency. This phase does both,
and adds the security and data controls that Better Auth already provides.

## Questions settled by the project owner

Asked on 2026-12-04, one at a time. All four were answered as the first draft recommended. No
open questions are left.

1. **Delete the user in this phase?** Yes, with the password always required (D10).
2. **Show the email read-only until the app can send email?** Yes (D6).
3. **Does changing the password always sign out every other device, with no checkbox?** Yes (D8).
4. **Replace the design's Time zone field with "Number and date format" (the locale)?** Yes (D5).

## Scope

**In:**

- A Settings tab, after Accounts, with the design's section links and four sections: Profile,
  Appearance, Security and Your data.
- Profile: name, email (read-only), base currency, and number and date format. Saved with a new
  `PATCH /api/me`.
- Appearance: light or dark, stored on this device and applied before the first paint.
- Security: change password, and sign out other devices, both through Better Auth.
- Your data: delete the sign-in and all data, through Better Auth, password required.
- Better Auth's own `/update-user` turned off, because `PATCH /api/me` replaces it.

**Out, left for later phases:**

- **Categories.** There is no categories table; it comes with Records.
- **Currencies and exchange rates** ("shown in euros at the latest ECB rate", "Set own rate"). No
  rates exist (phase 1.2's D2). The exchange-rate phase adds this section.
- **Time zone.** Nothing uses one: dates are plain days, and "today" comes from the device
  (`apps/web/src/dates.ts`). Records or budgets may need it; they can add it with a migration.
- **Two-step sign-in.** Better Auth's two-factor plugin needs a new table, a column on `users`, a
  second sign-in step and backup codes. It deserves its own phase.
- **Export everything as CSV.** "Everything" is records, categories and budgets, none of which
  exist. A CSV of account names and opening balances is of little use. It comes with Records.
- **Changing the email.** Needs outgoing email (phase 1.1's D4). See D6.
- **A list of signed-in devices.** The design has none, and Better Auth's `/list-sessions` needs a
  session less than a day old. "Sign out other devices" covers the need for now.
- **Following the device's light or dark setting.** The design offers Light and Dark only.
- Records, Budgets and Analytics tabs, and the Add record button.

## Decisions

D5, D6, D8 and D10 are the project owner's decisions. The others are proposals; change them here
before building. Claims about Better Auth were checked against 1.7.28 in `node_modules`, and the
ones marked "run" were also run with a throwaway script on Better Auth's memory adapter.

| # | Decision | Why |
| --- | --- | --- |
| D1 | Settings holds only what works today (see Scope). Sections whose data does not exist are left out, not drawn disabled | Phase 1.1's D9: things that lead nowhere confuse. Each cut depends on a table or a service the app does not have yet. |
| D2 | Name, base currency and locale are saved by our own `PATCH /api/me`, not by Better Auth's `/update-user`. `input: false` stays on both fields | On update, Better Auth refuses `input: false` fields with `400 FIELD_NOT_ALLOWED` (`parseInputData` in `db/schema.mjs`). On sign-up it silently replaces them with the default (run: a sign-up body with `baseCurrency: 'USD'` stored `EUR`), which is what we want, so `input: false` stays. `/api/me` is the resource the web app already caches as the signed-in user; a separate `/api/settings` would return the same object under a second name. One strict Zod schema checks all three fields, and the answer is `meResponseSchema`, which the web app puts straight into the `me` cache. |
| D3 | Better Auth's `/update-user` is turned off with `disabledPaths` | It is live today and checks nothing about the name: any length, empty, or a NUL character (which Postgres refuses, so a `500`). It also accepts `image`, which we do not use. Left on, it would be a second, unchecked way to change the name. Run: `disabledPaths` answers `404` with the text body `Not Found`, before rate limiting; `auth.api.updateUser` on the server is not affected. |
| D4 | Changing the base currency or the locale takes effect at once and converts nothing | Nothing stored depends on either (see "What the settings change today"). The base currency only orders totals and the currency list, and preselects the Add account currency. The locale only formats, sorts, and decides the ambiguous three-digit case of phase 1.2's D15. |
| D5 | The locale is offered as "Number and date format": a `<select>` with a fixed list of common language-and-region pairs, plus the person's current value if it is not in the list. The API accepts anything `localeSchema` accepts. The design's Time zone field is left out | The app's text is English; the locale only shapes numbers, dates, list joins and sorting, so the label says what it does. A free BCP 47 field is unusable for most people. The API stays as permissive as `DEFAULT_LOCALE`, so a server default outside the list can still be chosen again. Time zone: see Scope. |
| D6 | The email is shown, read-only, with the hint that it cannot be changed yet | Better Auth's `/change-email` (`update-user.mjs`) needs outgoing email, or `updateEmailWithoutVerification`, which changes the sign-in at once with no check. It also answers `200` and changes nothing when the new email belongs to someone else, so that it does not reveal the address; a form would show that as saved. |
| D7 | The theme is stored on this device, in `localStorage` under `extracker-theme` (`light` or `dark`), light by default. `/theme.js`, a same-origin classic script in `<head>`, applies it before the first paint | The design says "Applies on this device". The CSP refuses inline scripts but allows our own origin. A classic script in `<head>` blocks parsing, so the first paint already has the right class and there is no flash. Vite copies `public/` into `dist/` and leaves a classic script that points into `public/` alone (checked in Vite 8.4.0's `vite:build-html` plugin). nginx serves it from `location /` with `Cache-Control: no-cache`. |
| D8 | Change password uses Better Auth's `/change-password` with `revokeOtherSessions: true`, always | The usual reason to change a password is that someone else may know it. Run: Better Auth deletes every session of the user, creates a new one for this device and sets its cookie, so this device stays signed in. Better Auth already limits `/change-password` to 3 requests per 10 s per address when `NODE_ENV=production`. |
| D9 | "Sign out other devices" uses Better Auth's `/revoke-other-sessions` | For a lost phone, without changing the password. It costs one button. |
| D10 | Deleting a user uses Better Auth's `/delete-user`, turned on with `user.deleteUser.enabled`. A `hooks.before` refuses it without a password (`400 PASSWORD_REQUIRED`). A rate-limit rule allows 3 tries per 10 s | Better Auth deletes the sessions, the sign-in methods and the user row in one transaction (`internalAdapter.deleteUser`), and `accounts.user_id` is `ON DELETE CASCADE` (migration `0003`), so the money accounts go too. Without the hook, a session less than a day old (`freshAge`, default 86400 s) deletes with no password (run: it did); anyone at an unlocked device could erase everything. Without the rule, `/delete-user` gets the default 100 tries per 10 s, so a stolen cookie could guess the password quickly (run: the rule answers the fourth try with `429`). |
| D11 | The row and its button say "Delete sign-in and data", not the design's "Delete account" | CLAUDE.md: "account" means a money account. The design's own description already says "Removes your sign-in". |
| D12 | No migration and no new environment variable | The columns exist (`base_currency` and `locale`, NOT NULL, migration `0002`). The theme lives on the device, and the time zone is left out. Turning on `deleteUser` adds no column, which `pnpm auth:check` confirms in step 3. |

## Design

### What the settings change today

Found by searching the repository for `baseCurrency`, `base_currency`, `locale` and the two
`DEFAULT_` variables.

| Setting | Read by | Effect of a change |
| --- | --- | --- |
| `baseCurrency` | `totalsByCurrency` (`apps/api/src/accounts.ts`), from the session's user | Its total comes first in `GET /api/accounts`. Computed on the server, so the web app must reload `['accounts']` |
| | `emptyAccountForm`, `currencyOptions` (`apps/web/src/account-form.ts`) | Preselected and listed first in the Add account form |
| `locale` | `formatMoney`, `formatTotals`, `formatPlainAmount` (`money.ts`), `formatDate` (`dates.ts`) | How amounts, totals and dates are written |
| | `parseAmount` (`money.ts`) | Only the three-digit case of D15: `12.345` is refused for euros in `en-IE` and means twelve thousand in `nl-NL` |
| | `groupAccounts`, `institutionNames` (`account-groups.ts`), `currencyOptions` | Sort order, and the currency names in the list |

`GET /api/auth-options` does not expose either; it only returns `signUpEnabled`. Better Auth reads
the user row on every request, because its cookie cache is off by default (`session.cookieCache`,
`@better-auth/core` 1.7.28), so `requireSession` sees a change on the next request.

### Data model

No change (D12). `users.updated_at` already has Drizzle's `$onUpdate`, so the update query sets it.

### Shared package

In `packages/shared/src/auth.ts`, next to `meResponseSchema`. Not in `settings.ts`: `auth.ts`
imports `settings.ts`, so the other direction would make an import cycle.

- `USER_NAME_MAX_LENGTH` (100) and `userNameSchema`: trimmed, 1 to 100 characters, no NUL
  character. `signUpInputSchema` uses it too, so sign-up also refuses a NUL in the form.
- `updateMeInputSchema`: `z.strictObject({ name: userNameSchema, baseCurrency: currencyCodeSchema,
  locale: localeSchema }).partial()`. A body with `email`, `id`, `userId` or `image` is refused.
- `changePasswordFormSchema`: `currentPassword` (1 to `PASSWORD_MAX_LENGTH` characters),
  `newPassword` (`passwordSchema`) and `repeatPassword`. Refinements, each on its field: the two
  new ones match ("The passwords do not match"), and the new one differs from the current one
  ("Choose a password you are not using now"). For the form; Better Auth checks the lengths again.
- `deleteUserInputSchema`: `{ password }`, 1 to `PASSWORD_MAX_LENGTH` characters. The form uses
  it, and so does the API's before-hook.

`meResponseSchema` does not change. It has refinements and no transforms, so `toResponseSchema()`
keeps working.

### API

**`apps/api/src/users.ts`**: the only queries our own code makes on `users`; Better Auth makes
the rest. `updateUserSettings(db, userId, input)` runs one
`update users set … where id = $user returning id, name, email, base_currency, locale`. With
nothing to set it selects the same columns instead, because Drizzle refuses an empty update (as in
`updateAccount`). It returns `undefined` when there is no row.

**`apps/api/src/me-routes.ts`**: a Fastify plugin with `GET /api/me`, moved unchanged from
`app.ts`, and the new `PATCH /api/me`.

| Route | Success | Errors |
| --- | --- | --- |
| `PATCH /api/me` | `200` `meResponseSchema`, from the updated row | `400 INVALID_INPUT`, `401 UNAUTHORIZED`, `403 INVALID_ORIGIN` |

- `{ preHandler: app.requireSession }`, so the origin check applies. The user comes from
  `signedInUser(request)`. There is no id in the path, so no request can name another user and
  nothing answers `404`.
- `parseBody(updateMeInputSchema, request.body)` inside the handler, as phase 1.2's D14.
- No row means the user was deleted after `requireSession` read the session. That answers `401`,
  as a missing session does, so the web app sends the person to sign in.
- The answer is built from the returned row, not from `request.user`, which holds the old values.
- A failure is logged as `{ err }`, so `cleanError` drops the query values, which include the name.

**`apps/api/src/auth.ts`**, added to `createAuth`:

```ts
user: {
  // ...modelName and additionalFields as now
  // Deletes sessions, sign-in methods and the user in one transaction. accounts cascade (0003).
  deleteUser: { enabled: true },
},
// PATCH /api/me replaces it, and it checks nothing about the name.
disabledPaths: ['/update-user'],
// Better Auth allows 3 password tries per 10 s on /change-password, and 100 here by default.
// Only active when NODE_ENV=production, as all of Better Auth's rate limits.
rateLimit: { customRules: { '/delete-user': { window: 10, max: 3 } } },
hooks: {
  // Runs before every Better Auth endpoint, including the getSession of every request, so it
  // does nothing unless the path is /delete-user. Without it, a session less than a day old
  // deletes the user with no password.
  before: createAuthMiddleware(async (ctx) => {
    if (ctx.path !== '/delete-user') return;
    if (!deleteUserInputSchema.safeParse(ctx.body).success) {
      throw APIError.from('BAD_REQUEST', { code: 'PASSWORD_REQUIRED', message: 'Enter your password.' });
    }
  }),
},
```

`createAuthMiddleware` comes from `better-auth/api`; `APIError` from `better-auth`, as in
`session.ts`.

**Better Auth endpoints the web app calls.** All are `POST` under `/api/auth`, with the session
cookie and Better Auth's own origin check (run: no `Origin` answers `403 MISSING_OR_NULL_ORIGIN`,
another origin `403 INVALID_ORIGIN`). `auth-routes.ts` never logs a body, so no password reaches
the logs.

| Path | Body | Success | Errors |
| --- | --- | --- | --- |
| `/change-password` | `{ currentPassword, newPassword, revokeOtherSessions: true }` | `200 { token, user }`, and a new session cookie | `400 INVALID_PASSWORD`, `PASSWORD_TOO_SHORT`, `PASSWORD_TOO_LONG`; `401`; `403`; `429` with no code |
| `/revoke-other-sessions` | `{}` | `200 { status: true }` | `401`, `403` |
| `/delete-user` | `{ password }` | `200 { success: true, message: 'User deleted' }`; the cookies are cleared | `400 PASSWORD_REQUIRED` (ours), `400 INVALID_PASSWORD`; `401`; `403`; `429` with no code |

The typed `better-auth/client` has `changePassword`, `revokeOtherSessions` and `deleteUser`
(checked by compiling against 1.7.28).

### Web app

**Theme before the first paint (D7):**

- `apps/web/public/theme.js`, a few lines of plain JavaScript: if `localStorage` holds `dark` under
  `extracker-theme`, remove `ex-light` from `<html>` and set the `color-scheme` meta to `dark`.
  Inside `try`, because reading storage can throw when it is blocked; the page then stays light.
- `index.html` loads it with `<script src="/theme.js"></script>` after the `color-scheme` meta, so
  the meta exists when it runs. It stays a classic script: a module would run after parsing, too
  late. The comment "Light only until Settings can switch themes" goes.
- `src/theme.ts`: `THEME_STORAGE_KEY`, `readTheme(storage)` (anything but `dark` is `light`),
  `saveTheme(theme, storage)` (ignores a throwing storage) and `applyTheme(theme, root)`, which
  sets the class and the meta. The key is written in two files; a test ties them together.
- The theme applies on every page, signed in or not, and stays after sign-out: it belongs to the
  device. Another open tab changes on its next load.

**After a change, the cached user is replaced.** `PATCH /api/me` answers with the new user, and
the Profile section puts it into the `me` cache with `setQueryData`. `RequireUser` passes the user
to every page through the outlet context, so the header's initials, the welcome line and every
formatted amount change at once. It then invalidates `['accounts']`, because the order of the
totals comes from the server.

**401s.** The Settings page loads nothing of its own: the user comes from `useCurrentUser()`. Its
writes run as mutations, so `onSessionEnded` in the `MutationCache` handles a `401` as on the
other pages. Better Auth's client returns `{ error }` instead of throwing, so the wrappers below
throw `UnauthorizedError` for status `401`, which `onSessionEnded` recognises.

**Files:**

| File | Contents |
| --- | --- |
| `public/theme.js`, `src/theme.ts` | Above |
| `src/me.ts` | Adds `updateMe(input, fetchImpl)`: `sendJson('PATCH', '/api/me', input, meResponseSchema, fetchImpl)` |
| `src/auth-actions.ts` | `changePassword(client, input)`, `signOutOtherDevices(client)` and `deleteUser(client, password)`. Each calls the Better Auth client, throws `UnauthorizedError` for a `401` and an `AuthRequestError` (code and status) for other errors. `changePassword` always sends `revokeOtherSessions: true` |
| `src/locale-options.ts` | `LOCALE_CHOICES`, the fixed list (for example `en-IE`, `en-GB`, `en-US`, `de-DE`, `de-AT`, `nl-NL`, `fr-FR`, `es-ES`, `it-IT`, `pt-PT`, `pt-BR`, `sv-SE`, `pl-PL`). `localeOptions(current)` labels each with `Intl.DisplayNames(['en'], { type: 'language', languageDisplay: 'standard' })` ("English (Ireland)", "German (Germany)"; the default `dialect` display gives "British English" beside "English (Ireland)"), sorts them, and adds `current` if it is missing. `formatSample(locale, currency)` gives "€1,234.56 · 4 Dec 2026" with `formatMoney` and `formatDate` |
| `src/profile-form.ts` | Pure: `profileFormFrom(user)`, `validateProfileForm(values)` with `updateMeInputSchema`, giving field errors as the account form does |
| `src/settings-errors.ts` | Plain sentences. `INVALID_PASSWORD` is "Your current password is wrong." when changing it and "That password is wrong." when deleting (the sign-in page's "The email or password is wrong." does not fit). `PASSWORD_REQUIRED`: "Enter your password." `INVALID_INPUT` on the profile: as phase 1.2. Anything else falls back to `messageForAuthError` (429, origin, unknown) |
| `src/SettingsPage.tsx` | `SettingsPage`, and `SettingsView`, props-only: the heading, the section links, and the four sections |
| `src/ProfileSettings.tsx` | `ProfileSettings` (state and mutation) and `ProfileSettingsView` |
| `src/ThemeSettings.tsx` | `ThemeSettings` and `ThemeSettingsView` |
| `src/SecuritySettings.tsx` | `SecuritySettings` and `SecuritySettingsView`: the password form and "Sign out other devices" |
| `src/DeleteUserSettings.tsx` | `DeleteUserSettings` and `DeleteUserSettingsView` |
| `src/LoginPage.tsx` | `LoginView` gains an optional `notice`, shown as a status above the form. `LoginPage` sets it from the router state after a deletion |
| `src/App.tsx`, `src/AppShell.tsx` | The `settings` route inside `RequireUser`, and the Settings tab after Accounts |

**Settings tab** (`/settings`), from `docs/designs/v1/settings.html`:

- Heading "Settings". On the left, links to `#profile`, `#appearance`, `#security` and `#data`; on
  phones they wrap above the cards, as in the design.
- **Profile.** Name (`autocomplete="name"`, `maxlength` 100); Email, read-only, with the hint
  "You sign in with this email. It can't be changed yet."; Base currency, a `<select>` from
  `currencyOptions`, with the hint "Comes first in totals and is preselected for new accounts.
  Accounts keep their own currencies, and nothing is converted."; Number and date format, a
  `<select>` from `localeOptions`, with a live line "Amounts and dates look like this: €1,234.56 ·
  4 Dec 2026. The app's text stays in English." Save profile checks the fields with the shared
  schema first. A field's error appears under it with `aria-describedby`; a server error in the
  section's alert region; "Profile saved" in an `aria-live` region, in `--ok-text` as the design
  has it, cleared on the next edit. The fields keep what was typed when `me` refreshes in the
  background.
- **Appearance.** "Applies on this device." and the design's `seg` group, labelled "Theme", with
  Light and Dark as `aria-pressed` buttons. A click saves and applies at once.
- **Security.** Two rows:
  - "Password", with Change password. The button has `aria-expanded` and opens a form inside the
    card: Current password (`current-password`), New password (`new-password`, with sign-up's
    hint) and Repeat new password. A visually hidden read-only field with the email and
    `autocomplete="username"` lets password managers update the right entry. On success the
    fields clear, the form closes, and the row says "Password changed. Other devices are signed
    out."
  - "Other devices", "Sign out every other browser and device signed in as you.", with Sign out
    other devices. Afterwards: "Other devices are signed out."
- **Your data.** One row: "Delete your sign-in and data", "Removes your sign-in and all your
  accounts. This cannot be undone.", with Delete sign-in and data (`btn-danger`, red under the
  color rules because it deletes). It opens a confirmation inside the card: a password field,
  "Every device is signed out.", Delete everything (`btn-danger`) and Cancel. On success the page
  navigates to `/login` with state `{ deleted: true }` and then clears the query cache, the order
  sign-out uses: clearing first would make `RequireUser` ask `me` again and redirect to
  `/login?next=/settings`. The sign-in page shows "Your sign-in and data were deleted."
- No Categories, Currencies, Two-step sign-in or Export (D1).

**Styles.** Copy `.seg`, `.seg button`, `.seg button:hover` and `.seg button[aria-pressed="true"]`
from `docs/designs/v1/components.css`, unchanged. The design draws the layout with inline styles,
which the CSP refuses, so they become classes in `app.css`: `.settings-layout`, `.settings-nav`,
`.settings-sections`, `.settings-card` (with a phone rule for 18 px padding, because the class
would otherwise override the design's `.card` phone rule), `.settings-grid`, `.settings-actions`,
`.saved-note`, `.settings-row`, `.settings-row-text` and `.visually-hidden`. The app's own classes
were written against the light theme; all use tokens except two `rgb()` shadows (the account menu
and the drawer's backdrop), which step 8 checks in dark.

## Steps

Each step leaves `pnpm test` and `pnpm typecheck` passing, and is one commit.

1. **Shared schemas** (`feat(shared): add the profile, password and delete-user schemas`).
   `userNameSchema` (also used by `signUpInputSchema`), `updateMeInputSchema`,
   `changePasswordFormSchema` and `deleteUserInputSchema`, with tests.
2. **`PATCH /api/me`** (`feat(api): let people change their name, base currency and locale`).
   `users.ts`, `me-routes.ts` (with `GET /api/me` moved from `app.ts`), and `disabledPaths:
   ['/update-user']`, with the API tests below.
3. **Delete user** (`feat(api): let people delete their sign-in and data, with their password`).
   `deleteUser`, the before-hook and the rate-limit rule in `createAuth`, with the tests below,
   including the ones that pin what the web app relies on from `/change-password` and
   `/revoke-other-sessions`. Run `pnpm auth:check`: it must report no schema change.
4. **Theme before the first paint** (`feat(web): apply this device's theme before the first paint`).
   `public/theme.js`, the `<script>` in `index.html`, and `theme.ts`, with tests. Nothing sets the
   theme yet. Done when `pnpm build` leaves the tag in `dist/index.html` and writes
   `dist/theme.js`, with no warning from Vite.
5. **Settings tab with Profile and Appearance** (`feat(web): add the Settings tab with profile and
   appearance`). `updateMe`, `locale-options.ts`, `profile-form.ts`, the route, the tab,
   `SettingsPage`, `ProfileSettings`, `ThemeSettings` and the styles, with tests.
6. **Security and Your data** (`feat(web): add password, other devices and deleting the user to
   Settings`). `auth-actions.ts`, `settings-errors.ts`, `SecuritySettings`,
   `DeleteUserSettings` and the sign-in notice, with tests.
7. **Docs** (`docs: describe Settings in the README and CLAUDE.md`).
   - **README.md:** the opening lines mention Settings; under "Users and sign-in", changing the
     password in Settings signs out other devices, and deleting a user removes their sign-in,
     sessions and accounts (someone who wants back in signs up again, which needs sign-up open);
     the `DEFAULT_CURRENCY` and `DEFAULT_LOCALE` rows say people can change their own in Settings.
   - **CLAUDE.md:** what exists (first paragraph); `PATCH /api/me` and `users.ts` as the place for
     our queries on `users`; `/update-user` is off and why; the delete-user hook and why it must
     stay; the theme script in `public/theme.js`, which must stay a classic script and shares its
     key with `theme.ts`; new styles use theme tokens, because the app now has a dark theme.
   - **Code comments:** `config.ts` ("Users will change their own in Settings, in a later phase")
     and the `input: false` comment in `auth.ts` point to `PATCH /api/me`.
8. **End-to-end check** (below), then `docs: record the phase 1.3 end-to-end check`.

## Tests

No Postgres server and no jsdom, as before.

**API** (`app.inject()` on PGlite, `buildTestApp()` in each test):

- **`PATCH /api/me`, signed out and cross-site:** `401` without a cookie (with a valid body:
  Fastify parses the body before `requireSession`); `403 INVALID_ORIGIN` without `Origin` and with
  `Origin: https://evil.example`.
- **Changes:** name (trimmed), base currency and locale each change alone and together; the answer
  matches `meResponseSchema`, and `GET /api/me` then shows the same. `{}` answers `200` and changes
  nothing.
- **Refused, each `400 INVALID_INPUT`, and nothing changes:** currency `eur`, `BGN`, `XAU`; locale
  `not a locale` and empty; name empty, blank, 101 characters, or with a NUL; a body with `email`,
  `id`, `userId` or `image`; a name that is a number; an array body.
- **Only one's own:** with A and B signed up, B's `PATCH` leaves A's `/api/me` as it was.
- **Effect on accounts:** after changing to `USD`, `GET /api/accounts` lists the USD total first.
- **No row:** `updateUserSettings` with an id that has no user returns `undefined`, with changes
  and with `{}`. The route turns that into `401`. A test cannot reach that branch through the
  route: deleting the user deletes its sessions, so `requireSession` answers `401` first.
- **Better Auth's update-user is off:** `POST /api/auth/update-user` with a cookie and `Origin`
  answers `404`, and the name is unchanged.
- **Sign-up cannot set the base currency:** a sign-up body with `baseCurrency: 'USD'` stores the
  server default.
- **Change password:** a wrong current password answers `400 INVALID_PASSWORD`; an 11-character new
  one `400 PASSWORD_TOO_SHORT`; another origin `403`. With the right one, `200` and a new session
  cookie; the old cookie and a second device's cookie then get `401` from `/api/me`; the new
  cookie gets `200`; signing in works with the new password and not the old one.
- **Sign out other devices:** afterwards the second device's cookie gets `401` and this one `200`.
- **Delete user:**
  - without a password, with a session made a moment ago, answers `400 PASSWORD_REQUIRED` and the
    user stays (this fails if the hook is removed);
  - a wrong password answers `400 INVALID_PASSWORD` and the user stays;
  - without a cookie `401`; with another origin `403`;
  - with the right password, `200`, a cookie that clears the session, `401` from `/api/me` after,
    and no rows left for that user in `users`, `sessions`, `auth_accounts` or `accounts`, while
    another user's rows are untouched; signing in with that email answers `401`;
  - `(await auth.$context).rateLimit.customRules['/delete-user']` is `{ window: 10, max: 3 }`. The
    tests run with rate limits off (`NODE_ENV` is not `production`), so step 8 checks the `429`.
- **Logs**, through `captureOutput()`:
  - a database failure during `PATCH /api/me` answers `500`, and the log has the Postgres code but
    not the name sent. Add the refusing constraint with `NOT VALID`, because the user row already
    exists and a plain `check (false)` would fail on it;
  - a wrong password on change and on delete leaves neither password in pino's lines or the console.

**Shared:** `userNameSchema` trims and checks length and NUL, and sign-up now refuses a NUL;
`updateMeInputSchema` is strict and partial and checks currency and locale; the two refinements of
`changePasswordFormSchema` land on their fields; `deleteUserInputSchema` refuses an empty password.

**Web** (Node, `renderToStaticMarkup` inside `MemoryRouter`):

- **`public/theme.js`**, read from disk and run with `node:vm` against a fake `document` and
  `localStorage`: `dark` stored under `THEME_STORAGE_KEY` removes `ex-light` and sets the meta to
  `dark`; nothing, `light` or another value changes nothing; a throwing storage throws nothing.
- **`theme.ts`:** `readTheme`, `saveTheme` with a throwing storage, and `applyTheme` both ways.
- **Fetchers and actions**, with a fake `fetch`: `updateMe` sends a JSON `PATCH` to `/api/me` and
  parses the answer, and a `401` throws `UnauthorizedError`; `changePassword` posts to
  `/api/auth/change-password` with `revokeOtherSessions: true`; `signOutOtherDevices` posts to
  `/api/auth/revoke-other-sessions`; `deleteUser` posts `{ password }` to `/api/auth/delete-user`;
  in all three a `401` throws `UnauthorizedError` and a `400` an error with Better Auth's code.
- **`settings-errors.ts`:** `INVALID_PASSWORD` for each action, `PASSWORD_REQUIRED`, `429`,
  `INVALID_ORIGIN`, an unknown code, and a network `TypeError`.
- **`locale-options.ts`:** every entry passes `localeSchema`; labels read "English (Ireland)";
  a current value outside the list (`de-LU`) is added; `formatSample('de-DE', 'EUR')` gives
  `1.234,56 €` and `4. Dez. 2026`.
- **`profile-form.ts`:** valid values pass; each field's error lands on that field.
- **Views:**
  - `SettingsView`: the heading, four section links, and no Categories, Currencies, Two-step or
    Export;
  - `ProfileSettingsView`: labelled fields, the email read-only, the base currency first, the
    sample line, a field error linked with `aria-describedby`, and the saved note;
  - `ThemeSettingsView`: a group labelled "Theme", `aria-pressed` on the current choice, and
    "Applies on this device";
  - `SecuritySettingsView`: closed, the button has `aria-expanded="false"`; open, three password
    fields with the right `autocomplete` values and the hidden username field;
  - `DeleteUserSettingsView`: says "sign-in" and never "Delete account", uses `btn-danger`, and in
    the confirmation has a password field with `autocomplete="current-password"`;
  - `AppShell` has a Settings tab; `LoginView` shows the notice when given one.

## End-to-end check

Run in Docker (`docker compose up --build`), signed in as the first user, with two accounts from
phase 1.2: one in EUR and one in USD.

1. The `migrate` service exits 0 with four migrations recorded: nothing new.
2. The header has a Settings tab. Settings shows the four section links. Profile shows the name,
   the email read-only, EUR and "English (Ireland)".
3. Change the name and save: the header's initials and the dashboard's welcome change without a
   reload.
4. Change the base currency to USD: the Accounts heading lists the dollar total first, and Add
   account preselects USD. Change it back.
5. Choose "German (Germany)": the Accounts tab writes amounts as `1.234,56 €` and dates as
   `1. Nov. 2026`, and the amount field reads `12.345` as twelve thousand. Choose "English
   (Ireland)" again.
6. Choose Dark: the whole app turns dark at once. Reload with the cache off and the network
   throttled: the first frame is already dark. Sign out: the sign-in page is dark. A private window
   is light. In dark, check the dashboard, the Accounts tab, the drawer, sign-in, sign-up, the
   account menu and the "Cannot reach exTracker" screen for readable contrast, and that nothing is
   red except the delete buttons.
7. Change the password, with a second browser signed in as the same user: a wrong current password
   and a mismatched repeat each show their message; the right one shows "Password changed". The
   second browser is sent to sign in on its next request; the first stays signed in. Sign in with
   the new password. Four wrong current passwords within 10 s show the "too many attempts" message.
8. Sign in again in the second browser, then press Sign out other devices in the first: the second
   is sent to sign in.
9. Sign out in a second tab, then save the profile in the first: the app sends you to sign in,
   and afterwards you are back on `/settings`.
10. Open sign-up, create a second user, close sign-up again. As that user, add an account, then
    try to delete with a wrong password: a message, and nothing is deleted. Three more wrong tries
    within 10 s show the "too many attempts" message. Wait 10 s and delete with the right
    password: the sign-in page says the data was deleted, and signing in as that user fails.
11. `curl`, with `Origin` set to `APP_URL` unless noted: `PATCH /api/me` with the first user's
    cookie changes only the first user; without `Origin`, `403`; `POST /api/auth/update-user`
    answers `404`; `POST /api/auth/delete-user` with `{}` answers `400 PASSWORD_REQUIRED`.
12. The Content-Security-Policy gets no violations on Settings, in both themes, and `/theme.js`
    loads with `Cache-Control: no-cache` and a JavaScript content type (`nosniff` is on).
13. At 375 px the page has no horizontal scroll, and the section links sit above the cards.
14. In `psql`: the first user's row has the new name, `base_currency` and `locale`, and a newer
    `updated_at`; the deleted user has no rows in `users`, `sessions`, `auth_accounts` or
    `accounts`. This also runs the update query on Postgres 17, which PGlite stands in for in the
    tests.
15. `docker compose logs api` holds none of the names typed, no email address, and none of the
    passwords typed in steps 7 and 10, and does show the `/api/me` and `/api/auth` requests.

In development, run Postgres, `pnpm db:migrate`, `pnpm dev:api` and `pnpm dev:web`, then repeat
steps 2 to 7 on port 5173. Vite serves `/theme.js` from `public/`.

## Risks

- **The delete-user hook depends on Better Auth internals.** It relies on `ctx.path` and
  `ctx.body` in `hooks.before`, and on `freshAge` letting a fresh session delete without a
  password. Both were run on 1.7.28. The `PASSWORD_REQUIRED` test fails if an upgrade changes
  either. `disabledPaths` answers in plain text, not `{ code, message }`; nothing in the app calls
  that path.
- **Deleting cannot be undone, and there is no export yet.** The data at stake is account names and
  opening balances, which can be typed again. The password and the confirmation step stand between
  a click and the deletion.
- **Deleting the last user** leaves a server with no users and sign-up closed. The owner reopens
  sign-up as for the first user. The README says so.
- **Sign-up still checks the name only in the browser.** Better Auth's `/sign-up/email` takes
  `name: z.string()`, so a hand-made request can store an empty or very long name while sign-up is
  open. Sign-up is closed by default, and the header falls back to the email's first letter. A
  later fix could check the name in a `databaseHooks.user.create.before`; not verified here.
- **A locale set by hand can change digits or the calendar.** The API accepts any `localeSchema`
  value, for example `en-IE-u-nu-arab` or `-u-ca-buddhist`. Only that person's display changes,
  and amounts are still read from ASCII digits. The form only offers plain language-region pairs.
- **A `me` request in flight while the password changes** answers `401`, because every old session
  is deleted, and sends the person to sign in. The window is one request long.
- **Rate limits only run in production.** Tests cannot reach the `429`s; step 8 checks them.
- **The dark theme meets the app's own styles for the first time.** They use tokens, but nobody has
  looked at them in dark. Step 8 checks every page.
- **The theme key lives in two files**, `public/theme.js` and `theme.ts`. The `vm` test fails if
  they drift.
- **Other Better Auth routes stay reachable.** Only `/update-user` is turned off. `/change-email`
  refuses on its own because it is not enabled. A later phase could list every route and turn off
  the ones the app does not use.
- **For later phases.**
  - **Exchange rates** make the base currency the one totals convert to. If budgets are kept in the
    base currency, changing it would change what they mean: convert them or forbid the change then.
  - **Time zone** comes with whichever phase first needs "today" on the server.
  - **Email change and password reset by email** come with outgoing email.
  - **Two-step sign-in** is Better Auth's two-factor plugin, with a migration.

## Notes from building it

**Steps 1 to 3 (shared schemas, `PATCH /api/me`, delete user).** Where the code differs from the plan:

- **`deleteUserInputSchema` is not strict.** The before-hook parses Better Auth's body with it, and
  that body may also carry `callbackURL`, so a strict object would refuse a valid request. A test
  checks that `{ callbackURL: '/' }` without a password is refused by the hook anyway.
- **`PATCH /api/me` with no body answers `400 INVALID_INPUT`**, like any body that is not an object.
- **The `PASSWORD_REQUIRED` test checks the hook.** With the `ctx.path` guard replaced by an
  unconditional `return`, so the hook does nothing, that test fails and the other 13 in the file
  pass. `pnpm auth:check` passes: turning on `deleteUser` adds no column.
- **Tests:** `me.test.ts` (33) and `user-security.test.ts` (14) in the API, and the shared package now
  has 73.

**Step 4 (theme).** `applyTheme` takes a small structural type instead of `HTMLElement`, so the
test needs no DOM. `pnpm build` leaves `<script src="/theme.js">` in `dist/index.html`, writes
`dist/theme.js` (755 bytes) and prints no Vite warning.

**Steps 5 and 6 (Settings tab).** Where the code differs from the plan:

- **`settings-errors.ts` is from step 5**, not step 6: the Profile section needs it too.
- **`password-form.ts` is new.** It holds the password form's checks, so they are a pure function
  with tests, as `profile-form.ts` is for the profile.
- **`SettingsView` takes the sections as children.** The page lists the section links itself
  (`SETTINGS_SECTIONS`), which grew from two to four in step 6.
- **Focus.** Opening the password form or the delete confirmation moves focus into it, and closing
  it hands focus back to the button that opened it. Without that, a keyboard user is left at the
  top of the page when the form unmounts.
- **The delete button is disabled while its confirmation is open**, since pressing it again does
  nothing.
- **The sign-in notice has its own class**, `form-notice`, a neutral panel with a green left edge.
  `form-error` is neutral too, because red is only for over the limit and for deleting.
- **One existing test changed:** the `AppShell` test that expected exactly two tabs.

**Step 7 (docs).** The README gained "Settings, passwords and deleting a user" and says that
change-password and delete-user are limited per address, like sign-in. CLAUDE.md gained the
`update-user` rule, the delete-user hook, `users.ts` and the theme script.

**Step 8 (end-to-end check)**, run on 2026-12-04 in Chromium (Playwright 1.65.2, driving the Chromium
153 build that was already cached, through `executablePath`). Docker ran as a Compose project of
its own (`extracker-e2e13`, port 18080, its own env file and volume), so the stopped `extracker`
project and its volume were not touched. Everything the run created was removed afterwards,
including the images, the volume and the throwaway Postgres for the dev run.

- **Docker: the 15 steps pass**, on a fresh database. The first run had failures that were all in
  my script (it read text before the page had drawn it, expected `next=%2Fsettings` where the address
  has `next=/settings`, and ran `docker compose up` without the compose file). The last run was
  82 of 83: the one miss was the same kind of timing slip in the check that sign-up shows "Sign-up is
  closed on this server", and a one-off run of that check passed.
- **The rate limits work in production mode.** Four wrong current passwords within 10 s: three
  "Your current password is wrong." and then "Too many attempts. Wait a minute, then try again."
  Four wrong passwords on delete: the same. After the limit passed, the right password deleted the
  user, and the sign-in page said "Your sign-in and data were deleted."
- **The first frame is dark.** With the app's script held back for 3 s, the page had an empty
  `#root`, no `ex-light` class and the `color-scheme` meta on `dark`. `/theme.js` is served as
  `application/javascript`, `Cache-Control: no-cache` and `nosniff`.
- **Dark theme.** On the dashboard, Accounts, the drawer, Settings with both forms open, the
  account menu, the "Cannot reach exTracker" screen, sign-in and sign-up, an automated check found
  no text under 4.5:1 (3:1 for large text), and red appeared only on `btn-danger`. I also looked at
  the screenshots of Settings, the drawer and the account menu. The two fixed `rgb()` shadows need no
  change: the drawer's backdrop dims the page, and the account menu has a visible border.
- **No Content-Security-Policy violations** in the whole run, in both themes. The only console
  errors were the expected `401`, `409`, `429` and `504` answers.
- **The password change keeps this device signed in and ends the others.** The second browser was
  sent to `/login?next=/settings` on its next request. The same happened after "Sign out other
  devices", and after a sign-out in another tab, where saving the profile led to sign-in and back to
  `/settings`.
- **`curl`**, with the first user's cookie: `PATCH /api/me` with `Origin` changed the name, and
  without it answered `403`; `POST /api/auth/update-user` answered `404`;
  `POST /api/auth/delete-user` with `{}` answered `400 PASSWORD_REQUIRED`. That another user's
  settings cannot be reached is covered by the API test, because the second user was already deleted
  by then.
- **`psql`:** the first user's row had the new name, `base_currency` and `locale` and a newer
  `updated_at`, which also ran the update on Postgres 17. The deleted user had no rows in `users`,
  `sessions`, `auth_accounts` or `accounts`.
- **The API logs** held none of the names, email addresses or passwords typed, no password hash,
  and did show the `/api/me` and `/api/auth` requests.
- **375 px:** no horizontal scroll, and the section links sit above the cards.
- **Development: 53 of 53 checks pass** on port 5173, with a Postgres 17 container,
  `pnpm db:migrate`, `pnpm dev:api` and `pnpm dev:web`. They cover steps 2 to 7 and 13, with the dark
  theme checks except the screen with the API down. The first run had two misses, both in my script:
  Vite serves `/src/main.tsx` and not a hashed bundle, so my delay did not hold the app back, and a
  visibility check did not wait for the page.
- **Totals at the end:** `pnpm test` runs 73 tests in `shared`, 334 in `web` and 186 in `api`
  (239 and 139 in `web` and `api` before the phase).
- **The scripts were not committed.** They are in the session's scratchpad.

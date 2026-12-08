# Connect Staydesk to Supabase

1. Run the migration in Supabase SQL Editor, or link the Supabase CLI and run `supabase db push`.
2. In Authentication → Users, create the first account. With its user UUID, run:

   ```sql
   insert into public.staydesk_admins (user_id)
   values ('REPLACE_WITH_AUTH_USER_UUID');
   ```

3. Sign in to Staydesk and create a workspace in **Admin**. For each operator, create their Auth user and link that account to the workspace:

   ```sql
   insert into public.staydesk_members (workspace_id, user_id)
   values ('REPLACE_WITH_WORKSPACE_UUID', 'REPLACE_WITH_AUTH_USER_UUID');
   ```

   Find workspace UUIDs in Table Editor → staydesk_workspaces. Platform administrators can manage and open all workspaces. Operators can access their assigned active workspaces.
4. In Authentication → URL Configuration, add your app's password recovery URL, such as `http://localhost:5173/update-password` for local development, plus the equivalent production URL.
5. Restart the dev server after changing the environment configuration.

Demo data stays in the browser. Connected workspaces are created empty and use Supabase as their source of truth. Workspace data is stored as versioned JSON per tenant. A stale save is rejected, and operators can reload to see the latest changes.

## Operator invitations

Apply both migrations in order. Deploy the Edge Function with
`supabase functions deploy invite-operator --no-verify-jwt`. The function validates the caller with Supabase Auth and checks the platform administrator table before using its built-in, server-side service-role credential.

Set `STAYDESK_INVITE_REDIRECT_URL` in Edge Function Secrets to your deployed app's exact `/accept-invite` URL and add that same URL in Authentication → URL Configuration. For an app running locally, use the exact localhost port in both settings.

In Authentication → Email Templates → Invite user, point the invitation link to:

```html
<a href="{{ .RedirectTo }}?token_hash={{ .TokenHash }}">Accept your Staydesk invitation</a>
```

Use **Admin → Invite an operator**. An existing account is assigned without sending an email. Accounts already assigned to a different workspace are declined. For a property-only operator, use a workspace containing just that property. Operators can manage all properties within their assigned workspace.

### Assign an account that already exists

After applying all migrations, go to **Admin → Operator access**, select a workspace, enter the existing account's Auth email, and choose **Assign existing account**. This action calls a database function directly and requires neither SMTP nor the invitation Edge Function. The account owner can sign in with their current credentials after allocation.

**Send invitation** is for a new account and requires the deployed Edge Function and working Supabase Auth email delivery. Configure custom SMTP for recipients outside the Supabase project team. If the invite endpoint reports HTTP 404, confirm that `invite-operator` was deployed to the same project referenced by the app's environment.

### Workspace audit log

Apply the workspace audit migration to enable **Audit** in connected workspaces. PostgreSQL records changes made after the migration is installed. Actions include payments, refunds, booking and guest edits, and operator assignments. Events include the authenticated user when available. Server or SQL Editor changes without a user session appear as System.

### Property availability

Apply all migrations through `202612030001_harden_property_availability.sql` to the Supabase project used by the app. A Vercel deployment alone does not apply database migrations.

Apply the migrations through `202612070002_validate_booking_records.sql`. A confirmed room stay blocks that room and the whole-unit option for its booked nights. Other rooms can still be booked. A confirmed whole-unit stay blocks every room. The checkout date is available for another arrival. Enquiries and tentative stays do not reserve nights and can overlap each other. If a stay becomes confirmed, existing conflicting enquiries or tentative stays can be moved or cancelled. The database also validates bookable spaces and rejects financial changes that leave net payments above the booking total.

Existing records are preserved. To find previously saved confirmed overlaps for review, run this read-only query in the Supabase SQL Editor:

```sql
select w.id as workspace_id, a.booking->>'property' as property_id,
       a.booking->>'id' as first_booking_id, b.booking->>'id' as second_booking_id
from public.staydesk_workspaces w
cross join lateral jsonb_array_elements(w.data->'bookings') with ordinality a(booking, position)
join lateral jsonb_array_elements(w.data->'bookings') with ordinality b(booking, position)
  on a.position < b.position
  and a.booking->>'property' = b.booking->>'property'
  and (coalesce(a.booking->>'room', '') = '' or coalesce(b.booking->>'room', '') = ''
       or a.booking->>'room' = b.booking->>'room')
  and (a.booking->>'start')::date < (b.booking->>'end')::date
  and (b.booking->>'start')::date < (a.booking->>'end')::date
where a.booking->>'status' = 'Confirmed' and b.booking->>'status' = 'Confirmed';
```

## Find bookings, guests, and properties

Apply the migrations through `202612030002_workspace_record_directory.sql`. In the Supabase Table Editor, open the `public` schema and look for `staydesk_bookings`, `staydesk_guests`, and `staydesk_properties`. These read-only views show one row per record, with a `workspace_id` column for filtering. They use the same workspace access rules as the underlying data. The records themselves are stored in the `data` field of `staydesk_workspaces`.

To change a booking, open **Bookings → Details**, edit the fields, and choose **Save changes**. The **Updated** badge appears after a booking detail changes. To remove a test booking, select **Delete booking** from the same editor and confirm the exact guest and dates. This releases availability, removes that booking's payment records from reports, and records the deletion in **Audit**. Guest profiles and issued documents are retained.

## Google Calendar

1. Apply `202612080001_google_calendar.sql`. In Google Cloud, enable the Calendar API and create a **Web application** OAuth client. Register the exact callback URL for the Edge Function, such as `https://PROJECT_REF.supabase.co/functions/v1/google-calendar`. During Google OAuth testing, add the intended operators as test users.
2. In Supabase Edge Function secrets, set:

   - `GOOGLE_CALENDAR_CLIENT_ID` and `GOOGLE_CALENDAR_CLIENT_SECRET` from Google Cloud.
   - `GOOGLE_CALENDAR_REDIRECT_URL` to the exact registered Edge Function callback.
   - `STAYDESK_CALENDAR_RETURN_URL` to the deployed app's `/workspace` URL. Its origin also controls browser access to the integration.
   - For local testing, set `STAYDESK_CALENDAR_LOCAL_ORIGIN` to `http://localhost:5173` and apply `202612080003_calendar_return_origin.sql`. The same Supabase callback returns the operator to the app origin where they started. If Google stays unavailable and the browser reports a failed CORS preflight, check that `google-calendar` is listed under Supabase **Edge Functions**.
   - `GOOGLE_CALENDAR_TOKEN_KEY` to a securely generated 32-byte key encoded as standard Base64. Keep the key backed up securely. Changing it requires reconnecting existing accounts.
   - `GOOGLE_CALENDAR_WORKER_SECRET` to a securely generated random secret. Store the same value in Supabase Vault as `staydesk_calendar_worker`, and store the project URL as `staydesk_calendar_project_url`.

3. Deploy with `supabase functions deploy google-calendar --no-verify-jwt`. The callback authenticates with a short-lived, single-use OAuth state and PKCE. Operator requests validate a Supabase user JWT, and the scheduled worker uses its dedicated secret.
4. Enable Supabase Cron and `pg_net`, then schedule the worker:

   ```sql
   select cron.schedule('staydesk-calendar-sync', '* * * * *', $$
     select net.http_post(
       url := (select decrypted_secret from vault.decrypted_secrets where name = 'staydesk_calendar_project_url') || '/functions/v1/google-calendar',
       headers := jsonb_build_object('Content-Type', 'application/json', 'x-calendar-worker',
         (select decrypted_secret from vault.decrypted_secrets where name = 'staydesk_calendar_worker')),
       body := '{}'::jsonb,
       timeout_milliseconds := 50000
     );
   $$);
   ```

5. Apply `202612080004_queue_calendar_sync.sql` so changes are eligible for the next worker run. In Staydesk Settings, open **Google Calendar**, select the property time zone, and connect Google. Confirm a test booking, reschedule it, then cancel it. After the next worker run, verify that Google shows one event that moves and is then removed.

The first sync includes ongoing and future confirmed stays regardless of how close check-in is. Google Calendar reminders are set for 24 hours before check-in. If that time has already passed, the event still appears. Synced stays are updated or removed when their booking changes. Event details contain property, room, and stay times. Disconnecting stops future sync and leaves existing events on the dedicated Google calendar. If access fails, reconnect using the same Google account. If the dedicated calendar was deleted, disconnect and connect again to create a replacement.

## Vercel preview and production

### Session security rollout

Apply the migrations through `202612080002_idle_sessions.sql` and release the matching frontend and Edge Functions together. Operators with older sessions may be asked to sign in again. Supabase blocks protected reads and writes after 15 minutes without recorded activity, even if a browser tab was suspended. An active tab records interaction in batches. Automatic token refreshes and the Google Calendar worker do not extend an operator session.

In staging, verify that active use keeps the session open, an idle session returns to sign-in, logging out invalidates the session across tabs, and fresh login restores access. Check sign-in, password recovery, invitations, calendar authorization, and receipt printing under the production security headers before promotion. These controls address parts of OWASP session and browser hardening guidance. A full ASVS assessment requires testing the deployed system and reviewing the Supabase, Vercel, and Google Cloud settings.

### Deployment checks

- Import the Staydesk GitHub repository using the **SvelteKit** preset and Node.js **22.x**. Keep the default output directory. The static adapter automatically generates `.vercel/output` with extensionless routes and the sign-in redirect.
- Set `PUBLIC_SUPABASE_URL` and `PUBLIC_SUPABASE_PUBLISHABLE_KEY` for the intended Preview and Production environments before building. Use a staging Supabase project for preview when available. Keep service credentials in Supabase Edge Function secrets.
- Apply the pending SQL migrations, then configure password-reset and invite redirects for the deployed origin. The invitation function and its email template are configured separately from the Vercel app.
- Run `npm ci`, `npm test`, `npm run build`, and `npm audit` before promotion.
- In a Vercel preview, sign in as both a platform admin and an operator in separate browser sessions. Verify workspace assignment and isolation, then create a property and guest, record and confirm a booking, and try an overlapping booking from the other session. Record a payment and refund, reload to verify persistence, check the audit trail, and save both document types as PDF. Test password recovery and send an invitation to an authorized test mailbox when the invite function and SMTP are configured. Repeat the booking editor and navigation checks at phone and desktop widths.

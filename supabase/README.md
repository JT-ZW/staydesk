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

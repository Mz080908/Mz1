# MZ Planner

A cloud-based learning and study management platform. It helps users build their own learning structure, plan study sessions, track study time, manage goals, review material, analyze exams and see their progress.

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, Motion, Recharts, lucide-react
- **Backend:** Supabase (PostgreSQL 17, Auth, Row Level Security)
- **Hosting target:** Vercel
- **Languages:** Persian (RTL) and English (LTR), Jalali and Gregorian calendar display
- **PWA:** manifest, service worker and app-shell cache; Web Push plumbing

## Status

The app is built in modules. Each module has real database access, loading/empty/error states and translations in both languages.

| Module | Status |
| --- | --- |
| Auth: email/password, Google OAuth, reset password, open signup | Implemented. Google sign-in is enabled in Supabase. |
| Profile, settings, language, theme, calendar, timezone, targets | Implemented |
| Dashboard | Implemented |
| Learning structure: paths → subjects → topics (unlimited depth) | Implemented |
| Study planner: multi-subject daily plan, backlog, next 7 days, inline completion with undo | Implemented |
| Study timer: server-side time, pause/resume/finish, manual entry, history | Implemented |
| Goals and progress | Implemented |
| Reviews with an editable spacing rule | Implemented |
| Exams, topic breakdown, mistakes, configurable scoring, trend chart | Implemented |
| Reports: day/week/month/all-time, subject distribution, consistency, goals, exam trend | Implemented |
| Study assistant (rule-based, no paid AI) and exports (JSON, CSV, TXT, print-to-PDF) | Implemented |
| Notifications | In-app browser notifications when the page is open. Web Push delivery needs server keys (not set up). |
| Administration: users, invitations, suspend/activate, roles | Implemented |
| Automatic cloud backups | Not implemented. Manual export is available. |
| Production deployment | Live at https://mz1-mz080908.vercel.app (Vercel project `mz1`, auto-deploy on push to `main`). |

## Project structure

```
src/
  main.tsx, App.tsx        routing, guards, setup screen
  index.css                design tokens, fonts, RTL/LTR, reduced motion
  context/AuthContext.tsx  session, profile, settings, preferences
  components/              UI kit, app layout, navigation
  lib/                     supabase client, types, dates, stats, review rule,
                           export, i18n dictionaries, data hooks
  pages/                   Auth, Dashboard, Learning, Planner, Timer, Goals,
                           Reviews, Exams, Reports, Assistant, Settings, Admin
public/                    manifest, service worker, icon
supabase/migrations/       versioned SQL migrations (00001 is a reference baseline)
```

## Local setup

1. Install dependencies: `npm install`
2. Create `.env.local` (or set the variables in your host):

   ```
   VITE_SUPABASE_URL=https://hgjxoddilqexkongmkjj.supabase.co
   VITE_SUPABASE_ANON_KEY=<your anon / publishable key>
   ```

   Get the anon key from Supabase Dashboard → Project Settings → API. Never put the `service_role` key in a `VITE_` variable or in the repository.

3. Run `npm run dev` and open the printed URL.

Scripts: `npm run dev`, `npm run build` (typecheck + production build), `npm run lint`, `npm run preview`.

## Database

The Supabase project already contained six tables (`profiles`, `user_settings`, `user_preferences`, `learning_paths`, `subjects`, `topics`). They were created outside the repository, so `supabase/migrations/20261223000001_baseline_existing_schema.sql` is a **reference only** and must not be applied to this project.

Applied tracked migrations:

| Migration | Purpose |
| --- | --- |
| `20261223000002_security_hardening.sql` | Suspended/soft-deleted users blocked; role and account status locked; `anon` privileges removed; trigger functions no longer callable; profile update limited to safe columns; deleting a learning path keeps its subjects (`ON DELETE SET NULL`); parent topic must be in the same subject; topic cycle guard; `updated_at` triggers; lookup indexes. |
| `20261223000003_auth_invitations_admin.sql` | `app_config` (bootstrap admin email, no client access), `invitations`, signup gate (removed in 00006), secure admin bootstrap, admin RPCs (list users, set account status, set role, create/revoke invitation), last-admin protection. |
| `20261223000004_planner_domain.sql` | `tasks`, `study_sessions`, one-open-session-per-user unique index, server-time timer RPCs (`start_study_session`, `pause_study_session`, `resume_study_session`, `finish_study_session`, `log_manual_session`), ownership checks. |
| `20261223000005_goals_reviews_exams_notifications.sql` | `goals`, `reviews`, `exams`, `exam_topic_results`, `exam_mistakes`, `push_subscriptions` with RLS and composite ownership foreign keys. |
| `20261223000006_open_registration.sql` | Removes the invitation-only signup gate. Anyone can register; new accounts get the `user` role unless the email is the bootstrap admin or has a pending invitation. |
| `20261223000007_owner_only_admin.sql` | Locks the administrator role to the owner account. Role changes to admin by other accounts are rejected (`owner_only_admin`); the owner account cannot be suspended or demoted. |
| `20261223000008_goal_keep_and_manual_overlap.sql` | Keeps goals when their subject or topic is deleted (they become archived general goals). Rejects manual study time that overlaps an open timer session. |
| `20261225000009_paused_manual_overlap.sql` | Adds `study_sessions.paused_at`. A paused session now blocks manual entries only up to the moment it was paused; resuming clears `paused_at` and restarts accrual, so the paused gap cannot be counted twice. |

Each new table has RLS enabled. User tables use `auth.uid() = user_id AND public.is_active_user()`. The `anon` role has no table privileges. The service role is never used by the client.

### First administrator (secure bootstrap)

The first user is **not** promoted automatically. The owner sets one email in the database (SQL, as project owner). That email is allowed to sign up and receives the admin role:

```sql
update public.app_config
set value = 'owner@example.com', updated_at = now()
where key = 'bootstrap_admin_email';
```

Then sign up with that email (after confirming the email). Registration is open to everyone: anyone can sign up with email/password or Google and gets the `user` role. An admin can still create an invitation for an email in advance to choose the role that account receives.

### Supabase Auth settings

- Site URL: `https://mz1-mz080908.vercel.app` for production; `http://localhost:5173` for local work.
- Redirect URLs: `http://localhost:5173/**`, `http://localhost:4173/**`, `https://mz1-mz080908.vercel.app/**`, `https://mz1-*-mz080908.vercel.app/**`.
- Email confirmation and recovery links must point to the app URL. Password recovery uses `resetPasswordForEmail` with redirect `…/auth?mode=recovery`; the user keeps the same ID and all data.
- Google OAuth: enabled in Supabase with the Google client ID and secret. The app calls `signInWithOAuth({ provider: 'google' })`.
- Email delivery uses Supabase's built-in SMTP. Configure custom SMTP for production.

## Security notes

- The frontend uses only the public anon key; RLS and RPCs enforce access.
- Admins can read profiles and invitations and call admin RPCs. They have **no** access to other users' learning data, sessions, goals, exams or settings.
- Users cannot change `role` or `account_status`: column privileges exclude them and only admin RPCs can change them.
- A user can only reference their own subjects/topics/tasks through composite `(id, user_id)` foreign keys.
- Topic parent links are checked for the same user and subject, and a trigger rejects cycles.
- Study time cannot be forged: users have no INSERT/UPDATE privilege on `study_sessions`; the RPCs compute time from server timestamps.

## PWA and notifications

- `public/manifest.webmanifest` and `public/sw.js` provide installability and an offline app shell.
- Browser notifications fire for due tasks/reviews while the app is open, only after the user grants permission and enables notifications in Settings.
- Web Push subscription code exists (`push_subscriptions` table, service-worker push handler). Delivery needs a VAPID key pair and a sender on the server, which is not configured yet. Set `VITE_VAPID_PUBLIC_KEY` only after that sender exists.

## Deployment (Vercel)

- Project `mz1` is connected to `Mz080908/Mz1` (branch `main`, framework Vite; `vercel.json` sets the build and SPA rewrites). Every push to `main` starts a production deployment.
- Live URL: https://mz1-mz080908.vercel.app
- Client env lives in the committed `.env.local`: `VITE_SUPABASE_URL` and the publishable key (`sb_publishable_…`). A publishable key is public by design and RLS enforces access. Never add the `service_role` or `sb_secret_…` key to the frontend.
- Supabase Auth Redirect URLs already include `https://mz1-mz080908.vercel.app/**` and preview URLs. Set the Auth Site URL to `https://mz1-mz080908.vercel.app` for production email links.
- Deployment Protection: Vercel Authentication must stay off for the production site to be public.
- Google OAuth uses the client configured in Supabase. Web Push delivery still needs external keys.

## Verification done

- `npx tsc --noEmit` passes.
- `npm run build` passes (Vite production build with route-level code splitting).
- `npm run lint` passes with no errors or warnings.
- Migrations 002–005 were applied to the Supabase project and verified in the schema catalog (tables, RLS flags, constraints, triggers, privileges).
- The auth screen was opened in a browser: Persian RTL and English LTR both render, with no horizontal overflow.

Live verification against the production Supabase project (test account and data were removed afterwards): email/password login reaches the dashboard; the study timer starts, pauses, resumes and finishes; the stored session time and note match the UI and appear in the timer history. Signup without an invitation works: a new account was created with the `user` role and, after confirming the email, could log in.

Not verified live: RLS behaviour for two separate users, password recovery email, Google OAuth, Web Push delivery and real mobile/PWA install.

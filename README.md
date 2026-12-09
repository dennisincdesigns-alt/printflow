# PrintFlow: Probottlers × Giraffe

PrintFlow is the printing request, production tracking and cost management platform shared by **Probottlers** (the client) and **Giraffe** (the printer). It uses the same visual language as DesignFlow (Inter, navy / electric blue / purple, the collapsible sidebar and rounded cards), so the two apps feel like one product family.

- **Stack:** Next.js 15 (App Router) · React 19 · TypeScript · Tailwind CSS · Framer Motion · Recharts · Lucide
- **Backend:** Supabase: PostgreSQL, Auth, Storage, Realtime, plus row-level security on every table
- **Hosting:** Vercel. Users only need a browser.

---

## 1. What's inside

| Area | Where |
|---|---|
| Database schema, workflow functions, RLS, views, storage, realtime | `supabase/migrations/*.sql` |
| Ready-to-paste files for the Supabase SQL editor (fresh install, or updating an existing install) | `supabase/sql-editor/` |
| Database test suite (end-to-end workflow and permissions) | `supabase/tests/` |
| Demonstration data (clearly labelled `[DEMO]`) | `scripts/seed-demo.ts` |
| App pages | `app/(app)/…` |
| Request workspace (three-panel detail page) | `components/request-detail/` |
| Invitations API and daily cron job | `app/api/team/invite`, `app/api/cron/daily` |

### Feature map (follows the brief)

- **Roles:** Probottlers Administrator, Requester, Finance and **Inventory Manager**; Giraffe Administrator and Production Team. Each role sees only the navigation it can use, and the **database** enforces every permission (see §6).
- **Requests:** a multi-section form with unlimited items and full print specifications. You can drag and drop artwork and reference files (with upload progress), bulk-paste items from Excel, save drafts (also auto-saved in the browser), use recurring templates, or duplicate earlier requests. IDs follow `PR-2026-0001` and restart each year (Africa/Harare time).
- **Quotations:** Giraffe enters an itemised quotation (unit cost, discount, tax per line, plus transport, installation, setup, finishing and other charges). Totals are calculated by the database. Probottlers can approve, partially approve line by line, reject, or request a revision. Approved prices are **locked**, and any later change creates a new version that needs approval. You can compare versions and attach the official PDF.
- **Two kinds of items**, decided by the category:
  - **Printing items** (posters, labels, banners…) track quantities: printed, passed QC, rejected, ready, delivered, accepted, outstanding.
  - **Branding jobs** (**Vehicle Branding**, **Billboards** and **Signage**) have no quantities or sizes. Each gets its own form wording: vehicle registration for vehicles, site reference and size for billboards, sign type and size for signage. Billboards and Signage must state the location where they will be installed. After the quotation is approved the job goes to **Ready for Branding → Branding in Progress → Branding Completed**, and Probottlers **signs it off** (or sends it back for rework) instead of confirming a delivery. Admins choose which categories are branding jobs under *Settings → Workspace & categories*.
- **No print proofs:** approved items go straight to production or branding.
- **Production:** every item has its own status. Production % and delivery % are tracked separately, and rejected units never count as complete. Giraffe can add photos and report challenges. A request can't move to *Completed* while items are outstanding, unless a Probottlers admin formally closes the balance.
- **Comments:** real-time threads with replies, @mentions, attachments, resolve and reopen, and unread markers. A shared channel is visible to both companies, and each company also has its own internal notes channel.
- **Deliveries:** multiple partial deliveries per request, each with a delivery note, photos, and accepted, damaged and missing quantities on receipt.
- **Invoices and payments:** an invoice that would push the total above the approved amount is flagged for review automatically. Partial and multi-invoice payment allocation, disputes, and void with reason are supported. Payments can never be edited.
- **Consolidated Cost Sheet:** built only from linked records (approved quotation version → lines → invoices → payments). It has filters, grouping with subtotals and **grand totals per currency**, and exports to Excel (detailed sheet plus a brand summary sheet), PDF, CSV and print.
- **Inventory (Probottlers Admins and Inventory Managers only):**
  - Accepted delivery quantities go into stock **automatically** when receipt is confirmed. Damaged or missing units don't.
  - Each printed item can be marked "add to inventory" or not, and can top up a chosen stock item. If no stock item is chosen, it matches by name.
  - The Inventory Manager records **distributions** (where the stock went, several items at once) and **stock counts**, and sees what's left.
  - Low-stock alerts are sent at the reorder level, and **Reorder** creates a draft printing request linked to the same stock items.
  - There's a full stock ledger with running balances, plus Excel and CSV exports.
  - The Inventory Manager can also place printing orders like a requester.
- **Dashboard, Kanban** (permission-checked drag and drop), **Calendar** (day, week and month), **Reports** (production and financial, with exports), **Brands**, **Team**, **Notifications** (in-app, with an optional daily email digest), **Audit trail**, light and dark mode, and responsive layouts.

---

## 2. Set up Supabase

1. Create a project at [supabase.com](https://supabase.com). Choose the region closest to your users. For Zimbabwe, the closest region is Johannesburg (`af-south-1`) if your plan offers it.
2. **Run the database setup.** Use either option:
   - **SQL editor:** open *SQL Editor → New query*, paste all of `supabase/sql-editor/fresh_install_part1.sql` and click **Run**. Then open a **new** query, paste `fresh_install_part2.sql` and click **Run**. They must be two separate runs: Postgres can't use new status values in the same run that creates them.
   - **Supabase CLI:** `supabase link --project-ref <ref>` and then `supabase db push`.

### Updating an existing PrintFlow database (December 2026 update)
If PrintFlow is already live, **don't** run the fresh-install files. In the SQL editor run, as two separate queries:
1. `supabase/sql-editor/UPDATE_step1_new_statuses.sql`
2. `supabase/sql-editor/UPDATE_step2_simplified_workflow.sql`
3. `supabase/sql-editor/UPDATE_step3_billboards_signage.sql` (makes Billboards and Signage branding jobs; safe to run again)
4. `supabase/sql-editor/UPDATE_step4_inventory_role.sql` (adds the Inventory Manager role; run on its own)
5. `supabase/sql-editor/UPDATE_step5_inventory.sql` (inventory tables and automation; safe to run again)

Inventory starts empty. Deliveries accepted from then on add stock automatically. Add stock you already hold with **Inventory → Add stock item** (opening stock).

This keeps all existing data and:
- releases anything that was waiting for a print proof
- turns existing Vehicle Branding items into branding jobs, mapping "Printing in Progress" to "Branding in Progress" (only items with nothing delivered yet)

Then deploy the new code.
3. **Authentication → Providers → Email:** keep it enabled. Under **Authentication → Sign In / Providers**, turn **off "Allow new users to sign up"**. Accounts are invitation-only, and roles come only from administrator invitations.
4. **Authentication → URL Configuration:**
   - *Site URL*: your Vercel URL, for example `https://printflow.yourcompany.com`
   - *Redirect URLs*: add `https://printflow.yourcompany.com/**` and `http://localhost:3000/**`
5. **Authentication → Email Templates:** make the links use the app's confirm route, so that sign-in works on any device.
   - **Invite user**, link: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite`
   - **Reset password**, link: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery`
6. **Project Settings → Auth → SMTP:** set up your own SMTP sender. Supabase's built-in sender is heavily rate-limited and is only suitable for testing.
7. **Storage:** the migration creates the private bucket `printflow-files` (100 MB per file). Nothing else is needed. All file access goes through short-lived signed URLs and storage policies.
8. **Realtime:** the migration adds the relevant tables to the `supabase_realtime` publication. Realtime respects RLS, so users only receive changes to rows they're allowed to read.

### Create the first administrators

Invitations normally come from the Team page, but the first admin for each company has to be created by hand. In the SQL editor:

```sql
insert into invitations (email, full_name, role, company_id) values
  ('it.admin@probottlers.co.zw', 'Probottlers Admin', 'pb_admin', (select id from companies where kind = 'probottlers')),
  ('ops@giraffe.co.zw',          'Giraffe Admin',     'gf_admin', (select id from companies where kind = 'giraffe'));
```

Then go to **Authentication → Users → Invite user** for each email. When they accept, the database creates an active profile with the invited role. After that, admins invite everyone else from **Team**.

---

## 3. Environment variables

Copy `.env.example` to `.env.local` for local development, and add the same variables in **Vercel → Project → Settings → Environment Variables**.

| Variable | Required | Where it's used |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | yes | Browser and server. From *Project Settings → API*. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | yes | Browser and server. This is the public anon key, and RLS protects all data. |
| `SUPABASE_SERVICE_ROLE_KEY` | yes | **Server only.** Used to send invitations, run the daily job and seed demo data. Never prefix it with `NEXT_PUBLIC_`. |
| `NEXT_PUBLIC_SITE_URL` | yes | The public URL, used in invitation and reset links. |
| `CRON_SECRET` | yes | A long random string. Vercel Cron sends it to `/api/cron/daily`. |
| `RESEND_API_KEY` | optional | Turns on the daily email digest of unread notifications ([resend.com](https://resend.com)). |
| `EMAIL_FROM` | optional | The sender for digest emails, for example `PrintFlow <notifications@yourdomain>`. |
| `DEMO_PASSWORD` | optional | The password given to demo users by `npm run seed:demo`. |

---

## 4. Run locally

```bash
npm install
cp .env.example .env.local   # fill in the values
npm run dev                   # http://localhost:3000
npm run typecheck && npm run lint
```

## 5. Deploy to Vercel

1. Push this folder to a GitHub repository, then choose **Add New → Project** in Vercel and import it. The framework is detected as Next.js.
2. Add the environment variables from §3 and deploy.
3. `vercel.json` schedules `/api/cron/daily` for 04:00 UTC (06:00 in Harare). This job sends the deadline-approaching, overdue and payment-overdue notifications and, if configured, the email digest. It is safe to run more than once a day.
4. Point a custom domain at the deployment if you want one, and update *Site URL* in Supabase to match.

The build skips lint and type errors (`next.config.ts`) so that a style warning can't block a release. Run `npm run typecheck` and `npm run lint` in CI or before you deploy.

### Demonstration data (optional)

```bash
npm run seed:demo
```

This creates five demo users at `@demo.printflow.test`, one per role, with the password `PrintFlow-Demo-2026!` or your `DEMO_PASSWORD`. It also creates seven `[DEMO]` requests at different stages:

- completed and paid
- partially delivered and partly paid
- in production
- quotation awaiting approval (in ZiG)
- urgent and overdue
- vehicle branding job, Ready for Branding
- draft

The script signs in as each user and goes through the real workflow functions, so it also works as a smoke test of permissions. **Don't run it against production**, or delete the demo users afterwards.

---

## 6. Security model

Permissions are enforced **in PostgreSQL**, not just by hiding buttons:

- **Row-level security** is enabled on every table.
  - Giraffe never sees Probottlers drafts.
  - Pricing is visible only to Giraffe admins, Probottlers admins and finance, and a requester for their own requests. Production staff never see prices.
  - Invoices and payments are restricted to finance roles.
  - Internal comments, internal files and activity entries are visible only to their own company.
- **Workflow functions** (`submit_request`, `create_quotation`, `submit_quotation`, `decide_quotation`, `record_production_progress`, `record_branding_progress`, `sign_off_branding`, `create_delivery`, `confirm_delivery_receipt`, `close_item_balance`, `record_payment`, …) check the caller's role and the current state before changing anything.
- **Guard triggers** stop direct writes to protected columns such as status, quantities, totals and requester. Locked records include approved quotations, paid invoices, completed requests, payments, deliveries and audit logs. Changes to these happen only through the functions above.
- **Roles come only from invitations.** A self-registered account (if sign-ups were ever re-enabled) is created *inactive* with no role.
- Internal helper functions can't be called by clients. Execute rights are granted only to the intended RPCs.
- **Storage policies** mirror the table rules. Files are served through one-hour signed URLs.
- **Money and time:**
  - Money uses `numeric` (exact decimals), and line and quotation totals are computed by the database.
  - Currencies are never added together. Every total is per currency, and exchange rates are recorded explicitly under Settings.
  - Timestamps are stored in UTC and displayed in **Africa/Harare**. Calendar dates such as deadlines are stored as plain dates.

### How the cost sheet avoids double counting

The sheet has one row per **approved line of the live approved quotation version**. Superseded versions are excluded. Additional charges, and request-level invoiced and paid amounts, are spread across that request's lines in proportion to each line's approved cost, and the last line absorbs any rounding. As a result, every column adds up exactly once. Void and rejected invoices, and void payments, are excluded.

---

## 7. Tests

`supabase/tests` contains about 300 assertions run against a real PostgreSQL 15+/16 instance, on a fresh install and on an upgrade of a database that already holds v1 data. They cover:

- the full workflow across separate Probottlers and Giraffe accounts
- revised quotations, partial approval and partial deliveries
- inventory: automatic stock-in on acceptance (once per delivery line), distributions that can't exceed stock, stock counts, reorders feeding the same item, and access limited to admins and inventory managers
- branding jobs: no quantities, Ready for Branding → in progress → completed → sign-off or rework, mixed print + branding requests, Kanban moves
- formal balance closure and overdue requests
- partial and over-invoicing, partial payments, and multiple currencies
- RLS isolation, plus attempts to bypass locks, forge statuses or call internal functions

On a scratch PostgreSQL server (the shim fakes the Supabase `auth` and `storage` schemas):

```bash
cd supabase && ./tests/run_tests.sh
```

## 8. Workflow at a glance

```
Probottlers submits request ─▶ Giraffe acknowledges / prepares itemised quotation ─▶ submits
  ─▶ Probottlers approves (all / per line) · rejects · requests revision   [prices lock]
  ─▶ Printing items: Giraffe records production (printing → finishing → QC → ready for dispatch)
        ─▶ Giraffe records delivery(ies) ─▶ Probottlers confirms receipt (accepted / damaged / missing)
  ─▶ Branding jobs: Ready for Branding ─▶ Branding in Progress ─▶ Branding Completed
        ─▶ Probottlers signs off (or requests rework)
  ─▶ Giraffe uploads invoice (flagged if above approved) ─▶ Probottlers records payment(s)
  ─▶ Consolidated cost sheet, dashboard and reports update in real time
```

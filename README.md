# Jira Dashboard

A modern, high-performance dashboard for visualizing Jira data, built with React, TypeScript, and Vite.

## Features

- **Overview**: total tasks, completion, story points and lead time, with points per sprint and the status mix.
- **Sprints**: every sprint with its issues and idle days. Open one to see each developer's idle days and a status
  timeline (Gantt chart) of its issues.
- **Developers**: tasks, points and average development time per developer, with links to each of their sprints.
- **Task Explorer**: search and filter every issue by developer, dates, key or summary, with links to Jira.
- **Idle Time**: the days in a sprint when each developer had nothing in progress.
- **Epic Timeline**: epics laid out across sprint dates; click a block to see its tasks.
- **Reports**: what each developer actively worked on in a date range, exportable to Word.
- **Time Off**: annual, sick and other leave per member and year, under Lebanese Labour Law or custom rules, with
  proration, carry-over, sick-pay tiers, year closing, a full change log and Word/CSV reports.
- **Working days**: the weekend and public holidays (one-time or recurring, importable from other years) are left out
  of time-off day counts and of the Jira working-day figures. The time-off form lists every day it doesn't count, and
  why.
- **Accounts**: sign-in with Admin, HR and Member roles.
- **Settings**: Jira sync status, refresh and cache controls, and the work week. Jira credentials come from `.env`.
- **Storage**: Jira data is cached server-side in SQLite; accounts, time off, settings and per-user view preferences
  are stored server-side too.

## Screenshots

Taken with made-up names, issue titles and project.

### Jira analytics

| | |
| --- | --- |
| **Overview**<br>![Overview](screenshots/02-overview.jpg) | **Sprints**<br>![Sprints](screenshots/03-sprints.jpg) |
| **Sprint status timeline**<br>![Sprint status timeline](screenshots/04-sprint-timeline.jpg) | **Developers**<br>![Developers](screenshots/05-developers.jpg) |
| **Task Explorer**<br>![Task Explorer](screenshots/06-task-explorer.jpg) | **Idle Time**<br>![Idle Time](screenshots/07-idle-time.jpg) |
| **Epic Timeline**<br>![Epic Timeline](screenshots/08-epic-timeline.jpg) | **Reports**<br>![Reports](screenshots/09-reports.jpg) |

### Time Off

| | |
| --- | --- |
| **Time off per member**<br>![Time off per member](screenshots/10-time-off.jpg) | **Adding time off: split across years, with the days not counted**<br>![Adding time off](screenshots/11-time-off-form.jpg) |
| **Annual leave balances**<br>![Annual leave balances](screenshots/12-annual-leave.jpg) | **Sick leave pay coverage**<br>![Sick leave](screenshots/13-sick-leave.jpg) |
| **Members**<br>![Members](screenshots/14-members.jpg) | **Rule sets**<br>![Rule sets](screenshots/15-rules.jpg) |
| **Weekend and public holidays**<br>![Weekend and public holidays](screenshots/16-weekend-and-holidays.jpg) | **Importing holidays from other years**<br>![Importing holidays](screenshots/17-holiday-import.jpg) |

### Accounts and settings

| | |
| --- | --- |
| **Sign in**<br>![Sign in](screenshots/01-sign-in.jpg) | **Users**<br>![Users](screenshots/18-users.jpg) |
| **Settings**<br>![Settings](screenshots/19-settings.jpg) | |

## Tech Stack

- **Frontend**: React 19, TypeScript 6, Vite 8
- **Backend**: Node.js 26, Express 5, SQLite (`node:sqlite`)
- **Styling**: Plain CSS (`src/index.css`) and inline styles
- **Icons**: Lucide React
- **Data Fetching**: Custom hooks over the backend's Jira REST API sync
- **State Management**: React Context and Hooks
- **Charts**: Recharts / Custom SVG components

## Getting Started

### Prerequisites

- Node.js 26 (the current LTS; the Docker images use `node:26-alpine`)
- Yarn 1: `npm install -g yarn` (Node 25 and later no longer bundle Corepack)
- Jira API Token and Instance URL

### Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/your-username/jira-dashboard.git
   cd jira-dashboard
   ```

2. Install dependencies:

   ```bash
   yarn install
   ```

3. Copy `.env.example` to `.env` and fill it in:

   | Variable | Purpose |
   | --- | --- |
   | `VITE_PROJECT_TITLE` | Title shown in the header and browser tab (default `Jira Stats`). |
   | `VITE_PORT` | Host port the site is published on (Docker). |
   | `VITE_API_URL` | Where the browser reaches the API in `yarn dev` and non-Docker builds. Keep `/api`. The Docker build always uses `/api`. |
   | `SERVER_PORT` | Backend port inside Docker / for the Vite dev proxy. |
   | `SYNC_INTERVAL_MINUTES` | How often Jira is re-synced (default 30). |
   | `JIRA_DOMAIN`, `JIRA_EMAIL`, `JIRA_TOKEN` | Jira Cloud site URL, account email and API token. |
   | `JIRA_JQL` | Which issues to sync. |
   | `ADMIN_USERNAME`, `ADMIN_PASSWORD` | First admin account, created on first start only when no admin exists. Must be changed at first sign-in. If `ADMIN_PASSWORD` is empty, no admin is created. |
   | `COOKIE_SECURE` | `true` when served over HTTPS (production). |
   | `COOKIE_SAMESITE` | `strict` (default). `none` only if a `CORS_ORIGINS` entry is a different site; requires HTTPS. |
   | `CORS_ORIGINS` | Comma-separated origins allowed to call the API from another origin. Empty = this server only. |
   | `BACKUP_RETENTION_DAYS` | Days of daily `app.db` backups to keep (default 30). |
   | `APP_DATA_DIR` | Folder for `app.db` and backups. Docker sets it to the `app-data` volume. |

#### How to get a Jira API Token

1. Log in to your Atlassian account at [id.atlassian.com](https://id.atlassian.com).
2. Go to **Security** > **API tokens**.
3. Click **Create API token**.
4. Give your token a label (e.g., "Jira Dashboard") and click **Create**.
5. Copy the token immediately and save it securely (you won't be able to see it again).

### Development

Start the development server:

```bash
yarn dev
```

The dashboard will be available at `http://localhost:5173`.

### Building for Production

```bash
yarn build
```

The production-ready files will be in the `dist` directory.

### Tests

```bash
yarn test
```

Runs the leave-calculation unit tests (`src/**/*.test.ts`) with Node's built-in test runner.

## Accounts and roles

Everything except the sign-in page requires an account. There is no self sign-up: an admin creates each account.

### First start

1. In `.env`, set `ADMIN_USERNAME` (default `admin`) and `ADMIN_PASSWORD`, for example a random value:
   ```bash
   node -e "console.log(require('crypto').randomBytes(18).toString('base64url'))"
   ```
   The admin is created with exactly that password. If `ADMIN_PASSWORD` is empty, no admin is created and the
   backend log (`docker compose logs backend`) says so. Set it and restart.
2. Sign in as the admin. You must choose a new password straight away. After that, `ADMIN_PASSWORD` is no longer
   used, and changing it does not change the account.
3. Open **Users** and create an account for each person. Each new account gets a one-time password, shown once, to
   pass on privately. The person must change it at first sign-in. For a **Member** account, link it to the person's
   record under Time Off → Members so they can see their own leave.

The admin account is only created when the database has no admin yet. If an admin forgets their password (or another
admin isn't around to reset it from Users), reset it on the server. This prints a new one-time password:

```bash
docker compose exec backend npx tsx server/scripts/reset-password.ts admin
```

### Roles

| Role | Can do |
| --- | --- |
| **Admin** | Everything: Jira dashboards, all Time Off data and rules, user accounts (create, change role, disable, reset password), the work week (weekend), Jira settings and cache. |
| **HR** | Time Off only: record and edit everyone's leave, manage members, carry-over exceptions, rules and public holidays, close and reopen years, export reports. No Jira dashboards, no user accounts, and the weekend is read-only. |
| **Member** | Jira dashboards (read-only), plus their own time off and balances, read-only. They cannot see other people's leave. |

The Users page shows the same table in more detail. The server enforces every rule. Hiding buttons is only for
convenience.

### Sessions and security

- Sessions use an httpOnly, SameSite=strict cookie. They end after 8 hours idle or 7 days, on sign-out, and when an
  admin changes the user's role, disables the account or resets its password.
- Sign-in is locked for 15 minutes after 5 failed attempts on one account, or 20 from one IP address.
- Passwords are hashed with scrypt and must be at least 10 characters.
- The backend port is not published. The API is only reachable through the frontend's nginx at `/api`.
- **Cross-origin:** by default only pages served by this same server can use the API. To let a page on another
  origin call it, list that origin in `CORS_ORIGINS` (comma-separated) and build that page with `VITE_API_URL` set to
  this server's full `/api` URL (a separate build; the Docker build here always uses `/api`). Subdomains of the same domain work with the default `COOKIE_SAMESITE=strict`. For
  a different site, set `COOKIE_SAMESITE=none`, which requires HTTPS.
- Requests that change data must carry an `X-Requested-With` header, which the app sends. Other sites can't add it
  unless `CORS_ORIGINS` allows them, which blocks cross-site form posts.
- **Serve the site over HTTPS in production** (for example behind a reverse proxy or load balancer) and set
  `COOKIE_SECURE=true`.

## Time Off data and backups

Two SQLite databases:

| File | Holds | If lost |
| --- | --- | --- |
| `server/data/jira.db` (volume `cache-data`) | Jira cache | Rebuilt from Jira automatically |
| `server/app-data/app.db` (volume `app-data`) | Accounts, sessions, time off, members, rules, year closings, change log | **Gone.** Restore from a backup |

- A backup of `app.db` is written every day to `app-data/backups/app-YYYY-MM-DD.db`. Backups are kept for
  `BACKUP_RETENTION_DAYS` (30 by default).
- These backups sit on the same disk as the data. **Copy them off the server regularly**, for example:
  ```bash
  docker compose cp backend:/app/server/app-data/backups ./app-backups
  ```
- To restore: stop the backend, replace `app.db` with a backup file, then delete any `app.db-wal` and `app.db-shm`
  files next to it, and start the backend again.
- Never run `docker compose down -v`. It deletes the `app-data` volume.

### Closing a year

Balances for open years are always recalculated from the current rules. Once a year is final, an HR or admin user
closes it on **Time Off → Annual Leave**. This freezes every member's figures for that year and locks its entries,
so later rule or policy changes don't rewrite history. Years close in order and reopen newest first.

### Staff who joined before this system

On each person's Members record, set **Track balances from** to the first year to manage here. Set **Opening
balance** to the annual-leave days they carried into that year from previous records. Years before it are ignored.

### Leave rules to confirm with HR

The built-in *Lebanese Labour Law* rule set makes these assumptions. Check them, or switch the affected people to
the editable *Custom* rules:

- **First year:** annual leave accrues from the start date (prorated). It is not withheld until one year of service.
- **Tier boundaries:** a tier such as "5–10 years" applies from the 5th anniversary, so the higher rate starts on
  the anniversary itself.
- **Sick leave** is counted in working days, per calendar year, using the service on the first day of each sick
  leave.
- **Carry-over:** up to 5 unused days carry into the next year (editable under Rules); a negative balance carries in
  full.
- **Public holidays** are entered under Rules, as a single day or a date range. They are not working days: they are left
  out of time-off day counts and of the Jira working-day figures (time spent, idle days).
  - A **recurring** holiday (e.g. New Year) falls on the same day every year. Removing it from a later year stops it
    from that year on and keeps it for earlier years.
  - A **one-time** holiday applies to its year only. Use it for holidays that move, such as Eid, entered each year as
    announced. On a recurring holiday's date, it replaces that holiday for its year.
  - **Import from other years** copies one-time holidays onto the same dates in the selected year, several at once,
    each optionally as recurring. Holidays whose date moves between years are flagged and left unticked.
  - After a change, Rules lists the existing entries it affects so their day counts can be updated.
- **The weekend** is set by an admin under Rules (or Settings → Work Schedule) and applies to everyone. After a change,
  Rules lists the entries that were counted with the old weekend.
- **Time off over the new year** is saved as one entry per year, each counting against its own year's balance.

## License

MIT

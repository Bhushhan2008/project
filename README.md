# GP Valsad

A student attendance management system with a vanilla JavaScript interface, Express REST API, MySQL production mode, JWT authentication, role-based access, manual attendance, reporting, and dashboard analytics.

## Features

- Admin, faculty, and student role-based login
- Overview dashboard with daily metrics, subject progress, trends, and low-attendance watchlist
- Student management with search, filters, CRUD API, and face-registration status
- Manual roster attendance with present/absent controls and duplicate protection
- Camera interface hooks; biometric registration and recognition are explicitly disabled in production
- Attendance history and report API filtering
- MySQL schema with foreign keys, timestamps, indexes, and a unique attendance-session constraint
- Helmet, CORS, JWT, bcrypt, validation, and environment-based secrets
- Responsive desktop, tablet, and mobile UI with toast notifications and empty states

## Technology stack

- Frontend: HTML5, CSS3, vanilla JavaScript, Lucide icons
- Backend: Node.js, Express.js, JWT, bcryptjs, Helmet
- Database: MySQL 8 with mysql2 prepared statements
- Biometric matching is not implemented; do not collect or store face descriptors through this application

## Quick start

1. Install Node.js 18+ and MySQL 8+.
2. Install dependencies: `npm install`
3. Copy `.env.example` to `.env`.
4. For local demo login, keep `DEMO_MODE=true` and set `DEMO_ADMIN_PASSWORD`, `DEMO_FACULTY_PASSWORD`, and `DEMO_STUDENT_PASSWORD` in your private `.env` file.
5. Start the server: `npm start`
6. Open `http://localhost:3000`.

## MySQL setup

Select or create the target database first, then run `database/schema.sql` against that database. The schema deliberately does not create or select a hard-coded database name, so it works with managed MySQL providers that assign the database name. If upgrading an existing database, apply `database/migrations/000_seed_departments.sql` through `database/migrations/004_role_based_accounts.sql` in order. Migration 004 adds the normalized role catalogue, role foreign key, admin profiles, and first-login password flag without deleting existing users or attendance. Existing user emails and password hashes are retained. The admin seed command requires `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, and `ADMIN_PASSWORD`; `ADMIN_EMAIL` is optional and will be generated from `ADMIN_NAME`. Use a unique admin password of at least 12 characters. The password is stored as a bcrypt hash and is not printed by the seed command.

To add Bhushan Chaudhari (`bhushan.chaudhari@college`) as the second admin without changing Pavan Mali, apply migration 004 and run `npm run seed:second-admin` with `PAVAN_ADMIN_PASSWORD` and `BHUSHAN_ADMIN_PASSWORD` supplied in a private `.env` or shell environment. The seeder verifies Pavan's existing name, email, admin role, active state, and password before inserting Bhushan. It refuses unexpected admin rows, stores Bhushan's password as a bcrypt hash, and is safe to rerun. It never prints either password.

## Production deployment checklist

Production mode routes student, faculty, subject, class, attendance, dashboard, report, analytics, notification, search, and account-management APIs through MySQL. Admins can create admin, faculty, and student accounts from User Management. Email IDs are generated from names at `@college` with numeric suffixes for duplicates. A random temporary password is bcrypt-hashed, returned only in the authorized create/reset response, and required to be changed at first login. Account list and profile APIs never return password hashes or plaintext passwords. Deleting a student account with attendance history is blocked; deactivate it instead to preserve records.

Do not use the face registration or recognition features with real biometric data: both production endpoints return an explicit unavailable response until secure capture, consent, encryption, and verified matching are implemented. The MySQL deployment requires an external persistent MySQL provider; the Render Node service itself is not a MySQL database.

## Render deployment

This repo includes a `render.yaml` template for a Node web service. Once the production API migration is complete:

- Create a persistent MySQL database with a provider that allows connections from Render.
- Run `database/schema.sql` against the provider-created database (do not create a second database from the script).
- Push the project to GitHub and create a Render Web Service from the repository.
- Let Render use the included `render.yaml`; provide the database connection values in Render's environment settings.
- Generate a unique `JWT_SECRET` in Render. Do not commit `.env` or paste secret values into chat.
- Run `npm run seed:admin` once from a secure environment that can reach the database, with `ADMIN_EMAIL` and `ADMIN_PASSWORD` supplied through private environment variables.
- Verify the live service and database-backed behavior before using real attendance records.

The Render template currently uses the free web-service plan, which may spin down when idle. Treat it as a preview only; check current Render pricing and choose an always-on plan before relying on it for attendance operations. Never use demo mode for a real institute rollout.

## Demo accounts

Demo account emails are `admin@campus.local`, `faculty@campus.local`, and `student@campus.local`. Set unique local-only passwords using the corresponding `DEMO_*_PASSWORD` environment variables. Do not reuse these credentials in production. Demo mode reads and writes the ignored local file `backend/data.json`; this is not suitable for a hosted production service.

## Environment variables

See `.env.example` for variable names. Put actual credentials only in a local, ignored `.env` file or the hosting provider's secret environment settings. Never commit `.env` or put database passwords/JWT secrets in `public/`.

## API overview

- `POST /api/auth/login`
- `GET /api/auth/me`
- `POST /api/auth/change-password`
- `GET|POST /api/users`
- `PUT|DELETE /api/users/:id`
- `POST /api/users/:id/reset-password`
- `GET /api/dashboard`
- `GET|POST /api/students`
- `PUT|DELETE /api/students/:id`
- `GET|POST /api/faculty`
- `PUT|DELETE /api/faculty/:id`
- `GET /api/subjects`
- `POST /api/subjects`
- `PUT|DELETE /api/subjects/:id`
- `GET /api/classes`
- `GET /api/attendance?date=YYYY-MM-DD&subject=...`
- `POST /api/attendance`
- `POST /api/attendance/bulk`
- `POST /api/face/register`
- `POST /api/face/recognize`
- `GET /api/reports`
- `GET /api/notifications`
- `GET /api/search?q=term`

Send `Authorization: Bearer <token>` to protected endpoints. Attendance uniqueness is enforced in demo mode in code and in MySQL with `uq_attendance_session`.

## Project structure

```text
backend/server.js       Express server, auth, production/demo routing
backend/mysql-api.js    MySQL-backed production API routes
backend/mysql-api.test.js Production API tests
public/index.html        Application shell
public/styles.css        Responsive UI system
public/app.js            Vanilla JS views and API client
database/schema.sql      Normalized MySQL schema
database/migrations/     Ordered upgrades for the previous schema
.env.example             Safe environment template
```

## Face recognition setup

The interface contains legacy camera/registration controls, but production MySQL endpoints return `501 Not Implemented` for face registration and recognition. Manual attendance remains available. Do not enable biometric workflows until the institution has approved collection/retention, secure capture, encryption at rest, and a tested recognition implementation.

## Troubleshooting

- `Invalid email or password`: use the private local demo passwords you configured or the seeded MySQL admin account.
- Camera does not open: use HTTPS or localhost and grant browser camera permission.
- MySQL connection errors: verify the database exists, credentials match `.env`, and set `DEMO_MODE=false` only after setup.
- Port in use: change `PORT` in `.env`.
- Attendance duplicate: the same student, subject, class, and date can only be recorded once by design.

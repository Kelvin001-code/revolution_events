# Revolution Events Website

Responsive React/Vite website with a FastAPI CMS, SQLAlchemy database layer, administrator dashboard and persistent enquiry handling. The public content model is a categorized photo gallery with client logos, not project detail pages.

## Requirements

- Node.js 20.19+ (or 22.12+) and npm.
- Python 3.12+.
- Persistent writable database storage; uploaded image bytes are stored in the database.

## Local setup (PowerShell)

```powershell
npm install
Copy-Item .env.example .env
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt
npm run db:migrate
npm run dev
```

`npm run dev` starts FastAPI on `127.0.0.1:8000` and Vite on port 5173. Visit the website at `http://localhost:5173/revolution_events/` and the admin at `http://localhost:5173/revolution_events/admin`. For the root path used by a custom domain, set both `BASE_PATH=/` and `VITE_BASE_PATH=/` in `.env`, then restart the dev server.

The existing local SQLite database is adopted by Alembic without replacing its content. Back it up before running migrations. The migration renames the legacy admin email to `admin@revolutionevents.co.tz` when needed and refuses to proceed if both legacy and current accounts exist. Existing passwords are retained. To add an administrator, use `npm run admin:create`; it prompts for an email, name and a confirmed 8–128 character password containing an uppercase letter, a lowercase letter, a number and a symbol.

## CMS features

- Versioned JSON API under `/api/v1`, with health and database-readiness checks at `/api/v1/health` and `/api/v1/ready`.
- Admin session authentication, CSRF protection, login rate limiting, Argon2id password hashes with legacy scrypt verification, secure production cookies, audit logging, and an Account security page for password changes with the same strong-password requirements.
- Manage services, Insights articles, testimonials, enquiries, website appearance and seasonal occasions.
- Website appearance lets admins set the device, light or night default, enable or disable the visitor theme switch, and override individual pages or sections. Visitor choices are saved in that browser.
- **Media library** categories: Stage & AV, Projection, Pyrotechnics, Venues & Effects, Client logo, and general/entry images. Photos appear in the public gallery; client logos appear in the client-logo section.
- Non-logo photos can be included in the homepage slideshow. Stage & AV photos are also shown in the LED & AV slideshow.
- Upload JPEG, PNG, WebP or AVIF images up to 8 MB. Uploads are decoded and converted to WebP at a maximum of 2400 pixels per side when that produces a smaller file; otherwise the original is kept. The final image bytes are stored in the media database record.
- Optional enquiry email notifications use SMTP settings. Enquiries remain stored if SMTP is not configured.
- The frontend can display bundled content when the API is unreachable; this does not mean the CMS is connected. A static-only host cannot provide login, database, uploads or enquiry storage.

## Checks

```powershell
npm run lint
npm test
npm run test:api
```

`npm test` builds the frontend before running the existing Node test suite. `npm run test:api` runs FastAPI tests against temporary SQLite databases. You can also run the production frontend build by itself with `npm run build`.

## Production and hosting

### Render API deployment

The backend is prepared for independent hosting on Render, with the public API hostname `https://api.revolutionevents.co.tz`. This workspace does not deploy or provision services. To deploy it yourself:

1. Push this repository to GitHub and create a **Blueprint** in Render connected to the repository. Review the services and current prices before confirming. [`render.yaml`](./render.yaml) defines a Starter web service, PostgreSQL, a 1 GB persistent disk for migrating existing media files, health checks, generated session secret, and an Alembic pre-deploy migration. New image uploads are stored in PostgreSQL. These are paid resources; do not confirm provisioning unless you accept the current charges.
2. Wait for the service deployment and database migration. In the Render service settings, add `api.revolutionevents.co.tz` as a custom domain. Render will show the DNS target to use.
3. In the DNS provider for `revolutionevents.co.tz`, create the `api` CNAME using the exact target Render supplies. Remove conflicting records for `api`; if using a DNS proxy, leave it in DNS-only mode while Render provisions HTTPS. Wait until Render reports the custom domain and TLS certificate are active.
4. In Render, verify the `API_PUBLIC_URL`, `ALLOWED_ORIGINS`, and `TRUSTED_HOSTS` values in the Blueprint. The frontend and API must both use HTTPS for the cross-origin admin session cookie.
5. From the project root, build the static frontend to point at the API subdomain, then upload the resulting `dist/` files to the existing website host. In PowerShell, set the build values and run:

```powershell
$env:BASE_PATH = '/'
$env:VITE_BASE_PATH = '/'
$env:VITE_API_BASE_URL = 'https://api.revolutionevents.co.tz'
npm run build
```

6. After the API is healthy, open the Render service Shell and run `python -m backend.create_admin` to create the administrator interactively.
7. Check `https://api.revolutionevents.co.tz/api/v1/ready`, then load the live site and test admin login, media upload and enquiry submission.

Render's PostgreSQL database and persistent disk are new and will not automatically contain the records or uploads from this computer's SQLite database. The media migration copies files from the configured legacy media directory into database records; restore those files before deploying the migration if they are needed. The local database has not been uploaded or copied; plan a separate verified content/media migration if you need that existing data in production. Keep database and legacy-media backups, since they include business records and may contain personal enquiry details.

For another ASGI-capable host, install dependencies from `backend/requirements.txt`, set equivalent production environment variables, run `npm run db:migrate`, and run Uvicorn on the host's required port. Configure its HTTPS proxy and persistent storage, then point the frontend build at that API origin. The website host can continue serving the static `dist/` files separately.

cPanel/GitHub Pages static file hosting can serve the frontend only. It will not run FastAPI, PostgreSQL, media uploads or the admin session API unless the provider explicitly supports a persistent ASGI process and reverse proxy. Do not treat an uploaded `dist/` folder as a deployed CMS backend.

Back up the database and any legacy media files together before migration or deployment. New uploads are stored in the database, so include database backups in media recovery plans. Runtime data should not be committed; backups may contain personal enquiry data and must be protected. Do not deploy to the live website until the hosting provider, database connection, reverse proxy, persistent storage, and production readiness endpoint have been verified.

Optional enquiry email settings are `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, and `ENQUIRY_TO`. Notifications default to `revolutioneventstzltd@gmail.com`; leave `SMTP_HOST` empty to disable email notifications.

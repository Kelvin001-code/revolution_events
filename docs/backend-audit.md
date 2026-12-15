# Backend and deployment audit

## Current architecture

- The public site and CMS are a React 19/Vite single-page application. The approved public content model is a categorized photo gallery, not project detail pages.
- Legacy Express and SQL.js API code remains in the repository, alongside the active FastAPI/SQLAlchemy service, which is started by the project scripts.
- The frontend calls versioned `/api/v1` routes. Vite proxies them to FastAPI on port 8000 and strips the configured frontend base path during local development.
- The cPanel package is a static Vite build. Static files and `/admin` can be served, but static file hosting does not run the Express API, database or upload storage.

## Observed root causes

- On the live cPanel domain, `/api/health` and `/api/admin/session` return 404 HTML. The static server has no API process or proxy. The admin expects JSON and therefore cannot establish a session or load its dashboard.
- A frontend-only upload cannot make the CMS operational. The backend, persistent database, and `/api` and `/media` routing must be deployed to an application-capable host.
- SQLite persistence is present locally; it is not PostgreSQL and the live cPanel static site is not connected to the local database.
- The public app has an intentional bundled-content fallback when the API is unavailable. That fallback keeps the layout visible but does not represent live CMS data.
- The client-logo control previously auto-advanced despite having manual controls, and the admin sign-in previously displayed and prefilled the administrator email. Both behaviors have been corrected.

## Preserve

- The existing React/Vite design, responsive layout, service content, category gallery, client-logo area, seasonal settings, appearance controls, enquiry form, and accessible slideshow controls.
- The gallery-only public structure and the existing SQLite database/media files. Do not remove or overwrite runtime data during backend migration.

## Implemented repair and deployment boundary

- A modular FastAPI application with SQLAlchemy and Alembic is implemented. The existing SQLite database was migrated locally after a verified backup; PostgreSQL is documented for production but is not claimed as connected.
- Versioned JSON endpoints are available under `/api/v1`, unknown API routes return JSON, and the React API contract and Vite development proxy use that versioned path.
- Server-side sessions, CSRF protection, secure production cookies, login/enquiry rate limits, Argon2id hashes and legacy scrypt verification are implemented. The admin includes password change and revokes other active sessions when the password changes.
- CloudPanel reverse-proxy guidance is documented. cPanel remains frontend-only unless the provider confirms support for a persistent ASGI process and API/media reverse proxy.
- Live deployment was not performed; it requires hosting access, production database configuration, and authorization.

## Verification snapshot

- `npm run lint`, `npm test`, `npm run build`, and `npm run test:api` passed. The Python suite covers readiness/JSON 404s, CSRF/authentication, protected content persistence, password rotation/session revocation, image upload/gallery integration, invalid uploads and enquiry submission.
- The local SQLite migration retained the existing single admin, 44 content records, settings, and other table counts. A repeat migration completed without additional changes.
- The local FastAPI readiness route returned a connected database status, and the Vite base-path proxy returned a successful API health response.
- Production remains static-only until the host supplies an API process, persistent database/media storage and reverse proxy. No live deployment was performed.

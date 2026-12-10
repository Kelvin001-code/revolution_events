# Website audit and transformation report

## Starting point

The project was a React 19/Vite 8 single-page frontend without an application server, database, administrator authentication or persistent content store. Its contact form reported a success state without sending or storing anything. The page also contained unverified metrics and testimonials, and some image paths were not base-aware.

The original active source and public assets were backed up to the session backup directory before the frontend redesign. The master prompt attachment was not modified.

## Delivered

- Rebuilt the responsive public site around the supplied positioning and existing black/red/white palette.
- Added accessible navigation and working project filters; removed unverified metrics and testimonials and retained an Insights empty state until approved content exists.
- Added a self-hosted Express API backed by file-persisted SQLite/WASM. Existing services, projects and client marks seed the database on first startup.
- Added administrator sign-in, scrypt password hashes, eight-hour database-backed sessions, CSRF validation, rate limiting, Helmet headers and secure production cookies. There are no default credentials; the first admin is created interactively with `npm run admin:create`.
- Added an admin dashboard for services, projects, Insights, testimonials, client logos, media and enquiries. Only published records are returned to the public site.
- Added image upload decoding, resizing and WebP conversion, 8 MB input limit, media metadata and replacement controls, deletion protection for images used by published content, and an admin catalog of bundled public images with links to the content entries that use them.
- Added image upload, library selection, preview and removal to service/project/article/logo editors; service display-order values now control the public order.
- Replaced the simulated contact success with server validation, rate-limited persistent enquiry storage and optional SMTP notifications.
- Added development API proxying and combined `npm run dev`, production `npm start`, environment example, runtime data exclusions, setup docs and an API integration test.
- Normalized public asset filenames and added canonical/Open Graph metadata with configurable Vite/server paths for both `/revolution_events/` and `/`.
- Added direct published-project pages, a privacy-policy draft, and application-served `robots.txt` and dynamic `sitemap.xml` endpoints.
- Added a stopped-server backup command that copies the complete runtime data directory to a required external destination.
- Added reduced-motion-aware homepage and LED & AV slideshows. Each next image enters from the left while the current image exits right, including the last-to-first loop. They have manual previous/next controls, pause off-screen or when the tab is hidden, and resume at the current image when visible again. Admins can choose the homepage slideshow when uploading media; uploaded homepage slides replace the two sample hero slides. `LED & AV Slideshow` images appear in both slideshows.
- Revised About content, six capability cards and the requested service ordering.

## Run and verify

- Local development: `npm install`, copy `.env.example` to `.env`, create an administrator with `npm run admin:create`, then run `npm run dev`.
- Default local paths: `/revolution_events/` and `/revolution_events/admin`. Root-domain mode uses `/` and `/admin` when both `BASE_PATH=/` and `VITE_BASE_PATH=/` are configured.
- Checks: `npm run lint`, `npm test` and `npm run build`.
- The CMS API integration test covers CSRF/authentication, content CRUD and publication, image processing and reference protection, enquiry storage, logout and login throttling.
- API tests cover direct public, admin, privacy and project routes, dynamic SEO endpoints, and both root and subpath server configurations.
- Public content has an explicit fallback warning when the API is unavailable; enquiry submission is unavailable without the API.

## Hosting and operational constraints

- The CMS requires a Node-capable host with a persistent writable disk. GitHub Pages and `npm run deploy` publish static assets only and cannot provide the admin, API, persistent enquiries or uploaded media.
- Database and uploads live under ignored `data/`. Stop the server and run `npm run backup` with `BACKUP_DIR` pointed to a secure external destination; backups include enquiry personal data. Test restoring the whole directory. The SQL.js wrapper rewrites database snapshots; run one Node process against a data directory and do not use ephemeral storage.
- Set a unique `SESSION_SECRET` (at least 32 characters) and `NODE_ENV=production` in the hosting environment. Configure `TRUST_PROXY=true` only when behind a trusted reverse proxy.
- SMTP is optional; without it, enquiries are still stored and available in the dashboard. Configure the SMTP environment variables to send notifications.
- The privacy page is a draft and explicitly notes the missing hosting location and formal enquiry-retention period; obtain owner/legal approval before production.
- Hosting, email credentials, privacy/retention approval, analytics and Search Console configuration are not provisioned by this repository.
- Case-study pages currently use published project content and images; no unverified case-study claims are created. Editable About/site settings, analytics and multi-role administration are not included.

## Company information requiring approval

- Confirm the correct public phone numbers, email and location before launch.
- Confirm service descriptions and equipment availability/specifications.
- Confirm client relationships, brand-logo permission, project identity/details and image permissions.
- Add only approved testimonials and editorial articles.
- Approve a privacy notice and enquiry-retention period before collecting production enquiries.

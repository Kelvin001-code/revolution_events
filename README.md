# Revolution Events Website

Responsive React/Vite website with a self-hosted Express API, SQLite content store, administrator dashboard and persistent enquiry handling. The existing black, red and white visual identity is retained.

## Requirements

- Node.js 20.19+ (or 22.12+) and npm.
- A persistent writable disk for the database and uploaded images.

## Local development (PowerShell)

```powershell
npm install
Copy-Item .env.example .env
npm run admin:create
npm run dev
```

Create the first administrator in the terminal prompt; the password is hidden while typing and must be at least 14 characters. `npm run dev` starts the API and Vite together and opens the site. Visit:

- Website: `http://localhost:5173/revolution_events/`
- Admin: `http://localhost:5173/revolution_events/admin`

The initial database is seeded with the existing service, project and client-mark entries. New content is saved as a draft until published in the admin.

For a root-path configuration (as used by `revolutionevents.co.tz`) in a PowerShell session, set both paths before starting:

```powershell
$env:BASE_PATH = '/'
$env:VITE_BASE_PATH = '/'
npm run dev
```

In another terminal, use `Remove-Item Env:BASE_PATH, Env:VITE_BASE_PATH` to return to the default `/revolution_events/` path.

## Admin and public features

- Scrypt-hashed administrator passwords, login rate limiting, database-backed sessions, CSRF protection and secure production cookies.
- Manage services, projects, Insights articles, testimonials and client logos. Drafts are private; publishing updates the public site through the API.
- Set the public website's night/light default in **Website appearance**, with optional overrides for the homepage, each homepage section, project detail pages and the privacy page. Night mode is the initial default; settings are saved with the CMS and apply to all visitors.
- Schedule seasonal occasions from **Website appearance**: choose Christmas, New Year, Eid, Valentine's Day or a custom occasion; upload and order up to 12 images; preview a greeting and subtle animation; and set activation dates, priority, optional New Year countdown and homepage slideshow integration. Dates are evaluated in `Africa/Dar_es_Salaam`; active occasion slides are appended to promotional slides and automatically removed outside the schedule. The higher-priority active occasion wins, with most recently saved used to break ties. Animations honor reduced-motion preferences.
- Service, project, article and logo editors support image upload, selection from the library, replacement and removal. The media library includes uploaded images and bundled public image files; bundled files stay in the code, while their content entries can be changed or cleared in the admin.
- Editing a service's display order changes its position on the public site. Uploaded images used by published entries cannot be deleted until those entries use another image or have the image removed.
- Published projects have direct `/work/<slug>` pages; the footer links to a privacy-policy draft at `/privacy`.
- Homepage hero slides use media-library images categorized as `Hero Background Slideshow` or `LED & AV Slideshow`. Choose “Homepage slideshow” in the admin upload form; when homepage images are uploaded, they replace the two sample hero slides. The LED & AV section has its own slideshow for bundled stage/LED images and media categorized as `LED & AV Slideshow`.
- Both slideshows bring each next image in from the left while the current image exits to the right, looping continuously from the last image to the first. They offer previous/next controls and pause off-screen or when the browser tab is hidden, resuming from the current image when visible again. The home hero links directly to the work gallery.
- `/robots.txt` and `/sitemap.xml` are served by the application; the sitemap includes published project pages.
- Upload JPEG, PNG, WebP or AVIF images up to 8 MB. Uploads are decoded, resized and converted to WebP. Images referenced by published content cannot be deleted.
- Project enquiries are validated and saved for review in the dashboard. Optional email notifications can be configured with SMTP settings in `.env`.
- Public content remains available in the bundled frontend if the API is unreachable; the page displays an explicit service warning. Enquiry submission requires the API.

## Checks

```powershell
npm run lint
npm test
npm run build
```

For production, build the frontend and start the complete Express application:

```powershell
npm run build
npm start
```

Set `NODE_ENV=production` and a unique `SESSION_SECRET` of at least 32 characters in the hosting environment before running it. Production cookies require HTTPS. The server requires the persistent storage and network configuration described below.

Generate a secret with `node -p "require('node:crypto').randomBytes(48).toString('hex')"` and store it in the host's secret manager; do not commit it.

## Data, backups and deployment

- SQLite database: `data/revolution-events.sqlite`.
- Optimized uploads: `data/media/`.
- Runtime data and `.env` are ignored by Git. To back up, stop the server, set `BACKUP_DIR` to a secure location outside `DATA_DIR`, and run `npm run backup`. The complete data directory is copied into a timestamped folder. Backups contain enquiry personal data; protect them and test restoring the database and media. To restore, stop the server and copy the contents of the chosen backup folder into the configured `DATA_DIR`.
- Run one Node server process per data directory. The SQLite-WASM persistence wrapper writes complete database snapshots; do not run multiple app instances against the same files or use ephemeral server storage.
- The default development base path is `/revolution_events/`. For a root-domain deployment, set `BASE_PATH=/` and `VITE_BASE_PATH=/` in the host environment and build with those values.
- GitHub Pages and the existing `npm run deploy` script serve only static assets; they cannot run this API, admin login, media storage or enquiry endpoint. Deploy the complete application to a Node-capable host with persistent storage to use CMS features.

Optional email notifications use `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` and `ENQUIRY_TO`. Leave `SMTP_HOST` empty to disable email; enquiries are still stored.

## Company facts to confirm

Review the [website transformation report](docs/website-transformation-report.md) and approve the contact details, service claims, client relationships and logo usage, project imagery, testimonials, privacy policy and enquiry-retention period before production. The privacy page is explicitly marked as a draft until the hosting location and retention policy are confirmed.

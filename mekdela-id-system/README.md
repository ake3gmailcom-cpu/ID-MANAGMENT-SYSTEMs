# Mekdela Amba University ID Management System

A locally installable student and staff identity-record application with a card
approval workflow. It uses the supplied university logo, while generated cards
remain marked as demonstration templates and are not official credentials.

## Fast start (configured project)

Open the project folder in VS Code and use two PowerShell terminals. The local
database and Wi-Fi URLs are stored in `backend/.env` and `frontend/.env.local`;
do not replace those files with the examples unless you are setting up a new
machine.

**Terminal 1 — backend and database API**

```powershell
Set-Location .\backend
npm install # first run only
npm run dev
```

**Terminal 2 — website**

```powershell
Set-Location .\frontend
npm install # first run only
npm run dev
```

The PC's current Wi-Fi address is `172.16.78.212`. Open
`http://172.16.78.212:5173` on the PC and on phones on the same Wi-Fi so the
website, API, and QR links use the same address.

Check the database connection at `http://localhost:5000/api/health`. A healthy
connection returns `{"status":"ok","database":"connected"}`. If you edit either
environment file, restart the corresponding server.

## What works

- First-run administrator bootstrap, login, JWT authorization, and role checks.
- Student and staff registration with contact, department, academic/employment,
  expiry, and portrait information.
- Super Administrators manage all ID types together in **System Settings →
  ID Types**. Student and Staff/Employee remain built-in and keep their current
  registration forms; their card type labels can be changed and appear
  immediately in the live ID preview. Admins can add custom types, define
  registration fields (text, date, email, phone, number, or dropdown), rename
  or activate/deactivate them, and register holders in **Other ID Records**.
  Updating a type updates linked card previews and QR verification; reprint
  physical cards to reflect the new type. Custom records use the same approval,
  card, PDF, and QR verification workflow as students and staff.
- Student registration requires date of birth, mother's name, emergency contact
  details, and woreda, kebele, zone, region, and nationality. These private
  details are stored separately and excluded from card and verification output.
- Super Administrators can update the university name, short name, logo,
  website accent color, ID-card palette, and card design preset in
  **System Settings**. Changes are shared by the website, card previews, and
  new PDF downloads.
- Super Administrators can change their own name, email, and password in
  **My administrator account**. The current password is required, and other
  active sessions are revoked after an update.
- Private JPG, PNG, and WebP photo upload with a 2 MB limit and decoded-image
  validation.
- Experimental face/eye scan suggestions for explicitly opted-in, active
  records only. The scan image and face descriptors stay in the browser and
  are not stored; scan audit events record counts/status only. Similarity
  suggestions are not probabilities, are not validated on university photos,
  and must never be used as an identity, access, or eligibility decision.
- PostgreSQL-backed student/staff lists and dashboard totals.
- Registration automatically creates a pending card application.
- Pending → approved → issued card workflow; unauthorized issuance is rejected.
- Cryptographically random QR tokens. Only SHA-256 token hashes are persisted.
  Replacing a QR token invalidates its previous URL.
- Public QR verification shows the university branding, cardholder name, masked
  ID, department/office, card type, expiry, and verification status. Private
  registration details are not exposed. A valid QR confirms the active
  university record, but does not prove that a physical card has not been
  copied.
- Interactive 3D front/back preview, browser print preview, and a downloadable
  two-page PDF using CR80 dimensions (85.60 × 53.98 mm).
- Printing records are saved to `card_print_history`.

The QR token is returned once at issue time and kept in the current browser
session for reprinting. If that browser session is lost, use **Replace QR token**
to rotate the token before printing; old QR links then become invalid.

## Project layout

```text
mekdela-id-system/
  frontend/
    src/
      App.jsx
      services/api.js
      styles/global.css
  backend/
    src/
      config/
      middleware/
      routes/
      services/
      server.js
    scripts/
      migrate.js
      seed.js
    test/
  database/
    migrations/
      001_initial.sql
      002_card_print_history.sql
      003_revoke_sessions.sql
      004_student_private_details.sql
      005_student_private_details_grants.sql
      006_face_search_consent.sql
```

## First-time setup (new database or machine)

Requirements: Node.js 20+, npm, and access to a PostgreSQL database.

1. In PowerShell, open the backend folder and create the local environment file
   only if it does not already exist:

   ```powershell
   Set-Location .\backend
   if (-not (Test-Path .env)) { Copy-Item .env.example .env }
   notepad .env
   ```

2. Set `DATABASE_URL`, `DATABASE_SSL`, and, for TLS, `DATABASE_CA_CERT` to the
   database connection details. Use a random `JWT_SECRET` of at least 32
   characters and a separate `BOOTSTRAP_SECRET`. Never put passwords or secrets
   in this README or share them in chat. For Supabase, use its session-pooler
   connection details. If Node reports a certificate-chain error, download the
   database CA certificate from Database Settings → SSL Configuration and set
   `DATABASE_CA_CERT` to its local `.crt` path; certificate verification stays
   enabled.

3. Install backend dependencies and initialize a new/empty database:

   ```powershell
   npm install
   npm run migrate
   npm run seed
   ```

   The migration command also applies any new migrations to an existing
   database. Run `npm run seed` only during initial setup.

4. Start the backend in this terminal:

   ```powershell
   npm run dev
   ```

5. Open a second PowerShell terminal at the project root, then install and
   start the frontend:

   ```powershell
   Set-Location .\frontend
   npm install
   npm run dev
   ```

6. Open `http://172.16.78.212:5173`. Create the first administrator once using
   the `BOOTSTRAP_SECRET` from `backend/.env`; after setup, sign in with that
   account.

For local secret retrieval, run this from the `backend` folder and enter the
output only in the setup page. Do not paste it into chat:

```powershell
node -r dotenv/config -e "console.log(process.env.BOOTSTRAP_SECRET)"
```

## Card workflow

1. Register a student or staff member from its management page.
   Student registration requires date of birth, mother's full name, emergency
   contact name and phone, woreda, kebele, zone, region, and nationality.
   Student-only personal details are stored in the separate
   `student_private_details` table; the ID card and public QR verification do
   not display them.
2. Face matching is optional. Only tick the opt-in box after the person has
   explicitly agreed; existing records are opted out by default. Registrars
   can record or revoke consent from the student/staff list.
3. Attach a portrait (optional); registration stores the record in PostgreSQL.
4. The app creates a pending card application automatically.
5. A Super Administrator or ID Card Officer approves it.
6. The authorized officer issues it, generating a unique QR token.
7. Flip the interactive preview to inspect both faces. Print from the browser,
   or download the two-sided CR80 PDF.
8. Scan the QR code to visit `/verify/:token`; the backend checks active token,
   revocation and expiry state and records the verification attempt.

### Experimental face scan

Open **Face & eye scan** with a Super Administrator, Registrar, or ID Card
Officer account. Use a single-person, front-facing camera photo with both eyes
visible. The browser processes the scan and the photos of opted-in records
locally; it does not upload the camera image or persist face descriptors. Only
the top suggestions above the prototype threshold are shown. Similarity scores
are not confidence probabilities, the model has not been validated on MAU
photos, and the feature does not check liveness. Always compare a suggestion
with an official ID. Manual student/staff lookup remains available.

The browser library is `@vladmandic/human` 3.3.6 (MIT); it uses BlazeFace and
FaceMesh for face/eye landmarks plus the MobileFaceNet embedding model for
similarity suggestions. Demographic models are disabled. The model files and
upstream licenses are served locally from `frontend/public/face-models/`.
Review upstream model credits and licenses before production use:
<https://github.com/vladmandic/human/wiki/Models>.

### Test QR verification over the same Wi-Fi

For a phone to scan a development card, both the phone and PC must be on the
same Wi-Fi network. This machine is currently configured with Wi-Fi address
`172.16.78.212`. If that address changes, find it with:

```powershell
Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.InterfaceAlias -eq 'Wi-Fi' -and $_.AddressState -eq 'Preferred' } |
  Select-Object -ExpandProperty IPAddress
```

Replace `172.16.78.212` with the new address in these settings:

- In `backend/.env`, set `FRONTEND_ORIGIN=http://172.16.78.212:5173` and
  `PUBLIC_VERIFY_URL=http://172.16.78.212:5173/verify`.
- In `frontend/.env.local`, set `VITE_API_URL=http://172.16.78.212:5000/api`
  and `VITE_PUBLIC_VERIFY_URL=http://172.16.78.212:5173/verify`.

Restart both development servers, open `http://172.16.78.212:5173` on the phone,
then issue or reprint the card and scan its QR code. Allow Node.js through
Windows Firewall on **Private networks** if prompted. Previously printed QR
codes containing `localhost` must be reprinted. Do not expose the development
servers directly to the public internet.

## Quick troubleshooting

- **Website does not open:** use `http://172.16.78.212:5173` with the current
  Wi-Fi setup; the frontend and API run in separate terminals.
- **Database unavailable:** check `DATABASE_URL` and `DATABASE_CA_CERT` in
  `backend/.env`, then restart the backend. Check `/api/health`.
- **`Cannot find module 'dotenv/config'`:** run `npm install` and the command
  from the `backend` folder.
- **Invalid bootstrap secret:** use the value from `backend/.env` (not
  `.env.example`) and restart the backend after changing it.
- **Phone cannot open a QR link:** connect both devices to the same Wi-Fi,
  check the PC Wi-Fi address, and allow Node.js on the Windows **Private**
  network profile.

## API endpoints

All management endpoints require a bearer token from `POST /api/auth/login`.

| Area | Routes |
|---|---|
| Auth | `GET /api/auth/setup-status`, `POST /api/auth/bootstrap`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` |
| Students | `GET /api/students`, `POST /api/students` |
| Staff | `GET /api/staff`, `POST /api/staff` |
| Custom ID categories | `GET /api/id-categories`, `POST /api/id-categories`, `PATCH /api/id-categories/built-in/:type`, `PATCH /api/id-categories/:id` (rename), `PATCH /api/id-categories/:id/active` (writes require Super Administrator) |
| Custom ID records | `GET /api/custom-records`, `GET /api/custom-records/:id` (Super Administrator or Registrar), `POST /api/custom-records` |
| Photos | `POST /api/people/:id/photo`, `GET /api/people/:id/photo` |
| Face search | `PATCH /api/face-search/people/:id/consent` (Super Administrator or Registrar), `GET /api/face-search/candidates`, `POST /api/face-search/audit` (Super Administrator, Registrar, or ID Card Officer) |
| Settings | `GET /api/settings/branding`, `PUT /api/settings/branding`, `PUT /api/settings/account` (Super Administrator) |
| Cards | `GET /api/cards`, `POST /api/cards`, `POST /api/cards/:id/approve`, `POST /api/cards/:id/issue`, `POST /api/cards/:id/revoke`, `POST /api/cards/:id/print`, `POST /api/cards/:id/pdf` |
| Verification | `GET /api/verify/:token` |
| Dashboard | `GET /api/reports/dashboard` |

## Tests

Run backend tests and the frontend production build:

```powershell
Set-Location backend
npm test
Set-Location ..\frontend
npm run build
```

The PDF test validates the generated document has both card sides. Database
workflow tests require a configured PostgreSQL instance and migrated schema.

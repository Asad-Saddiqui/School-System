# School System

Offline desktop app (Electron + SQLite) for sessions, families, fees, challans and payments.

## Run

```
npm install
npm start          # run the app
npm test           # money-logic tests (13 scenarios)
npm run icon       # regenerate the app icon (build/icon.png, build/icon.ico)
npm run dist       # build Windows installer + portable exe into release/
npm run release    # build + publish a new version for auto-update (see Updates)
```

First launch shows a setup screen: school name + the first Admin account.

## How it works

1. **Sessions** – create a session (e.g. 2026-27). It generates its months. "Copy classes & fees" from the previous session.
2. **Classes & Fees** – classes and sections (in promotion order), fee heads (monthly / yearly / one-time), fee structure per class.
3. **Guardians & Students** – one guardian (billing family) has many students. Each student is *enrolled* in a session.
4. **Discounts** – per student, per family (each child), or per class; fixed or percent; one fee head or all; whole session or a month range. Optional automatic sibling discount.
5. **Fees & Challans** – pick a month → *Generate fees* → *Generate challans*. One challan per family per month, listing every child with this month's fees, discounts and all previous dues. Print 3 copies on one landscape A4 or one copy per page.
6. **Payments** – full, partial or per-charge; oldest dues first. Extra money is kept as advance credit and used automatically on the next fees. Wrong payments are *reversed*, never deleted.
7. **Promotion** – promote / demote / detain / withdraw / graduate students into the next session in bulk. Unpaid dues travel with the student. Undo is possible until fees exist in the new session.
8. **Reports** – defaulters, class-wise summary, collection, discounts. Export CSV (opens in Excel) or print/PDF.
9. **Settings** – school details, challan layout, due day, late fee, users (Admin / Staff), backup & restore, activity log.

## Rules the system guarantees

- Money is whole rupees. Balances are never typed in: they are always `charges − discounts − payments`.
- Nothing financial is hard-deleted: charges, challans and payments are voided / reversed with a reason and logged.
- A printed challan is a frozen snapshot; reprinting gives the identical document. If fees or discounts change, the affected challans are cancelled and must be reissued.
- Generating fees twice never duplicates charges.
- A closed session cannot get new fees, but its dues stay collectable.

## Updates (automatic, from GitHub)

Installed apps keep themselves up to date from this repository:

- The app reads `update.json` (newest version, installer file, SHA-256) from the `main` branch.
  It looks when it starts, every 30 minutes while open, and when you return to the window.
  (GitHub caches raw files for up to 5 minutes, so a new version shows up within ~5 minutes.)
- An Admin sees a banner **"Version X is available — Update now"**. The installer is downloaded,
  its size and SHA-256 are checked, then it is installed silently and the app reopens. Data is kept.
- Settings → *App updates*: "Check for updates now", and a switch to install automatically when the app starts.
- The portable exe cannot update itself (it only shows the download page).

### Publishing a new version

1. Raise `version` in `package.json` (for example 2.1.0 → 2.2.0).
2. `npm run release -- "What changed in this version" --push`
   builds the installer, puts it in `installer/`, writes `update.json`, commits and pushes.
   (Without `--push` it only prepares the files.)

Installed copies offer the new version within a few minutes. The first installed version that contains the updater must be installed by hand once.

## Data & backups

Data file: `%APPDATA%/school-system/data/school.db`. A copy is made automatically on every start (last 15 kept in `backups/`). Use Settings → Backup & restore for manual copies.

## Code map

```
src/main.js            Electron main process (windows, IPC, print, backup)
src/preload.js         safe bridge to the UI
src/core/              database, ledger, services (pure Node – fully tested)
src/core/print.js      challan / receipt / report HTML
src/renderer/          UI (plain HTML/CSS/JS)
tests/                 money-logic tests
scripts/make-icon.js   icon generator
scripts/ui-smoke.js    drives the real app and takes screenshots
```

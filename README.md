# Student & Fee Management System

Pure **Electron.js** desktop application (HTML / CSS / JS) with **SQLite** (`sql.js`) for offline student and fee management.

Uses **SQLite via sql.js** for offline storage. On first launch, complete the setup screen to create your administrator account.

## Quick Start

```bash
npm install
npm start
```

## Login

Use the username and password created during initial setup. Importing a database also imports its login accounts; sign in using an account from that backup.

## Features

- Academic sessions & classes
- Students with auto IDs (`STU-000001`) and enrollment history
- Configurable fee structures & components (no hardcoded fees)
- Student discounts (fixed / percentage)
- Fee assignment with preview
- Monthly voucher generation (`FV-YYYY-000001`) with duplicate prevention
- Fee collection with partial & multiple payments
- Student ledger & balance carry-forward
- Single-student previous / pending fees from the Students list
- Dashboard statistics & charts
- Reports center (students, fees, collection, discounts, class financial)
- Roles: Administrator / Accountant / Staff
- Audit logs, settings, backup & restore
- Automatic full database snapshot on every application launch, with a local Downloads destination
- Direct Google account sign-in and Drive backup uploads after one-time OAuth setup
- Validated database import with a safety copy, rollback, and fresh login
- Secure Electron: `contextIsolation`, no `nodeIntegration`, IPC + parameterized SQL

## Workflow

1. Create Academic Session  
2. Create Classes  
3. Add / Enroll Students  
4. Create Fee Structures (+ components)  
5. Optionally add Discounts  
6. Assign Fees to class  
7. Generate Monthly Vouchers  
8. Collect Payments  
9. View Ledger & Reports  

## Data Location

The SQLite database is stored in the Electron `userData` folder under `data/school.db`.

Automatic local backups are saved to `Downloads/School System Backups` by default. Change the folder, export a copy, configure Google Drive, or import a database in **Administration → Backup & Restore**. A page reload does not create another startup backup; a new application process does.

See [Backup and Google Drive setup](docs/backup-and-google-drive.md) for cloud setup, import behavior, and backup contents.

## Validation

```bash
npm test
```

Tests use temporary databases and mocked Google responses. They do not read or replace the live school database. Run `npm start` to preview development changes; installer generation is a separate explicit step.

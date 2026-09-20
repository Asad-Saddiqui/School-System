# Student & Fee Management System

Pure **Electron.js** desktop application (HTML / CSS / JS) with **SQLite** (`sql.js`) for offline student and fee management.

> Note: The prompt mentioned PostgreSQL (`password: root`), but the specification also requires an offline-capable desktop app and an SQLite schema. This build uses **SQLite via sql.js** (no native compile) with default admin password **`root`**.

## Quick Start

```bash
npm install
npm start
```

## Default Login

| Field    | Value  |
|----------|--------|
| Username | `admin` |
| Password | `root`  |

## Features

- Academic sessions & classes
- Students with auto IDs (`STU-000001`) and enrollment history
- Configurable fee structures & components (no hardcoded fees)
- Student discounts (fixed / percentage)
- Fee assignment with preview
- Monthly voucher generation (`FV-YYYY-000001`) with duplicate prevention
- Fee collection with partial & multiple payments
- Student ledger & balance carry-forward
- Dashboard statistics & charts
- Reports center (students, fees, collection, discounts, class financial)
- Roles: Administrator / Accountant / Staff
- Audit logs, settings, backup & restore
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

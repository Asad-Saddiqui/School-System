# School System — Student, Fee, Challan & Expense Management

An offline-first **Electron.js** desktop application (vanilla HTML / CSS / JS) backed by **SQLite** (`sql.js` WebAssembly) for managing academic sessions, classes, students, guardians, enrollments, configurable fee structures, student discounts, fee assignments, monthly fee vouchers, 3-part bank challans, payments, student ledgers, expenses, reports, audit logs, and local/Google Drive backups.

> **Documentation Scope:** This README documents the exact implemented behavior, end-to-end workflows, challan generation pipeline, and audited functional/technical gaps directly verified in the codebase. No code changes were implemented alongside this audit.

---

## Table of Contents

1. [Tech Stack & Security Architecture](#1-tech-stack--security-architecture)
2. [Quick Start, Packaging & Validation](#2-quick-start-packaging--validation)
3. [Data Location & Storage Model](#3-data-location--storage-model)
4. [Database Schema (20 Tables)](#4-database-schema-20-tables)
5. [End-to-End Business Workflows & Functionalities](#5-end-to-end-business-workflows--functionalities)
   - [5.1 Startup, Initial Setup & Demo Seeding](#51-startup-initial-setup--demo-seeding)
   - [5.2 Authentication, Recovery & Role Permissions (RBAC)](#52-authentication-recovery--role-permissions-rbac)
   - [5.3 Academic Sessions & Classes](#53-academic-sessions--classes)
   - [5.4 Students, Guardians & Enrollments / Promotions](#54-students-guardians--enrollments--promotions)
   - [5.5 Fee Structures, Components & Discounts](#55-fee-structures-components--discounts)
   - [5.6 Fee Assignment Process](#56-fee-assignment-process)
   - [5.7 Monthly Voucher Generation & Single-Student Pending Fees](#57-monthly-voucher-generation--single-student-pending-fees)
   - [5.8 Fee Collection, Bank Challan Verification & Student Ledger](#58-fee-collection-bank-challan-verification--student-ledger)
   - [5.9 Expenses, Dashboard & Reports Center](#59-expenses-dashboard--reports-center)
   - [5.10 Administration, Audit Logs, Backup & Google Drive](#510-administration-audit-logs-backup--google-drive)
6. [How Challan Generation Works (Step-by-Step)](#6-how-challan-generation-works-step-by-step)
7. [Verified Gaps, Bugs & Limitations](#7-verified-gaps-bugs--limitations)
8. [Project Structure](#8-project-structure)

---

## 1. Tech Stack & Security Architecture

- **Runtime / Framework:** Electron `^33.2.0` (`package.json`, `src/main/main.js`)
- **Database:** `sql.js` `^1.12.0` (in-memory SQLite persisted atomically to disk via `persist()` and `replaceFileSync()`)
- **Password & Answer Hashing:** `bcryptjs` `^2.4.3` (cost factor `10`)
- **Packaging:** `electron-builder` `^25.1.8` (Windows x64 NSIS installer & Portable executable; `sql.js/dist/**` unpacked from ASAR)
- **IPC & Renderer Isolation (`src/main/main.js`, `src/main/preload.js`, `src/renderer/index.html`):**
  - `contextIsolation: true`, `nodeIntegration: false`, `sandbox: false`
  - Frameless main window (`frame: false`, `titleBarStyle: 'hidden'`) with custom titlebar buttons
  - Strict Content-Security-Policy on main shell: `default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:;`
  - Single-instance lock (`app.requestSingleInstanceLock()`) so only one process owns the in-memory SQLite file at a time
  - All renderer-to-backend calls pass through `contextBridge.exposeInMainWorld('api', ...)` and `ipcMain.handle(...)` wrapped in `wrap()` returning `{ ok: true, data }` or `{ ok: false, error }` (`src/ipc/handlers.js`).

---

## 2. Quick Start, Packaging & Validation

### Run in Development

```bash
npm install
npm start
```

### Run Automated Tests

```bash
npm test
```

- Executes `node --test scripts/*.test.js` (`scripts/backup.test.js` and `scripts/google-drive.test.js` — 5 tests covering local/startup backups, DB validation/rollback, and PKCE Google Drive backup flows with temporary databases and mocked network/encryption).
- **Note:** `scripts/smoke-test.js` and `scripts/workflow-test.js` are standalone manual scripts not matched by `*.test.js` (see [Section 7.6](#76-testing--dead-code-gaps) regarding stale calls in `workflow-test.js`).

### Build Windows Installers

```bash
npm run dist       # NSIS installer + Portable exe in release/
npm run dist:dir   # Unpacked directory build
```

---

## 3. Data Location & Storage Model

- **Live SQLite Database:** `<Electron userData>/data/school.db` (on Windows typically `%APPDATA%\school-system\data\school.db`).
- **Atomic Persistence (`src/database/db.js`, `src/database/file-utils.js`):**
  - Single SQL statements (`Statement.run` / `exec`) schedule an asynchronous save (`100ms` debounce).
  - `db.transaction(fn)` runs `BEGIN` / `COMMIT` (or `ROLLBACK`) and immediately calls `persist()`.
  - `persist()` exports SQLite bytes, writes `<db>.pending-<pid>`, `fsyncSync`s, and atomically renames over `school.db` with retry backoff (`10, 20, 40, 80, 160 ms`) for Windows AV/OneDrive locks.
- **Uploaded Paid Challan Images:** `<userData>/challan-receipts/challan-<timestamp>.<ext>` (referenced by filename in `payments.challan_image`; **not embedded inside `.db` backup files**).
- **Backups:**
  - Startup & manual backups: `Downloads/School System Backups` (configurable; falls back to `<userData>/backups`).
  - Device backup config: `<userData>/backup-device.json`.
  - Encrypted Google OAuth credentials/tokens: `<userData>/google-drive-account.enc` (via Electron `safeStorage`).
  - See [Backup and Google Drive setup](docs/backup-and-google-drive.md) for backup details.

---

## 4. Database Schema (20 Tables)

Defined in `src/database/schema.sql` with `PRAGMA foreign_keys = ON` and additive migrations in `src/database/db.js` (`runMigrations()`):

| Domain | Table | Purpose & Key Constraints |
|---|---|---|
| **Auth** | `users` | Accounts (`Administrator`, `Accountant`, `Staff`), `Active`/`Inactive`, bcrypt `password_hash`, `recovery_question`, `recovery_answer_hash` |
| **Academic** | `academic_sessions` | Session years (`session_name` UNIQUE, `start_date`, `end_date`, `Active`/`Closed`) |
| **Academic** | `classes` | Classes scoped to `session_id` (`UNIQUE(session_id, class_code)`, `UNIQUE(session_id, class_name)`) |
| **Students** | `students` | Student master record (`student_code` UNIQUE, `student_name`, `father_name`, `admission_date`, `Active`/`Inactive`) |
| **Guardians** | `guardians` | Guardian profiles (`guardian_name`, `relation_to_student`, `phone`, `cnic`, `profession`, `Active`/`Inactive`) |
| **Guardians** | `student_guardians` | Links student to primary guardian (`UNIQUE(student_id)` — max 1 guardian per student, `ON DELETE CASCADE`) |
| **Enrollment** | `student_enrollments` | Session/class enrollment history (`UNIQUE(student_id, session_id)`, status: `Active`, `Promoted`, `Withdrawn`, `Completed`) |
| **Fees** | `fee_structures` | Named fee plans per `(session_id, class_id)` with `effective_date` and `Active`/`Inactive` status |
| **Fees** | `fee_components` | Line items under a structure (`amount >= 0`, `frequency`: `Monthly`, `Quarterly`, `Half-Yearly`, `Yearly`, `One-Time`) |
| **Fees** | `student_discounts` | Student concession per `session_id` (`Fixed` or `Percentage`, `discount_value >= 0`, `Active`/`Inactive`) |
| **Fees** | `fee_assignments` | Batch header linking `(session_id, class_id, fee_structure_id, effective_date, assigned_by)` |
| **Fees** | `fee_assignment_items` | Per-student snapshot (`gross_fee`, `discount_amount`, `net_fee`, `UNIQUE(fee_assignment_id, student_id)`) |
| **Billing** | `fee_vouchers` | Monthly/pending bills (`voucher_number` UNIQUE, `UNIQUE(student_id, fee_month, fee_year, session_id)`, `previous_balance`, `current_fee`, `discount`, `late_fee`, `other_charges`, `total_payable`, `paid_amount`, `remaining_balance`, status: `Unpaid`, `Partially Paid`, `Paid`, `Overdue`, `Cancelled`) |
| **Billing** | `fee_voucher_items` | Snapshot of fee items (`component_name`, `amount`, `frequency`) on a voucher |
| **Collection** | `payments` | Payment transactions (`amount > 0`, method: `Cash`, `Bank`, `Online Transfer`, `Cheque`, `Other`, optional `challan_image` filename) |
| **Expenses** | `expenses` | Operating costs (`amount > 0`, `expense_date`, `payment_method`, status: `Recorded`/`Voided`, `created_by`, `updated_by`) |
| **Ledger** | `student_ledger` | Chronological student financial entries (`debit`, `credit`, running `balance`, `reference_type`, `reference_id`) |
| **System** | `audit_logs` | Action history (`user_id`, `username`, `action`, `module`, `record_id`, `old_value`, `new_value` JSON) |
| **System** | `settings` | Key/value institute, financial, and setup configuration |
| **System** | `sequences` | Sequence table (`name`, `value`) — defined in schema and cleared in `clearTestData`, currently unused by ID generators |

---

## 5. End-to-End Business Workflows & Functionalities

Standard operational order (`README` / `Pages.guide`):

```text
Initial Setup -> Sessions -> Classes -> Students & Guardians -> Fee Structures & Components
    -> Student Discounts (optional) -> Fee Assignment (Preview & Confirm)
    -> Monthly Vouchers (Preview & Generate) -> Print / PDF 3-Part Challans
    -> Collect Fee / Bank Verify -> Student Ledger & Reports -> Expenses & Backups
```

### 5.1 Startup, Initial Setup & Demo Seeding

1. **Splash & Boot (`src/main/main.js`, `src/renderer/js/app.js`):**
   - Opens frameless window (`1400×900`, maximized), initializes `sql.js`, runs `runMigrations()` and `seedDefaults()`, initializes Google Drive service, starts non-blocking `backup.startupBackup()`, and displays a ~3.5s animated splash screen.
   - Calls `setup.status()` (`src/services/setup.js`). `needsSetup()` returns `true` if `users` is empty or `settings.setup_completed !== '1'`.
2. **First-Time Initial Setup (`Pages` / `#setup-screen`):**
   - **Step 1 (Institute):** Institute Name (required), Short Code, Phone, Address.
   - **Step 2 (Admin & Recovery):** Admin Full Name, Username, Password (min 4 chars), Confirm Password, Recovery Question (5 fixed options), Recovery Answer (normalized lowercase/collapsed spaces, bcrypt-hashed), and optional **"Load sample students & fee data"** checkbox.
   - Completing setup creates the first `Administrator`, writes settings (`setup_completed = '1'`), signs the admin in, and if sample data was requested, runs `seedDemoData(true)` + `seedArrearsSample(true)` (creating `accountant` / `acct123`, `staff` / `staff123`, 2 sessions, 6 classes, 10 students `STU-000001`–`STU-000010`, fee structures, discounts, assignments, Sep 2026 vouchers, and Jul/Aug 2026 sample arrears).

### 5.2 Authentication, Recovery & Role Permissions (RBAC)

- **Sign In (`auth.login`):** Checks `username` + `status = 'Active'` + `bcrypt.compareSync(password, password_hash)`. Sets in-memory `currentUser` in `src/services/helpers.js` (sessions do not persist across full Electron restarts).
- **Password Recovery (`setup.getRecoveryQuestion`, `setup.resetPasswordWithRecovery`):**
  - Enter `username` -> displays user's `recovery_question` (or prompts for `MASTER_RECOVERY_KEY`, default `'ats2723'` or `process.env.RECOVERY_MASTER_KEY`, if no recovery question is set). Either the valid recovery answer or the master key resets the password.
- **Username Recovery (`setup.getRecoveryQuestionByName`, `setup.lookupUsername`):**
  - Enter `fullName` (case-insensitive) -> displays recovery question (or master key prompt) -> verifies answer or master key -> displays matching active username(s) and pre-fills the login form.
- **UI Navigation Matrix (`src/renderer/js/app.js` `NAV`):**

| Section / Tab | Administrator | Accountant | Staff |
|---|---|---|---|
| **Dashboard** | Full (+ Expenses cards/chart) | Full (+ Expenses cards/chart) | Partial (Expenses hidden) |
| **Academic** (Sessions, Classes) | Yes | Hidden | Yes |
| **Students** (Students, Guardians) | Yes (+ Add Pending Fee) | Yes (+ Add Pending Fee) | Yes (no Add Pending Fee) |
| **Students -> Enrollment** | Yes | Hidden | Yes |
| **Fees** (Structures, Discounts, Assignment, Vouchers) | Yes | Yes | Hidden (but see Gaps!) |
| **Collection** (Collect Fee, Payments, Expenses, Ledger) | Yes | Yes | Hidden |
| **Reports** | Yes | Yes | Yes |
| **User Guide** | Yes | Yes | Yes |
| **Administration** (Users, Settings, Audit, Backup) | Yes | Hidden | Hidden |

### 5.3 Academic Sessions & Classes

- **Sessions (`src/services/sessions.js`, `src/renderer/js/pages/sessions.js`):**
  - Create/edit academic years (`session_name`, `start_date`, `end_date`, `status`).
  - Only one session should be `Active`: creating an `Active` session, editing a session to `Active`, or clicking **Set Active** automatically marks all other `Active` sessions as `Closed`.
  - Lists class count and active enrollment count per session.
- **Classes (`src/services/classes.js`, `src/renderer/js/pages/sessions.js`):**
  - Create/edit classes (`class_name`, `class_code`, `session_id`, `status`).
  - **Details Modal (`classes.details(id)`):** Displays active enrolled students in the class alongside their latest `fee_assignment_items` (`fee`, `discount`, `net_fee`) and cumulative non-cancelled voucher `paid` and `outstanding` amounts.

### 5.4 Students, Guardians & Enrollments / Promotions

- **Students (`src/services/students.js`, `src/renderer/js/pages/students.js`):**
  - **Auto-ID (`students.nextId()`):** Queries last `student_code` matching `student_id_prefix` (`STU-`), increments trailing digits, zero-pads to 6 digits (`STU-000001`).
  - **Creation (`students.create`):** Single transaction that:
    1. Inserts into `students` (personal & contact details).
    2. Inserts an `Active` row in `student_enrollments` for the chosen `(session_id, class_id)` with `enrollment_date = admission_date`.
    3. Links or creates a guardian via `guardians.setStudentGuardian(studentId, guardianInput)`.
  - **Update (`students.update`):** Updates `students` fields, updates `class_id` on the active enrollment *only if* `session_id` matches the existing active enrollment, and calls `guardians.setStudentGuardian(...)`.
  - **Search & Export:** Filters by free text (`q`: code, name, father, phone), `session_id`, `class_id`, `status`; exports `students.csv`.
  - **Actions on Students Page:**
    - `Edit` student modal (4 tabs: Personal, Contact, Academic, Guardian).
    - `Add Previous / Pending Fee` (visible when `App.canManageFees()`, i.e., Admin/Accountant).
    - `Generate Active Challans` (top header button; previews, generates, and optionally prints batch challans).
- **Guardians (`src/services/guardians.js`, `src/renderer/js/pages/students.js`):**
  - Dedicated Guardians directory (`list`, `create`, `update`, `get`).
  - Clicking **Students** on a guardian opens a modal showing all linked children and a **Print Combined Challan** button for a chosen month/year (`Challan.combineForGuardian()`).
- **Enrollments & Promotion (`src/services/enrollments.js`, `src/renderer/js/pages/students.js`):**
  - **Enroll:** Marks any prior `Active` enrollment in *other* sessions as `Completed`, then inserts an `Active` enrollment in the target `(session_id, class_id)`.
  - **Promote:** Marks all current `Active` enrollments of the student as `Promoted`, then inserts a new `Active` enrollment in `(new_session_id, new_class_id)`.
  - **History:** Displays chronological enrollment trail across sessions (`Promoted`, `Completed`, `Withdrawn`, `Active`).

### 5.5 Fee Structures, Components & Discounts

- **Fee Structures (`src/services/fees.js`, `src/renderer/js/pages/fee-structures.js`):**
  - Structures are tied to `(session_id, class_id)` with `name`, `effective_date`, `status`.
  - Components under a structure define `component_name`, `amount`, `frequency` (`Monthly`, `Quarterly`, `Half-Yearly`, `Yearly`, `One-Time`), `effective_date`, `status`.
  - Structure list displays `total_amount` (sum of *all* active components regardless of frequency).
  - Managing a structure modal shows both `monthly_total` (only `Monthly` active components) and `total_amount`, and supports adding/removing components.
- **Student Discounts (`src/services/fees.js`, `src/renderer/js/pages/discounts.js`):**
  - Individual discounts tied to `(student_id, session_id)` as `Fixed` amount or `Percentage` (`<= 100`), with `effective_date`, `reason`, `status`.
  - `getActiveDiscount(studentId, sessionId)` picks the single most recent `Active` discount (`ORDER BY effective_date DESC, id DESC LIMIT 1`).
  - `computeDiscount(gross, type, value)` (`src/services/calculations.js`) computes fixed or percentage discount, capped at `gross`.

### 5.6 Fee Assignment Process

Implemented in `src/services/fees.js` (`previewAssignment`, `assignFees`, `listAssignments`) and `src/renderer/js/pages/discounts.js` (`Pages['fee-assignment']`):

1. User selects **Session**, **Class**, **Fee Structure** (Active structures for that class/session), and **Effective Date**.
2. Clicking **Preview** calls `fees.previewAssignment`:
   - Computes `gross = monthlyFeeFromComponents(structure.components)` — **sums ONLY Active components where `frequency === 'Monthly'`** (`calculations.js:72-85`).
   - Loads all students with `student_enrollments.status = 'Active'` AND `students.status = 'Active'` for `(session_id, class_id)`.
   - For each student, resolves `getActiveDiscount(st.id, session_id)`, computes `discount_amount`, and computes `net_fee = max(0, gross - discount_amount)`.
   - Returns student rows + aggregate totals (`students_found`, `total_gross`, `total_discounts`, `total_net`).
3. Clicking **Confirm Assignment** calls `fees.assignFees`:
   - Re-runs `previewAssignment` inside a transaction.
   - Fails if `students_found === 0`.
   - Inserts a new immutable snapshot into `fee_assignments` and per-student rows into `fee_assignment_items`.
   - Historical assignments are never overwritten; subsequent processes read the latest assignment (`ORDER BY fa.effective_date DESC, fa.id DESC LIMIT 1`).

### 5.7 Monthly Voucher Generation & Single-Student Pending Fees

Implemented in `src/services/vouchers.js` and `src/renderer/js/pages/discounts.js` (`Pages.vouchers`) / `students.js`:

- **Monthly Batch Preview (`vouchers.previewGenerate`):**
  1. Finds active students actively enrolled in `(session_id, class_id)`.
  2. Checks if a non-cancelled voucher already exists for `(student_id, fee_month, fee_year, session_id)`. If yes, increments `already_generated` and skips.
  3. Calls `getLatestAssignmentItem(st.id, class_id)`. **If no fee assignment exists for that student in that class, silently skips the student.**
  4. Calls `getPreviousOutstanding(st.id, session_id, month, year)`: if `settings.carry_forward_balance === 'true'`, sums `remaining_balance` from all prior non-cancelled vouchers in the **same `session_id`** where `(fee_year < year OR (fee_year = year AND fee_month < month))`.
  5. Sets `currentFee = assignment.net_fee`, `discount = assignment.discount_amount`, `totalPayable = currentFee + previousBalance`.
- **Monthly Batch Generation (`vouchers.generate`):**
  - Runs in a transaction:
    - Generates sequential `voucher_number` (`<voucher_prefix><year>-<6-digit seq>`, e.g., `FV-2026-000001`).
    - Sets status via `determineVoucherStatus()` (`Unpaid` or `Overdue` if `due_date < today`).
    - Inserts `fee_vouchers` row (`paid_amount = 0`, `remaining_balance = total_payable`, `late_fee = 0`, `other_charges = 0`).
    - Inserts **Active + `Monthly`** components from the assigned structure into `fee_voucher_items`.
    - Appends a `debit` entry to `student_ledger` for `row.current_fee` (the new month's net fee, not including `previous_balance`).
- **Single-Student Pending Fee (`vouchers.addPending`):**
  - Admin/Accountant only. Requires student to have an enrollment in the chosen `session_id` (any status).
  - Creates a standalone voucher with 1 item (`'Previous / Pending Fee'`, `frequency = 'Monthly'`), `current_fee = total_payable = remaining_balance = amount`, `previous_balance = 0`, and writes a debit to `student_ledger`.

### 5.8 Fee Collection, Bank Challan Verification & Student Ledger

- **Collect Fee (`payments.collect` in `src/services/payments.js`, `Pages.collection`):**
  - Search active/non-cancelled vouchers (`LIMIT 100`) by voucher #, student code, name, or phone.
  - Supports **full or partial payments** via `Cash`, `Bank`, `Online Transfer`, `Cheque`, `Other`.
  - Rejects payments on `Cancelled` vouchers, `amount <= 0`, or `amount > remaining` (unless `settings.allow_overpayment === 'true'`).
  - Inside a transaction: inserts `payments` row, recomputes `paid_amount`, `remaining_balance = max(0, total_payable - newPaid)`, and `status` (`Paid`, `Partially Paid`, or `Overdue`), updates `fee_vouchers`, and appends a `credit` entry to `student_ledger`.
- **Bank Challan Verification (`payments.verifyBankChallan` + IPC `payments:pickChallanImage`):**
  - User uploads a JPG/PNG/WEBP image of the bank-stamped deposit slip -> copied to `<userData>/challan-receipts/challan-<ts>.<ext>`.
  - Clicking **Verify & Mark Paid** calls `verifyBankChallan()`, which delegates to `collect()` for the **entire `remaining` balance** using method `'Bank'`.
- **Payments History (`Pages.payments`):** Filter by date range and payment method, view attached challan images, export CSV.
- **Student Ledger (`src/services/ledger.js`, `Pages.ledger`):** Shows chronological `student_ledger` debit/credit rows and a top summary calculated from `fee_vouchers`.

### 5.9 Expenses, Dashboard & Reports Center

- **Expenses (`src/services/expenses.js`, `Pages.expenses`):** Admin & Accountant only. Create, edit (`Recorded` only), or void (`Voided`, retained in audit logs, excluded from totals), filter, and export CSV.
- **Dashboard (`src/services/dashboard.js`, `Pages.dashboard`):**
  - Shows all-time financial metrics (`total_billed`, `total_collected`, `total_outstanding`, `total_discounts`, plus `total_expenses` & `collected_after_expenses` for Admin/Accountant).
  - Student counts (`total`, `active`, `inactive`, `new_admissions` this month).
  - 4–5 charts: `Students per Class`, `Monthly Fee Collection`, `Paid vs Outstanding`, `Class-Wise Fee Collection`, and `Monthly Expenses`.
- **Reports Center (`src/services/reports.js`, `Pages.reports`):**
  - **Student Reports:** `by_class`, `by_session`, `active`, `inactive`, `new_admissions`, `enrollment_history`.
  - **Fee Reports:** `monthly`, `class_wise`, `student_fee`.
  - **Collection Reports:** `daily` (pivoted by payment method), `payment_method`.
  - **Other:** `discount` (Active student discounts joined to latest class assignment), `class_fin` (Class Financial Dashboard).
  - Supports CSV export (`report.csv`).

### 5.10 Administration, Audit Logs, Backup & Google Drive

- **Users (`auth.js`, `Pages.users`):** Admin creates/edits users (`Administrator`, `Accountant`, `Staff`, `Active`/`Inactive`).
- **Settings (`settings.js`, `Pages.settings`):** Institute profile, currency, ID prefixes, `carry_forward_balance`, `allow_overpayment`, bank details (for challans), `late_fee_enabled` / `late_fee_amount`, plus logged-in admin password & recovery Q&A update.
- **Audit Logs (`settings.listAudit`, `Pages.audit`):** Filterable log of user actions (latest 500 rows).
- **Backup & Restore (`backup.js`, `google-drive.js`, `Pages.backup`):**
  - Automatic startup `.db` snapshot + manual `Back up now` + `Export database` + optional secondary/synced folder + Google Drive OAuth PKCE upload.
  - `Import database`: validates SQLite magic header, `PRAGMA integrity_check`, schema/columns (allowing additive migrations), `PRAGMA foreign_key_check`, and active admin presence; saves a `before-import` safety copy; replaces DB; logs out current user; rolls back automatically on failure.
  - `Remove all test data` (`clearTestData`): wipes all operational tables, audit logs, sequences, non-admin users, and `challan-receipts` images while preserving Administrator accounts and `settings` (requires typing `DELETE DATA` + master key).

---

## 6. How Challan Generation Works (Step-by-Step)

Challan generation is a 4-stage pipeline spanning the UI, backend service, client HTML builder, and Electron main process:

### Step 1: UI Entry Points

1. **Monthly Vouchers (`Pages.vouchers`):**
   - Row button **Print Challan** -> `Challan.printByVoucherId(voucherId)`
   - Toolbar **Print Challans** -> `Challan.printBatch({ session_id, class_id, month, year })`
   - Post-generation confirmation prompt -> `Challan.printBatch(...)`
2. **Students Page (`Pages.students`):**
   - Header **Generate Active Challans** -> previews & generates vouchers, then prompts to call `Challan.printBatch(...)`
3. **Collect Fee (`Pages.collection`):**
   - Row **Challan** button or modal **Print Challan** -> `Challan.printByVoucherId(voucherId)`
4. **Guardians Page (`Pages.guardians`):**
   - **Students -> Print Combined Challan** -> fetches each linked student's vouchers for selected month/year, calls `vouchers.challan` for each, merges them with `Challan.combineForGuardian(challans, guardian)`, and prints a single consolidated 3-part challan.

### Step 2: Backend Challan Calculation (`vouchers.getChallan(voucherId)` in `src/services/vouchers.js`)

For a given `voucherId`:

1. Loads voucher + `fee_voucher_items` + `payments` via `vouchers.get(voucherId)`.
2. Queries **live prior arrears** in the **same `session_id`** (`status != 'Cancelled'`, `id != v.id`, `(fee_year < v.fee_year OR (fee_year = v.fee_year AND fee_month < v.fee_month))`, `remaining_balance > 0.009`) to construct the `arrears[]` month-by-month breakdown.
3. Computes `arrearAmount`:
   - If live prior arrears > 0, uses `sum(arrears)`.
   - Otherwise falls back to stored `v.previous_balance`.
4. Computes fee particulars:
   - `monthlyFee` = sum of `Monthly` items in `fee_voucher_items` (fallback `v.current_fee + v.discount`).
   - `annualFee` = sum of `Yearly`, `Half-Yearly`, `Quarterly`, `One-Time` items in `fee_voucher_items`.
   - `discount` = `v.discount`.
   - `currentNet` = `Number(v.current_fee) || Math.max(0, monthlyFee - discount)`.
   - `currentRemaining` = `max(0, currentNet - Number(v.paid_amount || 0))`.
   - `payable` = `currentRemaining + arrearAmount`.
5. Computes late fee from `settings`:
   - If `late_fee_enabled === 'true'`, `lateFee = Number(settings.late_fee_amount) || 0`, else `0`.
   - `afterLate = payable + lateFee`.
6. Generates challan display numbers:
   - `challanNo = String(100000 + Number(v.id))` (e.g., voucher ID `1` -> `100001`).
   - `challanRef = ${challanNo}-${MON}${YY}` (e.g., `100001-SEP26`).
7. Formats `total_words` in South Asian numbering (`CRORE`, `LAKH`, `THOUSAND`) and attaches `school` + bank fields from `settings`.

### Step 3: 3-Part HTML Rendering (`src/renderer/js/challan.js`)

- `Challan.documentHtml(challans)` generates a self-contained HTML string with inline print CSS (`A4 landscape`, 3-column grid separated by dashed cut lines):
  - **PART-01:** `INSTITUTE COPY`
  - **PART-02:** `STUDENT COPY`
  - **PART-03:** `BANK COPY`
- Each copy contains:
  - Top dark banner (`challan_ref`, Copy Label, `#challan_badge`)
  - Masthead (Institute Name, Address, Reg No, Phone 1 & 2)
  - Bank Box (Bank Name, Branch, Account Title, Account Number)
  - Student Details table (or `Linked Students` summary table for combined guardian challans)
  - Highlighted `DUE DATE` banner (`DD-MMM-YYYY`)
  - Fee Particulars table (`Monthly Tuition Fee`, `Discount / Concession`, `Annual / Examination Fee`, `Previous Arrears Balance`, `Payable within Due Date`, `Late Fee Surcharge`)
  - Arrears Breakdown table (`Month`, `Status`, `Arrear Amount`)
  - Total Payable box + amount in words (`RUPEES ... ONLY`)
  - Signature block (`Bank Stamp`, `Cashier / Teller`, `Authorized Officer`) + copy-specific legal footnote
- Screen-only toolbar provides **Print Challan (A4 Landscape)** (`window.print()`) and **Download PDF** (`window.api.challan.savePdf`).
- **Note on static files in `src/renderer/challan/`:** `preview.html`, `challan.css`, and `code.html` are static prototype/design templates only and are **not used at runtime**.

### Step 4: Native Window, Print & PDF (`src/main/main.js`)

- **`challan:open(html)`:** Writes `<userData>/temp/fee-challan-<ts>.html`, opens a dedicated `BrowserWindow` (`1400×920`, with `preload.js` attached so the PDF button inside the window works), and unlinks the temp file when closed. If IPC fails, `challan.js` falls back to an in-app fullscreen `<iframe>` overlay (`showInAppPreview`).
- **`challan:savePdf(html)`:** Loads HTML into a hidden `BrowserWindow`, waits `400ms`, prints to A4 landscape PDF (`printToPDF`), opens a native Save dialog, and writes the `.pdf` file.
- **`challan:printSilent(html)`:** Registered in `main.js` and `preload.js` (`window.api.challan.print`), though `challan.js` currently calls browser `window.print()` instead.

---

## 7. Verified Gaps, Bugs & Limitations

Every item below was observed directly in the source files listed.

### 7.1 Critical Accounting, Fee & Voucher Gaps

1. **Non-Monthly Fee Components Are Ignored Everywhere in Billing (`src/services/fees.js`, `src/services/calculations.js`, `src/services/vouchers.js`):**
   - Fee Structures allow adding `Quarterly`, `Half-Yearly`, `Yearly`, and `One-Time` components (e.g., Admission Fee, Annual Exam Fee), and the Fee Structures table and Fee Assignment dropdown display `total_amount` including them.
   - However, `fees.previewAssignment()` calls `monthlyFeeFromComponents(structure.components)` (`sumComponents(components, true)`), and `vouchers.generate()` filters `x.frequency === 'Monthly'`. Non-Monthly fees are **never** assigned, never billed in vouchers, and never populated into `fee_voucher_items`, leaving `"Annual / Examination Fee"` on every printed challan permanently at `0`.
2. **Carried-Forward Arrears Double-Counting & Unsynchronized Balances (`src/services/vouchers.js`, `src/services/payments.js`, `src/services/dashboard.js`, `src/services/reports.js`, `src/services/ledger.js`):**
   - When `carry_forward_balance` is enabled, generating Month B's voucher copies Month A's `remaining_balance` into Month B's `previous_balance` and `total_payable`.
   - **Problem 1 (Payment does not settle prior vouchers):** Paying Month B in full (`payments.collect`) marks Month B `Paid`, **leaving Month A `Unpaid`/`Overdue` with its original `remaining_balance` intact**.
   - **Problem 2 (Stale newer vouchers):** Paying Month A later does **not** reduce Month B's stored `previous_balance` / `total_payable` / `remaining_balance`. Month B's `Collect Fee` modal still demands the old carried-forward total while `getChallan()` dynamically queries live unpaid prior months and prints a different amount.
   - **Problem 3 (Double-counted metrics):** `dashboard.stats()`, `reports.feeReports`, `reports.classFinancial`, and `ledger.getLedger().summary` sum `total_payable` and `remaining_balance` across all vouchers, counting carried-forward arrears multiple times. Meanwhile `student_ledger` rows only debit `current_fee`, causing `ledger.summary.outstanding` to diverge from the final `student_ledger.balance`.
3. **Challan Payable Miscalculation on Partial Payment with Arrears (`src/services/vouchers.js:409-415`):**
   - `getChallan()` computes `currentRemaining = max(0, currentNet - v.paid_amount)` and adds `arrearAmount` (sum of prior unpaid vouchers). If a student makes a partial payment on the current month's voucher that exceeds `currentNet` (e.g., paying off current fee plus part of arrears), `currentRemaining` clamps to `0` while prior vouchers remain unchanged — causing the printed challan to show an incorrect `payable` larger than `v.remaining_balance`.
   - Also `Number(v.current_fee) || Math.max(0, monthlyFee - discount)` treats a `0` net fee (100% discount) as falsy.
4. **Cancelled Voucher Blocks Regeneration Forever (`src/database/schema.sql:172`, `src/services/vouchers.js:73-77, 306-318`):**
   - `fee_vouchers` defines `UNIQUE(student_id, fee_month, fee_year, session_id)` across all statuses.
   - `vouchers.previewGenerate()` ignores cancelled vouchers (`AND status != 'Cancelled'`), so after cancelling a voucher, `previewGenerate()` lists the student as eligible again, and `vouchers.generate()` throws a SQLite `UNIQUE` constraint error when inserting. (`vouchers.addPending()` also fails on cancelled vouchers because it checks without filtering status).
   - Additionally, `vouchers.cancel()` (`src/services/vouchers.js:306`) is **not exposed in any UI button**, and cancelling a voucher does **not** insert a reversing credit entry into `student_ledger`!
5. **Late Fee Is Display-Only (`src/services/vouchers.js:416-419`, `src/services/payments.js`):**
   - `settings.late_fee_enabled` and `late_fee_amount` only print on the Challan (`Late Fee Surcharge` / `after_late`). Neither `vouchers.generate()`, `payments.collect()`, nor `payments.verifyBankChallan()` ever adds or collects `late_fee` or `other_charges` (both columns stay `0` in the database).
6. **Cross-Session Arrears Are Not Carried Forward (`src/services/vouchers.js:37-48, 376-383`):**
   - `getPreviousOutstanding()` and `getChallan()` filter by `AND session_id = ?`. Unpaid balances from a previous closed academic session do not carry into the new session after promotion.
7. **Mid-Term Students Skipped Silently & `effective_date` Ignored (`src/services/vouchers.js:26-35, 84-85`):**
   - Students admitted/enrolled after a class's Fee Assignment is created have no `fee_assignment_items` row; `vouchers.previewGenerate()` silently skips them with no warning message, and there is no individual-student fee assignment UI (re-running class assignment inserts a duplicate batch for all students).
   - `getLatestAssignmentItem()` orders by `effective_date DESC, id DESC` without checking whether `effective_date` is on or before the target voucher month, so a future-dated fee assignment immediately affects earlier months' voucher generation.
8. **No Payment Reversal / Void / Edit (`src/services/payments.js`):**
   - Mistaken payments cannot be voided, edited, or reversed in either backend or UI (even though `vouchers.cancel()` throws `"Reverse payments first"`).

### 7.2 Challan-Specific Gaps

1. **No Itemized Component Breakdown on Challan (`src/renderer/js/challan.js:138-141`):**
   - `fee_voucher_items` records individual lines (`Tuition Fee`, `Lab Fee`, `Transport`), yet the printed challan hardcodes a single aggregated row labeled `"Monthly Tuition Fee"` instead of listing the stored components.
2. **Guardian Combined Challan Bugs (`src/renderer/js/pages/students.js:440-515`, `src/renderer/js/challan.js:397-461`):**
   - The `#g-due` date input in the Guardian Linked Students modal is **never read** when printing the combined challan.
   - `Pages.guardians` calls `vouchers.list({ student_id, month, year })` **without excluding `status = 'Cancelled'`**, so cancelled vouchers can be merged into a combined challan.
   - `Challan.combineForGuardian()` sums `late_fee` per child (multiplying the flat late fee by number of children), clears `total_words` to `''`, and assumes all vouchers share the same month/year.
3. **Single Challan Print Ignores Cancelled Status (`src/services/vouchers.js:370`):**
   - `getChallanBatch()` filters out `Cancelled` vouchers, but `getChallan(voucherId)` renders a cancelled voucher without error or `"CANCELLED"` watermark.

### 7.3 Student, Guardian & Enrollment Gaps

1. **`students.update()` Is Non-Transactional & Drops Session Changes (`src/services/students.js:171-224`):**
   - Unlike `students.create()`, `students.update()` has no `db.transaction(...)` wrapper.
   - Changing the **Session** dropdown when editing a student silently does nothing (`if (active && Number(active.session_id) === Number(data.session_id))`), yet shows `"Student saved"`.
   - Marking a student `Inactive` does not update their `Active` row in `student_enrollments`, causing `classes.list`, `classes.details`, `dashboard.charts().students_per_class`, and `reports.studentReports('by_class')` (which filter `e.status = 'Active'` without `st.status = 'Active'`) to still count inactive students in class totals.
2. **Guardian Name Collision Overwrites Existing Guardian Data (`src/services/guardians.js:136-197`):**
   - When adding/editing a student without selecting an existing guardian (`guardian_id` is empty), `setStudentGuardian()` looks up `WHERE guardian_name = ? ORDER BY id DESC LIMIT 1` and **silently reuses and overwrites** that existing guardian's `phone`, `cnic`, `address`, `profession`, and `email` if two distinct parents share the same name.
   - Additionally, `Pages.students` (`openForm` line 126) only loads `Active` guardians into the dropdown; editing a student whose linked guardian is `Inactive` causes `fillGuardianFields()` to reset all guardian inputs to blank on modal open.
3. **Enrollments & Promotion Limitations (`src/services/enrollments.js`, `src/renderer/js/pages/students.js`):**
   - Promotion works one student at a time (no bulk class-to-class promotion).
   - Backend `enrollments.create` / `promote` do not verify that `student.status === 'Active'` or that `class_id` belongs to the selected `session_id`.
   - No UI/service action exists to transfer a student between classes in the same session (`UNIQUE(student_id, session_id)` blocks creating another enrollment) or mark an enrollment `Withdrawn`.

### 7.4 Security, RBAC & Data Safety Gaps

1. **Master Key Leaked in Error Message (`src/services/backup.js:425`):**
   - Entering an invalid master key in `Danger zone: remove test data` throws `'Master key galat hai. Sahi key: ats2723'`, exposing the hardcoded fallback `MASTER_KEY` directly in the UI.
2. **RBAC Enforced Only in UI for Core Financial & Student Operations (`src/services/helpers.js`, `src/services/*.js`, `src/renderer/js/pages/students.js`):**
   - `canAccess(module)` in `helpers.js` is never called anywhere.
   - Backend functions in `sessions.js`, `classes.js`, `students.js`, `guardians.js`, `enrollments.js`, `fees.js`, `vouchers.js` (`previewGenerate`, `generate`, `cancel`, `list`, `getChallan`), `payments.js`, `ledger.js`, and `reports.js` only check `requireAuth()`, not `requireRole(...)`.
   - In the UI, the **Generate Active Challans** button on `Pages.students` is **not gated** by `App.canManageFees()`, allowing `Staff` users to generate monthly fee vouchers directly from the Students screen.
3. **Self-Lockout & Password/Recovery Gaps for Non-Admins (`src/services/auth.js`, `src/renderer/js/pages/reports.js`):**
   - `auth.deactivateUser()` prevents self-deactivation, but `auth.updateUser()` allows an Administrator to mark themselves `Inactive` or downgrade their own role.
   - Password change (`auth.changePassword`) and recovery Q&A setup (`setup.updateRecovery`) are only surfaced inside `Administration -> Settings`, which is inaccessible to `Accountant` and `Staff` users. Users created in `Administration -> Users` start with `NULL` recovery Q&A.
4. **Unexpected Auto-Seeding After Setup Without Sample Data (`src/database/db.js:176-189`, `src/services/setup.js:134-137`):**
   - If the admin completes Initial Setup with **"Load sample students & fee data"** unchecked, `completeSetup()` does not set `demo_data_seeded = '1'` or `arrears_sample_seeded = '1'`. On the next app restart, `initDatabase()` sees `setup_completed === '1'` and automatically injects demo users (`accountant`, `staff`), sessions, classes, students, and sample arrears if `students` is still empty.
5. **`Generate Active Challans` Fails When Class Filter Is "All" (`src/renderer/js/pages/students.js:326-342`):**
   - The Students page allows selecting a Session while keeping `Class = All`, which passes `class_id: undefined` to `vouchers.previewGenerate` and immediately fails with `'Session, class, month, year and due date are required'`.

### 7.5 UI, Reporting & Consistency Gaps

1. **Exposed Backend APIs Missing UI Controls:**
   - `fees.updateStructure`, `fees.updateComponent`, `fees.updateDiscount`, `auth.deactivateUser`, `vouchers.cancel`, and `window.api.challan.print` (`challan:printSilent`) are wired through `ipc/handlers.js` and `preload.js` but have no UI triggers.
   - `fee_structures` manage modal does not refresh the header totals (`Monthly: ... · Total: ...`) when adding/removing components until reopened.
   - `fee-assignment` UI hides the `notes` field and provides no view of individual `fee_assignment_items` in the `Previous Assignments` table.
2. **Reports Center Gaps (`src/services/reports.js`, `src/renderer/js/pages/reports.js`):**
   - No Expense Report / Income vs. Expense report (even though Expenses exist on Dashboard).
   - No Overdue / Defaulters aging report and no printable/PDF view for reports (CSV only).
   - All 8 filter inputs stay visible regardless of report type, even when ignored by the selected query (e.g., `stu:active`, `stu:inactive`, `class_fin`).
   - `discountReport()` joins `fee_assignment_items` instead of computing live structure amounts, showing `0` if a discount was added after the last class fee assignment.
3. **Audit Log & Settings UX (`src/renderer/js/pages/reports.js`):**
   - Audit Logs table omits `old_value` and `new_value` JSON payloads and does not expose the backend `module` filter.
   - Updating `school_name` or `school_short_code` in Settings does not refresh the titlebar/sidebar brand text until app reload (`loadSchoolProfile()` is not re-called).
   - Error/prompt messages mix English and Roman Urdu (`src/services/backup.js:422,425`, `src/renderer/js/pages/discounts.js:216`), and `Pages.guide` contains stale claims (e.g., stating non-admin users can change passwords in Settings).
4. **Backup Retention & Receipt Images (`src/services/backup.js`):**
   - Startup `.db` snapshots are never auto-pruned.
   - `challan-receipts/` images are stored outside `.db` and must be copied manually when migrating devices.

### 7.6 Testing & Dead-Code Gaps

- **Dead Code:** `helpers.canAccess()` (`src/services/helpers.js:26`) and `helpers.nextSequence()` (`src/services/helpers.js:73`) are unused (`sequences` table is never incremented).
- **Outdated Manual Test Script (`scripts/workflow-test.js`):** Still attempts `auth.login({ username: 'admin', password: 'root' })` (no longer auto-seeded) and `students.create(...)` without mandatory `guardian_name`, so it fails against the current services.
- **No Automated Tests for Core Fee/Voucher/Ledger/Challan Math:** Only `backup.test.js` and `google-drive.test.js` run under `npm test`.

---

## 8. Project Structure

```text
school_system/
├── package.json
├── README.md
├── docs/
│   └── backup-and-google-drive.md
├── scripts/
│   ├── after-pack.js
│   ├── backup.test.js
│   ├── google-drive.test.js
│   ├── prepare-icons.js
│   ├── smoke-test.js
│   └── workflow-test.js
└── src/
    ├── database/
    │   ├── db.js                  # sql.js init, atomic persist, migrations, demo seeders
    │   ├── file-utils.js          # Windows-safe atomic rename retry helper
    │   └── schema.sql             # 20-table SQLite schema + indexes
    ├── ipc/
    │   └── handlers.js            # All IPC channel registrations
    ├── main/
    │   ├── main.js                # Electron BrowserWindow, single-instance, challan open/PDF/print
    │   └── preload.js             # contextBridge window.api surface
    ├── services/
    │   ├── auth.js                # Login, logout, password change, user CRUD
    │   ├── backup.js              # Startup/manual snapshots, validation, restore, clearTestData
    │   ├── calculations.js        # Rounding, discounts, net/payable/outstanding/status helpers
    │   ├── classes.js             # Class CRUD + class financial details
    │   ├── dashboard.js           # Stats & charts queries
    │   ├── enrollments.js         # Session enrollment, promotion, history
    │   ├── expenses.js            # Expense CRUD + void
    │   ├── fees.js                # Fee structures, components, discounts, fee assignments
    │   ├── google-drive.js        # Desktop OAuth2 PKCE + safeStorage + Drive API upload
    │   ├── guardians.js           # Guardian CRUD + student linking
    │   ├── helpers.js             # Session user, requireAuth/requireRole, audit, settings
    │   ├── ledger.js              # Student ledger entries + summary
    │   ├── payments.js            # Fee collection + bank challan image verification
    │   ├── reports.js             # Dynamic student/fee/collection/discount/class reports
    │   ├── sessions.js            # Academic session CRUD + active switching
    │   ├── settings.js            # Settings get/update + audit log queries
    │   ├── setup.js               # Initial setup wizard, password & username recovery
    │   ├── students.js            # Auto-ID, student CRUD + search
    │   └── vouchers.js            # Monthly generation, pending fees, challan data builder
    └── renderer/
        ├── index.html             # Splash, setup, login, forgot password/username, app shell
        ├── challan/               # Unused static challan prototypes (challan.css, preview.html, code.html)
        ├── css/app.css            # Application & auth/modal/dashboard styling
        └── js/
            ├── app.js             # Navigation, auth routing, role visibility
            ├── challan.js         # Runtime 3-part A4 challan HTML generator & guardian combiner
            ├── components.js      # Searchable select, date picker, tabs, modal, charts
            ├── utils.js           # Formatting, monthOptions, CSV export, toast, table builder
            └── pages/
                ├── dashboard.js
                ├── discounts.js   # Discounts, Fee Assignment, Monthly Vouchers, Collection, Payments, Ledger
                ├── expenses.js
                ├── fee-structures.js
                ├── guide.js       # Built-in User Guide page
                ├── reports.js     # Reports Center, Users, Settings, Audit Logs, Backup & Restore
                ├── sessions.js    # Sessions & Classes pages
                └── students.js    # Students, Guardians & Enrollment pages
```

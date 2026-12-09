# School System v2 — Full Plan (Start to End)

> **Status: implemented.** All phases (1–13) are built and tested; packaging is configured (`npm run dist`). See [README.md](README.md) for usage.

A new, advanced fee and student management system, designed from zero.
Core idea: **everything is organised by Session, and fees are organised by Family (Guardian).**

---

## 1. What the System Must Do

| # | Requirement |
|---|-------------|
| 1 | Create **Sessions** (e.g. 2026-27) and collect fees per session |
| 2 | Pick everything from **dropdowns** (session, class, section, guardian, month, fee head) — no free typing where a list is possible |
| 3 | **Promote / Demote / Detain / Withdraw** students (single or bulk) |
| 4 | Add **Guardians** and link one or many students to them |
| 5 | Give **Discounts** on fees (fixed or percent, per student or per fee head) |
| 6 | **Print Challan** (fee voucher) |
| 7 | One guardian with 3 children = **ONE combined challan**: each child's name, class, this month's fee, discount, **and previous dues** |
| 8 | Record payments (full or partial), print receipts, and keep arrears correct forever |
| 9 | Everything must stay correct when data changes (promotion, discount edit, payment reversal) |

---

## 2. Key Design Decisions (made for you)

1. **Money is stored as whole integers** (rupees). No decimals, so no rounding errors.
2. **Ledger-based accounting.** Balances are never typed in or stored as a number that can drift. The balance is always calculated as `total charges − total discounts − total payments`.
3. **Nothing important is hard-deleted.** Payments, challans and charges are *voided/reversed* with a reason, so history and audit are always intact.
4. **Challan is a snapshot.** Once printed, its lines are frozen. Reprinting gives the identical challan. If data changes, you void it and issue a new one.
5. **Family first.** A challan belongs to a **Guardian + Month + Session**, and contains one section per child.
6. **Enrollment is separate from Student.** A student exists once; each session they get an *Enrollment* (class + section + roll no). Promotion = a new enrollment in the next session. This keeps old-session data untouched.
7. **Arrears carry across sessions.** Unpaid money from 2026-27 appears as "Previous Dues" on 2027-28 challans automatically.
8. **Sensible defaults** are decided here; anything you want different is listed in section 13.

---

## 3. Core Concepts

```
Session ──┬── Classes ── Sections
          ├── Fee Structure (per class: heads + amounts)
          └── Enrollments (student + class + section)

Guardian ──< Students ──< Enrollments ──< Charges
Guardian ──< Challans ──< Challan Lines (one block per child)
Challans ──< Payments (allocated to charges, oldest first)
```

- **Session:** name, start date, end date, status (Upcoming / Active / Closed). Only one Active at a time.
- **Class / Section:** per session (Class 1-A, Class 1-B…). Has a "next class" for promotion.
- **Student:** permanent record (name, DOB, B-form, photo, guardian, admission date, status).
- **Enrollment:** student + session + class + section + roll no + status.
- **Guardian:** name, relation, phone(s), CNIC, address. Can have many students.
- **Fee Head:** Admission, Tuition (monthly), Annual, Exam, Transport, Lab, Misc (custom). Each is `monthly`, `one-time` or `yearly`.
- **Fee Structure:** per session per class: which heads, how much, which months.
- **Charge:** one fee line for one student for one month (e.g. "Ali — Tuition — Sept 2026 — Rs. 3000").
- **Discount:** a rule that reduces charges (see section 6).
- **Challan:** a printable family bill for a month (see section 8).
- **Payment:** money received, allocated to charges.

---

## 4. Sessions

- Create session with start/end dates; the system generates its 12 months.
- Copy setup from the previous session (classes, sections, fee structure) in one click, then edit.
- Switch the **working session** from a dropdown at the top of the app; every page follows it.
- Close a session: locks charge generation but **dues remain collectable**.
- Fees are collected per session, but the "Previous Dues" always shows everything unpaid from all earlier sessions.

---

## 5. Students, Guardians, Promotion

### Add student
1. Choose / create **Guardian** (dropdown with search; "Add new guardian" inline).
2. Fill student details, pick Class + Section (dropdowns).
3. Choose admission fee / opening dues (optional).
4. Student gets an Enrollment in the working session.

### Guardian rules
- One guardian → many students (siblings). The family challan is built from this link.
- Student can have a second guardian as *contact only*; **billing guardian** is exactly one.
- Changing billing guardian is allowed; old challans stay as printed, new ones use the new guardian, dues move with the student.

### Promotion / Demotion (bulk screen)
- Pick: From Session + Class + Section → To Session.
- Table of students, each row has a dropdown: **Promote** (default → next class) / **Demote** / **Detain (same class)** / **Withdraw** / **Graduate**.
- Choose target section per row or auto-assign.
- Preview, then confirm. Creates new enrollments; old enrollments are marked with the outcome.
- Unpaid dues are **not** touched; they travel with the student.
- Can be undone before the new session has any charges generated.
- Single-student change (class/section move mid-session) is also supported, with an effective month so fees switch from that month.

---

## 6. Fees and Discounts

### Fee generation
- Screen: Session → Month → (optional) Class → **Generate**.
- Creates a Charge per enrolled student per applicable head. Running it twice never duplicates (skips existing).
- Mid-session admission: first month fee can be **pro-rated** or full (setting).
- Withdrawn students stop receiving charges from the withdrawal month.

### Discounts (all selectable from dropdowns)
| Field | Options |
|-------|---------|
| Applies to | One student / All students of a guardian (sibling) / A class |
| Fee head | One head (e.g. Tuition) or All heads |
| Type | Fixed amount or Percent |
| Period | Whole session / From month–To month / One month only |
| Reason | Sibling, Staff child, Merit, Poor/Zakat, Other (+ note) |

Rules:
- Discount is applied when charges are generated and shown as its own line on the challan.
- If multiple discounts apply, they are applied in a fixed order and can never push a charge below 0.
- Editing/ending a discount affects **future** charges; for already-generated unpaid charges the system offers "Recalculate" (voids affected challans, asks to reissue).
- Optional **auto sibling discount** (e.g. 10% from 2nd child) — off by default.

### Late fee (optional, setting)
- Fixed amount after due date; added as a charge when the challan is reissued/next month; never double-applied.

---

## 7. Payments and Arrears

- Search by challan no / guardian / student → opens the family's open dues.
- Enter amount, date, method (Cash / Bank / Online), reference no.
- **Allocation:** oldest charge first by default; or allocate manually per child.
- Partial payments are fine; the remainder stays as dues.
- Overpayment becomes **advance credit**, applied automatically to the next charges (setting can disable).
- **Receipt** printed per payment (family receipt listing each child).
- **Reversal**, not deletion: a wrong payment is reversed with a reason; balances recalculate instantly.
- **Arrears = sum of unpaid charges (after discounts and payments) from all months before the challan month**, across all sessions, per child.

---

## 8. The Family Challan (most important)

**One challan per Guardian per Month.** Example: Guardian "Mr. Khan", 3 children.

```
┌──────────────────────────────────────────────────────────┐
│  SCHOOL NAME + LOGO            CHALLAN NO: FC-2026-09-0042│
│  Guardian: Mr. Khan   Phone: 03xx   Month: Sept 2026      │
│  Issue: 01-Sep-2026   Due: 10-Sep-2026   Session: 2026-27 │
├──────────────────────────────────────────────────────────┤
│  1) Ali Khan — Class 5-A — Roll 12                        │
│     Tuition Sept ............................ 3,000       │
│     Transport Sept .......................... 1,000       │
│     Discount (Sibling) ...................... -300        │
│     Previous dues (Jul–Aug) ................. 2,500       │
│     Child subtotal .......................... 6,200       │
│  2) Sara Khan — Class 3-B — Roll 7                        │
│     Tuition Sept ............................ 2,500       │
│     Previous dues ........................... 0           │
│     Child subtotal .......................... 2,500       │
│  3) Omar Khan — Class 1-A — Roll 3                        │
│     Tuition Sept ............................ 2,000       │
│     Previous dues (Aug) ..................... 2,000       │
│     Child subtotal .......................... 4,000       │
├──────────────────────────────────────────────────────────┤
│  This month: 7,200   Previous dues: 4,500   Advance: 0    │
│  GRAND TOTAL PAYABLE ........................ 12,700      │
│  After due date (+ late fee) ................ 13,200      │
├──────────────────────────────────────────────────────────┤
│  Bank details / instructions        Barcode / QR (opt.)   │
│  Bank copy | Parent copy | School copy                    │
└──────────────────────────────────────────────────────────┘
```

Rules:
- Every child appears with **name, class, section, roll no**.
- Each child's **previous dues** is shown with the months it covers (and session if older).
- Grand total = sum of all children + late fee (if after due date) − advance credit.
- Printed in 3 copies on one A4 (Bank / Parent / School), or 1 copy per page (setting).
- If a child has 0 charges and 0 dues, they are still listed ("Nil") or hidden (setting).
- **Print options:** one guardian, selected guardians, a whole class, or **all families** for a month (batch PDF, sorted by class/guardian).
- **Reprint** gives the identical document (snapshot). Marked **PAID / PARTIALLY PAID / VOID** where relevant.
- If the guardian pays part, the next challan shows the correct remaining dues automatically.

---

## 9. Edge Cases That Must Work

- Guardian with 1, 3 or 6 children (challan paginates cleanly).
- Children in different classes, different fee structures, different discounts.
- Child withdrawn mid-session but still owes money → dues still appear until cleared.
- Student promoted in the middle of unpaid dues → dues carry to new class and session.
- Payment made against old challan after a new month is issued.
- Discount added after challan printed → void and reissue flow, no silent change.
- Two people entering a payment for the same challan (second sees updated balance).
- Guardian merge (duplicate guardians) — move students, keep all history.
- Back-dated admission, back-dated payment.
- Session closed but unpaid dues remain collectable.
- Re-running "Generate fees" never duplicates.
- Zero-fee / fully-discounted student (free studentship).

---

## 10. Screens (Pages)

1. Splash → Login
2. Dashboard (collected, pending, defaulters, today's payments)
3. Sessions (create / copy / activate / close)
4. Classes & Sections
5. Fee Heads & Fee Structure
6. Guardians (list, add, view family)
7. Students (list, add, profile with fee history)
8. Promotion / Demotion
9. Discounts
10. Generate Fees
11. Challans (generate, preview, print single / batch, void)
12. Collect Payment (+ receipt)
13. Reports
14. Users & Settings
15. Backup / Restore

Every screen: working-session dropdown on top, search, filters from dropdowns, clear confirmations before destructive actions.

---

## 11. Reports

- Defaulters (by class / guardian / amount, with age of dues)
- Monthly collection (daily breakdown)
- Class-wise fee summary (billed / discounted / collected / pending)
- Guardian statement (full ledger across sessions)
- Discount report (who gets what and why)
- Promotion report
- Export to Excel / PDF

---

## 12. Build Phases (in order — each ends with working, tested software)

| Phase | Deliverable | Done when |
|-------|-------------|-----------|
| 0 | Splash screen | ✅ Done |
| 1 | App shell: new theme, sidebar, page routing, session dropdown placeholder | All pages open, looks consistent |
| 2 | Database + migrations + Login + first-run admin setup | Can log in/out, DB created automatically |
| 3 | **Sessions** + Classes + Sections (+ copy previous session) | Can create 2 sessions and switch between them |
| 4 | **Guardians + Students + Enrollments** | Add family with 3 kids, see them in session |
| 5 | Fee Heads + Fee Structure | Each class has its fee setup per session |
| 6 | **Discounts** | All discount types saved and previewed |
| 7 | **Generate Fees** (charges ledger) | Generating twice gives no duplicates; discounts applied |
| 8 | **Family Challan** generate + print (single + batch) | 3-kid family prints one correct challan with previous dues |
| 9 | **Payments + Receipts + Reversal + Advance** | Partial/over/under payments keep dues correct |
| 10 | **Promotion / Demotion / Withdraw** | Dues carry to new session; undo works |
| 11 | Dashboard + Reports + Excel/PDF export | Numbers match the ledger |
| 12 | Late fee, auto sibling discount, settings, users & roles | Optional rules switch on/off cleanly |
| 13 | Backup / Restore, audit log | Restore returns exact data |
| 14 | Packaging: icon, installer, final test on a clean PC | Installs and runs fresh |

---

## 13. Testing Plan

- **Automated tests** (Node) for the money logic — the part that must never be wrong:
  - charge generation (no duplicates), discount order and floor at 0
  - arrears across months and sessions
  - allocation (oldest first, partial, over, reversal)
  - family challan totals for 1 / 3 / 6 children
  - promotion carrying dues
- **Manual test script** per phase: a checklist of clicks and expected numbers.
- **Realistic seed data** used only in testing (never in the real database).
- Rule: **a phase is not finished until its tests pass.**

---

## 14. Assumptions to Confirm (change anything you want)

1. Currency: Rs., whole numbers only.
2. Challan: A4, 3 copies on one page, English (Urdu labels can be added).
3. Due date: 10th of each month; late fee optional, off by default.
4. Overpayment becomes advance credit.
5. Auto sibling discount: off by default (manual discounts only).
6. Single school, single campus, offline desktop app.
7. Roles: Admin (everything) and Staff (collect payments, print challans only).
8. Keep or change the school name/logo — tell me the final name.

---

## 15. Next Step

Approve this plan (or edit section 14), then start **Phase 1 — App shell**.

-- Student & Fee Management System Schema

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('Administrator', 'Accountant', 'Staff')),
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive')),
  recovery_question TEXT,
  recovery_answer_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS academic_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_name TEXT NOT NULL UNIQUE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Closed')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_name TEXT NOT NULL,
  class_code TEXT NOT NULL,
  session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(session_id, class_code),
  UNIQUE(session_id, class_name)
);

CREATE TABLE IF NOT EXISTS students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_code TEXT NOT NULL UNIQUE,
  student_name TEXT NOT NULL,
  father_name TEXT NOT NULL,
  date_of_birth TEXT,
  gender TEXT CHECK(gender IN ('Male', 'Female', 'Other') OR gender IS NULL),
  phone TEXT,
  alternate_phone TEXT,
  address TEXT,
  admission_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive')),
  remarks TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS guardians (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  guardian_name TEXT NOT NULL,
  relation_to_student TEXT NOT NULL DEFAULT 'Guardian',
  phone TEXT,
  alternate_phone TEXT,
  email TEXT,
  cnic TEXT,
  address TEXT,
  profession TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive')),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS student_guardians (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  guardian_id INTEGER NOT NULL REFERENCES guardians(id) ON DELETE CASCADE,
  relation_to_student TEXT NOT NULL DEFAULT 'Guardian',
  is_primary INTEGER NOT NULL DEFAULT 1 CHECK(is_primary IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(student_id)
);

CREATE TABLE IF NOT EXISTS student_enrollments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id),
  session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
  class_id INTEGER NOT NULL REFERENCES classes(id),
  enrollment_date TEXT NOT NULL DEFAULT (date('now')),
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Promoted', 'Withdrawn', 'Completed')),
  remarks TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(student_id, session_id)
);

CREATE TABLE IF NOT EXISTS fee_structures (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
  class_id INTEGER NOT NULL REFERENCES classes(id),
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive')),
  effective_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fee_components (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fee_structure_id INTEGER NOT NULL REFERENCES fee_structures(id) ON DELETE CASCADE,
  component_name TEXT NOT NULL,
  amount REAL NOT NULL CHECK(amount >= 0),
  frequency TEXT NOT NULL CHECK(frequency IN ('Monthly', 'Quarterly', 'Half-Yearly', 'Yearly', 'One-Time')),
  effective_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS student_discounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id),
  session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
  discount_type TEXT NOT NULL CHECK(discount_type IN ('Fixed', 'Percentage')),
  discount_value REAL NOT NULL CHECK(discount_value >= 0),
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Inactive')),
  effective_date TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fee_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
  class_id INTEGER NOT NULL REFERENCES classes(id),
  fee_structure_id INTEGER NOT NULL REFERENCES fee_structures(id),
  effective_date TEXT NOT NULL,
  assigned_by INTEGER REFERENCES users(id),
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS fee_assignment_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  fee_assignment_id INTEGER NOT NULL REFERENCES fee_assignments(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id),
  gross_fee REAL NOT NULL,
  discount_amount REAL NOT NULL DEFAULT 0,
  net_fee REAL NOT NULL,
  UNIQUE(fee_assignment_id, student_id)
);

CREATE TABLE IF NOT EXISTS fee_vouchers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  voucher_number TEXT NOT NULL UNIQUE,
  student_id INTEGER NOT NULL REFERENCES students(id),
  enrollment_id INTEGER NOT NULL REFERENCES student_enrollments(id),
  session_id INTEGER NOT NULL REFERENCES academic_sessions(id),
  class_id INTEGER NOT NULL REFERENCES classes(id),
  fee_month INTEGER NOT NULL CHECK(fee_month BETWEEN 1 AND 12),
  fee_year INTEGER NOT NULL,
  due_date TEXT NOT NULL,
  previous_balance REAL NOT NULL DEFAULT 0,
  current_fee REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  late_fee REAL NOT NULL DEFAULT 0,
  other_charges REAL NOT NULL DEFAULT 0,
  total_payable REAL NOT NULL DEFAULT 0,
  paid_amount REAL NOT NULL DEFAULT 0,
  remaining_balance REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Unpaid'
    CHECK(status IN ('Unpaid', 'Partially Paid', 'Paid', 'Overdue', 'Cancelled')),
  fee_assignment_id INTEGER REFERENCES fee_assignments(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(student_id, fee_month, fee_year, session_id)
);

CREATE TABLE IF NOT EXISTS fee_voucher_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  voucher_id INTEGER NOT NULL REFERENCES fee_vouchers(id) ON DELETE CASCADE,
  component_name TEXT NOT NULL,
  amount REAL NOT NULL,
  frequency TEXT
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  voucher_id INTEGER NOT NULL REFERENCES fee_vouchers(id),
  student_id INTEGER NOT NULL REFERENCES students(id),
  amount REAL NOT NULL CHECK(amount > 0),
  payment_method TEXT NOT NULL CHECK(payment_method IN ('Cash', 'Bank', 'Online Transfer', 'Cheque', 'Other')),
  payment_date TEXT NOT NULL,
  reference_number TEXT,
  collected_by INTEGER REFERENCES users(id),
  remarks TEXT,
  challan_image TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  payee TEXT,
  amount REAL NOT NULL CHECK(amount > 0),
  expense_date TEXT NOT NULL,
  payment_method TEXT NOT NULL CHECK(payment_method IN ('Cash', 'Bank', 'Online Transfer', 'Cheque', 'Other')),
  reference_number TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'Recorded' CHECK(status IN ('Recorded', 'Voided')),
  created_by INTEGER REFERENCES users(id),
  updated_by INTEGER REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS student_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id),
  entry_date TEXT NOT NULL,
  description TEXT NOT NULL,
  debit REAL NOT NULL DEFAULT 0,
  credit REAL NOT NULL DEFAULT 0,
  balance REAL NOT NULL DEFAULT 0,
  reference_type TEXT,
  reference_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER REFERENCES users(id),
  username TEXT,
  action TEXT NOT NULL,
  module TEXT NOT NULL,
  record_id TEXT,
  old_value TEXT,
  new_value TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT NOT NULL UNIQUE,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS sequences (
  name TEXT PRIMARY KEY,
  value INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_students_code ON students(student_code);
CREATE INDEX IF NOT EXISTS idx_students_name ON students(student_name);
CREATE INDEX IF NOT EXISTS idx_students_phone ON students(phone);
CREATE INDEX IF NOT EXISTS idx_enrollments_student ON student_enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_class ON student_enrollments(class_id);
CREATE INDEX IF NOT EXISTS idx_vouchers_student ON fee_vouchers(student_id);
CREATE INDEX IF NOT EXISTS idx_vouchers_status ON fee_vouchers(status);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
CREATE INDEX IF NOT EXISTS idx_expenses_status ON expenses(status);
CREATE INDEX IF NOT EXISTS idx_ledger_student ON student_ledger(student_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

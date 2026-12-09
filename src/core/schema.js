const SCHEMA = `
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('Admin','Staff')),
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active','Inactive')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  user_name TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  detail TEXT
);

CREATE TABLE sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Upcoming' CHECK(status IN ('Upcoming','Active','Closed'))
);

CREATE TABLE session_months (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  month_no INTEGER NOT NULL,
  year INTEGER NOT NULL,
  month INTEGER NOT NULL,
  period INTEGER NOT NULL,
  label TEXT NOT NULL,
  UNIQUE(session_id, month_no)
);

CREATE TABLE classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(session_id, name)
);

CREATE TABLE sections (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  UNIQUE(class_id, name)
);

CREATE TABLE guardians (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  relation TEXT NOT NULL DEFAULT 'Father',
  phone TEXT,
  phone2 TEXT,
  cnic TEXT,
  address TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active','Inactive')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE students (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  dob TEXT,
  gender TEXT,
  b_form TEXT,
  guardian_id INTEGER NOT NULL REFERENCES guardians(id),
  contact_guardian_id INTEGER REFERENCES guardians(id),
  admission_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active','Withdrawn','Graduated')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_students_guardian ON students(guardian_id);

CREATE TABLE enrollments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  student_id INTEGER NOT NULL REFERENCES students(id),
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  class_id INTEGER NOT NULL REFERENCES classes(id),
  section_id INTEGER REFERENCES sections(id),
  roll_no INTEGER,
  status TEXT NOT NULL DEFAULT 'Active'
    CHECK(status IN ('Active','Promoted','Demoted','Detained','Withdrawn','Graduated')),
  left_date TEXT,
  UNIQUE(student_id, session_id)
);

CREATE TABLE promotion_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_session_id INTEGER NOT NULL,
  to_session_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  user_name TEXT,
  undone INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE promotion_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  batch_id INTEGER NOT NULL REFERENCES promotion_batches(id),
  student_id INTEGER NOT NULL,
  action TEXT NOT NULL,
  old_enrollment_id INTEGER NOT NULL,
  old_status TEXT NOT NULL,
  old_left_date TEXT,
  new_enrollment_id INTEGER,
  prev_student_status TEXT
);

CREATE TABLE fee_heads (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK(kind IN ('monthly','one-time','yearly')),
  sibling_eligible INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE fee_structure (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
  class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  head_id INTEGER NOT NULL REFERENCES fee_heads(id),
  amount INTEGER NOT NULL CHECK(amount >= 0),
  month_no INTEGER NOT NULL DEFAULT 1,
  UNIQUE(session_id, class_id, head_id)
);

CREATE TABLE discounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  scope TEXT NOT NULL CHECK(scope IN ('student','guardian','class')),
  student_id INTEGER REFERENCES students(id),
  guardian_id INTEGER REFERENCES guardians(id),
  class_id INTEGER REFERENCES classes(id),
  head_id INTEGER REFERENCES fee_heads(id),
  type TEXT NOT NULL CHECK(type IN ('fixed','percent')),
  value INTEGER NOT NULL CHECK(value > 0),
  from_month_no INTEGER,
  to_month_no INTEGER,
  reason TEXT NOT NULL DEFAULT 'Other',
  note TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active','Ended')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE charges (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  month_id INTEGER REFERENCES session_months(id),
  period INTEGER NOT NULL,
  student_id INTEGER NOT NULL REFERENCES students(id),
  head_id INTEGER REFERENCES fee_heads(id),
  kind TEXT NOT NULL DEFAULT 'fee' CHECK(kind IN ('fee','opening','adjustment','late')),
  description TEXT NOT NULL,
  amount INTEGER NOT NULL,
  discount INTEGER NOT NULL DEFAULT 0,
  discount_note TEXT,
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active','Void')),
  void_reason TEXT,
  ref_key TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_charges_student ON charges(student_id, status);
CREATE INDEX idx_charges_month ON charges(month_id);

CREATE TABLE payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  receipt_no TEXT NOT NULL UNIQUE,
  guardian_id INTEGER NOT NULL REFERENCES guardians(id),
  amount INTEGER NOT NULL CHECK(amount > 0),
  paid_on TEXT NOT NULL,
  method TEXT NOT NULL DEFAULT 'Cash',
  reference TEXT,
  note TEXT,
  challan_id INTEGER,
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active','Reversed')),
  reversed_reason TEXT,
  user_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE payment_allocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  payment_id INTEGER NOT NULL REFERENCES payments(id),
  charge_id INTEGER NOT NULL REFERENCES charges(id),
  amount INTEGER NOT NULL CHECK(amount > 0)
);
CREATE INDEX idx_alloc_charge ON payment_allocations(charge_id);
CREATE INDEX idx_alloc_payment ON payment_allocations(payment_id);

CREATE TABLE challans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  challan_no TEXT NOT NULL UNIQUE,
  guardian_id INTEGER NOT NULL REFERENCES guardians(id),
  session_id INTEGER NOT NULL REFERENCES sessions(id),
  month_id INTEGER NOT NULL REFERENCES session_months(id),
  issue_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  total INTEGER NOT NULL,
  late_fee INTEGER NOT NULL DEFAULT 0,
  class_ids TEXT,
  sort_class INTEGER NOT NULL DEFAULT 0,
  guardian_name TEXT,
  snapshot TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active','Void')),
  void_reason TEXT,
  user_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_challans_month ON challans(month_id, status);
`;

module.exports = { SCHEMA };

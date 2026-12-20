-- Smart Al-Idara Pro — PostgreSQL schema (idempotent)
-- Run via initDatabase() on startup. Requires DATABASE_URL.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user',
  whatsapp TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  referred_by TEXT,
  referral_code TEXT,
  trial_ends_at TIMESTAMPTZ,
  visa_unlock_requested_at TIMESTAMPTZ,
  visa_unlock_approved INTEGER NOT NULL DEFAULT 0,
  account_locked INTEGER NOT NULL DEFAULT 0,
  trial_balance DOUBLE PRECISION NOT NULL DEFAULT 1000,
  ai_api_key TEXT,
  ai_provider TEXT DEFAULT 'gemini',
  last_active_at TIMESTAMPTZ,
  is_online INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_api_key TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_provider TEXT DEFAULT 'gemini';
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_online INTEGER NOT NULL DEFAULT 0;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code
  ON users (referral_code) WHERE referral_code IS NOT NULL AND referral_code <> '';

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  plan_id TEXT NOT NULL,
  modules TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  receipt_path TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT,
  ends_at TIMESTAMPTZ,
  billing_period TEXT NOT NULL DEFAULT 'monthly'
);

CREATE TABLE IF NOT EXISTS devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  fingerprint TEXT NOT NULL,
  label TEXT,
  last_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, fingerprint)
);

CREATE TABLE IF NOT EXISTS hr_employees (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  employee_id TEXT,
  work_number TEXT,
  national_id TEXT,
  role TEXT,
  salary DOUBLE PRECISION,
  work_days DOUBLE PRECISION NOT NULL DEFAULT 0,
  contract_type TEXT,
  contract_end TEXT,
  start_date TEXT,
  birth_date TEXT,
  marital_status TEXT,
  uniform_color TEXT,
  city TEXT,
  address TEXT,
  rib TEXT,
  bank_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS work_number TEXT;
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS national_id TEXT;
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS work_days DOUBLE PRECISION NOT NULL DEFAULT 0;
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS start_date TEXT;
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS birth_date TEXT;
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS marital_status TEXT;
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS uniform_color TEXT;
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS rib TEXT;
ALTER TABLE hr_employees ADD COLUMN IF NOT EXISTS bank_name TEXT;

-- Make employee_id nullable to allow saving with only name
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_tables 
    WHERE schemaname = 'public' 
    AND tablename = 'hr_employees'
  ) THEN
    ALTER TABLE hr_employees ALTER COLUMN employee_id DROP NOT NULL;
    ALTER TABLE hr_employees ALTER COLUMN role DROP NOT NULL;
    ALTER TABLE hr_employees ALTER COLUMN salary DROP NOT NULL;
    ALTER TABLE hr_employees ALTER COLUMN contract_type DROP NOT NULL;
  END IF;
END $$;

-- Enable RLS for hr_employees to ensure data isolation
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_tables 
    WHERE schemaname = 'public' 
    AND tablename = 'hr_employees'
  ) THEN
    ALTER TABLE hr_employees ENABLE ROW LEVEL SECURITY;
    ALTER TABLE hr_employees FORCE ROW LEVEL SECURITY;
  END IF;
END $$;

-- Create permissions table if it doesn't exist
CREATE TABLE IF NOT EXISTS permissions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_id TEXT NOT NULL,
  can_access_inventory BOOLEAN DEFAULT false,
  can_access_hr BOOLEAN DEFAULT false,
  can_access_delivery BOOLEAN DEFAULT false,
  can_access_contracts BOOLEAN DEFAULT false,
  can_access_transport_logistics BOOLEAN DEFAULT false,
  can_access_wedding_invitations BOOLEAN DEFAULT false,
  can_access_legal BOOLEAN DEFAULT false,
  can_access_ai BOOLEAN DEFAULT false,
  can_access_settings BOOLEAN DEFAULT false,
  is_admin BOOLEAN DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS lawyer_cases (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  client_name TEXT NOT NULL,
  deadline TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lawyer_cases_user ON lawyer_cases(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS auto_real_estate (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  brand_or_title TEXT NOT NULL,
  plate_or_address TEXT NOT NULL,
  specs TEXT,
  price DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'Available',
  expiry_date TEXT,
  image TEXT,
  color TEXT,
  fuel TEXT,
  mileage TEXT,
  defects TEXT,
  rent_start TEXT,
  rent_end TEXT,
  prop_type TEXT,
  commercial_type TEXT,
  floor_num INTEGER,
  total_floors INTEGER,
  rooms INTEGER,
  bathrooms INTEGER,
  amenities TEXT,
  zoning TEXT,
  sqm DOUBLE PRECISION,
  insurance_expiry TEXT,
  tax_expiry TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_auto_real_estate_user ON auto_real_estate(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS hr_absence_records (
  id TEXT PRIMARY KEY,
  employee_id TEXT NOT NULL,
  from_date TEXT NOT NULL,
  to_date TEXT NOT NULL,
  reason TEXT,
  return_date TEXT,
  user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_hr_absence_records_user ON hr_absence_records(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS accountant_reports (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  period TEXT NOT NULL,
  amount DOUBLE PRECISION,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  entry_type TEXT NOT NULL DEFAULT 'expense'
);

CREATE TABLE IF NOT EXISTS reminders (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  target TEXT NOT NULL,
  message TEXT NOT NULL,
  due_at TEXT NOT NULL,
  sent INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS production_metrics (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  week_label TEXT NOT NULL,
  production DOUBLE PRECISION NOT NULL,
  logistics DOUBLE PRECISION NOT NULL,
  quality DOUBLE PRECISION NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Initialize ads settings
INSERT INTO app_settings (key, value, updated_at)
VALUES ('ads_enabled', 'false', NOW())
ON CONFLICT (key) DO NOTHING;

INSERT INTO app_settings (key, value, updated_at)
VALUES ('adsense_code', '', NOW())
ON CONFLICT (key) DO NOTHING;

CREATE TABLE IF NOT EXISTS inventory_products (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  sku TEXT,
  retail_type TEXT NOT NULL DEFAULT 'retail',
  pieces_per_carton INTEGER NOT NULL DEFAULT 1,
  unit_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  stock_pieces INTEGER NOT NULL DEFAULT 0,
  stock_grams DOUBLE PRECISION NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  unit_kind TEXT NOT NULL DEFAULT 'piece',
  cost_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  expiry_date TEXT,
  low_stock_alert INTEGER NOT NULL DEFAULT 10,
  weight_grams DOUBLE PRECISION NOT NULL DEFAULT 0
);

-- Add stock_grams column if not exists (for existing databases)
ALTER TABLE inventory_products ADD COLUMN IF NOT EXISTS stock_grams DOUBLE PRECISION NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS pos_invoices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  customer_name TEXT,
  lines_json TEXT NOT NULL,
  total DOUBLE PRECISION NOT NULL,
  paid DOUBLE PRECISION NOT NULL DEFAULT 0,
  credit DOUBLE PRECISION NOT NULL DEFAULT 0,
  due_at TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT DEFAULT 'active'
);

CREATE TABLE IF NOT EXISTS visa_user_profile (
  user_id TEXT PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  full_name TEXT,
  passport_no TEXT,
  phone TEXT,
  email TEXT,
  extra_json TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS visa_appointment_status (
  user_id TEXT NOT NULL,
  center_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'soon',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, center_id),
  FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS visa_radar_detections (
  id TEXT PRIMARY KEY,
  center_id TEXT NOT NULL,
  country TEXT NOT NULL,
  country_ar TEXT NOT NULL,
  city TEXT NOT NULL,
  city_ar TEXT NOT NULL,
  provider TEXT NOT NULL,
  url TEXT NOT NULL,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  status TEXT NOT NULL DEFAULT 'open',
  notification_sent INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_visa_radar_detections_center ON visa_radar_detections (center_id, detected_at DESC);
CREATE INDEX IF NOT EXISTS idx_visa_radar_detections_time ON visa_radar_detections (detected_at DESC);

CREATE TABLE IF NOT EXISTS visa_radar_logs (
  id TEXT PRIMARY KEY,
  center_id TEXT NOT NULL,
  center_name TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_visa_radar_logs_center ON visa_radar_logs (center_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_visa_radar_logs_time ON visa_radar_logs (created_at DESC);

CREATE TABLE IF NOT EXISTS visa_radar_patterns (
  id TEXT PRIMARY KEY,
  center_id TEXT NOT NULL UNIQUE,
  pattern_hours INTEGER[] NOT NULL DEFAULT '{}',
  last_updated TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  detection_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS support_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  from_admin INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_support_messages_user ON support_messages (user_id, created_at);

CREATE TABLE IF NOT EXISTS internal_chat_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  from_admin INTEGER NOT NULL DEFAULT 0,
  body TEXT,
  attachment_name TEXT,
  attachment_path TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_internal_chat_messages_user ON internal_chat_messages (user_id, created_at);

CREATE TABLE IF NOT EXISTS referral_rewards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  tier TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tl_workers (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  full_name TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  center TEXT NOT NULL DEFAULT '',
  role_title TEXT NOT NULL DEFAULT '',
  department TEXT NOT NULL,
  hierarchy_role TEXT NOT NULL DEFAULT 'employee',
  reports_to_worker_id TEXT,
  magic_token TEXT UNIQUE,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  location_updated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tl_vehicle_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  department TEXT NOT NULL,
  worker_id TEXT NOT NULL,
  vehicle_id TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  driver_phone TEXT NOT NULL,
  driver_id_doc TEXT NOT NULL DEFAULT '',
  vehicle_kind TEXT NOT NULL DEFAULT 'truck',
  expected_entry_at TEXT NOT NULL,
  entry_at TEXT,
  exit_at TEXT,
  passenger_count INTEGER,
  seat_count INTEGER,
  cargo_count INTEGER,
  box_count INTEGER,
  marked_success INTEGER NOT NULL DEFAULT 0,
  alert_level TEXT NOT NULL DEFAULT 'none',
  delay_minutes INTEGER NOT NULL DEFAULT 0,
  notes TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tl_ops_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  department TEXT NOT NULL,
  worker_id TEXT NOT NULL,
  log_time TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
  delay_reason TEXT NOT NULL DEFAULT '',
  target_pct INTEGER NOT NULL DEFAULT 100,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (worker_id) REFERENCES tl_workers (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS tl_incidents (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  ref_kind TEXT NOT NULL,
  ref_id TEXT NOT NULL,
  severity TEXT NOT NULL,
  summary TEXT NOT NULL,
  detail TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tl_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id),
  from_worker_id TEXT NOT NULL,
  to_worker_id TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  attachment_original_name TEXT,
  attachment_stored_path TEXT,
  attachment_mime TEXT,
  attachment_data BYTEA,
  FOREIGN KEY (from_worker_id) REFERENCES tl_workers (id) ON DELETE CASCADE,
  FOREIGN KEY (to_worker_id) REFERENCES tl_workers (id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS correspondence_external_users (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  magic_token TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  company_name TEXT NOT NULL,
  job_title TEXT,
  email TEXT,
  phone TEXT,
  national_id TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_accessed_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS correspondence_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  external_user_id TEXT REFERENCES correspondence_external_users(id) ON DELETE SET NULL,
  sender_name TEXT NOT NULL,
  recipient_name TEXT NOT NULL,
  body TEXT NOT NULL,
  attachment_original_name TEXT,
  attachment_stored_path TEXT,
  attachment_mime TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_correspondence_external_users_token ON correspondence_external_users (magic_token);
CREATE INDEX IF NOT EXISTS idx_correspondence_external_users_user ON correspondence_external_users (user_id);
CREATE INDEX IF NOT EXISTS idx_correspondence_messages_user ON correspondence_messages (user_id);
CREATE INDEX IF NOT EXISTS idx_correspondence_messages_external ON correspondence_messages (external_user_id);

CREATE TABLE IF NOT EXISTS production_requests (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  target_quantity INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending',
  requested_by TEXT,
  assigned_to TEXT,
  bom_items_json TEXT NOT NULL DEFAULT '[]',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS logistics_queue (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  production_request_id TEXT REFERENCES production_requests (id) ON DELETE CASCADE,
  product_id TEXT,
  assigned_to TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tl_workers_user ON tl_workers (user_id);
CREATE INDEX IF NOT EXISTS idx_tl_vehicle_user ON tl_vehicle_logs (user_id);
CREATE INDEX IF NOT EXISTS idx_tl_ops_user ON tl_ops_logs (user_id);
CREATE INDEX IF NOT EXISTS idx_tl_incidents_user ON tl_incidents (user_id);
CREATE INDEX IF NOT EXISTS idx_tl_messages_user ON tl_messages (user_id);
CREATE INDEX IF NOT EXISTS idx_production_requests_user ON production_requests (user_id);
CREATE INDEX IF NOT EXISTS idx_logistics_queue_user ON logistics_queue (user_id);

ALTER TABLE tl_messages ADD COLUMN IF NOT EXISTS attachment_data BYTEA;

-- GPS Location Tracking Table
CREATE TABLE IF NOT EXISTS worker_location_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES tl_workers (id) ON DELETE CASCADE,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  accuracy DOUBLE PRECISION,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  source TEXT NOT NULL DEFAULT 'manual' -- 'manual', 'auto', 'sale', 'delivery'
);

CREATE INDEX IF NOT EXISTS idx_worker_location_logs_worker ON worker_location_logs(worker_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_worker_location_logs_user ON worker_location_logs(user_id, timestamp DESC);

-- Background GPS Tracking Table (for continuous tracking)
CREATE TABLE IF NOT EXISTS gps_tracking_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  accuracy REAL,
  altitude REAL,
  speed REAL,
  heading REAL,
  timestamp BIGINT NOT NULL,
  context TEXT, -- 'pos-agent', 'delivery-hub', 'magic-link', 'contracts', etc.
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_gps_tracking_logs_user ON gps_tracking_logs(user_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_gps_tracking_logs_context ON gps_tracking_logs(context, timestamp DESC);

-- Visit Verification Table
CREATE TABLE IF NOT EXISTS visit_verifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES tl_workers (id) ON DELETE CASCADE,
  customer_id TEXT,
  customer_name TEXT,
  customer_latitude DOUBLE PRECISION,
  customer_longitude DOUBLE PRECISION,
  worker_latitude DOUBLE PRECISION NOT NULL,
  worker_longitude DOUBLE PRECISION NOT NULL,
  distance_meters DOUBLE PRECISION,
  is_verified BOOLEAN NOT NULL DEFAULT false,
  visit_type TEXT NOT NULL, -- 'sale', 'delivery', 'visit'
  visit_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_visit_verifications_worker ON visit_verifications(worker_id, visit_date DESC);
CREATE INDEX IF NOT EXISTS idx_visit_verifications_user ON visit_verifications(user_id, visit_date DESC);

-- Customer Loyalty Table
CREATE TABLE IF NOT EXISTS customer_loyalty (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL,
  phone_number TEXT NOT NULL,
  customer_name TEXT,
  points INTEGER NOT NULL DEFAULT 0,
  visit_count INTEGER NOT NULL DEFAULT 0,
  total_spent DOUBLE PRECISION NOT NULL DEFAULT 0,
  last_visit_at TIMESTAMPTZ,
  reward_redeemed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (store_id, phone_number)
);

CREATE INDEX IF NOT EXISTS idx_customer_loyalty_store ON customer_loyalty(store_id);
CREATE INDEX IF NOT EXISTS idx_customer_loyalty_phone ON customer_loyalty(phone_number);

-- Expenses Table
CREATE TABLE IF NOT EXISTS cash_expenses (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  employee_id TEXT,
  amount DOUBLE PRECISION NOT NULL,
  category TEXT NOT NULL, -- 'supplies', 'transport', 'misc', 'withdrawal'
  description TEXT,
  expense_date TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cash_expenses_user ON cash_expenses(user_id, expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_cash_expenses_employee ON cash_expenses(employee_id, expense_date DESC);

-- Affiliate & Multi-vendor Monetization Tables
CREATE TABLE IF NOT EXISTS vendor_stores (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  store_name TEXT NOT NULL,
  store_url TEXT,
  referral_code TEXT UNIQUE NOT NULL,
  commission_rate DOUBLE PRECISION NOT NULL DEFAULT 10.0, -- percentage
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_vendor_stores_referral ON vendor_stores(referral_code);
CREATE INDEX IF NOT EXISTS idx_vendor_stores_user ON vendor_stores(user_id);

CREATE TABLE IF NOT EXISTS affiliate_transactions (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES vendor_stores (id) ON DELETE CASCADE,
  referral_user_id TEXT REFERENCES users (id), -- the user who referred (store owner or platform)
  customer_user_id TEXT REFERENCES users (id), -- the customer who made the purchase
  transaction_type TEXT NOT NULL, -- 'sale', 'delivery', 'subscription'
  amount DOUBLE PRECISION NOT NULL,
  commission_amount DOUBLE PRECISION NOT NULL,
  platform_commission DOUBLE PRECISION NOT NULL, -- what the platform earns
  store_commission DOUBLE PRECISION NOT NULL, -- what the store earns
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending', 'approved', 'paid'
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_affiliate_transactions_store ON affiliate_transactions(store_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_affiliate_transactions_referral ON affiliate_transactions(referral_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_affiliate_transactions_customer ON affiliate_transactions(customer_user_id, created_at DESC);

-- NFC Smart Business Cards Table
CREATE TABLE IF NOT EXISTS nfc_business_cards (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  username TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  job_title TEXT,
  company_name TEXT,
  whatsapp TEXT,
  email TEXT,
  website TEXT,
  instagram TEXT,
  facebook TEXT,
  linkedin TEXT,
  tiktok TEXT,
  snapchat TEXT,
  twitter TEXT,
  youtube TEXT,
  custom_link_1_name TEXT,
  custom_link_1_url TEXT,
  custom_link_2_name TEXT,
  custom_link_2_url TEXT,
  cv_url TEXT,
  certificates_url TEXT,
  logo_url TEXT,
  profile_image_url TEXT,
  qr_code_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Add new columns if they don't exist (for existing databases)
ALTER TABLE nfc_business_cards ADD COLUMN IF NOT EXISTS tiktok TEXT;
ALTER TABLE nfc_business_cards ADD COLUMN IF NOT EXISTS snapchat TEXT;
ALTER TABLE nfc_business_cards ADD COLUMN IF NOT EXISTS twitter TEXT;
ALTER TABLE nfc_business_cards ADD COLUMN IF NOT EXISTS youtube TEXT;
ALTER TABLE nfc_business_cards ADD COLUMN IF NOT EXISTS custom_link_1_name TEXT;
ALTER TABLE nfc_business_cards ADD COLUMN IF NOT EXISTS custom_link_1_url TEXT;
ALTER TABLE nfc_business_cards ADD COLUMN IF NOT EXISTS custom_link_2_name TEXT;
ALTER TABLE nfc_business_cards ADD COLUMN IF NOT EXISTS custom_link_2_url TEXT;
ALTER TABLE nfc_business_cards ADD COLUMN IF NOT EXISTS qr_code_url TEXT;
ALTER TABLE nfc_business_cards ADD COLUMN IF NOT EXISTS cv_url TEXT;
ALTER TABLE nfc_business_cards ADD COLUMN IF NOT EXISTS certificates_url TEXT;

CREATE INDEX IF NOT EXISTS idx_nfc_cards_user ON nfc_business_cards(user_id);
CREATE INDEX IF NOT EXISTS idx_nfc_cards_username ON nfc_business_cards(username);
CREATE INDEX IF NOT EXISTS idx_nfc_cards_active ON nfc_business_cards(is_active);

CREATE TABLE IF NOT EXISTS platform_analytics (
  id TEXT PRIMARY KEY,
  metric_name TEXT NOT NULL,
  metric_value DOUBLE PRECISION NOT NULL,
  metric_type TEXT NOT NULL, -- 'visitors', 'sales', 'revenue', 'commissions'
  store_id TEXT REFERENCES vendor_stores (id) ON DELETE SET NULL,
  period_start TIMESTAMPTZ NOT NULL,
  period_end TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_platform_analytics_metric ON platform_analytics(metric_name, period_start DESC);
CREATE INDEX IF NOT EXISTS idx_platform_analytics_store ON platform_analytics(store_id, period_start DESC);

-- Enable RLS for nfc_business_cards
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_tables 
    WHERE schemaname = 'public' 
    AND tablename = 'nfc_business_cards'
  ) THEN
    ALTER TABLE nfc_business_cards ENABLE ROW LEVEL SECURITY;
    ALTER TABLE nfc_business_cards FORCE ROW LEVEL SECURITY;
  END IF;
END $$;

-- RLS Policies: Users can only access their own cards
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_tables 
    WHERE schemaname = 'public' 
    AND tablename = 'nfc_business_cards'
  ) THEN
    DROP POLICY IF EXISTS nfc_cards_select_own ON nfc_business_cards;
    CREATE POLICY nfc_cards_select_own ON nfc_business_cards
      FOR SELECT
      USING (user_id = current_setting('app.current_user_id')::TEXT);
    
    DROP POLICY IF EXISTS nfc_cards_insert_own ON nfc_business_cards;
    CREATE POLICY nfc_cards_insert_own ON nfc_business_cards
      FOR INSERT
      WITH CHECK (user_id = current_setting('app.current_user_id')::TEXT);
    
    DROP POLICY IF EXISTS nfc_cards_update_own ON nfc_business_cards;
    CREATE POLICY nfc_cards_update_own ON nfc_business_cards
      FOR UPDATE
      USING (user_id = current_setting('app.current_user_id')::TEXT);
    
    DROP POLICY IF EXISTS nfc_cards_delete_own ON nfc_business_cards;
    CREATE POLICY nfc_cards_delete_own ON nfc_business_cards
      FOR DELETE
      USING (user_id = current_setting('app.current_user_id')::TEXT);
    
    -- Super Admin can access all cards
    DROP POLICY IF EXISTS nfc_cards_admin_all ON nfc_business_cards;
    CREATE POLICY nfc_cards_admin_all ON nfc_business_cards
      FOR ALL
      USING (
        EXISTS (
          SELECT 1 FROM users 
          WHERE id = current_setting('app.current_user_id')::TEXT 
          AND role = 'superadmin'
        )
      );
  END IF;
END $$;

-- Cash Drawer Summary Table
CREATE TABLE IF NOT EXISTS cash_drawer_summaries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  employee_id TEXT,
  summary_date DATE NOT NULL,
  opening_balance DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_sales DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_expenses DOUBLE PRECISION NOT NULL DEFAULT 0,
  expected_cash DOUBLE PRECISION NOT NULL DEFAULT 0,
  actual_cash DOUBLE PRECISION,
  difference DOUBLE PRECISION,
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cash_drawer_summaries_user ON cash_drawer_summaries(user_id, summary_date DESC);
CREATE INDEX IF NOT EXISTS idx_cash_drawer_summaries_employee ON cash_drawer_summaries(employee_id, summary_date DESC);

CREATE TABLE IF NOT EXISTS media_library (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'youtube',
  title TEXT NOT NULL,
  url TEXT,
  youtube_video_id TEXT,
  file_path TEXT,
  file_name TEXT,
  file_mime TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_media_library_user ON media_library (user_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_media_library_type ON media_library (type);

ALTER TABLE media_library ADD COLUMN IF NOT EXISTS is_public INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_media_library_public ON media_library (is_public, sort_order);

-- Academy Media Table - for training academy files
CREATE TABLE IF NOT EXISTS academy_media (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  type TEXT NOT NULL DEFAULT 'video',
  title TEXT,
  description TEXT,
  url TEXT,
  file_path TEXT,
  file_name TEXT,
  file_mime TEXT,
  thumbnail_path TEXT,
  thumbnail_name TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_academy_media_user ON academy_media (user_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_academy_media_type ON academy_media (type);

-- Delivery Hub Owners Table
-- Maps app user IDs to internal delivery hub owner IDs for RLS bypass
CREATE TABLE IF NOT EXISTS delivery_hub_owners (
  app_user_id TEXT PRIMARY KEY,
  owner_id TEXT UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_delivery_hub_owners_owner ON delivery_hub_owners(owner_id);

-- Delivery Hub Stores Table
CREATE TABLE IF NOT EXISTS delivery_hub_stores (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  tagline TEXT,
  theme TEXT NOT NULL DEFAULT 'default',
  banner_url TEXT,
  logo_url TEXT,
  phone TEXT,
  whatsapp TEXT,
  address TEXT,
  city TEXT,
  country TEXT,
  delivery_fee DOUBLE PRECISION DEFAULT 0,
  min_order_amount DOUBLE PRECISION DEFAULT 0,
  facebook_url TEXT,
  instagram_url TEXT,
  tiktok_url TEXT,
  youtube_url TEXT,
  twitter_url TEXT,
  custom_domain TEXT UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_hub_stores_user ON delivery_hub_stores(user_id);
CREATE INDEX IF NOT EXISTS idx_delivery_hub_stores_slug ON delivery_hub_stores(slug);
CREATE INDEX IF NOT EXISTS idx_delivery_hub_stores_custom_domain ON delivery_hub_stores(custom_domain);

ALTER TABLE delivery_hub_stores ADD COLUMN IF NOT EXISTS twitter_url TEXT;
ALTER TABLE delivery_hub_stores ADD COLUMN IF NOT EXISTS logo_url TEXT;
ALTER TABLE delivery_hub_stores ADD COLUMN IF NOT EXISTS phone TEXT;
ALTER TABLE delivery_hub_stores ADD COLUMN IF NOT EXISTS whatsapp TEXT;
ALTER TABLE delivery_hub_stores ADD COLUMN IF NOT EXISTS address TEXT;
ALTER TABLE delivery_hub_stores ADD COLUMN IF NOT EXISTS city TEXT;
ALTER TABLE delivery_hub_stores ADD COLUMN IF NOT EXISTS country TEXT;
ALTER TABLE delivery_hub_stores ADD COLUMN IF NOT EXISTS delivery_fee DOUBLE PRECISION DEFAULT 0;
ALTER TABLE delivery_hub_stores ADD COLUMN IF NOT EXISTS min_order_amount DOUBLE PRECISION DEFAULT 0;

-- Delivery Hub Products Table
CREATE TABLE IF NOT EXISTS delivery_hub_products (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES delivery_hub_stores(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  description TEXT,
  price DOUBLE PRECISION NOT NULL DEFAULT 0,
  image_url TEXT,
  category TEXT,
  stock_quantity INTEGER NOT NULL DEFAULT 0,
  low_stock_threshold INTEGER NOT NULL DEFAULT 10,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_hub_products_store ON delivery_hub_products(store_id);

-- Delivery Hub Orders Table
CREATE TABLE IF NOT EXISTS delivery_hub_orders (
  id TEXT PRIMARY KEY,
  store_id TEXT NOT NULL REFERENCES delivery_hub_stores(id) ON DELETE CASCADE,
  customer_name TEXT,
  customer_phone TEXT,
  customer_address TEXT,
  customer_type TEXT DEFAULT 'customer',
  phone_type TEXT DEFAULT 'phone',
  status TEXT NOT NULL DEFAULT 'pending',
  total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  total DOUBLE PRECISION NOT NULL DEFAULT 0,
  notes TEXT,
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_delivery_hub_orders_store ON delivery_hub_orders(store_id);
CREATE INDEX IF NOT EXISTS idx_delivery_hub_orders_status ON delivery_hub_orders(status);

ALTER TABLE delivery_hub_orders ADD COLUMN IF NOT EXISTS customer_type TEXT DEFAULT 'customer';
ALTER TABLE delivery_hub_orders ADD COLUMN IF NOT EXISTS phone_type TEXT DEFAULT 'phone';
ALTER TABLE delivery_hub_orders ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE delivery_hub_orders ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;

-- Delivery Hub Order Items Table
CREATE TABLE IF NOT EXISTS delivery_hub_order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES delivery_hub_orders(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  title TEXT,
  unit_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  price DOUBLE PRECISION NOT NULL DEFAULT 0,
  quantity INTEGER NOT NULL DEFAULT 1,
  line_total DOUBLE PRECISION NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_delivery_hub_order_items_order ON delivery_hub_order_items(order_id);

ALTER TABLE delivery_hub_order_items ADD COLUMN IF NOT EXISTS title TEXT;
ALTER TABLE delivery_hub_order_items ADD COLUMN IF NOT EXISTS price DOUBLE PRECISION NOT NULL DEFAULT 0;

-- POS Agent Tokens Table
CREATE TABLE IF NOT EXISTS pos_agent_tokens (
  id TEXT PRIMARY KEY,
  token TEXT UNIQUE NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employee_id TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ,
  last_used_at TIMESTAMPTZ,
  metadata JSONB
);

CREATE INDEX IF NOT EXISTS idx_pos_agent_tokens_token ON pos_agent_tokens(token);
CREATE INDEX IF NOT EXISTS idx_pos_agent_tokens_user_id ON pos_agent_tokens(user_id);
CREATE INDEX IF NOT EXISTS idx_pos_agent_tokens_employee_id ON pos_agent_tokens(employee_id);
CREATE INDEX IF NOT EXISTS idx_pos_agent_tokens_is_active ON pos_agent_tokens(is_active);

-- POS Agent Sales Table
CREATE TABLE IF NOT EXISTS pos_agent_sales (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employee_id TEXT,
  customer_name TEXT,
  total_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  paid_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  credit_amount DOUBLE PRECISION NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  check_number TEXT,
  check_holder_name TEXT,
  check_holder_cin TEXT,
  tpe_transaction_id TEXT,
  sale_date TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pos_agent_sales_user_id ON pos_agent_sales(user_id);
CREATE INDEX IF NOT EXISTS idx_pos_agent_sales_employee_id ON pos_agent_sales(employee_id);

-- Add check payment fields to pos_agent_sales table
ALTER TABLE pos_agent_sales ADD COLUMN IF NOT EXISTS check_number TEXT;
ALTER TABLE pos_agent_sales ADD COLUMN IF NOT EXISTS check_holder_name TEXT;
ALTER TABLE pos_agent_sales ADD COLUMN IF NOT EXISTS check_holder_cin TEXT;

-- Add TPE payment field to pos_agent_sales table
ALTER TABLE pos_agent_sales ADD COLUMN IF NOT EXISTS tpe_transaction_id TEXT;

-- POS Agent Sales Lines Table
CREATE TABLE IF NOT EXISTS pos_agent_sales_lines (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL REFERENCES pos_agent_sales(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL,
  product_name TEXT NOT NULL,
  quantity DOUBLE PRECISION NOT NULL DEFAULT 0,
  unit_price DOUBLE PRECISION NOT NULL DEFAULT 0,
  line_total DOUBLE PRECISION NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_pos_agent_sales_lines_sale_id ON pos_agent_sales_lines(sale_id);

-- Add quantity_grams column to pos_agent_sales_lines table
ALTER TABLE pos_agent_sales_lines ADD COLUMN IF NOT EXISTS quantity_grams DOUBLE PRECISION DEFAULT 0;

-- Add sale_unit column to pos_agent_sales_lines table
ALTER TABLE pos_agent_sales_lines ADD COLUMN IF NOT EXISTS sale_unit TEXT DEFAULT 'piece';

-- POS Agent Attendance Table
CREATE TABLE IF NOT EXISTS pos_agent_attendance (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  employee_id TEXT,
  clock_in_time TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  clock_out_time TIMESTAMPTZ,
  work_duration_minutes DOUBLE PRECISION
);

CREATE INDEX IF NOT EXISTS idx_pos_agent_attendance_user_id ON pos_agent_attendance(user_id);
CREATE INDEX IF NOT EXISTS idx_pos_agent_attendance_employee_id ON pos_agent_attendance(employee_id);

-- Delivery Hub Stores - Social Media Fields
-- These ALTER TABLE statements will be applied to the Supabase delivery_hub_stores table
-- Note: The actual table creation is in Supabase, these are just field additions

-- Add social media URL fields to delivery_hub_stores table (if they don't exist)
-- These should be run in Supabase SQL editor or via migration
/*
ALTER TABLE public.delivery_hub_stores
ADD COLUMN IF NOT EXISTS facebook_url TEXT,
ADD COLUMN IF NOT EXISTS instagram_url TEXT,
ADD COLUMN IF NOT EXISTS tiktok_url TEXT,
ADD COLUMN IF NOT EXISTS youtube_url TEXT;
*/

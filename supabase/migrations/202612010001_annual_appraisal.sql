-- Annual appraisal (KPI): HR assigns a staff member and picks every rater. Part A raters see the task in Announcement, Part B superiors in
-- Performance Review; HR and three directors do theirs in Individual Sign In. Marks, pay figures and signatures are private, so there is no
-- row-level access policy: the tables are read and written only by the API with the service key.
-- Only new tables are added; nothing that exists is changed.

create table if not exists public.hr_appraisals (
  id uuid primary key default gen_random_uuid(),
  -- The staff member appraised. The name, code, position and branch are kept as they were when assigned.
  employee_id uuid references public.hr_employees(id) on delete set null,
  staff_name text not null,
  employee_code text not null default '',
  designation text not null default '',
  company text not null default '',
  form_key text not null check (form_key in ('pembantu', 'adminKlinikal', 'eksekutif')),
  -- The questions as assigned, so a later change to a form does not shift marks already given.
  questions jsonb not null,
  period text not null,
  stage text not null default 'rating' check (stage in ('rating', 'hr', 'director', 'completed')),
  -- Who does the HR part: the HR officer, or another person when the HR officer is the one appraised.
  hr_officer_id uuid references public.hr_employees(id) on delete set null,
  -- Bahagian 4, 6 and 7, with the position rate and demerit.
  hr_part jsonb not null default '{}'::jsonb,
  -- The calculation as sent to the directors.
  result jsonb,
  sent_at timestamptz,
  returned_by text not null default '',
  return_reason text not null default '',
  completed_at timestamptz,
  created_by text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- One appraisal per staff member for a period.
create unique index if not exists hr_appraisals_staff_period_idx on public.hr_appraisals(employee_id, lower(period));
create index if not exists hr_appraisals_stage_idx on public.hr_appraisals(stage);

create table if not exists public.hr_appraisal_raters (
  id uuid primary key default gen_random_uuid(),
  appraisal_id uuid not null references public.hr_appraisals(id) on delete cascade,
  employee_id uuid references public.hr_employees(id) on delete set null,
  rater_name text not null,
  job_title text not null default '',
  part text not null check (part in ('A', 'B')),
  -- The order of the superiors in Part B: the next one gets the task when the one before has submitted.
  seq smallint not null default 1,
  marks jsonb not null default '[]'::jsonb,
  submitted_at timestamptz,
  created_at timestamptz not null default now()
);
-- A person rates a staff member only once.
create unique index if not exists hr_appraisal_raters_once_idx on public.hr_appraisal_raters(appraisal_id, employee_id);
create index if not exists hr_appraisal_raters_person_idx on public.hr_appraisal_raters(employee_id, submitted_at);

-- Bahagian 8: the directors, in order. Returning an appraisal to HR clears its signatures.
create table if not exists public.hr_appraisal_approvals (
  id uuid primary key default gen_random_uuid(),
  appraisal_id uuid not null references public.hr_appraisals(id) on delete cascade,
  seq smallint not null check (seq between 1 and 3),
  employee_id uuid references public.hr_employees(id) on delete set null,
  director_name text not null,
  job_title text not null default '',
  office text not null default '',
  comment text not null default '',
  -- The drawn signature (a picture); lists must not read this column.
  signature text,
  signed_at timestamptz
);
create unique index if not exists hr_appraisal_approvals_seq_idx on public.hr_appraisal_approvals(appraisal_id, seq);
create index if not exists hr_appraisal_approvals_person_idx on public.hr_appraisal_approvals(employee_id, signed_at);

alter table public.hr_appraisals enable row level security;
alter table public.hr_appraisal_raters enable row level security;
alter table public.hr_appraisal_approvals enable row level security;

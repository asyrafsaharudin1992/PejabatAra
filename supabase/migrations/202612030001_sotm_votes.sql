-- Staff of the Month voting inside AraOffice: one ballot per staff member for a month. Who voted for whom is secret, so there is no
-- row-level access policy: the table is read and written only by the API with the service key, and the API returns HR the counts alone.
-- Only a new table is added; nothing that exists is changed.
create table if not exists public.hr_sotm_votes (
  month text not null check (month ~ '^[0-9]{4}-[0-9]{2}$'),
  employee_id uuid not null references public.hr_employees(id) on delete cascade,
  company text not null check (company in ('KJ', 'SK')),
  -- One chosen staff member (hr_employees id) for each question, in the order of the questions.
  answers jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (month, employee_id)
);
alter table public.hr_sotm_votes enable row level security;

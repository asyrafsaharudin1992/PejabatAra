begin;

-- Resignation proration counts whole calendar months worked in the year, as Infotech does:
-- a month joined after the 1st is not counted, and the month of the last day counts only when that day is the last of the month.
-- (Joined 3 Feb, left 19 Dec = March to November = 9 months.) Same rule as src/lib/annualLeaveProration.ts.
create or replace function public.hr_resignation_earned(eligible numeric, balance_year integer, joined date, last_day date)
returns numeric language plpgsql immutable set search_path = public as $$
declare
  starts date;
  first_month integer;
  last_month integer;
  months integer;
begin
  if last_day is null or balance_year <= 0 or last_day > make_date(balance_year, 12, 31) then return null; end if;
  starts := greatest(coalesce(joined, make_date(balance_year, 1, 1)), make_date(balance_year, 1, 1));
  if last_day < starts then return 0; end if;
  first_month := extract(year from starts)::integer * 12 + extract(month from starts)::integer - 1 + (case when extract(day from starts) > 1 then 1 else 0 end);
  last_month := extract(year from last_day)::integer * 12 + extract(month from last_day)::integer - 1
    - (case when last_day = (date_trunc('month', last_day) + interval '1 month' - interval '1 day')::date then 0 else 1 end);
  months := greatest(0, least(12, last_month - first_month + 1));
  return round(eligible * months / 12);
end;
$$;

-- Recalculate the annual leave of staff who have a last day (the trigger does the work on update).
update public.hr_leave_balances b set updated_at = now()
from public.hr_employees e
where b.employee_id = e.id and b.leave_group = 'AL' and e.resign_date is not null
  and b.year > 0 and e.resign_date <= make_date(b.year, 12, 31);

commit;

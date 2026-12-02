create table public.payroll_payout_simulations (
  payroll_record_id uuid primary key references public.payroll_records(id),
  employee_id uuid not null references public.employees(id),
  period_start date not null,
  period_end date not null,
  amount numeric(14,2) not null check (amount > 0),
  created_at timestamptz not null default now(),
  unique (employee_id, period_start, period_end)
);
alter table public.payroll_payout_simulations enable row level security;
create policy manager_read on public.payroll_payout_simulations for select to authenticated
using (exists (select 1 from public.profiles where id = auth.uid() and lower(role) = 'manager'));
revoke all on public.payroll_payout_simulations from anon, authenticated;
grant select on public.payroll_payout_simulations to authenticated;
grant select, insert on public.payroll_payout_simulations to service_role;

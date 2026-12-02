'use server'

import { createClient } from '@/utils/supabase/server'
import { createClient as createAdmin } from '@supabase/supabase-js'

async function manager() {
  const db = await createClient()
  const { data: { user } } = await db.auth.getUser()
  if (!user) throw new Error('Sign in as a manager.')
  const { data } = await db.from('profiles').select('role').eq('id', user.id).single()
  if (data?.role.toLowerCase() !== 'manager') throw new Error('Manager access required.')
  return db
}

async function record(id: string) {
  const db = await manager()
  const { data, error } = await db.from('payroll_records')
    .select('id, employee_id, net_pay, regular_hours, overtime_hours, employees!payroll_records_employee_id_fkey(first_name,last_name), payroll_runs!inner(status,pay_period_start,pay_period_end)')
    .eq('id',id).eq('payroll_runs.status','COMPLETED').single()
  if (error || !data?.employee_id || !data.payroll_runs) throw new Error('Completed payroll record required.')
  return data
}

export async function prepare(message: string) {
  const db = await manager()
  if (!message.trim() || message.length > 4000) throw new Error('Enter up to 4,000 characters.')
  const response = await fetch('http://127.0.0.1:11434/api/chat', {
    method:'POST', redirect:'error', headers:{'Content-Type':'application/json'}, signal:AbortSignal.timeout(60000),
    body:JSON.stringify({model:process.env.OLLAMA_MODEL || 'qwen3:4b-instruct',stream:false,format:'json',
      messages:[{role:'system',content:'Extract only explicit payroll details. Return JSON with start and end (YYYY-MM-DD or null), employees (array of {name: full name, hours: number or null}). Missing year or ambiguous date means null. Never infer people, hours or dates.'},{role:'user',content:message}]})
  })
  if (!response.ok) throw new Error('Payroll language model unavailable.')
  const draft = JSON.parse((await response.json()).message.content)
  const date = (v: unknown) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v)
  if (!date(draft.start) || !date(draft.end) || draft.start > draft.end || !Array.isArray(draft.employees) || !draft.employees.length || draft.employees.length > 50)
    throw new Error('Include full employee names and both pay-period dates with the year.')
  const {data:run,error} = await db.from('payroll_runs').select('id').eq('status','COMPLETED')
    .eq('pay_period_start',draft.start).eq('pay_period_end',draft.end).maybeSingle()
  if (error) throw new Error('Unable to identify a unique payroll run.')
  if (!run) throw new Error('Complete payroll for this period in PayCore, then prepare the payouts.')
  const {data:rows,error:readError} = await db.from('payroll_records')
    .select('id,net_pay,regular_hours,overtime_hours,employees!payroll_records_employee_id_fkey(first_name,last_name)')
    .eq('payroll_run_id',run.id).limit(1000)
  if (readError || !rows || rows.length >= 1000) throw new Error('Unable to verify the complete payroll roster.')
  const normalize = (v:string) => v.trim().replace(/\s+/g,' ').toLowerCase()
  const seen = new Set<string>()
  return draft.employees.map((person:{name:string,hours:number|null}) => {
    if (typeof person?.name !== 'string' || !person.name.trim()) throw new Error('Include each employee’s full name.')
    const name = normalize(person.name)
    const matches = rows.filter(r => r.employees && normalize(r.employees.first_name+' '+r.employees.last_name) === name)
    const row = matches.length === 1 ? matches[0] : null
    const hours = row ? (row.regular_hours ?? 0)+(row.overtime_hours ?? 0) : null
    let issue = ''
    if (!row) issue = matches.length ? 'Multiple matching records. Resolve the duplicate before submitting.' : 'Check the employee name and pay period.'
    else if (seen.has(name)) issue = 'Duplicate request. List this employee once.'
    else if (person.hours != null && person.hours !== hours) issue = 'Requested hours ('+person.hours+') differ from payroll. Review the timesheet.'
    else if (!(row.net_pay > 0)) issue = 'No positive net pay to transfer.'
    seen.add(name)
    return {id:row?.id ?? '',name:person.name,hours,amount:row?.net_pay ?? 0,start:draft.start as string,end:draft.end as string,issue}
  }) as {id:string,name:string,hours:number|null,amount:number,start:string,end:string,issue:string}[]
}

function ledger() {
  if (!process.env.SUPABASE_SERVICE_ROLE_KEY) throw new Error('Configure the payout ledger service key.')
  return createAdmin(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY).from('payroll_payout_simulations')
}

export async function submit(id:string, reviewedAmount:number) {
  const row=await record(id)
  if (row.net_pay !== reviewedAmount || !(row.net_pay > 0)) throw new Error('Pay changed. Prepare a fresh review.')
  const {error}=await ledger().insert({payroll_record_id:id,employee_id:row.employee_id,period_start:row.payroll_runs.pay_period_start,period_end:row.payroll_runs.pay_period_end,amount:row.net_pay})
  if (error && error.code !== '23505') throw new Error('Unable to save the simulated payout.')
  return status(id)
}

export async function status(id:string) {
  await record(id)
  const {data,error}=await ledger().select('amount').eq('payroll_record_id',id).maybeSingle()
  if (error) throw new Error('Could not read simulation status.')
  return data ? 'Simulated · USD '+Number(data.amount).toFixed(2) : 'Ready'
}

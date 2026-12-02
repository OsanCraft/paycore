'use client'

import { useState } from 'react'
import { prepare, submit, status } from './actions'

export default function PayrollAssistant() {
  const [message,setMessage] = useState('')
  const [rows,setRows] = useState<Awaited<ReturnType<typeof prepare>>>([])
  const [feedback,setFeedback] = useState('')
  const [states,setStates] = useState<Record<string,string>>({})
  const [busy,setBusy] = useState(false)

  async function review() {
    setBusy(true)
    setFeedback('')
    setRows([])
    setStates({})
    try { setRows(await prepare(message)) }
    catch (e) { setFeedback(e instanceof Error ? e.message : 'Review failed.') }
    finally { setBusy(false) }
  }

  async function processRows(send:boolean) {
    setBusy(true)
    try {
      for (const row of rows) {
        if (!row.id || row.issue || (send && states[row.id] && states[row.id] !== 'Ready')) continue
        try {
          const result=send ? await submit(row.id,row.amount) : await status(row.id)
          setStates(current => ({...current,[row.id]:result}))
        } catch(e) {
          setStates(current => ({...current,[row.id]:e instanceof Error ? e.message : 'Request failed.'}))
        }
      }
    } finally { setBusy(false) }
  }

  return <main className="container mx-auto max-w-4xl space-y-5 p-6">
    <h1 className="text-2xl font-semibold">Payroll assistant</h1>
    <label className="block" htmlFor="request">Enter employee names, optional hours, and the dates of a completed payroll run.</label>
    <textarea id="request" className="w-full rounded border p-3" rows={4} disabled={busy}
      placeholder="Prepare payouts for Sam Lee (80 hours) and Jordan Bell for November 1–14, 2026."
      value={message} onChange={e=>{setMessage(e.target.value);setRows([]);setFeedback('')}} />
    <button className="rounded border px-4 py-2" disabled={busy || !message.trim()} onClick={review}>Review payroll</button>
    <p role="status">{busy ? 'Working…' : feedback}</p>
    {rows.length > 0 && <>
      <h2 className="font-semibold">Payout simulation · {rows[0].start} to {rows[0].end}</h2>
      <ul className="divide-y">{rows.map((r,i)=><li key={i} className="py-3">
        <strong>{r.name}</strong> · {r.hours ?? 'Unknown'} hours · USD {r.amount.toFixed(2)}
        <p aria-live="polite">{r.issue || states[r.id] || 'Ready for review'}</p>
      </li>)}</ul>
      <div className="flex flex-wrap gap-3">
        <button className="rounded border px-4 py-2" disabled={busy || rows.some(r=>r.issue) || rows.every(r=>states[r.id] && states[r.id]!=='Ready')} onClick={()=>processRows(true)}>Approve and simulate payouts</button>
        <button className="rounded border px-4 py-2" disabled={busy} onClick={()=>processRows(false)}>Refresh simulation status</button>
      </div>
    </>}
  </main>
}

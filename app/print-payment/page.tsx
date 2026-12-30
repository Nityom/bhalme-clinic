'use client';
import React, { useEffect, useState } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import type { Id } from '@/convex/_generated/dataModel';

export default function PrintPayment() {
  const [id, setId] = useState<Id<'payment_transactions'> | null>(null);
  useEffect(() => { setId(new URLSearchParams(window.location.search).get('id') as Id<'payment_transactions'> | null); }, []);
  const data = useQuery(api.patient_management.receipt, id ? { id } : 'skip');
  return <main style={{ maxWidth: 600, margin: '40px auto', fontFamily: 'sans-serif', padding: 24 }}>
    <button onClick={() => window.print()} className="print:hidden">Print receipt</button>
    <h1>{data?.payment.refund_of ? "Refund receipt" : "Payment receipt"}</h1>{!id ? <p>No receipt selected.</p> : data === undefined ? <p>Loading receipt…</p> : !data ? <p>Receipt not found.</p> : <>
      <p>Receipt: {data.payment.receipt_number || '—'}</p><p>Date: {new Date(data.payment.payment_date).toLocaleString('en-IN')}</p><p>Patient: {data.patient?.name || '—'} ({data.bill?.reference_number || '—'})</p><p>Bill: {data.bill?.bill_number || '—'}</p><p>Payment mode: {data.payment.payment_method || '—'}</p><p><strong>{data.payment.refund_of ? "Amount refunded" : "Amount received"}: ₹{Math.abs(data.payment.amount).toFixed(2)}</strong></p>
      {data.payment.refund_of && <p>Original receipt: {data.originalReceipt || data.payment.refund_of}<br />Reason: {data.payment.notes}</p>}
      {data.payment.notes && <p>Notes: {data.payment.notes}</p>}
      {(data.audits?.length || 0) > 0 && (
        <div style={{ marginTop: 16, paddingTop: 12, borderTop: '1px solid #e2e8f0' }}>
          <h2 style={{ fontSize: 14, margin: '0 0 6px' }}>Payment correction history</h2>
          {data.audits.map((audit: any) => (
            <p key={audit._id} style={{ fontSize: 13, margin: '4px 0' }}>
              {new Date(audit.changed_at).toLocaleString('en-IN')} · ₹{Number(audit.before?.amount || 0).toFixed(2)} → ₹{Number(audit.after?.amount || 0).toFixed(2)} · Reason: {audit.reason}
            </p>
          ))}
        </div>
      )}
    </>}
  </main>;
}

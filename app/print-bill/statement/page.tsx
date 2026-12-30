'use client';

import { useEffect, useState, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import PrintableBill from '@/components/PrintableBill';
import { filterNonMedicineBillItems } from '@/services/bills';
import { formatDate as formatDateUtil } from '@/lib/utils';
import { ConvexHttpClient } from 'convex/browser';
// @ts-ignore
import { api } from '@/convex/_generated/api';

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
if (!convexUrl) throw new Error('NEXT_PUBLIC_CONVEX_URL is not configured.');
const convex = new ConvexHttpClient(convexUrl);

interface BillItem {
  id?: number;
  description: string;
  quantity: number;
  unitPrice: number;
  unit?: string;
  total: number;
  itemType?: 'medicine' | 'procedure' | 'consultation' | 'other';
  date?: string;
}

interface BillData {
  billNumber: string;
  billDate: string;
  patientName: string;
  patientPhone?: string;
  patientAge?: string;
  patientSex?: string;
  items: BillItem[];
  subtotal: number;
  discount: number;
  total: number;
  amountPaid: number;
  balance: number;
  signature: string;
  doctorName: string;
  paymentTransactions: { amount: number; payment_date: string; payment_method?: string; receipt_number?: string; notes?: string }[];
  correctionReasons?: string[];
}

function StatementContent() {
  const searchParams = useSearchParams();
  const billIdsParam = searchParams.get('billIds') || '';
  const signatureParam = searchParams.get('signature') || 'sign.png';
  const doctorNameParam = searchParams.get('doctorName') || 'Dr. Nitin Bhalme';
  const [bills, setBills] = useState<BillData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (loading || error || bills.length === 0 || searchParams.get('autoPrint') !== 'true') return;
    const timer = window.setTimeout(() => window.print(), 500);
    return () => window.clearTimeout(timer);
  }, [loading, error, bills.length, searchParams]);

  useEffect(() => {
    const fetchBills = async () => {
      const ids = billIdsParam.split(',').filter(Boolean).slice(0, 1);
      if (ids.length === 0) {
        setError('No bill IDs provided');
        setLoading(false);
        return;
      }

      try {
        const formatDate = (ts: number | string | undefined) => {
          return formatDateUtil(ts || new Date());
        };

        const fetched = await Promise.all(
          ids.map((id) => convex.query(api.bills.getById, { id: id as any }))
        );

        // Resolve doctor_name from each bill's linked prescription
        const doctorNameForBill = async (bill: any): Promise<{ signature: string; doctorName: string }> => {
          try {
            if (bill.prescription_id && !bill.prescription_id.startsWith('OPD_VISIT:') && !['DIRECT_BILL', 'IPD_DIRECT'].includes(bill.prescription_id)) {
              const rx = await convex.query(api.prescriptions.getById, { id: bill.prescription_id as any });
              if (rx?.doctor_name) {
                const isGyn = /minal|swati|shillpa|shilpa|anjali|gyn/i.test(rx.doctor_name);
                return {
                  signature: isGyn ? 'sign1.png' : 'sign.png',
                  doctorName: rx.doctor_name,
                };
              }
            }
          } catch {}
          const isDocGyn = /minal|swati|shillpa|shilpa|anjali|gyn/i.test(doctorNameParam);
          return { signature: isDocGyn ? 'sign1.png' : 'sign.png', doctorName: doctorNameParam };
        };

        const billDataList: BillData[] = await Promise.all(
          fetched
            .filter((bill): bill is NonNullable<typeof bill> => !!bill)
            .map(async (bill) => {
              const { signature, doctorName } = await doctorNameForBill(bill);

              // Fetch payment transactions for this bill
              let paymentTransactions: { amount: number; payment_date: string; payment_method?: string; receipt_number?: string; notes?: string }[] = [];
              try {
                const txns = await convex.query(api.payment_transactions.listByBill, { bill_id: bill._id as string });
                if (Array.isArray(txns)) {
                  paymentTransactions = txns.map((t: any) => ({
                    amount: t.amount,
                    payment_date: t.payment_date,
                    payment_method: t.payment_method,
                    receipt_number: t.receipt_number,
                    notes: t.notes,
                  }));
                }
              } catch {}

            const isPrescriptionBill = Boolean(
              bill.prescription_id && !bill.prescription_id.startsWith('OPD_VISIT:') && !['DIRECT_BILL', 'IPD_DIRECT'].includes(bill.prescription_id)
            );
            const filteredRaw = isPrescriptionBill && Array.isArray(bill.items)
              ? filterNonMedicineBillItems(bill.items)
              : bill.items;

            const items = Array.isArray(filteredRaw)
              ? filteredRaw.map((item: any) => ({
                  id: item.id,
                  description: item.description,
                  quantity: parseFloat(item.quantity) || 1,
                  unitPrice: parseFloat(item.unit_price ?? item.unitPrice) || 0,
                  unit: item.unit || (item.item_type === 'medicine' || item.itemType === 'medicine' ? 'PCS' : 'EACH'),
                  total: parseFloat(item.total) || (parseFloat(item.quantity) * parseFloat(item.unit_price ?? item.unitPrice)),
                  itemType: item.itemType || item.item_type || 'other',
                  date: item.date,
                }))
              : [];

            let total = bill.total_amount || 0;
            const discount = (bill as any).discount_amount || 0;
            if (isPrescriptionBill && Array.isArray(bill.items) && filteredRaw.length !== bill.items.length) {
              const nonMedSubtotal = items.reduce((sum: number, it: any) => sum + (it.total || 0), 0);
              total = Math.max(0, nonMedSubtotal - discount);
            }
            const amountPaid = bill.paid_amount || 0;
            const balance = Math.max(0, total - amountPaid);

            return {
              billNumber: (bill as any).bill_number || bill._id,
              billDate: formatDate(bill._creationTime),
              patientName: (bill as any).patient_name || 'N/A',
              patientPhone: (bill as any).phone_number || '',
              patientAge: (bill as any).patient_age?.toString() || '',
              patientSex: (bill as any).patient_sex || '',
              items,
              subtotal: total + discount,
              discount,
              total,
              amountPaid,
              balance,
              signature,
              doctorName,
              paymentTransactions,
              correctionReasons: (bill as any).correction_reasons || [],
            };
          })
        );

        setBills(billDataList);
      } catch (err) {
        console.error('Error fetching bills:', err);
        setError(err instanceof Error ? err.message : 'Failed to load bills');
      } finally {
        setLoading(false);
      }
    };

    fetchBills();
  }, [billIdsParam]);

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
          <p className="text-gray-600">Loading bills...</p>
        </div>
      </div>
    );
  }

  if (error || bills.length === 0) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="text-red-600 text-xl mb-4">⚠️ Error</div>
          <p className="text-gray-600">{error || 'No bills found'}</p>
        </div>
      </div>
    );
  }

  return (
    <>
      <style>{`
        @media print {
          .no-print { display: none !important; }
        }
      `}</style>
      {bills[0] && <PrintableBill {...bills[0]} />}
    </>
  );
}

export default function StatementPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-screen">
          <div className="text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
            <p className="text-gray-600">Loading...</p>
          </div>
        </div>
      }
    >
      <StatementContent />
    </Suspense>
  );
}

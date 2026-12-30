'use client';

import React, { useEffect, useState } from 'react';
import { Printer, Check, X, ArrowLeft } from 'lucide-react';
import { hospitalConfig } from '@/config/hospital';
import { formatDate } from '@/lib/utils';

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

export interface PaymentTransaction {
  amount: number;
  payment_date: string;
  payment_method?: string;
  receipt_number?: string;
  notes?: string;
}

interface PrintableBillProps {
  billNumber: string;
  billDate: string;
  patientName: string;
  patientPhone?: string;
  patientAge?: string;
  patientSex?: string;
  items: BillItem[];
  subtotal: number;
  discount?: number;
  total: number;
  amountPaid?: number;
  balance?: number;
  termsAndConditions?: string;
  showPrintButton?: boolean;
  signature?: string;
  doctorName?: string;
  paymentTransactions?: PaymentTransaction[];
  referenceNumber?: string;
  prescriptionId?: string;
  includeSignature?: boolean;
  defaultPageSize?: 'A6' | 'A7' | 'A4';
  isIpdBill?: boolean;
  ipdNumber?: string;
  admitDate?: string;
  dischargeDate?: string;
  patientAddress?: string;
  wardName?: string;
  paymentCategory?: string;
  depositAmount?: number;
  correctionReasons?: string[];
}

const PrintableBill: React.FC<PrintableBillProps> = ({
  billNumber,
  billDate,
  patientName,
  patientPhone,
  patientAge,
  patientSex,
  patientAddress,
  items = [],
  subtotal,
  discount = 0,
  total,
  amountPaid = 0,
  balance = 0,
  termsAndConditions = 'All disputes are subject to Wardha jurisdiction only',
  showPrintButton = true,
  signature = 'sign.png',
  doctorName = 'Dr. Nitin Bhalme',
  paymentTransactions = [],
  referenceNumber,
  prescriptionId,
  includeSignature = true,
  defaultPageSize = 'A6',
  isIpdBill = false,
  ipdNumber,
  admitDate,
  dischargeDate,
  wardName,
  paymentCategory = 'General',
  depositAmount,
  correctionReasons = [],
}) => {
  const [includeSigState, setIncludeSigState] = useState<boolean>(includeSignature);
  const [pageSize, setPageSize] = useState<'A6' | 'A7' | 'A4'>(isIpdBill ? 'A4' : defaultPageSize);
  const [a6Orientation, setA6Orientation] = useState<'portrait' | 'landscape'>('portrait');
  const [autoClose, setAutoClose] = useState<boolean>(!isIpdBill);

  const displayBillDate = formatDate(billDate || new Date());
  const displayAdmitDate = admitDate ? formatDate(admitDate) : displayBillDate;
  const displayDischargeDate = dischargeDate ? formatDate(dischargeDate) : displayBillDate;

  // Initialize from localStorage if present (for standard OPD bills only; IPD bills stay large A4)
  useEffect(() => {
    if (typeof window !== 'undefined' && !isIpdBill) {
      const savedSize = localStorage.getItem('bhalme_bill_paper_size') as 'A6' | 'A7' | 'A4' | null;
      if (savedSize && ['A6', 'A7', 'A4'].includes(savedSize)) {
        setPageSize(savedSize);
      }
      const savedOrientation = localStorage.getItem('bhalme_bill_a6_orientation');
      if (savedOrientation === 'portrait' || savedOrientation === 'landscape') {
        setA6Orientation(savedOrientation);
      }
    }
  }, [isIpdBill]);

  const handleSelectPageSize = (size: 'A6' | 'A7' | 'A4') => {
    setPageSize(size);
    if (typeof window !== 'undefined' && !isIpdBill) {
      localStorage.setItem('bhalme_bill_paper_size', size);
    }
  };

  const handleSelectA6Orientation = (orientation: 'portrait' | 'landscape') => {
    setA6Orientation(orientation);
    if (typeof window !== 'undefined' && !isIpdBill) {
      localStorage.setItem('bhalme_bill_a6_orientation', orientation);
    }
  };

  useEffect(() => {
    setIncludeSigState(includeSignature);
  }, [includeSignature]);

  // Auto-print on load so the print dialog directly opens without needing to click print
  useEffect(() => {
    const timer = setTimeout(() => {
      window.print();
    }, 450);
    return () => clearTimeout(timer);
  }, []);

  // Listen to afterprint event to auto-close tab if enabled (NEVER auto-close for IPD bill)
  useEffect(() => {
    const handleAfterPrint = () => {
      if (autoClose && !isIpdBill) {
        window.close();
      }
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
    };
  }, [autoClose, isIpdBill]);

  const handlePrint = () => {
    window.print();
  };

  const getSignatureSrc = (sig?: string) => {
    const isDocShillpa = /minal|swati|shillpa|shilpa|gyn/i.test(doctorName || '');
    if (!sig || sig === 'sign.png' || sig === '/sign.png') {
      return isDocShillpa ? '/sign1.png' : '/sign.png';
    }
    if (sig.startsWith('data:') || sig.startsWith('http://') || sig.startsWith('https://')) {
      return sig;
    }
    return `/${sig.replace(/^\//, '')}`;
  };

  const formatCurrency = (amount: number) => {
    return `₹ ${Math.round(amount).toLocaleString('en-IN')}`;
  };

  const numberToWords = (num: number): string => {
    if (num === 0) return 'Zero';

    const ones = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
    const teens = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

    const convertLessThanThousand = (n: number): string => {
      if (n === 0) return '';
      if (n < 10) return ones[n];
      if (n < 20) return teens[n - 10];
      if (n < 100) return tens[Math.floor(n / 10)] + (n % 10 !== 0 ? ' ' + ones[n % 10] : '');
      return ones[Math.floor(n / 100)] + ' Hundred' + (n % 100 !== 0 ? ' ' + convertLessThanThousand(n % 100) : '');
    };

    const convertIndianNumbering = (n: number): string => {
      if (n === 0) return 'Zero';

      const crore = Math.floor(n / 10000000);
      const lakh = Math.floor((n % 10000000) / 100000);
      const thousand = Math.floor((n % 100000) / 1000);
      const remainder = n % 1000;

      let result = '';

      if (crore > 0) result += convertLessThanThousand(crore) + ' Crore ';
      if (lakh > 0) result += convertLessThanThousand(lakh) + ' Lakh ';
      if (thousand > 0) result += convertLessThanThousand(thousand) + ' Thousand ';
      if (remainder > 0) result += convertLessThanThousand(remainder);

      return result.trim();
    };

    const rupees = Math.floor(num);
    const paise = Math.round((num - rupees) * 100);

    let words = convertIndianNumbering(rupees) + ' Rupees';
    if (paise > 0) {
      words += ' and ' + convertIndianNumbering(paise) + ' Paise';
    }
    return words + ' Only';
  };

  const formattedBillNumber = billNumber || '';

  // Dynamic CSS according to selected page size
  const getPageStyles = () => {
    if (isIpdBill || pageSize === 'A4') {
      return `
        @media print {
          @page {
            size: A4 portrait;
            margin: 6mm 8mm 6mm 8mm;
          }
          .printable-page {
            width: 100% !important;
            max-width: 210mm !important;
            padding: 4mm 6mm !important;
            font-size: 11px !important;
            line-height: 1.3 !important;
          }
        }
        @media screen {
          .printable-page {
            max-width: 210mm;
            padding: 8mm 12mm;
            font-size: 11.5px;
          }
        }
      `;
    }

    if (pageSize === 'A7') {
      return `
        @media print {
          @page {
            size: 74mm 105mm portrait;
            margin: 2mm 2.5mm 2mm 2.5mm;
          }
          .printable-page {
            width: 100% !important;
            max-width: 74mm !important;
            min-height: 100mm !important;
            padding: 2mm 2.5mm !important;
            font-size: 8px !important;
            line-height: 1.15 !important;
          }
        }
        @media screen {
          .printable-page {
            max-width: 74mm;
            min-height: 105mm;
            padding: 3mm 3.5mm;
            font-size: 8.5px;
          }
        }
      `;
    }

    if (pageSize === 'A6') {
      const landscape = a6Orientation === 'landscape';
      return `
        @media print {
          @page {
            size: ${landscape ? '148mm 105mm' : '105mm 148mm'};
            margin: 3mm 4mm 3mm 4mm;
          }
          .printable-page {
            width: 100% !important;
            max-width: ${landscape ? '148mm' : '105mm'} !important;
            min-height: ${landscape ? '98mm' : '141mm'} !important;
            padding: 3mm 4mm !important;
            font-size: 9.5px !important;
            line-height: 1.25 !important;
          }
          ${landscape ? `
          .printable-page.a6-landscape {
            padding: 2mm 3mm !important;
            line-height: 1.1 !important;
          }
          .a6-landscape .a6-header {
            padding-bottom: 1mm !important;
            margin-bottom: 1mm !important;
          }
          .a6-landscape .a6-header img {
            height: 6mm !important;
          }
          .a6-landscape .a6-patient-info {
            padding: 1mm !important;
            margin-bottom: 1mm !important;
          }
          .a6-landscape .a6-items {
            margin-bottom: 1mm !important;
          }
          .a6-landscape .a6-items th,
          .a6-landscape .a6-items td {
            padding-top: 0.5mm !important;
            padding-bottom: 0.5mm !important;
          }
          .a6-landscape .a6-totals {
            padding-top: 0.5mm !important;
          }
          .a6-landscape .a6-signature {
            margin-top: 1mm !important;
            padding-top: 0.5mm !important;
          }
          .a6-landscape .a6-signature img {
            height: 6mm !important;
            max-height: 6mm !important;
          }
          ` : ''}
        }
        @media screen {
          .printable-page {
            width: ${landscape ? '148mm' : '105mm'};
            max-width: ${landscape ? '148mm' : '105mm'};
            min-height: ${landscape ? '105mm' : '148mm'};
            padding: 4mm 5mm;
            font-size: 10px;
          }
        }
      `;
    }

    // Default A4
    return `
      @media print {
        @page {
          size: A4 portrait;
          margin: 6mm 8mm 6mm 8mm;
        }
        .printable-page {
          width: 100% !important;
          max-width: 210mm !important;
          min-height: 265mm !important;
          padding: 8mm 12mm !important;
          font-size: 12px !important;
        }
      }
      @media screen {
        .printable-page {
          max-width: 210mm;
          min-height: 275mm;
          padding: 10mm 14mm;
          font-size: 12px;
        }
      }
    `;
  };

  // Top action bar
  const renderToolbar = () => (
    <div className="no-print sticky top-0 z-50 bg-slate-900/95 backdrop-blur text-white shadow-xl border-b border-slate-700/80 px-3 py-2.5 mb-4">
      <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-3">
        {/* Paper Size Selector / Mode Indicator */}
        {isIpdBill ? (
          <div className="flex items-center gap-2 bg-emerald-950/70 border border-emerald-600/50 px-3 py-1.5 rounded-xl">
            <span className="text-emerald-400 font-extrabold text-xs flex items-center gap-1.5">
              <span>📋</span> Official IPD Hospital Bill • A4 (Single Sheet)
            </span>
          </div>
        ) : (
          <div className="flex items-center gap-1 bg-slate-800 p-1 rounded-xl border border-slate-700">
            <span className="text-[10px] font-extrabold text-slate-400 px-2 uppercase tracking-wider">Paper:</span>
            <button
              type="button"
              onClick={() => handleSelectPageSize('A6')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                pageSize === 'A6'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
              }`}
            >
              <span>📄</span>
              <span>{a6Orientation === 'landscape' ? 'A6 (148×105mm)' : 'A6 (105×148mm)'}</span>
              {pageSize === 'A6' && <span className="text-[10px] bg-emerald-800/60 px-1 rounded">Selected</span>}
            </button>
            <button
              type="button"
              onClick={() => handleSelectPageSize('A7')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                pageSize === 'A7'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
              }`}
            >
              <span>🧾</span>
              <span>A7 (74×105mm)</span>
              {pageSize === 'A7' && <span className="text-[10px] bg-emerald-800/60 px-1 rounded">Selected</span>}
            </button>
            <button
              type="button"
              onClick={() => handleSelectPageSize('A4')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                pageSize === 'A4'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'text-slate-300 hover:text-white hover:bg-slate-700'
              }`}
            >
              <span>📋</span>
              <span>A4 (Full Sheet)</span>
              {pageSize === 'A4' && <span className="text-[10px] bg-emerald-800/60 px-1 rounded">Selected</span>}
            </button>
          </div>
        )}

        {!isIpdBill && pageSize === 'A6' && (
          <div className="flex items-center gap-1 bg-slate-800 p-1 rounded-xl border border-slate-700">
            <span className="text-[10px] font-extrabold text-slate-400 px-2 uppercase tracking-wider">Orientation:</span>
            {(['portrait', 'landscape'] as const).map((orientation) => (
              <button
                key={orientation}
                type="button"
                onClick={() => handleSelectA6Orientation(orientation)}
                aria-pressed={a6Orientation === orientation}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  a6Orientation === orientation
                    ? 'bg-emerald-600 text-white shadow'
                    : 'text-slate-300 hover:text-white hover:bg-slate-700'
                }`}
              >
                {orientation === 'portrait' ? 'Portrait' : 'Landscape'}
              </button>
            ))}
          </div>
        )}

        {/* Options */}
        <div className="flex items-center gap-3 text-xs">
          <label className="flex items-center gap-1.5 cursor-pointer text-slate-300 hover:text-white select-none">
            <input
              type="checkbox"
              checked={includeSigState}
              onChange={(e) => setIncludeSigState(e.target.checked)}
              className="w-3.5 h-3.5 rounded border-slate-600 text-emerald-500 focus:ring-0 cursor-pointer"
            />
            <span>Include Sign</span>
          </label>

          {!isIpdBill && (
            <label className="flex items-center gap-1.5 cursor-pointer text-slate-300 hover:text-white select-none" title="Auto-close this tab after printing is finished">
              <input
                type="checkbox"
                checked={autoClose}
                onChange={(e) => setAutoClose(e.target.checked)}
                className="w-3.5 h-3.5 rounded border-slate-600 text-emerald-500 focus:ring-0 cursor-pointer"
              />
              <span className="text-emerald-400 font-medium">Auto-close tab</span>
            </label>
          )}
        </div>

        {/* Print & Close Buttons */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handlePrint}
            className="px-5 py-2 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white font-bold text-xs rounded-xl shadow-lg flex items-center gap-2 transition cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print Bill</span>
          </button>
          <button
            type="button"
            onClick={() => window.close()}
            className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-medium rounded-xl transition cursor-pointer"
            title="Close this window"
          >
            ✕ Close
          </button>
        </div>
      </div>
    </div>
  );

  // -------------------------------------------------------------
  // A7 Mini Receipt Layout (74mm x 105mm)
  // -------------------------------------------------------------
  const renderA7Bill = () => (
    <div className="printable-page bg-white">
      <div>
        {/* Header */}
        <div className="text-center pb-1.5 mb-1.5 border-b border-gray-400">
          <div className="flex items-center justify-center gap-1.5 mb-0.5">
            <img
              src={hospitalConfig.branding.logoUrl}
              alt="Logo"
              className="h-5 w-auto object-contain logo-print"
            />
            <span className="font-extrabold text-[9px] uppercase tracking-wide text-gray-900 leading-tight">
              {hospitalConfig.name}
            </span>
          </div>
          <div className="text-[7px] text-gray-600 leading-tight">
            {hospitalConfig.address.city}, {hospitalConfig.address.state} • Ph: {hospitalConfig.contacts.mobile}
          </div>
          <div className="mt-0.5 text-[6.5px] font-bold uppercase tracking-wider text-gray-500 border-t border-dotted border-gray-300 pt-0.5">
            Bill of Supply (Original)
          </div>
        </div>

        {/* Invoice & Patient */}
        <div className="border border-gray-300 rounded p-1 mb-1.5 text-[7.5px] leading-tight bg-gray-50/40">
          <div className="flex justify-between font-semibold text-gray-900">
            <span>Inv: {formattedBillNumber}</span>
            <span>{displayBillDate}</span>
          </div>
          <div className="font-bold text-gray-900 mt-0.5 truncate">
            Pt: {patientName}
            {(patientAge || patientSex) && ` (${patientAge ? `${patientAge}Y` : ''}${patientSex ? `/${patientSex[0]}` : ''})`}
          </div>
          <div className="flex justify-between text-gray-600 mt-0.5">
            <span>UHID: {referenceNumber || '-'}</span>
            {patientPhone && <span>Ph: {patientPhone}</span>}
          </div>
        </div>

        {/* Items Table */}
        <table className="w-full border-collapse mb-1.5 text-[7.5px]">
          <thead>
            <tr className="border-t border-b border-gray-800 bg-gray-100 font-bold text-gray-800">
              <th className="text-left py-0.5 px-0.5">ITEM</th>
              <th className="text-center py-0.5 px-0.5 w-7">QTY</th>
              <th className="text-right py-0.5 px-0.5 w-12">AMT</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => (
              <tr key={idx} className="border-b border-gray-200">
                <td className="py-0.5 px-0.5 font-medium text-gray-900 leading-tight">
                  {item.description}
                </td>
                <td className="py-0.5 px-0.5 text-center text-gray-700">
                  {item.quantity}
                </td>
                <td className="py-0.5 px-0.5 text-right font-bold text-gray-900">
                  ₹{Math.round(item.total).toLocaleString('en-IN')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals Section */}
        <div className="border-t border-gray-800 pt-1 space-y-0.5 text-[7.5px]">
          <div className="flex justify-between text-gray-700">
            <span>Subtotal:</span>
            <span>{formatCurrency(subtotal)}</span>
          </div>
          {discount > 0 && (
            <div className="flex justify-between text-red-600">
              <span>Discount:</span>
              <span>- {formatCurrency(discount)}</span>
            </div>
          )}
          <div className="flex justify-between font-bold text-gray-900 border-t border-dotted border-gray-300 pt-0.5">
            <span>Total:</span>
            <span>{formatCurrency(total)}</span>
          </div>
          <div className="flex justify-between text-gray-700">
            <span>Received:</span>
            <span>{formatCurrency(amountPaid)}</span>
          </div>
          <div className="flex justify-between text-gray-700"><span>Payment mode:</span><span>{paymentTransactions.length ? Array.from(new Set(paymentTransactions.map(t => t.payment_method || 'Not recorded'))).join(', ') : 'Not recorded'}</span></div>
          <div className="flex justify-between font-bold border-t border-gray-800 pt-0.5 text-[8px]">
            <span>Balance:</span>
            <span className={balance > 0 ? 'text-red-600' : 'text-emerald-700'}>{formatCurrency(balance)}</span>
          </div>
          {correctionReasons.length > 0 && (
            <div className="mt-0.5 text-[7px] text-rose-700 leading-tight">
              Correction: {correctionReasons.join(' · ')}
            </div>
          )}
        </div>

        {/* Signature */}
        <div className="mt-2 pt-1 border-t border-dotted border-gray-300 text-right">
          {includeSigState && (
            <div className="flex justify-end mb-0.5">
              <img
                src={getSignatureSrc(signature)}
                alt="Signature"
                className="max-h-5 w-auto object-contain"
              />
            </div>
          )}
          <div className="text-[7.5px] font-bold text-gray-900">{doctorName}</div>
          <div className="text-[6.5px] text-gray-500">Authorized Signatory</div>
        </div>
      </div>

      <div className="mt-auto pt-1 border-t border-gray-200 text-[6.5px] text-gray-400 flex justify-between">
        <span>Wardha jurisdiction</span>
        <span>Svaasth HMS</span>
      </div>
    </div>
  );

  // -------------------------------------------------------------
  // A6 Receipt Layout (105mm x 148mm) - RECOMMENDED
  // -------------------------------------------------------------
  const renderA6Bill = () => (
    <div className={`printable-page bg-white ${a6Orientation === 'landscape' ? 'a6-landscape' : ''}`}>
      <div>
        {/* Header */}
        <div className="a6-header pb-2 mb-2 border-b border-gray-400">
          <div className="flex justify-between items-center text-[8px] text-gray-500 mb-1">
            <span className="font-bold tracking-wider text-gray-700 uppercase">BILL OF SUPPLY</span>
            <span className="border border-gray-300 px-1.5 py-0.2 rounded font-medium">ORIGINAL FOR RECIPIENT</span>
          </div>
          <div className="text-center">
            <div className="flex items-center justify-center gap-2 mb-0.5">
              <img
                src={hospitalConfig.branding.logoUrl}
                alt="Logo"
                className="h-8 w-auto object-contain logo-print"
              />
              <div className="text-left">
                <h1 className="font-extrabold text-[12px] uppercase tracking-wide text-gray-900 leading-tight">
                  {hospitalConfig.name}
                </h1>
                <p className="text-[8px] font-semibold text-emerald-800">Bhalme Clinic</p>
              </div>
            </div>
            <p className="text-[8.5px] text-gray-700 leading-tight mt-1">
              {hospitalConfig.address.fullFormatted}
            </p>
            <p className="text-[8.5px] text-gray-700 font-medium">
              Mobile: +91 {hospitalConfig.contacts.mobile}
            </p>
          </div>
        </div>

        {/* Invoice & Patient Info Box */}
        <div className="a6-patient-info border border-gray-300 rounded-lg p-2 mb-2 text-[9.5px] bg-gray-50/40">
          <div className="flex justify-between items-center font-bold pb-1 border-b border-gray-200 text-gray-900">
            <span>Invoice No: <span className="font-mono">{formattedBillNumber}</span></span>
            <span>Date: {displayBillDate}</span>
          </div>
          <div className="pt-1 flex justify-between items-start">
            <div>
              <div className="font-bold text-gray-900 text-[10px]">{patientName}</div>
              <div className="text-[8.5px] text-gray-600 mt-0.5">
                {(patientAge || patientSex) && (
                  <span>Age/Sex: {patientAge ? `${patientAge}Y` : ''} {patientSex ? `• ${patientSex}` : ''} &nbsp;</span>
                )}
                {patientPhone && <span>• Ph: {patientPhone}</span>}
              </div>
            </div>
            <div className="text-right text-[8.5px] text-gray-600 space-y-0.5">
              {referenceNumber && (
                <div>UHID: <span className="font-mono font-bold text-gray-900">{referenceNumber}</span></div>
              )}
              {prescriptionId && !['DIRECT_BILL', 'OPD_DIRECT', 'IPD_DIRECT'].includes(prescriptionId) && (
                <div>Rx: <span className="font-mono font-bold text-emerald-800">#{prescriptionId.slice(-6)}</span></div>
              )}
            </div>
          </div>
        </div>

        {/* Items Table */}
        <table className="a6-items w-full border-collapse mb-2 text-[9px]">
          <thead>
            <tr className="border-t-2 border-b-2 border-gray-800 bg-gray-100 font-bold text-gray-800">
              <th className="text-left py-1 px-1.5">ITEMS / SERVICES</th>
              <th className="text-center py-1 px-1 w-10">QTY</th>
              <th className="text-right py-1 px-1 w-14">RATE</th>
              <th className="text-right py-1 px-1.5 w-16">AMOUNT</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, idx) => (
              <tr key={idx} className="border-b border-gray-200">
                <td className="py-1 px-1.5 font-medium text-gray-900 leading-snug">
                  <div>{item.description}</div>
                  {item.date && (
                    <div className="text-[7.5px] text-gray-500">
                      {formatDate(item.date)}
                    </div>
                  )}
                </td>
                <td className="py-1 px-1 text-center text-gray-800">
                  {item.quantity}
                </td>
                <td className="py-1 px-1 text-right text-gray-700">
                  ₹{item.unitPrice.toLocaleString('en-IN')}
                </td>
                <td className="py-1 px-1.5 text-right font-bold text-gray-900">
                  ₹{Math.round(item.total).toLocaleString('en-IN')}
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        {/* Totals & Signature */}
        <div className="a6-totals flex justify-between items-start gap-2 pt-1 border-t border-gray-800">
          {/* Left: Words & Terms */}
          <div className="w-1/2 text-[8px] space-y-1">
            <div className="bg-gray-50 p-1.5 rounded border border-gray-200 leading-tight">
              <span className="font-bold text-gray-700">Amount in Words: </span>
              <span className="italic text-gray-600">{numberToWords(total)}</span>
            </div>
            <div className="text-[7.5px] text-gray-500 leading-tight">
              {termsAndConditions}
            </div>
          </div>

          {/* Right: Calculations */}
          <div className="w-1/2 space-y-0.5 text-[9px]">
            <div className="flex justify-between text-gray-700">
              <span>Subtotal:</span>
              <span className="font-medium text-gray-900">{formatCurrency(subtotal)}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-red-600">
                <span>Discount:</span>
                <span>- {formatCurrency(discount)}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-gray-900 border-t border-gray-300 pt-0.5">
              <span>Total Amount:</span>
              <span>{formatCurrency(total)}</span>
            </div>

            {paymentTransactions.length > 0 ? (
              paymentTransactions.map((txn, i) => (
                <div key={i} className="text-[8px] text-gray-600">
                  <div className="flex justify-between">
                    <span>Payment mode: {txn.payment_method || 'Not recorded'}</span>
                    <span>{formatCurrency(txn.amount)}</span>
                  </div>
                  {txn.notes && txn.notes !== txn.receipt_number && (
                    <div className="text-[7px] text-rose-700 leading-tight">{txn.notes}</div>
                  )}
                </div>
              ))
            ) : (
              <div className="flex justify-between text-gray-700">
                <span>Received Amount (mode not recorded):</span>
                <span>{formatCurrency(amountPaid)}</span>
              </div>
            )}

            <div className="flex justify-between font-bold border-t-2 border-gray-800 pt-0.5 text-[10px]">
              <span className="text-gray-900">Balance:</span>
              <span className={balance > 0 ? 'text-red-600' : 'text-emerald-700'}>{formatCurrency(balance)}</span>
            </div>
            {correctionReasons.length > 0 && (
              <div className="pt-0.5 text-[7.5px] text-rose-700 leading-tight">
                Payment correction: {correctionReasons.join(' · ')}
              </div>
            )}
          </div>
        </div>

        {/* Signature */}
        <div className="a6-signature mt-3 pt-1 flex justify-end">
          <div className="text-center min-w-[120px]">
            {includeSigState && (
              <div className="mb-0.5 h-8 flex items-center justify-center">
                <img
                  src={getSignatureSrc(signature)}
                  alt="Signature"
                  className="max-h-8 w-auto object-contain"
                />
              </div>
            )}
            <div className="border-t border-gray-800 pt-0.5 text-[8.5px] font-bold text-gray-900">
              {doctorName}
            </div>
            <div className="text-[7.5px] text-gray-500">Authorized Signatory</div>
          </div>
        </div>
      </div>

      {/* Footer */}
      {a6Orientation === 'portrait' && (
        <div className="a6-footer mt-auto pt-1.5 border-t border-gray-200 text-[7.5px] text-gray-500 flex justify-between items-center">
          <span>Valid computer generated receipt</span>
          <span className="font-medium">Powered by Svaasth HMS</span>
        </div>
      )}
    </div>
  );

  // -------------------------------------------------------------
  // A4 Standard Layout (210mm x 297mm)
  // -------------------------------------------------------------
  const isMultiPageA4 = (items?.length || 0) > 5;
  const halfIndexA4 = isMultiPageA4 ? Math.ceil(items.length / 2) : (items?.length || 0);
  const page1ItemsA4 = (items || []).slice(0, halfIndexA4);
  const page2ItemsA4 = isMultiPageA4 ? (items || []).slice(halfIndexA4) : [];

  const renderA4Header = () => (
    <>
      <div className="pb-3 mb-3 border-b border-gray-300">
        <div className="flex justify-between items-start">
          <div className="text-left">
            <div className="text-xs text-gray-600 mb-1">BILL OF SUPPLY</div>
            <div className="text-xs border border-gray-400 px-2 py-0.5 inline-block font-medium">
              ORIGINAL FOR RECIPIENT
            </div>
          </div>
        </div>

        <div className="mt-2 text-center">
          <div className="flex items-center justify-center mb-2">
            <img
              src={hospitalConfig.branding.logoUrl}
              alt={`${hospitalConfig.name} Logo`}
              className="h-14 mr-3 logo-print object-contain"
            />
          </div>
          <p className="text-xs text-gray-800 font-medium">
            {hospitalConfig.address.fullFormatted}
          </p>
          <p className="text-xs text-gray-700 mt-0.5">Mobile: +91 {hospitalConfig.contacts.mobile} &nbsp;</p>
        </div>
      </div>

      <div className="pb-2 mb-3">
        <div className="flex justify-between items-center mb-2">
          <div>
            <span className="text-sm font-semibold text-gray-800">Invoice No.: </span>
            <span className="text-sm font-bold text-gray-900">{formattedBillNumber}</span>
          </div>
          <div>
            <span className="text-sm font-semibold text-gray-800">Invoice Date: </span>
            <span className="text-sm font-medium">{displayBillDate}</span>
          </div>
        </div>

        <div className="bg-white p-3 rounded border border-gray-300 flex justify-between items-start">
          <div className="text-sm">
            <div className="text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">BILL TO</div>
            <div className="font-bold text-gray-900">{patientName}</div>
            {patientPhone && <div className="text-xs text-gray-600">Mobile: {patientPhone}</div>}
            {(patientAge || patientSex) && (
              <div className="text-xs text-gray-600">
                {patientAge && `Age: ${patientAge}`}
                {patientAge && patientSex && ' | '}
                {patientSex && `Gender: ${patientSex}`}
              </div>
            )}
          </div>

          {(referenceNumber || (prescriptionId && !['DIRECT_BILL', 'OPD_DIRECT', 'IPD_DIRECT'].includes(prescriptionId))) && (
            <div className="text-right text-xs text-gray-600 space-y-1">
              {referenceNumber && (
                <div>
                  <span className="font-semibold text-gray-700">UHID: </span>
                  <span className="font-mono font-bold text-gray-900">{referenceNumber}</span>
                </div>
              )}
              {prescriptionId && !['DIRECT_BILL', 'OPD_DIRECT', 'IPD_DIRECT'].includes(prescriptionId) && (
                <div>
                  <span className="font-semibold text-gray-700">Prescription: </span>
                  <span className="font-mono font-bold text-teal-800">#{prescriptionId.slice(-6)}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </>
  );

  const renderA4ItemsTable = (itemList: BillItem[]) => (
    <table className="w-full border-collapse">
      <thead>
        <tr className="border-t-2 border-b-2 border-gray-800 bg-gray-50/50">
          <th className="text-left py-2 px-2 text-xs font-bold uppercase tracking-wider text-gray-800">ITEMS/SERVICES</th>
          <th className="text-center py-2 px-2 text-xs font-bold uppercase tracking-wider text-gray-800 w-24">DATE</th>
          <th className="text-center py-2 px-2 text-xs font-bold uppercase tracking-wider text-gray-800 w-20">QTY</th>
          <th className="text-right py-2 px-2 text-xs font-bold uppercase tracking-wider text-gray-800 w-24">RATE</th>
          <th className="text-right py-2 px-2 text-xs font-bold uppercase tracking-wider text-gray-800 w-28">AMOUNT</th>
        </tr>
      </thead>
      <tbody>
        {itemList.map((item, index) => (
          <tr key={item.id || index} className="border-b border-gray-200">
            <td className="py-2 px-2 text-sm font-medium text-gray-900">{item.description}</td>
            <td className="py-2 px-2 text-xs text-center text-gray-600">
              {item.date ? formatDate(item.date) : '-'}
            </td>
            <td className="py-2 px-2 text-xs text-center text-gray-800 font-medium">
              {item.quantity} {item.unit || (item.itemType === 'medicine' ? 'PCS' : 'EACH')}
            </td>
            <td className="py-2 px-2 text-sm text-right text-gray-800">₹{item.unitPrice.toLocaleString('en-IN')}</td>
            <td className="py-2 px-2 text-sm text-right font-semibold text-gray-900">₹{Math.round(item.total).toLocaleString('en-IN')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );

  const renderA4TotalsAndSignature = () => (
    <div className="bill-footer-section mt-4 pt-2">
      <div className="flex justify-between items-start gap-4 mb-4">
        <div className="w-1/2 pt-1">
          <div className="text-xs font-bold text-gray-800 uppercase tracking-wider mb-1">TERMS AND CONDITIONS</div>
          <div className="text-[11px] text-gray-600 leading-relaxed">{termsAndConditions}</div>
        </div>

        <div className="w-5/12">
          <div className="border-t-2 border-gray-800 pt-2 space-y-1">
            <div className="flex justify-between text-xs">
              <span className="font-semibold text-gray-700">SUBTOTAL</span>
              <span className="font-semibold text-gray-900">{formatCurrency(subtotal)}</span>
            </div>

            {discount > 0 && (
              <div className="flex justify-between text-xs text-red-600">
                <span>Discount</span>
                <span>- {formatCurrency(discount)}</span>
              </div>
            )}

            <div className="flex justify-between border-t border-gray-300 pt-1.5 text-sm font-bold text-gray-900">
              <span>Total Amount</span>
              <span>{formatCurrency(total)}</span>
            </div>

            {paymentTransactions.length > 0 ? (
              <div className="border border-gray-300 rounded p-2 bg-gray-50/60 my-1.5 space-y-1">
                <div className="text-[10px] font-bold text-gray-700 uppercase tracking-wider flex justify-between">
                  <span>Payment Receipts &amp; Advances Received:</span>
                  <span className="font-mono text-black font-bold">
                    Total: {formatCurrency(paymentTransactions.reduce((acc, t) => acc + (Number(t.amount) || 0), 0))}
                  </span>
                </div>
                {paymentTransactions.map((txn, i) => (
                  <div key={i} className="flex justify-between text-xs text-gray-800 border-b border-gray-200 last:border-b-0 py-0.5">
                    <span>
                      {txn.receipt_number && <strong className="font-mono text-black mr-1">{txn.receipt_number} •</strong>}
                      {(() => {
                        const d = new Date(txn.payment_date);
                        if (isNaN(d.getTime())) return txn.payment_date;
                        const dd = String(d.getDate()).padStart(2, '0');
                        const mm = String(d.getMonth() + 1).padStart(2, '0');
                        const yyyy = d.getFullYear();
                        return `${dd}-${mm}-${yyyy}`;
                      })()}
                      <span className="font-bold text-black ml-1.5 uppercase bg-white px-1 rounded border border-gray-300 text-[10px]">
                        {txn.payment_method || 'Not recorded'}
                      </span>
                      {txn.notes && <span className="text-[10px] text-gray-500 ml-1">({txn.notes})</span>}
                    </span>
                    <span className="font-bold font-mono text-gray-900">{formatCurrency(txn.amount)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex justify-between text-xs text-gray-700">
                <span>Received Amount (mode not recorded)</span>
                <span>{formatCurrency(amountPaid)}</span>
              </div>
            )}

            <div className="flex justify-between border-t-2 border-gray-800 pt-1.5 text-sm font-bold">
              <span className="text-gray-900">Balance</span>
              <span className={balance > 0 ? 'text-red-600' : 'text-emerald-700'}>{formatCurrency(balance)}</span>
            </div>
            {correctionReasons.length > 0 && (
              <div className="mt-1 rounded border border-rose-200 bg-rose-50 px-2 py-1 text-[10px] text-rose-800">
                <strong>Payment correction:</strong> {correctionReasons.join(' · ')}
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mb-4 border-t border-gray-300 pt-2 bg-gray-50/50 p-2 rounded">
        <div className="text-xs">
          <span className="font-bold text-gray-800">Total Amount (in words): </span>
          <span className="text-gray-700 italic">{numberToWords(total)}</span>
        </div>
      </div>

      <div className="mt-4 pt-2">
        <div className="flex justify-end">
          <div className="text-center min-w-[180px]">
            {includeSigState && (
              <div className="mb-1 h-14 flex items-center justify-center">
                <img
                  src={getSignatureSrc(signature)}
                  alt="Signature"
                  className="max-h-12 w-auto object-contain"
                />
              </div>
            )}
            <div className="border-t border-gray-800 pt-1 text-xs font-semibold text-gray-900">
              <div>{doctorName}</div>
              <div className="text-[11px] text-gray-600 font-normal">{hospitalConfig.name}, {hospitalConfig.address.city}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const renderA4Bill = () => {
    if (!isMultiPageA4) {
      return (
        <div className="printable-page bg-white">
          <div>
            {renderA4Header()}
            <div className="mb-4">{renderA4ItemsTable(page1ItemsA4)}</div>
            {renderA4TotalsAndSignature()}
          </div>
          <div className="mt-auto pt-3 border-t border-gray-300 text-[10px] text-gray-500 flex justify-between items-center">
            <span>Valid system-generated tax invoice / bill of supply</span>
            <span className="flex items-center gap-1 text-gray-500 font-medium">
              Powered by <img src="/Svaasth_logo.png" alt="Svaasth HMS" className="h-3.5 w-3.5 inline-block object-contain rounded-xs" /> <strong className="text-gray-700">Svaasth HMS</strong>
            </span>
            <span>Page 1 of 1</span>
          </div>
        </div>
      );
    }

    return (
      <>
        <div className="printable-page bg-white page-break-after">
          <div>
            {renderA4Header()}
            <div className="mb-4">{renderA4ItemsTable(page1ItemsA4)}</div>
          </div>
          <div className="mt-auto pt-3 border-t border-gray-300 text-xs text-gray-600 flex justify-between items-center">
            <span className="font-semibold text-blue-700 italic">Continued on Page 2...</span>
            <span>Page 1 of 2</span>
          </div>
        </div>

        <div className="printable-page bg-white">
          <div>
            {renderA4Header()}
            <div className="mb-4">{renderA4ItemsTable(page2ItemsA4)}</div>
            {renderA4TotalsAndSignature()}
          </div>
          <div className="mt-auto pt-3 border-t border-gray-300 text-[10px] text-gray-500 flex justify-between items-center">
            <span>Valid system-generated tax invoice / bill of supply</span>
            <span className="flex items-center gap-1 text-gray-500 font-medium">
              Powered by <img src="/Svaasth_logo.png" alt="Svaasth HMS" className="h-3.5 w-3.5 inline-block object-contain rounded-xs" /> <strong className="text-gray-700">Svaasth HMS</strong>
            </span>
            <span>Page 2 of 2</span>
          </div>
        </div>
      </>
    );
  };

  // -------------------------------------------------------------
  // IPD BILL LAYOUT (A4 matching Official Hospital Bill - Page 1 of 1)
  // -------------------------------------------------------------
  const renderIpdBill = () => {
    const depositVal = depositAmount !== undefined ? depositAmount : amountPaid;
    const balanceVal = balance !== undefined ? balance : Math.max(0, total - depositVal);
    const cleanBillNo = (billNumber || '').replace(/^(?:BNH|GNH)-INV-\d+-0*/i, '').replace(/^(?:BNH|GNH)-IPD-\d+-0*/i, '').replace(/^(?:BNH|GNH)-IPD-0*/i, '') || billNumber;
    const cleanUhid = (referenceNumber || '').replace(/^GNH[-_]?0*/i, '') || referenceNumber || '28342';
    const cleanIpdNo = (ipdNumber || '').replace(/^IPD[-_](\d+[-_])?0*/i, '').replace(/^IPD[-_]?0*/i, '') || ipdNumber || '119';

    return (
      <div className="printable-page bg-white text-black font-sans p-6 sm:p-8 flex flex-col justify-between">
        <div>
          {/* Page Number Top Right */}
          <div className="text-right text-[11px] text-gray-800 font-semibold pb-1">
            Page 1 of 1
          </div>

          {/* Hospital Header */}
          <div className="flex items-start gap-3.5 pb-2">
            <img
              src={hospitalConfig.branding.logoUrl || '/logo.png'}
              alt="CORTEX"
              className="h-12 w-auto object-contain logo-print shrink-0"
            />
            <div>
              <h1 className="text-base sm:text-lg font-black tracking-tight uppercase text-black leading-tight">
                {hospitalConfig.legalName || 'BHALME CLINIC'}
              </h1>
              <p className="text-xs text-gray-800 leading-tight">
                {hospitalConfig.address.fullFormatted || 'Nagpur Road Wardha'}
              </p>
              <p className="text-xs text-gray-800 leading-tight">
                Ph No. {hospitalConfig.contacts.mobile || '7385381369'}
              </p>
              <p className="text-xs text-gray-800 leading-tight">
                NMC Reg. No.: WNH-074
              </p>
            </div>
          </div>

          {/* Centered Document Heading */}
          <div className="text-center my-2">
            <h2 className="text-sm sm:text-base font-black uppercase tracking-widest text-black underline underline-offset-4 decoration-1">
              IPD BILL
            </h2>
          </div>

          {/* Patient Details Grid (Two Columns matching photo) */}
          <div className="grid grid-cols-12 gap-x-4 gap-y-1 my-2 text-black text-xs border-t border-b border-black py-2 leading-relaxed">
            {/* Left Column */}
            <div className="col-span-7 space-y-0.5">
              <div className="flex">
                <span className="w-28 font-semibold text-gray-800 shrink-0">Patient Name :</span>
                <span className="font-bold uppercase text-black">{patientName}</span>
              </div>
              <div className="flex">
                <span className="w-28 font-semibold text-gray-800 shrink-0">Age:</span>
                <span className="font-medium text-black">
                  {patientAge ? `${patientAge} Years` : ''}{patientSex ? `/${patientSex}` : ''}
                </span>
              </div>
              <div className="flex">
                <span className="w-28 font-semibold text-gray-800 shrink-0">Admit. Date :</span>
                <span className="font-medium text-black">{displayAdmitDate}</span>
              </div>
              <div className="flex">
                <span className="w-28 font-semibold text-gray-800 shrink-0">Disch. Date :</span>
                <span className="font-medium text-black">{displayDischargeDate}</span>
              </div>
              <div className="flex">
                <span className="w-28 font-semibold text-gray-800 shrink-0">Address :</span>
                <span className="font-medium text-black uppercase leading-tight">{patientAddress || 'Wardha'}</span>
              </div>
              <div className="flex">
                <span className="w-28 font-semibold text-gray-800 shrink-0">Ward Name :</span>
                <span className="font-medium text-black">{wardName || 'General Ward'}</span>
              </div>
            </div>

            {/* Right Column */}
            <div className="col-span-5 space-y-0.5">
              <div className="flex">
                <span className="w-32 font-semibold text-gray-800 shrink-0">UHID/IPD No. :</span>
                <span className="font-bold text-black font-mono">
                  {cleanUhid}/{cleanIpdNo}
                </span>
              </div>
              <div className="flex">
                <span className="w-32 font-semibold text-gray-800 shrink-0">BillNo.:</span>
                <span className="font-bold text-black font-mono">
                  {cleanBillNo}
                </span>
              </div>
              <div className="flex">
                <span className="w-32 font-semibold text-gray-800 shrink-0">Bill Date :</span>
                <span className="font-medium text-black">{displayBillDate}</span>
              </div>
              <div className="flex">
                <span className="w-32 font-semibold text-gray-800 shrink-0">Consultant :</span>
                <span className="font-bold uppercase text-black">{doctorName || 'Dr. NITIN BHALME'}</span>
              </div>
              <div className="flex">
                <span className="w-32 font-semibold text-gray-800 shrink-0">Payment Category :</span>
                <span className="font-medium text-black">{paymentCategory || 'General'}</span>
              </div>
            </div>
          </div>

          {/* Black Bordered Items Table */}
          <table className="w-full border-collapse border border-black my-2.5 text-xs">
            <thead>
              <tr className="border-b border-black text-black font-bold bg-gray-50/70">
                <th className="border-r border-black p-1.5 text-center w-12">Sr.No.</th>
                <th className="border-r border-black p-1.5 text-center">Particulars</th>
                <th className="border-r border-black p-1.5 text-center w-24">Rate</th>
                <th className="border-r border-black p-1.5 text-center w-24">Unit/Days</th>
                <th className="p-1.5 text-center w-28">Amount</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item, idx) => (
                <tr key={idx} className="border-b border-black">
                  <td className="border-r border-black p-1.5 text-center font-mono">{idx + 1}</td>
                  <td className="border-r border-black p-1.5 font-medium text-left uppercase">
                    {item.description}
                  </td>
                  <td className="border-r border-black p-1.5 text-center font-mono">
                    {Number(item.unitPrice).toFixed(2)}
                  </td>
                  <td className="border-r border-black p-1.5 text-center font-mono">
                    {item.quantity}
                  </td>
                  <td className="p-1.5 text-right font-mono font-bold">
                    {Number(item.total).toFixed(2)}
                  </td>
                </tr>
              ))}
              {/* Total Row matching image */}
              <tr className="border-t-2 border-black font-bold bg-gray-50/40">
                <td colSpan={4} className="border-r border-black p-1.5 text-right font-bold pr-4">
                  Total Rs.
                </td>
                <td className="p-1.5 text-right font-mono font-bold">
                  {Number(total).toFixed(2)}
                </td>
              </tr>
            </tbody>
          </table>

          {/* Advance & Payment Receipts Table */}
          {paymentTransactions.length === 0 && <div className="my-2 text-xs">Mode of payment: Not recorded</div>}
          {paymentTransactions && paymentTransactions.length > 0 && (
            <div className="my-2.5 border border-black text-xs">
              <div className="bg-gray-100 px-2 py-1 border-b border-black font-bold text-[11px] uppercase tracking-wider text-black flex justify-between items-center">
                <span>Payment Receipts &amp; Advances Received ({paymentTransactions.length})</span>
                <span className="font-mono text-[10.5px]">
                  Total Received: Rs. {paymentTransactions.reduce((acc, t) => acc + (Number(t.amount) || 0), 0).toFixed(2)}
                </span>
              </div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-black bg-gray-50/60 font-bold text-gray-900 text-[10.5px]">
                    <th className="py-1 px-2 text-center w-12 border-r border-black">Sr.</th>
                    <th className="py-1 px-2 text-left border-r border-black">Receipt No.</th>
                    <th className="py-1 px-2 text-center w-28 border-r border-black">Date</th>
                    <th className="py-1 px-2 text-center w-36 border-r border-black">Mode of Payment</th>
                    <th className="py-1 px-2 text-right w-28">Amount (Rs.)</th>
                  </tr>
                </thead>
                <tbody>
                  {paymentTransactions.map((txn, idx) => {
                    const displayDate = (() => {
                      if (!txn.payment_date) return "—";
                      try {
                        const d = new Date(txn.payment_date);
                        if (isNaN(d.getTime())) return txn.payment_date;
                        const dd = String(d.getDate()).padStart(2, "0");
                        const mm = String(d.getMonth() + 1).padStart(2, "0");
                        const yyyy = d.getFullYear();
                        return `${dd}-${mm}-${yyyy}`;
                      } catch {
                        return txn.payment_date;
                      }
                    })();

                    return (
                      <tr key={idx} className="border-b border-black last:border-b-0 text-[11px]">
                        <td className="py-1 px-2 text-center font-mono border-r border-black">
                          {idx + 1}
                        </td>
                        <td className="py-1 px-2 font-mono font-bold text-black border-r border-black">
                          {txn.receipt_number || `Receipt #${idx + 1}`}
                          {txn.notes && txn.notes !== txn.receipt_number && (
                            <span className="text-[10px] text-gray-600 font-sans font-normal ml-1.5">
                              ({txn.notes})
                            </span>
                          )}
                        </td>
                        <td className="py-1 px-2 text-center font-mono border-r border-black">
                          {displayDate}
                        </td>
                        <td className="py-1 px-2 text-center font-bold text-black uppercase border-r border-black">
                          {txn.payment_method || "Not recorded"}
                        </td>
                        <td className="py-1 px-2 text-right font-mono font-bold text-black">
                          {Number(txn.amount).toFixed(2)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Financial Summary & Signature (Bottom of page) */}
        <div className="flex justify-between items-end mt-3 pt-2 text-xs text-black border-t border-black">
          {/* Left Financial Summary */}
          <div className="space-y-0.5 w-7/12">
            <div className="font-bold text-black text-xs">
              Bill Amount Rs. {Number(total).toFixed(2)}
            </div>
            {discount > 0 && (
              <div className="font-semibold text-gray-800 text-xs">
                Discount Rs. {Number(discount).toFixed(2)}
              </div>
            )}
            <div className="font-bold text-black text-xs">
              Deposit / Advances Paid Rs. {Number(depositVal).toFixed(2)}
            </div>
            <div className="font-bold text-black text-xs">
              Balance Due Rs. {Number(balanceVal).toFixed(2)}
            </div>
            {correctionReasons.length > 0 && (
              <div className="text-[10.5px] font-medium text-rose-800 pt-0.5">
                Payment correction: {correctionReasons.join(' · ')}
              </div>
            )}
            <div className="font-semibold text-black leading-tight pt-1 text-[11px]">
              Received With Thanks Sum of Rupees {numberToWords(Math.round(depositVal > 0 ? depositVal : total))} Only.
            </div>
          </div>

          {/* Right Signature & Seal */}
          <div className="w-5/12 text-center flex flex-col items-center justify-end pb-1">
            {includeSigState && (
              <img
                src={getSignatureSrc(signature)}
                alt="Signature"
                className="h-12 sm:h-14 w-auto object-contain mb-1"
              />
            )}
            <div className="font-bold text-black pt-1 border-t border-black w-40 sm:w-44 text-center">
              (Signature & Seal)
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="printable-bill-root min-h-screen bg-slate-100 py-2 sm:py-4 px-2 sm:px-4 text-gray-900">
      <style>{`
        ${getPageStyles()}

        @media print {
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            color: #000000 !important;
            width: 100% !important;
          }

          .no-print {
            display: none !important;
          }

          .printable-bill-root {
            min-height: 0 !important;
            padding: 0 !important;
          }

          .printable-page {
            position: relative !important;
            border: none !important;
            box-shadow: none !important;
            background: #ffffff !important;
            box-sizing: border-box !important;
            display: flex !important;
            flex-direction: column !important;
            justify-content: space-between !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
          }

          .page-break-after {
            page-break-after: always !important;
            break-after: page !important;
          }

          table {
            width: 100% !important;
          }

          .logo-print {
            filter: brightness(1.05) !important;
          }
        }

        @media screen {
          .printable-page {
            background: #ffffff;
            border: 1px solid #e2e8f0;
            box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -1px rgba(0, 0, 0, 0.06);
            margin: 0 auto 20px auto;
            box-sizing: border-box;
            display: flex;
            flex-direction: column;
            justify-content: space-between;
          }
        }
      `}</style>

      {showPrintButton && renderToolbar()}

      {/* Bill Presentation */}
      <div className="flex justify-center">
        {isIpdBill ? (
          renderIpdBill()
        ) : (
          <>
            {pageSize === 'A7' && renderA7Bill()}
            {pageSize === 'A6' && renderA6Bill()}
            {pageSize === 'A4' && renderA4Bill()}
          </>
        )}
      </div>

      {showPrintButton && (
        <div className="no-print flex flex-col sm:flex-row items-center justify-center gap-3 mt-4 mb-8">
          <button
            type="button"
            onClick={handlePrint}
            className="bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white font-bold py-2.5 px-8 rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>Print Bill ({isIpdBill ? 'A4' : pageSize})</span>
          </button>
          <button
            type="button"
            onClick={() => window.close()}
            className="bg-slate-200 hover:bg-slate-300 text-slate-700 font-semibold py-2.5 px-6 rounded-xl transition cursor-pointer"
          >
            Close Tab
          </button>
        </div>
      )}
    </div>
  );
};

export default PrintableBill;
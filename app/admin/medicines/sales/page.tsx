"use client";

import { normalizePatientReference } from "@/convex/patientReference";
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { 
  TrendingUp, 
  Calendar, 
  IndianRupee, 
  RefreshCw, 
  Users, 
  Search, 
  Building2, 
  Bed, 
  Stethoscope, 
  ReceiptText 
} from 'lucide-react';
import { ConvexHttpClient } from "convex/browser";
import { api } from "@/convex/_generated/api";
import { useIsAdmin } from '@/hooks/use-is-admin';
import { useDoctors } from '@/hooks/useDoctors';
import { hospitalConfig } from '@/config/hospital';
import { getDoctorBadgeStyle } from '@/lib/doctorColors';
import { billingRegisterEntry, splitBillItemCharges, type BillingRegisterEntry } from '@/lib/daily-billing-report';
import { BillingRegisterButton, useBillingRegisterPrint } from '@/components/BillingRegisterPrint';
import { TodayCollections } from '@/components/sales/TodayCollections';
import { RevenueDailyCaseRegister } from '@/components/sales/RevenueDailyCaseRegister';
import { PatientSalesAnalysis, type PatientSalesEntry } from '@/components/sales/PatientSalesAnalysis';
import type { FunctionReturnType } from 'convex/server';
import { clinicDay } from '@/convex/clinicDate';

const convex = new ConvexHttpClient(process.env.NEXT_PUBLIC_CONVEX_URL!);

function normalizeDoctorName(name: string) {
  return name.trim().toLowerCase().replace(/^dr\.?\s+/, '').replace(/\s+/g, ' ');
}

function resolveDoctorName(doctorNames: string[], rawDoctor?: string, notes?: string): string {
  const candidate = rawDoctor?.trim() || notes?.match(/Doctor:\s*([^•|\n]+)/i)?.[1].trim();
  if (candidate) {
    const normalized = normalizeDoctorName(candidate);
    const exactMatch = doctorNames.find((name) => normalizeDoctorName(name) === normalized);
    if (exactMatch) return exactMatch;

    // Legacy bills can store only the doctor's first name.
    const matches = doctorNames.filter((name) => normalizeDoctorName(name).split(' ')[0] === normalized);
    return matches.length === 1 ? matches[0] : candidate;
  }

  const noteLower = notes?.toLowerCase() ?? '';
  const matches = hospitalConfig.doctors.filter((doctor) =>
    noteLower.includes(normalizeDoctorName(doctor.name).split(' ')[0])
  );
  return matches.length === 1 ? matches[0].name : 'Unassigned';
}

interface PatientSalesReport {
  patient_id: string;
  patient_name: string;
  phone_number: string;
  uhid?: string;
  department: 'OPD' | 'IPD';
  doctor_name: string;
  ward_bed?: string;
  address?: string;
  notes?: string;
  bill_numbers?: string[];
  correction_reasons?: string[];
  registerBills?: BillingRegisterEntry[];
  eventTimes?: string[];
  total_bills: number;
  total_amount: number;
  paid_amount: number;
  balance_amount: number;
  consultation_charge: number;
  procedure_charge: number;
  payment_status: string;
}

type SalesProfile = FunctionReturnType<typeof api.bills.patientSalesProfiles>[number];

type ReportPeriod = 'daily' | 'weekly' | 'monthly' | 'yearly' | 'custom';

function getTodayIST(): string {
  return clinicDay();
}

function getDaysAgoIST(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(d);
}

function getDateRangeForPeriod(period: 'daily' | 'weekly' | 'monthly' | 'yearly'): { start: string; end: string } {
  const today = getTodayIST();
  switch (period) {
    case 'daily':
      return { start: today, end: today };
    case 'weekly':
      return { start: getDaysAgoIST(6), end: today };
    case 'monthly':
      return { start: getDaysAgoIST(29), end: today };
    case 'yearly':
      return { start: getDaysAgoIST(364), end: today };
  }
}

export default function SalesReportPage() {
  const { role, loading } = useIsAdmin();

  if (loading) return <p className="p-6 text-sm text-slate-600">Loading revenue report…</p>;
  if (!role) return null;

  return (
    <div className="space-y-6">
      {role === 'admin' ? <HistoricalSalesReport /> : <TodayCollections showReportControls={false} />}
    </div>
  );
}

function HistoricalSalesReport() {
  const { doctors, isLoading: doctorsLoading } = useDoctors({ includeInactive: true });
  const doctorNames = useMemo(() => [...new Set(doctors.map((doctor) => doctor.name))], [doctors]);

  // Patient Sales States (OPD & IPD only)
  const [reportType, setReportType] = useState<ReportPeriod>('monthly');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState<'ALL' | 'OPD' | 'IPD'>('ALL');
  const [doctorFilter, setDoctorFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [salesData, setSalesData] = useState<PatientSalesReport[]>([]);
  const [patientProfiles, setPatientProfiles] = useState<Map<string, SalesProfile>>();
  const [profileError, setProfileError] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState('');
  const reportRequest = useRef(0);
  const [loadedRange, setLoadedRange] = useState('');
  const { printRegister, printLayout } = useBillingRegisterPrint();

  useEffect(() => {
    // Set default dates (last 30 days) in IST
    const { start, end } = getDateRangeForPeriod('monthly');
    setStartDate(start);
    setEndDate(end);
  }, []);

  // Update dates when report type changes
  useEffect(() => {
    if (reportType === 'custom') return;
    const { start, end } = getDateRangeForPeriod(reportType);
    setStartDate(start);
    setEndDate(end);
  }, [reportType]);

  const handlePeriodChange = (period: ReportPeriod) => {
    setReportType(period);
    if (period !== 'custom') {
      const { start, end } = getDateRangeForPeriod(period);
      setStartDate(start);
      setEndDate(end);
    }
  };

  // Fetch Patient Sales Report with OPD and IPD Segmentation (Real data only, no fake data)
  const fetchSalesReport = useCallback(async () => {
    const request = ++reportRequest.current;
    setIsLoading(true);
    setError('');
    setLoadedRange('');

    try {
      const allBills = await convex.query(api.bills.list, {
        startDate: startDate || undefined,
        endDate: endDate || undefined,
      });

      const grouped: Record<string, PatientSalesReport> = {};

      for (const bill of allBills) {
        const billDate = bill.bill_date || (bill._creationTime ? clinicDay(new Date(bill._creationTime)) : '');
        if (billDate && ((startDate && billDate < startDate) || (endDate && billDate > endDate))) continue;

        // Disregard any test or mock entries
        if (bill.patient_name === 'Ramesh Sharma' && bill.reference_number === 'BNH0001') {
          continue;
        }

        const isIpdBill =
          bill.prescription_id === 'IPD_DIRECT' ||
          (typeof bill.prescription_id === 'string' && bill.prescription_id.toUpperCase().includes('IPD')) ||
          (typeof bill.notes === 'string' && bill.notes.toUpperCase().includes('IPD')) ||
          (Array.isArray(bill.items) && bill.items.some((it: any) =>
            typeof it.description === 'string' && (
              it.description.toLowerCase().includes('bed') ||
              it.description.toLowerCase().includes('nursing') ||
              it.description.toLowerCase().includes('inpatient') ||
              it.description.toLowerCase().includes('ward') ||
              it.description.toLowerCase().includes('admission') ||
              it.description.toLowerCase().includes('ot charges') ||
              it.description.toLowerCase().includes('surgery')
            )
          ));

        const dept: 'OPD' | 'IPD' = isIpdBill ? 'IPD' : 'OPD';
        const uhid = normalizePatientReference(bill.reference_number || bill.patient_id || 'UNKNOWN');
        const docName = resolveDoctorName(doctorNames, bill.doctor_name, bill.notes);
        const key = `${dept}_${uhid}_${docName}`;

        if (!grouped[key]) {
          grouped[key] = {
            patient_id: bill.patient_id || uhid,
            patient_name: bill.patient_name || 'Patient',
            phone_number: bill.phone_number || '',
            uhid: uhid,
            department: dept,
            doctor_name: docName,
            total_bills: 0,
            total_amount: 0,
            paid_amount: 0,
            balance_amount: 0,
            consultation_charge: 0,
            procedure_charge: 0,
            payment_status: '',
            bill_numbers: [],
            correction_reasons: [],
            registerBills: [],
            notes: bill.notes,
          };
        }
        const splitCharges = splitBillItemCharges(bill.items);
        grouped[key].registerBills?.push(billingRegisterEntry({
          ...bill, patient_name: grouped[key].patient_name, doctor_name: docName,
        }, billDate));
        grouped[key].total_bills += 1;
        grouped[key].total_amount += Number(bill.total_amount || 0);
        grouped[key].paid_amount += Number(bill.paid_amount || 0);
        grouped[key].balance_amount += Number(bill.balance_amount || 0);
        grouped[key].consultation_charge += splitCharges.consultationCharge;
        grouped[key].procedure_charge += splitCharges.procedureCharge;
        if (bill.bill_number && !grouped[key].bill_numbers?.includes(bill.bill_number)) {
          grouped[key].bill_numbers?.push(bill.bill_number);
        }
        for (const reason of bill.correction_reasons || []) {
          if (reason && !grouped[key].correction_reasons?.includes(reason)) {
            grouped[key].correction_reasons?.push(reason);
          }
        }
      }

      // Also ingest genuine IPD admissions from localStorage
      if (typeof window !== 'undefined') {
        try {
          const rawAdmissions = localStorage.getItem('bhalme_ipd_admissions_v1') || localStorage.getItem('bhalme_ipd_admissions');
          if (rawAdmissions) {
            const admissions = JSON.parse(rawAdmissions);
            if (Array.isArray(admissions)) {
              for (const adm of admissions) {
                // Strictly exclude any fake demo admission
                if (adm.id === 'ipd_demo_1' || adm.name === 'Ramesh Sharma' || adm.name === 'Smt. Shardabai Patil') {
                  continue;
                }

                const uhid = normalizePatientReference(adm.uhid || adm.id);
                const docName = resolveDoctorName(doctorNames, adm.consultantDoctor);
                const ipdKey = `IPD_${uhid}_${docName}`;

                // 1. If discharged with final settlement
                if (adm.status === 'Discharged' && adm.finalSettlement) {
                  const sDate = adm.finalSettlement.date || adm.dischargeDate;
                  const inRange = (!startDate || sDate >= startDate) && (!endDate || sDate <= endDate);

                  if (inRange) {
                    if (!grouped[ipdKey]) {
                      const net = Number(adm.finalSettlement.netTotal || 0);
                      const paid = Number(adm.finalSettlement.advanceAdjusted || 0) + Number(adm.finalSettlement.balancePaid || 0);
                      const bal = Math.max(0, net - paid);
                      grouped[ipdKey] = {
                        patient_id: adm.patientId || uhid,
                        patient_name: adm.name || 'Inpatient',
                        phone_number: adm.phone || '',
                        address: typeof adm.address === 'string' ? adm.address : undefined,
                        uhid: uhid,
                        department: 'IPD',
                        doctor_name: docName,
                        ward_bed: `${adm.ward || 'Ward'} • Bed ${adm.bedNumber || 'N/A'}`,
                        total_bills: 1,
                        total_amount: net,
                        paid_amount: paid,
                        balance_amount: bal,
                        consultation_charge: 0,
                        procedure_charge: net,
                        payment_status: bal === 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'PENDING',
                        eventTimes: [[adm.finalSettlement.billNumber, sDate, adm.dischargeTime].filter(Boolean).join(" · ")],
                        bill_numbers: adm.finalSettlement.billNumber ? [adm.finalSettlement.billNumber] : [],
                        notes: `Discharged Inpatient Stay (${adm.ward})`,
                      };
                    } else {
                      grouped[ipdKey].ward_bed = `${adm.ward || 'Ward'} • Bed ${adm.bedNumber || 'N/A'}`;
                    }
                  }
                } else if (adm.status === 'Admitted' && Array.isArray(adm.advances) && adm.advances.length > 0) {
                  // 2. Active inpatient with genuine advances collected in this date range
                  const periodAdvances = adm.advances.filter((adv: any) => {
                    const aDate = adv.date;
                    if (!aDate) return true;
                    if (startDate && aDate < startDate) return false;
                    if (endDate && aDate > endDate) return false;
                    return true;
                  });

                  const totalPeriodAdvance = periodAdvances.reduce((sum: number, adv: any) => sum + Number(adv.amount || 0), 0);

                  if (totalPeriodAdvance > 0 && !grouped[ipdKey]) {
                    grouped[ipdKey] = {
                      patient_id: adm.patientId || uhid,
                      patient_name: adm.name || 'Inpatient (Admitted)',
                      phone_number: adm.phone || '',
                      address: typeof adm.address === 'string' ? adm.address : undefined,
                      uhid: uhid,
                      department: 'IPD',
                      doctor_name: docName,
                      ward_bed: `${adm.ward || 'Ward'} • Bed ${adm.bedNumber || 'N/A'}`,
                      total_bills: periodAdvances.length,
                      total_amount: totalPeriodAdvance,
                      paid_amount: totalPeriodAdvance,
                      balance_amount: 0,
                      consultation_charge: 0,
                      procedure_charge: totalPeriodAdvance,
                      payment_status: 'PAID',
                      notes: `Active Inpatient Advance Deposit (${periodAdvances.length} payments)`,
                      eventTimes: periodAdvances.map((a: any) => [a.receiptNumber, a.date, a.time].filter(Boolean).join(" · ")),
                      bill_numbers: periodAdvances.map((a: any) => a.receiptNumber).filter(Boolean),
                    };
                  } else if (grouped[ipdKey]) {
                    grouped[ipdKey].ward_bed = `${adm.ward || 'Ward'} • Bed ${adm.bedNumber || 'N/A'}`;
                  }
                }
              }
            }
          }
        } catch (e) {
          console.warn('Error reading IPD admissions:', e);
        }
      }

      const result = Object.values(grouped).map((p) => ({
        ...p,
        payment_status:
          p.balance_amount === 0 ? 'PAID' : p.paid_amount > 0 ? 'PARTIAL' : 'PENDING',
      }));
      if (request === reportRequest.current) {
        setSalesData(result);
        setLoadedRange(`${startDate}/${endDate}`);
      }
    } catch (err) {
      if (request !== reportRequest.current) return;
      console.error('Error fetching revenue report:', err);
      setError(err instanceof Error ? err.message : 'Failed to fetch revenue report');
      setSalesData([]);
    } finally {
      if (request === reportRequest.current) setIsLoading(false);
    }
  }, [startDate, endDate, doctorNames]);

  useEffect(() => {
    if (!doctorsLoading && startDate && endDate) {
      fetchSalesReport();
    }
  }, [doctorsLoading, startDate, endDate, fetchSalesReport]);

  useEffect(() => {
    setPatientProfiles(undefined);
    setProfileError(false);
    if (!startDate || !salesData.length || isLoading) return;
    let cancelled = false;
    const subjectsByReference = new Map<string, { reference: string; patientId?: string }>();
    for (const row of salesData) {
      const reference = row.uhid === 'UNKNOWN' ? '' : row.uhid || '';
      const key = reference || row.patient_id;
      if (key && key !== 'UNKNOWN' && !subjectsByReference.has(key)) {
        subjectsByReference.set(key, { reference: reference || key, patientId: row.patient_id });
      }
    }
    const subjects = [...subjectsByReference.values()];
    const groups = [];
    for (let index = 0; index < subjects.length; index += 30) {
      groups.push(convex.query(api.bills.patientSalesProfiles, { startDay: startDate, subjects: subjects.slice(index, index + 30) }));
    }
    Promise.all(groups).then((results) => {
      if (!cancelled) setPatientProfiles(new Map(results.flat().map(profile => [profile.reference, profile])));
    }).catch(() => {
      if (!cancelled) setProfileError(true);
    });
    return () => { cancelled = true; };
  }, [startDate, salesData, isLoading]);

  // Filter by selected doctor first for department & summary breakdowns
  const doctorScopedSales = useMemo(() => {
    const list = Array.isArray(salesData) ? salesData : [];
    if (doctorFilter === 'ALL') return list;
    return list.filter((p) => p.doctor_name === doctorFilter);
  }, [salesData, doctorFilter]);

  // OPD vs IPD Metrics Breakdown
  const opdSalesList = useMemo(() => 
    doctorScopedSales.filter(p => p.department === 'OPD'),
    [doctorScopedSales]
  );
  
  const ipdSalesList = useMemo(() => 
    doctorScopedSales.filter(p => p.department === 'IPD'),
    [doctorScopedSales]
  );

  // Per-Doctor Revenue Breakdown (respecting departmentFilter)
  const doctorStatsList = useMemo(() => {
    const baseList = (Array.isArray(salesData) ? salesData : []).filter(
      (p) => departmentFilter === 'ALL' || p.department === departmentFilter
    );
    const allDocNames = [...new Set([
      ...doctorNames,
      ...baseList.map((row) => row.doctor_name).filter(Boolean),
    ])];

    return allDocNames.map((docName) => {
      const rows = baseList.filter((p) => p.doctor_name === docName);
      return {
        doctor_name: docName,
        patients: rows.length,
        bills: rows.reduce((s, r) => s + Number(r.total_bills || 0), 0),
        amount: rows.reduce((s, r) => s + Number(r.total_amount || 0), 0),
        paid: rows.reduce((s, r) => s + Number(r.paid_amount || 0), 0),
        balance: rows.reduce((s, r) => s + Number(r.balance_amount || 0), 0),
        consultation: rows.reduce((s, r) => s + Number(r.consultation_charge || 0), 0),
        procedure: rows.reduce((s, r) => s + Number(r.procedure_charge || 0), 0),
      };
    });
  }, [salesData, departmentFilter, doctorNames]);

  const opdStats = useMemo(() => {
    return opdSalesList.reduce(
      (acc, item) => ({
        patients: acc.patients + 1,
        bills: acc.bills + Number(item.total_bills || 0),
        amount: acc.amount + Number(item.total_amount || 0),
        paid: acc.paid + Number(item.paid_amount || 0),
        balance: acc.balance + Number(item.balance_amount || 0),
        consultation: acc.consultation + Number(item.consultation_charge || 0),
        procedure: acc.procedure + Number(item.procedure_charge || 0),
      }),
      { patients: 0, bills: 0, amount: 0, paid: 0, balance: 0, consultation: 0, procedure: 0 }
    );
  }, [opdSalesList]);

  const ipdStats = useMemo(() => {
    return ipdSalesList.reduce(
      (acc, item) => ({
        patients: acc.patients + 1,
        bills: acc.bills + Number(item.total_bills || 0),
        amount: acc.amount + Number(item.total_amount || 0),
        paid: acc.paid + Number(item.paid_amount || 0),
        balance: acc.balance + Number(item.balance_amount || 0),
        consultation: acc.consultation + Number(item.consultation_charge || 0),
        procedure: acc.procedure + Number(item.procedure_charge || 0),
      }),
      { patients: 0, bills: 0, amount: 0, paid: 0, balance: 0, consultation: 0, procedure: 0 }
    );
  }, [ipdSalesList]);

  const hospitalTotalStats = useMemo(() => ({
    totalPatients: opdStats.patients + ipdStats.patients,
    totalBills: opdStats.bills + ipdStats.bills,
    totalAmount: opdStats.amount + ipdStats.amount,
    paidAmount: opdStats.paid + ipdStats.paid,
    balanceAmount: opdStats.balance + ipdStats.balance,
    consultationCharge: opdStats.consultation + ipdStats.consultation,
    procedureCharge: opdStats.procedure + ipdStats.procedure,
  }), [opdStats, ipdStats]);

  // Filtered patients for display according to department, doctor, and search
  const displayedSales = useMemo(() => {
    return doctorScopedSales.filter(item => {
      if (departmentFilter !== 'ALL' && item.department !== departmentFilter) {
        return false;
      }
      if (searchQuery.trim()) {
        const query = searchQuery.toLowerCase().trim();
        const matchName = (item.patient_name || '').toLowerCase().includes(query);
        const matchPhone = (item.phone_number || '').includes(query);
        const matchUhid = (item.uhid || '').toLowerCase().includes(query);
        const matchWard = (item.ward_bed || '').toLowerCase().includes(query);
        const matchDoc = (item.doctor_name || '').toLowerCase().includes(query);
        if (!matchName && !matchPhone && !matchUhid && !matchWard && !matchDoc) return false;
      }
      return true;
    });
  }, [doctorScopedSales, departmentFilter, searchQuery]);

  const registerBills = useMemo(() => displayedSales
    .flatMap((patient) => patient.registerBills ?? [])
    .sort((a, b) => a.date.localeCompare(b.date) || a.order.localeCompare(b.order, 'en', { numeric: true })),
  [displayedSales]);
  const canPrint = !isLoading && !doctorsLoading && loadedRange === `${startDate}/${endDate}` && registerBills.length > 0;

  const analysisRows: PatientSalesEntry[] = displayedSales.map((row) => {
    const reference = row.uhid === 'UNKNOWN' ? '' : row.uhid || '';
    const profile = patientProfiles?.get(reference || row.patient_id);
    return {
      patientKey: profile?.patientKey || reference,
      address: profile?.address || row.address || '',
      cohort: profile?.cohort ?? 'New',
      received: row.paid_amount,
    };
  });

  return (
    <>
      <TodayCollections />
    <div className="w-full min-h-screen px-6 pt-6 pb-6 overflow-x-hidden">
      {/* Header */}
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-gray-900 mb-2 flex items-center">
          <TrendingUp className="mr-3 text-emerald-600" size={32} />
          Revenue Report (OPD / IPD)
        </h1>
        <p className="text-gray-600 text-sm">
          Track genuine hospital revenue, outpatient consultations (OPD) and inpatient admissions (IPD)
        </p>
      </div>

      {/* Filters Box */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200/80 p-6 mb-6 overflow-hidden">
        <div className="mb-4 grid grid-cols-1 items-start gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
          <div className="sm:row-start-1">
            <h2 className="text-lg font-bold text-slate-900">Revenue Filters</h2>
            <p className="text-xs text-slate-500">Filter OPD outpatient visits and IPD inpatient stay settlements by date</p>
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:col-span-2 sm:row-start-2">
            {/* Doctor Filter Selector */}
            <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setDoctorFilter('ALL')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                  doctorFilter === 'ALL'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                All Doctors
              </button>
              {doctorStatsList.map((docStat) => {
                const style = getDoctorBadgeStyle(docStat.doctor_name);
                const isSelected = doctorFilter === docStat.doctor_name;
                return (
                  <button
                    key={docStat.doctor_name}
                    type="button"
                    onClick={() => setDoctorFilter(isSelected ? 'ALL' : docStat.doctor_name)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 cursor-pointer ${
                      isSelected
                        ? style.buttonSelected
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span className={`w-2 h-2 rounded-full ${isSelected ? 'bg-white' : style.dot}`} />
                    <span>{docStat.doctor_name}</span>
                    <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                      isSelected ? 'bg-white/25 text-white' : 'bg-slate-200 text-slate-700'
                    }`}>
                      {docStat.patients}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Department Filter Selector */}
            <div className="flex max-w-full flex-wrap items-center gap-1.5 bg-slate-100 p-1 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setDepartmentFilter('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                departmentFilter === 'ALL'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 size={14} className="text-slate-600" />
              <span>All Revenue</span>
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 text-slate-700 font-mono">
                {hospitalTotalStats.totalPatients}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDepartmentFilter('OPD')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                departmentFilter === 'OPD'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-emerald-700'
              }`}
            >
              <Stethoscope size={14} className={departmentFilter === 'OPD' ? 'text-white' : 'text-emerald-600'} />
              <span>OPD (Outpatient)</span>
              <span className={`ml-1 px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                departmentFilter === 'OPD' ? 'bg-emerald-700 text-white' : 'bg-emerald-100 text-emerald-700'
              }`}>
                {opdStats.patients}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setDepartmentFilter('IPD')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1.5 ${
                departmentFilter === 'IPD'
                  ? 'bg-purple-600 text-white shadow-sm'
                  : 'text-slate-600 hover:text-purple-700'
              }`}
            >
              <Bed size={14} className={departmentFilter === 'IPD' ? 'text-white' : 'text-purple-600'} />
              <span>IPD (Inpatient)</span>
              <span className={`ml-1 px-1.5 py-0.2 rounded-full text-[10px] font-mono ${
                departmentFilter === 'IPD' ? 'bg-purple-700 text-white' : 'bg-purple-100 text-purple-700'
              }`}>
                {ipdStats.patients}
              </span>
            </button>
          </div>
          </div>
          <div className="row-start-1 max-w-full justify-self-end sm:col-start-2 [&>button]:max-w-full">
            <BillingRegisterButton disabled={!canPrint} onClick={() => printRegister(registerBills)} label="Print filtered bill register" />
          </div>
          {printLayout}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Report Period
            </label>
            <select
              value={reportType}
              onChange={(e) => handlePeriodChange(e.target.value as ReportPeriod)}
              className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
            >
              <option value="daily">Daily (Today)</option>
              <option value="weekly">Weekly (Last 7 Days)</option>
              <option value="monthly">Monthly (Last 30 Days)</option>
              <option value="yearly">Yearly (Last 365 Days)</option>
              {reportType === 'custom' && <option value="custom">Custom Range</option>}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Start Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                setReportType('custom');
              }}
              max={getTodayIST()}
              className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              End Date
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                setReportType('custom');
              }}
              max={getTodayIST()}
              className="w-full px-4 py-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
            />
          </div>
        </div>
        
        <div className="flex flex-wrap items-center gap-2 mt-4 pt-3 border-t border-gray-100">
          <span className="text-xs font-semibold text-gray-500 uppercase tracking-wider mr-1">Quick Select:</span>
          {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((p) => {
            const labels = {
              daily: 'Daily (Today)',
              weekly: 'Weekly (7 Days)',
              monthly: 'Monthly (30 Days)',
              yearly: 'Yearly (365 Days)',
            };
            const active = reportType === p;
            return (
              <button
                key={p}
                type="button"
                onClick={() => handlePeriodChange(p)}
                className={`px-3 py-1 text-xs rounded-full border transition font-medium cursor-pointer ${
                  active
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                    : 'bg-gray-100 hover:bg-gray-200 text-gray-700 border-gray-200'
                }`}
              >
                {labels[p]}
              </button>
            );
          })}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <button
            onClick={fetchSalesReport}
            disabled={isLoading}
            className="px-6 py-2 bg-emerald-600 text-white rounded-md hover:bg-emerald-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 flex items-center transition disabled:opacity-50 cursor-pointer text-sm font-semibold"
          >
            <RefreshCw size={16} className={`mr-2 ${isLoading ? 'animate-spin' : ''}`} />
            {isLoading ? 'Refreshing Report...' : 'Refresh Report'}
          </button>

          <div className="text-xs text-slate-500 font-medium">
            Showing: <span className="font-bold text-slate-800">{departmentFilter === 'ALL' ? 'All Hospital Bills' : departmentFilter === 'OPD' ? 'OPD Outpatient Only' : 'IPD Inpatient Only'}</span> ({displayedSales.length} records)
          </div>
        </div>
      </div>

      {!isLoading && displayedSales.length > 0 && (
        <div className="mb-6">
          {profileError ? (
            <p role="status" className="text-sm text-rose-700">Patient analysis could not load. Refresh the report to retry.</p>
          ) : patientProfiles ? (
            <PatientSalesAnalysis periodLabel="Selected period" rows={analysisRows} />
          ) : (
            <p role="status" className="text-sm text-slate-600">Loading patient analysis…</p>
          )}
        </div>
      )}

      <RevenueDailyCaseRegister startDate={startDate} endDate={endDate} />

      {/* Executive OPD vs IPD Revenue Comparison Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 mb-6">
        {/* Card 1: OPD Revenue */}
        <div className={`rounded-xl p-5 border transition-colors ${
          departmentFilter === 'OPD' || departmentFilter === 'ALL'
            ? 'bg-emerald-50/30 border-emerald-200 shadow-2xs'
            : 'bg-white border-slate-200 opacity-60'
        }`}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                <Stethoscope size={18} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-emerald-950">Outpatient Revenue (OPD)</h3>
                <p className="text-[11px] text-emerald-600 font-medium">Consultations, Procedures & Pharmacy</p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200 uppercase tracking-wider">
              OPD
            </span>
          </div>

          <div className="mt-2 mb-4">
            <span className="text-xs text-slate-500 font-medium">Total OPD Revenue</span>
            <div className="text-2xl font-black text-slate-900 tracking-tight">
              ₹{opdStats.amount.toFixed(2)}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-3 border-t border-emerald-100/80 text-xs">
            <div>
              <span className="text-slate-500 text-[11px]">Collected:</span>
              <p className="font-bold text-emerald-600">₹{opdStats.paid.toFixed(2)}</p>
            </div>
            <div>
              <span className="text-slate-500 text-[11px]">Outstanding Due:</span>
              <p className={`font-bold ${opdStats.balance > 0 ? 'text-rose-600' : 'text-slate-700'}`}>
                ₹{opdStats.balance.toFixed(2)}
              </p>
            </div>
            <div>
              <span className="text-slate-500 text-[11px]">Consultation Charges:</span>
              <p className="font-bold text-slate-800">₹{opdStats.consultation.toFixed(2)}</p>
            </div>
            <div>
              <span className="text-slate-500 text-[11px]">Procedure Charges:</span>
              <p className="font-bold text-slate-800">₹{opdStats.procedure.toFixed(2)}</p>
            </div>
            <div>
              <span className="text-slate-500 text-[11px]">Patients:</span>
              <p className="font-bold text-slate-800">{opdStats.patients} patients</p>
            </div>
            <div>
              <span className="text-slate-500 text-[11px]">Bills Issued:</span>
              <p className="font-bold text-slate-800">{opdStats.bills} bills</p>
            </div>
          </div>

          {hospitalTotalStats.totalAmount > 0 && (
            <div className="mt-3 pt-2 text-[11px] text-emerald-700 font-medium flex items-center justify-between">
              <span>Revenue Share:</span>
              <span className="font-bold">{((opdStats.amount / hospitalTotalStats.totalAmount) * 100).toFixed(1)}%</span>
            </div>
          )}
        </div>

        {/* Card 2: IPD Revenue */}
        <div className={`rounded-xl p-5 border transition-colors ${
          departmentFilter === 'IPD' || departmentFilter === 'ALL'
            ? 'bg-slate-50 border-slate-300 shadow-2xs'
            : 'bg-white border-slate-200 opacity-60'
        }`}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center">
                <Bed size={18} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-purple-950">Inpatient Revenue (IPD)</h3>
                <p className="text-[11px] text-purple-600 font-medium">Bed, Nursing, Surgeries & Settlements</p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-100 text-purple-700 border border-purple-200 uppercase tracking-wider">
              IPD
            </span>
          </div>

          <div className="mt-2 mb-4">
            <span className="text-xs text-slate-500 font-medium">Total IPD Revenue</span>
            <div className="text-2xl font-black text-slate-900 tracking-tight">
              ₹{ipdStats.amount.toFixed(2)}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-3 border-t border-purple-100/80 text-xs">
            <div>
              <span className="text-slate-500 text-[11px]">Collected / Advances:</span>
              <p className="font-bold text-emerald-600">₹{ipdStats.paid.toFixed(2)}</p>
            </div>
            <div>
              <span className="text-slate-500 text-[11px]">Outstanding Due:</span>
              <p className={`font-bold ${ipdStats.balance > 0 ? 'text-rose-600' : 'text-slate-700'}`}>
                ₹{ipdStats.balance.toFixed(2)}
              </p>
            </div>
            <div>
              <span className="text-slate-500 text-[11px]">Inpatients:</span>
              <p className="font-bold text-slate-800">{ipdStats.patients} admissions</p>
            </div>
            <div>
              <span className="text-slate-500 text-[11px]">Settled / Stays:</span>
              <p className="font-bold text-slate-800">{ipdStats.bills} stay settlements</p>
            </div>
          </div>

          {hospitalTotalStats.totalAmount > 0 && (
            <div className="mt-3 pt-2 text-[11px] text-purple-700 font-medium flex items-center justify-between">
              <span>Revenue Share:</span>
              <span className="font-bold">{((ipdStats.amount / hospitalTotalStats.totalAmount) * 100).toFixed(1)}%</span>
            </div>
          )}
        </div>

        {/* Card 3: Total Consolidated Hospital Revenue */}
        <div className="rounded-xl p-5 border bg-white border-slate-200 shadow-2xs">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center">
                <Building2 size={18} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-emerald-950">Total Hospital Revenue</h3>
                <p className="text-[11px] text-emerald-600 font-medium">Consolidated OPD + IPD Collections</p>
              </div>
            </div>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-700 border border-emerald-200 uppercase tracking-wider">
              TOTAL
            </span>
          </div>

          <div className="mt-2 mb-4">
            <span className="text-xs text-slate-500 font-medium">Consolidated Billed Amount</span>
            <div className="text-2xl font-black text-slate-900 tracking-tight">
              ₹{hospitalTotalStats.totalAmount.toFixed(2)}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 pt-3 border-t border-emerald-100/80 text-xs">
            <div>
              <span className="text-slate-500 text-[11px]">Total Paid:</span>
              <p className="font-bold text-emerald-600">₹{hospitalTotalStats.paidAmount.toFixed(2)}</p>
            </div>
            <div>
              <span className="text-slate-500 text-[11px]">Total Balance:</span>
              <p className={`font-bold ${hospitalTotalStats.balanceAmount > 0 ? 'text-rose-600' : 'text-slate-700'}`}>
                ₹{hospitalTotalStats.balanceAmount.toFixed(2)}
              </p>
            </div>
            <div>
              <span className="text-slate-500 text-[11px]">Total Patients:</span>
              <p className="font-bold text-slate-800">{hospitalTotalStats.totalPatients} patients</p>
            </div>
            <div>
              <span className="text-slate-500 text-[11px]">Collection Ratio:</span>
              <p className="font-bold text-emerald-700">
                {hospitalTotalStats.totalAmount > 0 ? ((hospitalTotalStats.paidAmount / hospitalTotalStats.totalAmount) * 100).toFixed(1) : '100'}%
              </p>
            </div>
          </div>

          <div className="mt-3 pt-2 text-[11px] text-slate-500 font-medium flex items-center justify-between">
            <span>OPD : IPD Ratio:</span>
            <span className="font-bold text-slate-700">
              {hospitalTotalStats.totalAmount > 0 ? `${((opdStats.amount / hospitalTotalStats.totalAmount) * 100).toFixed(0)}% OPD : ${((ipdStats.amount / hospitalTotalStats.totalAmount) * 100).toFixed(0)}% IPD` : 'N/A'}
            </span>
          </div>
        </div>
      </div>

      {/* Doctor-Wise Revenue Breakdown */}
      {doctorStatsList.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mb-6">
          {doctorStatsList.map((docStat) => {
            const style = getDoctorBadgeStyle(docStat.doctor_name);
            const isSelected = doctorFilter === docStat.doctor_name;
            return (
              <button
                key={docStat.doctor_name}
                type="button"
                onClick={() => setDoctorFilter(isSelected ? 'ALL' : docStat.doctor_name)}
                className={`text-left rounded-xl p-4 border transition cursor-pointer ${
                  isSelected
                    ? `${style.bg} ${style.border} ring-2 ${style.isGyn ? 'ring-pink-400' : 'ring-emerald-400'} shadow-sm`
                    : doctorFilter === 'ALL'
                    ? `${style.bg} ${style.border} hover:shadow-xs`
                    : 'bg-white border-slate-200 opacity-60 hover:opacity-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${style.dot}`} />
                    <span className={`text-sm font-bold truncate ${style.text}`}>
                      {docStat.doctor_name}
                    </span>
                  </div>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${style.badge}`}>
                    {docStat.patients} {docStat.patients === 1 ? 'patient' : 'patients'} • {docStat.bills} bills
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <div className="text-[10px] font-semibold text-slate-500 uppercase">Total Billed</div>
                    <div className="font-bold text-slate-900">₹{docStat.amount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold text-slate-500 uppercase">Collected</div>
                    <div className="font-bold text-emerald-700">₹{docStat.paid.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold text-slate-500 uppercase">Pending</div>
                    <div className="font-bold text-rose-600">₹{docStat.balance.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Patient Sales Table with OPD / IPD Indicators */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200/80 p-6 overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">
              {departmentFilter === 'ALL'
                ? 'Patient Billing & Collections'
                : departmentFilter === 'OPD'
                  ? 'Outpatient Billing & Collections'
                  : 'IPD (Inpatient) Stay Billing & Settlements'}
            </h2>
            <p className="text-xs text-slate-500">
              Listing individual patient bills and admissions with payment statuses
            </p>
          </div>

          {/* Real-time Search input */}
          <div className="relative w-full sm:w-72">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search name, UHID, ward, phone..."
              className="w-full pl-9 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 hover:text-slate-600"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-md">
            <p className="text-red-700">{error}</p>
          </div>
        )}

        {isLoading ? (
          <div className="flex justify-center items-center h-64">
            <RefreshCw size={32} className="animate-spin text-emerald-500" />
          </div>
        ) : !Array.isArray(displayedSales) || displayedSales.length === 0 ? (
          <div className="text-center py-12 bg-gray-50 rounded-lg border border-gray-200">
            <Users size={48} className="mx-auto text-gray-400 mb-3" />
            <h3 className="text-lg font-medium text-gray-900 mb-1">No billing records found</h3>
            <p className="text-gray-500 text-sm">
              {searchQuery ? 'Try clearing your search query' : 'No records found for this period. Try adjusting your date range.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200">
              <thead className="bg-slate-50">
                <tr>
                  <th className="px-5 py-3 text-left text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Patient Name & UHID
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Department
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Doctor
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Phone Number
                  </th>
                  <th className="px-4 py-3 text-center text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Bills / Stays
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Consult (₹)
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Procedures (₹)
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Total Amount (₹)
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Paid Amount (₹)
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Balance Due (₹)
                  </th>
                  <th className="px-4 py-3 text-center text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white divide-y divide-gray-200 text-sm">
                {displayedSales.map((row, index) => (
                  <tr key={index} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-5 py-3.5 whitespace-nowrap">
                      <div className="font-bold text-slate-900">{row.patient_name || 'Unknown'}</div>
                      <div className="text-xs font-mono text-slate-500 flex items-center gap-1 mt-0.5">
                        <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-semibold text-[10px]">
                          {row.uhid || row.patient_id}
                        </span>
                      </div>
                      <ul className="mt-1 text-xs text-slate-600">
                        {row.registerBills?.length ? row.registerBills.map((bill, i) =>
                          <li key={i}>{bill.order} · {bill.date} · {bill.time} IST{bill.refund > 0 && ` · Refunded ₹${bill.refund}`}</li>
                        ) : row.eventTimes?.map((event, i) => <li key={i}>{event}</li>)}
                      </ul>
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {row.department === 'OPD' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          <Stethoscope size={12} className="text-emerald-600" />
                          OPD
                        </span>
                      ) : (
                        <div>
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-purple-50 text-purple-700 border border-purple-200">
                            <Bed size={12} className="text-purple-600" />
                            IPD
                          </span>
                          {row.ward_bed && (
                            <div className="text-[11px] text-purple-700 font-medium mt-0.5 truncate max-w-[140px]">
                              {row.ward_bed}
                            </div>
                          )}
                        </div>
                      )}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap">
                      {(() => {
                        const style = getDoctorBadgeStyle(row.doctor_name);
                        return (
                          <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border ${style.badge}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${style.dot}`} />
                            {row.doctor_name || 'Unassigned'}
                          </span>
                        );
                      })()}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap text-xs text-slate-600 font-mono">
                      {row.phone_number || 'N/A'}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap text-center text-xs font-bold text-slate-700">
                      {row.total_bills}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap text-right font-semibold text-slate-700 tabular-nums">
                      ₹{Number(row.consultation_charge || 0).toFixed(2)}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap text-right font-semibold text-slate-700 tabular-nums">
                      ₹{Number(row.procedure_charge || 0).toFixed(2)}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap text-right font-bold text-slate-900">
                      ₹{Number(row.total_amount).toFixed(2)}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap text-right font-bold text-emerald-600">
                      ₹{Number(row.paid_amount).toFixed(2)}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap text-right font-bold">
                      {Number(row.balance_amount) > 0 ? (
                        <span className="text-rose-600">₹{Number(row.balance_amount).toFixed(2)}</span>
                      ) : (
                        <span className="text-slate-400">₹0.00</span>
                      )}
                    </td>

                    <td className="px-4 py-3.5 whitespace-nowrap text-center">
                      <span className={`px-2.5 py-1 inline-flex text-xs leading-4 font-bold rounded-full ${
                        Number(row.balance_amount) === 0
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          : Number(row.paid_amount) > 0
                            ? 'bg-amber-100 text-amber-800 border border-amber-200'
                            : 'bg-rose-100 text-rose-800 border border-rose-200'
                      }`}>
                        {Number(row.balance_amount) === 0 ? 'PAID' : Number(row.paid_amount) > 0 ? 'PARTIAL' : 'PENDING'}
                      </span>
                      {row.correction_reasons && row.correction_reasons.length > 0 && (
                        <div className="mt-1 max-w-[220px] whitespace-normal text-[11px] font-medium text-rose-700">
                          Correction: {row.correction_reasons.join(' · ')}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
    </>
  );
}

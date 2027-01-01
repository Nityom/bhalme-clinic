'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { useMutation, useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { cacheLiveDoctorFees, hospitalConfig, LiveDoctorFeeRecord, resolveDoctorFeeConfig } from '@/config/hospital';
import { isShillpaDoctor, isVipeenDoctor } from '@/lib/doctorColors';
import { getOrCreatePatient } from '@/services/patients';
import type { Patient } from '@/types/patient';
import { VisitCategorySelect, useVisitCategoryFees } from "@/components/VisitCategory";
import { type VisitCategory, getFixedConsultationFee } from "@/convex/visitCategory";
import { AppointmentAddressSuggestions } from "@/components/AppointmentAddressSuggestions";
import { appointmentDraftKey, clearAppointmentDraft, readAppointmentDraft, saveAppointmentDraft } from "@/lib/appointmentDraft";
import PatientSearchInput from '@/components/PatientSearchInput';

const paidMethods = ['Cash', 'UPI'] as const;
type PaidMethod = typeof paidMethods[number];
const splitMode = 'Cash + UPI';
const paymentMethods = [...paidMethods, splitMode] as const;
type RegistrationPaymentMode = typeof paymentMethods[number] | 'Free / Exempt';
export type RegistrationValues = {
  name: string;
  phone: string;
  age: string;
  sex: 'Male' | 'Female' | 'Other';
  address: string;
  doctor: string;
  paymentAmount: string;
  paymentMode: RegistrationPaymentMode;
  visitCategory: VisitCategory;
  splitPayment?: { cash: number; upi: number };
};
type RegistrationDraft = Omit<RegistrationValues, 'splitPayment'>;
type AppointmentDraft = {
  values: RegistrationDraft;
  date: string;
  time: string;
  notes: string;
};


const isGynaeDoctor = (d?: { id: string; specialty: string }) => d?.id === 'dr-minal-bhalme' || d?.specialty === 'gynecology';

const resolveDoctorName = (rawDoctor?: string) => {
  if (!rawDoctor) return null;
  const clean = rawDoctor.trim().toLowerCase();
  const exact = hospitalConfig.doctors.find(d => d.name.toLowerCase() === clean);
  if (exact) return exact.name;
  if (isShillpaDoctor(rawDoctor)) return hospitalConfig.doctors.find(isGynaeDoctor)?.name || null;
  if (isVipeenDoctor(rawDoctor)) return hospitalConfig.doctors.find(d => !isGynaeDoctor(d))?.name || null;
  return null;
};

export default function PatientRegistrationForm({ mode, patients, doctors: doctorsProp, initialPatient, initialDoctor, onCancel, onWalkIn, onBooked }: {
  mode: 'walkin' | 'appointment'; patients: Patient[]; doctors?: LiveDoctorFeeRecord[]; initialPatient?: Patient | null; initialDoctor?: string;
  onCancel: () => void; onWalkIn?: (values: RegistrationValues, patient: Patient | null) => Promise<void>; onBooked?: () => void;
}) {
  const firstDoctor = initialDoctor && initialDoctor !== 'All' ? initialDoctor : hospitalConfig.doctors[0].name;
  const defaultSex = (doctor: string) => isGynaeDoctor(hospitalConfig.doctors.find(d => d.name === doctor)) ? 'Female' : 'Male';
  const queriedDoctors = useQuery(api.doctors.list, mode === 'walkin' && doctorsProp === undefined ? {} : 'skip');
  const doctors = doctorsProp ?? queriedDoctors;
  const initialFee = resolveDoctorFeeConfig(firstDoctor, doctors).firstVisit;
  const [draftKey] = useState(() => mode === 'appointment'
    ? appointmentDraftKey(initialPatient ? `opd-booking:${initialPatient.id}` : 'opd-booking')
    : null);
  const [restoredDraft] = useState(() => readAppointmentDraft<AppointmentDraft>(draftKey));
  const initialValues: RegistrationDraft = {
    name: initialPatient?.name || '',
    phone: initialPatient?.phone_number || '',
    age: initialPatient?.age != null ? String(initialPatient.age) : '',
    sex: (initialPatient?.sex as RegistrationValues['sex']) || defaultSex(firstDoctor),
    address: initialPatient?.address || '',
    doctor: firstDoctor,
    paymentAmount: String(initialFee),
    paymentMode: 'Cash',
    visitCategory: 'General',
  };
  const [values, setValues] = useState(() => ({ ...initialValues, ...restoredDraft?.values }));
  const [initialDraft] = useState(() => ({ values: initialValues, date: '', time: '', notes: '' }));
  const [draftSaved, setDraftSaved] = useState(Boolean(restoredDraft));
  const draftSubmitted = useRef(false);
  const [patient, setPatient] = useState<Patient | null>(initialPatient || null);
  const [manualGender, setManualGender] = useState(false);
  const manualFeeRef = useRef(false);
  const manualDoctorRef = useRef(Boolean(restoredDraft));
  const manualVisitCategoryRef = useRef(Boolean(restoredDraft));
  const appliedDoctorKeyRef = useRef('');
  const [date, setDate] = useState(restoredDraft?.date ?? '');
  const [time, setTime] = useState(restoredDraft?.time ?? '');
  const [notes, setNotes] = useState(restoredDraft?.notes ?? '');
  const addressSuggestionsId = useId();

  useEffect(() => {
    if (!draftKey || draftSubmitted.current) return;
    const draft = { values, date, time, notes };
    if (JSON.stringify(draft) === JSON.stringify(initialDraft)) {
      clearAppointmentDraft(draftKey);
      setDraftSaved(false);
    } else {
      setDraftSaved(saveAppointmentDraft(draftKey, draft));
    }
  }, [draftKey, values, date, time, notes, initialDraft]);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const doctorGroupName = useId();
  const paymentGroupName = useId();
  const vipPaymentGroupName = useId();
  const [vipMethod, setVipMethod] = useState<typeof paymentMethods[number]>();
  const [cashAmount, setCashAmount] = useState('');
  const [upiAmount, setUpiAmount] = useState('');
  const categoryFees = useVisitCategoryFees();
  const isVip = values.visitCategory === 'VIP';
  const isEmergency = values.visitCategory === 'Emergency';
  const requiresUpfrontMethod = isVip || isEmergency;
  const isVipFree = values.visitCategory === 'VIP Free';
  const isOnline = values.visitCategory === 'Online Consultation';
  const fixedFee = getFixedConsultationFee(values.visitCategory, categoryFees);
  const paymentMode = isOnline ? 'UPI' : requiresUpfrontMethod ? vipMethod : isVipFree ? 'Free / Exempt' : values.paymentMode;
  const isFree = paymentMode === 'Free / Exempt';
  const isSplit = paymentMode === splitMode;
  const [error, setError] = useState('');
  const createAppointment = useMutation(api.appointments.create);
  const recentAppointments = useQuery(api.appointments.list, mode === 'appointment' ? {} : 'skip');
  const bookedSlots = useQuery(api.appointments.getBookedSlots, mode === 'appointment' && date && values.doctor ? { date, doctor_name: values.doctor } : 'skip');
  const phoneMatches = useQuery(
    api.patients.search,
    /^\d{10}$/.test(values.phone) && !patient ? { searchTerm: values.phone, limit: 5 } : 'skip'
  );
  const patientLookupKey = patient ? String(patient.id || patient.reference_number || patient.phone_number || patient.name) : '';
  const lastVisits = useQuery(
    api.prescriptions.getLastVisitsForPatients,
    patientLookupKey && (patient?.reference_number || patient?.phone_number)
      ? { items: [{ key: patientLookupKey, uhid: patient.reference_number || undefined, phone: patient.phone_number || undefined }] }
      : 'skip'
  );
  const feeConfig = resolveDoctorFeeConfig(values.doctor, doctors);

  useEffect(() => {
    if (doctors && doctors.length > 0) {
      cacheLiveDoctorFees(doctors);
    }
  }, [doctors]);
  const lastVisitDate = patientLookupKey ? lastVisits?.[patientLookupKey]?.date : undefined;
  const isFollowupWithinValidity = (() => {
    if (!lastVisitDate) return false;
    const visitMs = new Date(`${lastVisitDate}T00:00:00`).getTime();
    if (Number.isNaN(visitMs)) return false;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const diffDays = Math.round((today.getTime() - visitMs) / (1000 * 60 * 60 * 24));
    return diffDays >= 0 && diffDays <= feeConfig.followupValidityDays;
  })();
  const suggestedFee = isFollowupWithinValidity ? feeConfig.followupVisit : feeConfig.firstVisit;

  useEffect(() => {
    if (mode !== 'walkin' || manualFeeRef.current) return;
    const nextAmount = String(suggestedFee);
    setValues(v => (v.paymentAmount === nextAmount ? v : { ...v, paymentAmount: nextAmount }));
  }, [mode, suggestedFee]);

  useEffect(() => {
    if (!patientLookupKey || !lastVisits) return;
    if (appliedDoctorKeyRef.current === patientLookupKey) return;
    const visitInfo = lastVisits[patientLookupKey];
    appliedDoctorKeyRef.current = patientLookupKey;
    if (!manualDoctorRef.current) {
      const resolved = resolveDoctorName(visitInfo?.doctor);
      if (resolved) {
        setValues(v => (v.doctor === resolved ? v : { ...v, doctor: resolved }));
      }
    }
    if (!manualVisitCategoryRef.current && visitInfo?.visitCategory) {
      setValues(v => (
        v.visitCategory === visitInfo.visitCategory
          ? v
          : { ...v, visitCategory: visitInfo.visitCategory as VisitCategory }
      ));
    }
  }, [patientLookupKey, lastVisits]);
  const selectPatient = (p: Patient) => {
    manualDoctorRef.current = false;
    manualFeeRef.current = false;
    manualVisitCategoryRef.current = false;
    appliedDoctorKeyRef.current = '';
    setPatient(p);
    setValues(v => ({ ...v, name: p.name, phone: p.phone_number, age: String(p.age ?? ''), sex: p.sex as RegistrationValues['sex'], address: p.address || '' }));
  };
  useEffect(() => {
    if (patient || !/^\d{10}$/.test(values.phone)) return;
    const localMatches = patients.filter(p => (p.phone_number || '').replace(/\D/g, '').slice(-10) === values.phone);
    const remoteList: Patient[] = (phoneMatches || []).map((pt: any) => ({
      id: String(pt._id || pt.id || ''),
      name: pt.name || '',
      phone_number: pt.phone_number || '',
      age: Number(pt.age || 0),
      sex: pt.sex || 'Male',
      address: pt.address || '',
      reference_number: pt.reference_number || '',
      created_at: pt.created_at || '',
    }));
    const pool = localMatches.length > 0 ? localMatches : remoteList;
    if (pool.length === 1) {
      selectPatient(pool[0]);
    } else if (pool.length > 1 && values.name.trim()) {
      const byName = pool.find(p => p.name.trim().toLowerCase() === values.name.trim().toLowerCase());
      if (byName) selectPatient(byName);
    }
  }, [values.phone, values.name, patient, patients, phoneMatches]);
  const isGynaeSelected = isGynaeDoctor(hospitalConfig.doctors.find(d => d.name === values.doctor));
  const input = 'mt-1.5 h-14 w-full rounded-xl border border-slate-300 bg-white px-4 text-base text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-100 max-[1100px]:h-11 [@media(max-height:800px)]:h-10';
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); if (lock.current) return; setError('');
    if (!values.name.trim() || !/^\d{10}$/.test(values.phone) || values.age === '' || Number(values.age) < 0 || !values.doctor) { setError('Enter a name, 10-digit mobile number, valid age and doctor.'); return; }
    const paymentAmount = isFree ? '0' : String(fixedFee ?? values.paymentAmount);
    const splitPayment = isSplit ? { cash: Number(cashAmount), upi: Number(upiAmount) } : undefined;
    if (mode === 'walkin') {
      if (!paymentMode) {
        setError(`Choose Cash, UPI, or Cash + UPI for the ${values.visitCategory} consultation.`);
        return;
      }
      if (!isFree && (!Number.isFinite(Number(paymentAmount)) || Number(paymentAmount) <= 0)) {
        setError('Enter a payment amount greater than ₹0, or choose Free / Exempt.');
        return;
      }
      if (splitPayment) {
        const cash = Math.round(splitPayment.cash * 100);
        const upi = Math.round(splitPayment.upi * 100);
        if (cash <= 0 || upi <= 0 || cash + upi !== Math.round(Number(paymentAmount) * 100)) {
          setError(`Enter a positive Cash and UPI amount that adds up to ₹${paymentAmount}.`);
          return;
        }
      }
    }
    if (mode === 'appointment' && (!date || !time)) { setError('Choose an appointment date and time.'); return; }
    if (mode === 'appointment' && (!bookedSlots || bookedSlots.includes(time))) { setError(bookedSlots ? 'This time is already booked for the selected doctor.' : 'Checking availability. Please try again.'); return; }
    lock.current = true; setBusy(true);
    try {
      if (mode === 'walkin' && paymentMode) await onWalkIn?.({ ...values, paymentMode, paymentAmount, splitPayment }, patient);
      else {
        const matched = patient && patient.name.trim().toLowerCase() === values.name.trim().toLowerCase() && patient.phone_number === values.phone ? patient : null;
        const saved = matched || await getOrCreatePatient({ name: values.name.trim(), phone_number: values.phone, age: Number(values.age), sex: values.sex, address: values.address.trim() || undefined });
        await createAppointment({ name: saved.name, phone: saved.phone_number, age: String(saved.age), address: values.address.trim() || undefined, doctor_name: values.doctor, visitCategory: values.visitCategory, date, time, notes: notes.trim() || undefined, status: 'CONFIRMED', is_offline: true });
        draftSubmitted.current = true;
        clearAppointmentDraft(draftKey);
        setDraftSaved(false);
        onBooked?.();
      }
    } catch (e: any) { setError(e?.message || 'Unable to save. Please try again.'); } finally { lock.current = false; setBusy(false); }
  };
  return <form onSubmit={submit} className="flex min-h-[650px] flex-col rounded-2xl border border-slate-200 bg-white p-8 shadow-sm max-[1100px]:min-h-0 max-[1100px]:p-6 [@media(max-height:800px)]:min-h-0 [@media(max-height:800px)]:p-4 max-[800px]:p-4">
    <div className="grid gap-7 max-[1100px]:gap-4 [@media(max-height:800px)]:gap-3">
      <div className="grid gap-5 sm:grid-cols-2"><label className="text-sm font-semibold text-slate-700">Full Name / UHID <span className="text-red-600">*</span><PatientSearchInput value={values.name} searchType="name" required patients={patients} onChange={name => { setValues(v => ({ ...v, name })); if (patient && name !== patient.name) setPatient(null); }} onSelectPatient={selectPatient} inputClassName={`${input} !pl-10 !pr-9`} /></label><label className="text-sm font-semibold text-slate-700">Mobile Number <span className="text-red-600">*</span><PatientSearchInput value={values.phone} searchType="phone" required patients={patients} onChange={phone => { setValues(v => ({ ...v, phone: phone.replace(/\D/g, '').slice(0, 10) })); if (patient && phone !== patient.phone_number) setPatient(null); }} onSelectPatient={selectPatient} inputClassName={`${input} !pl-10 !pr-9`} /></label></div>
      {patient && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2 text-xs text-emerald-900">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold">Linked Patient</span>
            {patient.reference_number && (
              <span className="rounded border border-emerald-300 bg-white px-1.5 py-0.5 font-mono font-bold text-emerald-800">
                {patient.reference_number}
              </span>
            )}
            {lastVisitDate && <span>Last visit: {lastVisitDate}</span>}
            {lastVisits?.[patientLookupKey]?.visitCategory && (
              <span>· Past category: <strong>{lastVisits[patientLookupKey]?.visitCategory}</strong> (editable below)</span>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setPatient(null);
              manualVisitCategoryRef.current = false;
              appliedDoctorKeyRef.current = '';
            }}
            className="font-semibold text-emerald-800 underline hover:text-emerald-950"
          >
            Unlink
          </button>
        </div>
      )}
      <div className="grid gap-5 sm:grid-cols-2"><label className="text-sm font-semibold text-slate-700">Age <span className="text-red-600">*</span><input className={input} type="number" min="0" max="150" required value={values.age} onChange={e => setValues({ ...values, age: e.target.value })}/></label><label className="text-sm font-semibold text-slate-700">Gender <span className="text-red-600">*</span><select className={input} value={values.sex} onChange={e => { setManualGender(true); setValues({ ...values, sex: e.target.value as RegistrationValues['sex'] }); }}><option>Male</option><option>Female</option><option>Other</option></select></label></div>
      {mode === 'appointment' ? (
        <label className="text-sm font-semibold text-slate-700">
          Address / City
          <input className={input} type="text" list={addressSuggestionsId} value={values.address} onChange={e => setValues(v => ({ ...v, address: e.target.value }))} />
          <AppointmentAddressSuggestions id={addressSuggestionsId} value={values.address} records={recentAppointments} />
        </label>
      ) : (
        <label className="text-sm font-semibold text-slate-700">
          Address / City
          <textarea className={`${input} h-[90px] resize-y py-3 max-[1100px]:h-16 [@media(max-height:800px)]:h-14`} value={values.address} onChange={e => setValues(v => ({ ...v, address: e.target.value }))} />
        </label>
      )}
      <fieldset className="m-0 border-0 p-0">
        <legend className="mb-1.5 text-sm font-semibold text-slate-700">Consulting Doctor <span aria-hidden="true" className="text-red-600">*</span></legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {hospitalConfig.doctors.map(d => {
            const isSelected = values.doctor === d.name;
            const isPink = isGynaeDoctor(d);
            const subtitle = d.designation || d.subSpecialty || d.specialty;
            return (
              <label
                key={d.id}
                className={`relative flex cursor-pointer items-center justify-between gap-3 rounded-xl border-2 p-3.5 text-left transition-colors focus-within:outline-2 focus-within:outline-offset-2 ${
                  isSelected
                    ? isPink
                      ? 'border-[#f472b6] bg-[#fdf2f8] text-[#500724] shadow-sm focus-within:outline-[#be185d]'
                      : 'border-[#62ad83] bg-[#eff7f1] text-[#12372c] shadow-sm focus-within:outline-[#176e56]'
                    : 'border-[#e2e8f0] bg-[#f8fafc] text-[#334155] hover:bg-[#f1f5f9] focus-within:outline-[#176e56]'
                }`}
              >
                <input
                  type="radio"
                  name={doctorGroupName}
                  value={d.name}
                  checked={isSelected}
                  required
                  onChange={() => {
                    manualDoctorRef.current = true;
                    const doctor = d.name;
                    setValues(v => ({
                      ...v,
                      doctor,
                      sex: !patient && !manualGender && isPink ? 'Female' : v.sex,
                    }));
                  }}
                  className="sr-only"
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-bold">
                    <span
                      aria-hidden="true"
                      className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                        isSelected ? (isPink ? 'bg-[#db2777]' : 'bg-[#247e5d]') : 'bg-[#94a3b8]'
                      }`}
                    />
                    <span className="truncate">{d.name}</span>
                  </div>
                  <p className="mt-0.5 text-xs opacity-80">{subtitle}</p>
                </div>
                {isSelected && (
                  <span aria-hidden="true" className={`shrink-0 text-sm font-bold ${isPink ? 'text-[#be185d]' : 'text-[#176e56]'}`}>
                    ✓
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </fieldset>
      <VisitCategorySelect
        value={values.visitCategory}
        onChange={(visitCategory) => {
          manualVisitCategoryRef.current = true;
          setVipMethod(undefined);
          setValues(v => ({ ...v, visitCategory }));
        }}
        className={input}
      />
      {mode === 'walkin' && (
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className="text-sm font-semibold text-slate-800">Consultation Payment</span>
              <span className="ml-2 text-xs text-slate-500">
                ({fixedFee ? `${values.visitCategory} · ₹${fixedFee}${isOnline ? ' (UPI)' : ''}` : isVipFree ? 'VIP Free · ₹0' : isFollowupWithinValidity ? `Follow-up fee ₹${suggestedFee}` : `Standard fee ₹${suggestedFee}`})
              </span>
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-[1fr_170px] sm:items-end">
            {!requiresUpfrontMethod && !isVipFree && !isOnline && <fieldset className="m-0 border-0 p-0">
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">Payment option</legend>
              <div className="flex flex-wrap gap-2">
                {([...paymentMethods, 'Free / Exempt'] as const).map((pm) => {
                  const active = values.paymentMode === pm;
                  return (
                    <label
                      key={pm}
                      className={`cursor-pointer rounded-lg border px-3 py-2 text-xs font-bold transition-colors ${
                        active
                          ? isGynaeSelected
                            ? 'border-[#db2777] bg-[#fdf2f8] text-[#9d174d]'
                            : 'border-[#176e56] bg-[#eff7f1] text-[#12372c]'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <input
                        type="radio"
                        name={paymentGroupName}
                        value={pm}
                        checked={active}
                        onChange={() => {
                          setVipMethod(undefined);
                          setValues(v => ({ ...v, paymentMode: pm }));
                        }}
                        className="sr-only"
                      />
                      {pm}
                    </label>
                  );
                })}
              </div>
            </fieldset>}
            <label className="text-xs font-semibold uppercase tracking-wider text-slate-500">
              Amount (₹)
              <input
                type="number"
                min="0"
                step="0.01"
                readOnly={fixedFee !== undefined || isFree}
                value={isFree ? 0 : (fixedFee ?? values.paymentAmount)}
                onChange={e => {
                  manualFeeRef.current = true;
                  setValues(v => ({ ...v, paymentAmount: e.target.value }));
                }}
                className="mt-1.5 h-10 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-bold text-slate-900 outline-none focus:border-emerald-700 focus:ring-2 focus:ring-emerald-100 read-only:bg-slate-100"
              />
            </label>
          </div>
          {requiresUpfrontMethod && (
            <fieldset className="mt-3 border-0 p-0">
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">{values.visitCategory} payment method</legend>
              <div className="flex flex-wrap gap-3">
                {paymentMethods.map(method => (
                  <label key={method} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700">
                    <input type="radio" name={vipPaymentGroupName} value={method} checked={vipMethod === method} onChange={() => setVipMethod(method)} required className="accent-emerald-700" />
                    {method}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {isSplit && (
            <fieldset className="mt-3 border-0 p-0">
              <legend className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">Split payment</legend>
              <div className="grid grid-cols-2 gap-3">
                {([
                  { method: 'Cash', amount: cashAmount, setAmount: setCashAmount },
                  { method: 'UPI', amount: upiAmount, setAmount: setUpiAmount },
                ] as const).map(({ method, amount, setAmount }) => (
                  <label key={method} className="text-xs font-semibold text-slate-700">
                    {method} amount (₹)
                    <input type="number" min="0.01" step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} className={input} />
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      )}
      {mode === 'appointment' && <><div className="grid gap-5 sm:grid-cols-2"><label className="text-sm font-semibold text-slate-700">Appointment Date <span className="text-red-600">*</span><input className={input} type="date" required value={date} onChange={e => setDate(e.target.value)}/></label><label className="text-sm font-semibold text-slate-700">Appointment Time <span className="text-red-600">*</span><input className={input} type="time" required value={time} onChange={e => setTime(e.target.value)}/>{time && bookedSlots?.includes(time) && <span className="mt-1 block text-sm text-red-700">This time is already booked.</span>}</label></div><label className="text-sm font-semibold text-slate-700">Reason / Notes <span className="font-normal text-slate-500">(optional)</span><input className={input} value={notes} onChange={e => setNotes(e.target.value)}/></label></>}
    </div>
    {draftSaved && (
      <div className="mt-4 flex gap-2 text-xs text-slate-600">
        <span role="status">Draft saved on this browser</span>
        <button type="button" disabled={busy} className="font-semibold underline" onClick={() => {
          setValues(initialDraft.values);
          setDate(initialDraft.date);
          setTime(initialDraft.time);
          setNotes(initialDraft.notes);
          setPatient(initialPatient ?? null);
          setError('');
        }}>
          Discard draft
        </button>
      </div>
    )}
    {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
    <div className="mt-auto flex flex-wrap justify-end gap-3 pt-8 max-[1100px]:pt-4 [@media(max-height:800px)]:pt-4"><button type="button" onClick={onCancel} disabled={busy} className="h-12 cursor-pointer rounded-xl border border-[#cbd5e1] bg-[#ffffff] px-5 text-sm font-semibold text-[#334155] hover:bg-[#f8fafc]">Cancel</button><button type="submit" disabled={busy} className={`h-12 cursor-pointer rounded-xl px-6 text-sm font-semibold text-[#ffffff] disabled:opacity-50 ${isGynaeSelected ? "bg-[#be185d] hover:bg-[#9d174d]" : "bg-[#176e56] hover:bg-[#155944]"}`}>{busy ? 'Saving…' : mode === 'walkin' ? 'Generate Token & Add to Queue' : 'Confirm Appointment'}</button></div>
  </form>;
}

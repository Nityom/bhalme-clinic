'use client';

import { useEffect, useMemo } from 'react';
import { useQuery } from 'convex/react';
import { api } from '@/convex/_generated/api';
import { cacheLiveDoctorFees, hospitalConfig, resolveDoctorFeeConfig } from '@/config/hospital';

export interface ResolvedDoctor {
  id: string;
  _id?: string;
  name: string;
  specialty: string;
  notes?: string;
  doctor_type: 'MAIN' | 'ASSISTANT';
  commission_percentage?: number;
  phone?: string;
  email?: string;
  status: 'ACTIVE' | 'INACTIVE';
  joining_date?: string;
  signature_url?: string;
  first_visit_fee: number;
  followup_fee: number;
  followup_validity_days: number;
}

/**
 * Extracts a concise specialty label for display in dropdowns, badges, and headers.
 */
export function extractDoctorSpecialty(name?: string, notes?: string): string {
  if (notes && notes.trim()) {
    const beforeParen = notes.split('(')[0].trim();
    if (beforeParen) return beforeParen;
    return notes.trim();
  }
  const cleanName = (name || '').toLowerCase().trim();
  const matched = hospitalConfig.doctors.find(
    (d) => d.name.toLowerCase().trim() === cleanName
  );
  if (matched) return matched.designation || matched.subSpecialty || matched.specialty;
  if (/gyne|minal|swati|shillpa|shilpa|obs|maternity/i.test(cleanName)) {
    return 'Obstetrics & Gynaecology';
  }
  if (/nitin|derm|skin|venereo/i.test(cleanName)) {
    return 'Dermatology & Venereology';
  }
  return 'Consultant Physician';
}

/**
 * Live Convex subscription to clinic doctors with automatic hospitalConfig fallback.
 */
export function useDoctors(options?: { includeInactive?: boolean }) {
  const includeInactive = options?.includeInactive ?? false;
  const rawDoctors = useQuery(api.doctors.list, {
    status: includeInactive ? 'ALL' : 'ACTIVE',
  });

  useEffect(() => {
    if (rawDoctors && rawDoctors.length > 0) {
      cacheLiveDoctorFees(rawDoctors);
    }
  }, [rawDoctors]);

  const doctors = useMemo<ResolvedDoctor[]>(() => {
    if (rawDoctors && rawDoctors.length > 0) {
      return rawDoctors.map((doc: any) => {
        const fee = resolveDoctorFeeConfig(doc.name, [doc]);
        return {
          id: String(doc._id || doc.name),
          _id: doc._id ? String(doc._id) : undefined,
          name: doc.name,
          specialty: extractDoctorSpecialty(doc.name, doc.notes),
          notes: doc.notes || '',
          doctor_type: doc.doctor_type || 'MAIN',
          commission_percentage: doc.commission_percentage,
          phone: doc.phone || '',
          email: doc.email || '',
          status: doc.status || 'ACTIVE',
          joining_date: doc.joining_date || '',
          signature_url: doc.signature_url || '',
          first_visit_fee: doc.first_visit_fee ?? fee.firstVisit,
          followup_fee: doc.followup_fee ?? fee.followupVisit,
          followup_validity_days: doc.followup_validity_days ?? fee.followupValidityDays,
        };
      });
    }

    return hospitalConfig.doctors.map((doc) => ({
      id: doc.id,
      name: doc.name,
      specialty: doc.designation || doc.subSpecialty || doc.specialty,
      notes: `${doc.designation} (${doc.degrees} | Reg. No. ${doc.registrationNumber})`,
      doctor_type: 'MAIN',
      phone: hospitalConfig.contacts.mobile,
      email: doc.email,
      status: 'ACTIVE',
      signature_url: doc.signatureUrl,
      first_visit_fee: doc.consultationFee.firstVisit,
      followup_fee: doc.consultationFee.followupVisit,
      followup_validity_days: doc.consultationFee.followupValidityDays,
    }));
  }, [rawDoctors]);

  return {
    doctors,
    isLoading: rawDoctors === undefined,
    rawDoctors,
  };
}


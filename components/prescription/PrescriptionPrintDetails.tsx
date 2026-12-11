import type { MedicineEntry } from '@/services/prescription';
import { calculateMedicineQuantity } from '@/lib/medicineQuantity';
import { getTimingFromDosage } from '@/lib/prescriptionUtils';
import { isMealTimingText, isTopicalMedicineUnit } from '@/lib/medicineRoute';
import styles from './PrescriptionPrintDetails.module.css';

export interface PrescriptionPrintPatient {
  name?: string;
  age?: string;
  sex?: string;
  maritalStatus?: string | null;
  phone?: string;
  reference?: string;
  address?: string;
  date?: string;
  time?: string;
  visitNumber?: number;
}

export function PrescriptionPrintPatientHeader({ patient }: { patient: PrescriptionPrintPatient }) {
  const name = patient.name?.trim() || '';
  const age = patient.age?.trim().replace(/\s*(?:yrs?|years?)$/i, '');
  const demographics = [age && age !== '0' && age !== '-' ? `${age}y` : '', patient.sex].filter(Boolean).join(', ');
  const salutation = !name || /^(mr|mrs|ms|dr|mast|master)\.?\s+/i.test(name)
    ? ''
    : patient.sex === 'Male' ? 'MR. ' : patient.sex === 'Female' ? (patient.maritalStatus === 'Married' ? 'MRS. ' : 'MS. ') : '';

  return (
    <div className={styles.patient}>
      <dl>
        <div>
          <dt>Name</dt>
          <dd className={styles.name}>{salutation}{name.toUpperCase() || '—'}{demographics ? ` (${demographics})` : ''}</dd>
        </div>
        <div><dt>Phone</dt><dd className={styles.name}>{patient.phone || '—'}</dd></div>
        <div><dt>ID</dt><dd className={styles.name}>{patient.reference || '—'}</dd></div>
        <div><dt>Address</dt><dd>{patient.address || '—'}</dd></div>
      </dl>
      <dl>
        <div>
          <dt>{patient.time ? 'Date & Time' : 'Date'}</dt>
          <dd className={styles.name}>{[patient.date, patient.time].filter(Boolean).join(' ') || '—'}</dd>
        </div>
        {patient.visitNumber !== undefined && <div><dt>#Visit</dt><dd>{patient.visitNumber}</dd></div>}
      </dl>
    </div>
  );
}

function getPrintSchedules(medicine: MedicineEntry) {
  const schedules = medicine.schedules?.length ? medicine.schedules : [undefined];
  return schedules.map((schedule, index) => {
    const dosage = schedule?.dosage ?? medicine.dosage;
    const unit = schedule?.unit ?? medicine.unit;
    const isTopical = isTopicalMedicineUnit(unit);
    const when = schedule?.when ?? medicine.when;
    const where = (schedule?.where ?? medicine.where ?? '').trim();
    const applicationSite = where && !/^oral$/i.test(where) ? where : '';
    const frequency = schedule?.frequency ?? medicine.frequency;
    const duration = schedule?.duration ?? medicine.duration;
    const legacyFrequencyDuration = !schedule ? medicine.freq_duration?.trim() || '' : '';
    const savedTiming = schedule?.time || (!schedule ? medicine.timing || medicine.time : '') || '';
    const timing = unit?.trim().toLowerCase() === 'ml'
      ? getTimingFromDosage(dosage, when, unit) || savedTiming
      : isTopical && isMealTimingText(savedTiming)
      ? getTimingFromDosage(dosage, undefined, unit)
      : savedTiming || getTimingFromDosage(dosage, when, unit);
    const savedNotes = schedule?.notes ?? (index === 0 ? medicine.note : '');
    const notes = isTopical && isMealTimingText(savedNotes) ? '' : savedNotes;
    const scheduleText = [isTopical && isMealTimingText(when) ? '' : when, legacyFrequencyDuration,
      frequency && !legacyFrequencyDuration.toLowerCase().includes(frequency.toLowerCase()) ? frequency : '',
      duration && !legacyFrequencyDuration.toLowerCase().includes(duration.toLowerCase()) ? duration : '',
    ].filter(Boolean).join(' - ');

    return {
      dosage: [dosage?.trim().replace(/\s*[-–—]\s*/g, ' - '), unit ? `(${unit})` : ''].filter(Boolean).join(' '),
      scheduleText,
      details: [
        ['Timing', timing],
        ['Where', applicationSite],
        ['Details', schedule?.details?.trim() || (index === 0 ? medicine.details : '')],
        ['Notes', notes],
      ].filter(([, value]) => value?.trim()),
    };
  });
}

export function PrescriptionPrintMedicines({ medicines, includeQuantity }: {
  medicines: MedicineEntry[];
  includeQuantity?: boolean;
}) {
  if (medicines.length === 0) return null;
  return (
    <div className={styles.medicines}>
      <div className={styles.rx} aria-label="Prescription">℞</div>
      <table className={styles.table}>
        <colgroup><col className={styles.medicineCol} /><col className={styles.doseCol} /><col /></colgroup>
        <thead>
          <tr><th scope="col">Medicine</th><th scope="col">Dosage</th><th scope="col">Timing - Freq. - Duration</th></tr>
        </thead>
        {medicines.map((medicine, index) => {
          const quantity = includeQuantity ? (medicine.quantity ?? calculateMedicineQuantity(medicine)) : undefined;
          return (
            <tbody className={styles.medicineGroup} key={index}>
              {getPrintSchedules(medicine).map((schedule, scheduleIndex) => (
                <tr key={scheduleIndex} className={styles.medicineRow}>
                  <td colSpan={3}>
                    <div className={styles.schedule}>
                      {scheduleIndex === 0 ? (
                        <div className={styles.medicineName}><span>{index + 1})</span><strong>{medicine.name}</strong></div>
                      ) : <div className={styles.additional}>Schedule {scheduleIndex + 1}</div>}
                      <div className={styles.dosage}>{schedule.dosage}</div>
                      <div>{schedule.scheduleText}</div>
                    </div>
                    {(schedule.details.length > 0 || (scheduleIndex === 0 && quantity !== undefined)) && (
                      <dl className={styles.details}>
                        {schedule.details.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
                        {scheduleIndex === 0 && quantity !== undefined && <div><dt>Qty</dt><dd>{quantity}</dd></div>}
                      </dl>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          );
        })}
      </table>
    </div>
  );
}

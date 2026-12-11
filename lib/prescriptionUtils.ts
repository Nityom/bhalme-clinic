import { isTopicalMedicineUnit } from './medicineRoute';

function formatSegmentsWithAani(segments: string[]): string {
  if (segments.length === 0) return '';
  if (segments.length === 1) return segments[0];
  if (segments.length === 2) return `${segments[0]} आणि ${segments[1]}`;
  return `${segments.slice(0, -1).join(', ')} आणि ${segments[segments.length - 1]}`;
}

function formatDoseCount(val: string): string {
  const v = val.trim();
  if (v === '1/2' || v === '0.5' || v === '½') return 'अर्धी गोळी (½)';
  if (v === '1') return '';
  if (v === '2') return '२ गोळ्या';
  if (v === '3') return '३ गोळ्या';
  return `${v} -`;
}

export function getTimingFromDosage(dosage?: string, when?: string, unit?: string): string {
  if (!dosage || typeof dosage !== 'string') return '';
  const trimmed = dosage.trim();
  const clean = trimmed.toLowerCase().replace(/\s+/g, '');
  const wLower = (when || '').toLowerCase();
  const isBefore = wLower.includes('before') || (when || '').includes('आधी') || (when || '').includes('पूर्वी');
  const isEmpty = wLower.includes('empty') || (when || '').includes('उपाशी');
  const isBedtime = wLower.includes('bedtime') || (when || '').includes('झोपण्या');

  if (isTopicalMedicineUnit(unit) || (unit || '').trim().toLowerCase() === 'ml') {
    const parts = clean.split('-');
    if (parts.length === 3 && parts.every(part => /^(?:\d+(?:\.\d+)?|\d+\/\d+)$/.test(part))) {
      const periods = ['सकाळी', 'दुपारी', 'रात्री'];
      const isTopical = isTopicalMedicineUnit(unit);
      return formatSegmentsWithAani(parts.flatMap((part, index) => {
        if (Number(part) === 0) return [];
        const amount = isTopical ? '' : ` ${part} ml`;
        const meal = isTopical || !/before food|after food/i.test(wLower)
          ? '' : index === 0
            ? (wLower.includes('before') ? ' नाश्त्याआधी' : ' नाश्त्यानंतर')
            : (wLower.includes('before') ? ' जेवणाआधी' : ' जेवणानंतर');
        return [`${periods[index]}${amount}${meal}`];
      }));
    }
  }

  if (isEmpty) return 'सकाळी उपाशीपोटी';
  if (isBedtime) return 'रात्री झोपण्यापूर्वी';

  const formatText = (text: string) => {
    if (!text || !isBefore) return text;
    return text
      .replace(/जेवणानंतर/g, 'जेवणाआधी')
      .replace(/नाश्त्यानंतर/g, 'नाश्त्याआधी')
      .replace(/जेवणापूर्वी/g, 'जेवणाआधी')
      .replace(/नाश्त्यापूर्वी/g, 'नाश्त्याआधी');
  };

  // Exact standard clinical dosages mapped to Marathi instructions with "आणि"
  if (clean === '1-0-0') return formatText('सकाळी नाश्त्यानंतर');
  if (clean === '0-1-0') return formatText('दुपारी जेवणानंतर');
  if (clean === '0-0-1') return formatText('रात्री जेवणानंतर');
  if (clean === '1-0-1') return formatText('सकाळी नाश्त्यानंतर आणि रात्री जेवणानंतर');
  if (clean === '1-1-1') return formatText('सकाळी नाश्त्यानंतर, दुपारी जेवणानंतर आणि रात्री जेवणानंतर');
  if (clean === '1-1-0') return formatText('सकाळी नाश्त्यानंतर आणि दुपारी जेवणानंतर');
  if (clean === '0-1-1') return formatText('दुपारी जेवणानंतर आणि रात्री जेवणानंतर');

  // Fractions & multiple combinations
  if (clean === '1/2-0-0' || clean === '0.5-0-0') return formatText('अर्धी गोळी (½) सकाळी नाश्त्यानंतर');
  if (clean === '0-1/2-0' || clean === '0-0.5-0') return formatText('अर्धी गोळी (½) दुपारी जेवणानंतर');
  if (clean === '0-0-1/2' || clean === '0-0-0.5') return formatText('अर्धी गोळी (½) रात्री जेवणानंतर');
  if (clean === '1/2-0-1/2' || clean === '0.5-0-0.5') return formatText('अर्धी गोळी (½) सकाळी नाश्त्यानंतर आणि रात्री जेवणानंतर');
  if (clean === '1/2-1/2-0') return formatText('अर्धी गोळी (½) सकाळी नाश्त्यानंतर आणि दुपारी जेवणानंतर');
  if (clean === '0-1/2-1/2') return formatText('अर्धी गोळी (½) दुपारी जेवणानंतर आणि रात्री जेवणानंतर');
  if (clean === '1/2-1/2-1/2') return formatText('अर्धी गोळी (½) सकाळी नाश्त्यानंतर, दुपारी जेवणानंतर आणि रात्री जेवणानंतर');
  if (clean === '1-0-1/2' || clean === '1-0-0.5') return formatText('१ गोळी सकाळी नाश्त्यानंतर आणि अर्धी गोळी (½) रात्री जेवणानंतर');
  if (clean === '1/2-0-1' || clean === '0.5-0-1') return formatText('अर्धी गोळी (½) सकाळी नाश्त्यानंतर आणि १ गोळी रात्री जेवणानंतर');

  if (clean === '2-0-0') return formatText('२ गोळ्या सकाळी नाश्त्यानंतर');
  if (clean === '0-2-0') return formatText('२ गोळ्या दुपारी जेवणानंतर');
  if (clean === '0-0-2') return formatText('२ गोळ्या रात्री जेवणानंतर');
  if (clean === '1-0-2') return formatText('१ गोळी सकाळी नाश्त्यानंतर आणि २ गोळ्या रात्री जेवणानंतर');
  if (clean === '2-0-1') return formatText('२ गोळ्या सकाळी नाश्त्यानंतर आणि १ गोळी रात्री जेवणानंतर');
  if (clean === '2-0-2') return formatText('२ गोळ्या सकाळी नाश्त्यानंतर आणि २ गोळ्या रात्री जेवणानंतर');
  if (clean === '2-2-2') return formatText('२ गोळ्या सकाळी नाश्त्यानंतर, दुपारी जेवणानंतर आणि रात्री जेवणानंतर');

  // 4 times a day / special patterns
  if (clean === '1-1-1-1') return formatText('दिवसातून ४ वेळा (सकाळी, दुपारी, संध्याकाळी आणि रात्री जेवणानंतर)');
  if (clean === '1-0-0-1') return formatText('सकाळी नाश्त्यानंतर आणि रात्री जेवणानंतर');
  if (clean === 'stat') return 'तातडीने (STAT)';
  if (clean === 'sos') return 'गरज भासल्यास (SOS)';

  // General 3-part quantity handling (e.g. 1.5-0-1.5, 3-0-3, etc.)
  const parts = trimmed.split('-').map((p) => p.trim());
  if (parts.length === 3) {
    const [m, a, n] = parts;
    const segments: string[] = [];
    if (m && m !== '0') {
      const pfx = formatDoseCount(m);
      segments.push(pfx ? `${pfx} सकाळी नाश्त्यानंतर` : 'सकाळी नाश्त्यानंतर');
    }
    if (a && a !== '0') {
      const pfx = formatDoseCount(a);
      segments.push(pfx ? `${pfx} दुपारी जेवणानंतर` : 'दुपारी जेवणानंतर');
    }
    if (n && n !== '0') {
      const pfx = formatDoseCount(n);
      segments.push(pfx ? `${pfx} रात्री जेवणानंतर` : 'रात्री जेवणानंतर');
    }
    if (segments.length > 0) {
      return formatText(formatSegmentsWithAani(segments));
    }
  }

  // 4-part dosages (Morning, Afternoon, Evening, Night)
  if (parts.length === 4) {
    const [m, a, e, n] = parts;
    const segments: string[] = [];
    if (m && m !== '0') segments.push('सकाळी नाश्त्यानंतर');
    if (a && a !== '0') segments.push('दुपारी जेवणानंतर');
    if (e && e !== '0') segments.push('संध्याकाळी');
    if (n && n !== '0') segments.push('रात्री जेवणानंतर');
    if (segments.length > 0) {
      return formatText(formatSegmentsWithAani(segments));
    }
  }

  return '';
}

export function formatPrescriptionDate(dateStr?: string): string {
  if (!dateStr) return '';
  const trimmed = dateStr.trim();
  const matchDMYSlash = trimmed.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (matchDMYSlash) {
    return `${matchDMYSlash[1].padStart(2, '0')}/${matchDMYSlash[2].padStart(2, '0')}/${matchDMYSlash[3]}`;
  }
  const matchDMYHyphen = trimmed.match(/^(\d{1,2})-(\d{1,2})-(\d{4})/);
  if (matchDMYHyphen) {
    return `${matchDMYHyphen[1].padStart(2, '0')}-${matchDMYHyphen[2].padStart(2, '0')}-${matchDMYHyphen[3]}`;
  }
  const matchYMD = trimmed.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (matchYMD) {
    return `${matchYMD[3].padStart(2, '0')}-${matchYMD[2].padStart(2, '0')}-${matchYMD[1]}`;
  }
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}-${month}-${year}`;
}

export function getFollowupDayInfo(dateStr?: string) {
  if (!dateStr) return null;
  let d: Date;
  if (/^\d{4}-\d{2}-\d{2}/.test(dateStr)) {
    const parts = dateStr.slice(0, 10).split('-');
    d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
  } else {
    d = new Date(dateStr);
  }
  if (isNaN(d.getTime())) return null;

  const daysEn = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const daysMr = ['रविवार', 'सोमवार', 'मंगळवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
  const monthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const dayIndex = d.getDay();
  const dayNameEn = daysEn[dayIndex];
  const dayNameMr = daysMr[dayIndex];
  const dayNum = String(d.getDate()).padStart(2, '0');
  const monthName = monthsEn[d.getMonth()];
  const year = d.getFullYear();
  const formattedDate = `${dayNum}-${monthName}-${year}`;

  return {
    dayNameEn,
    dayNameMr,
    formattedDate,
    fullDisplay: `${dayNameEn} (${dayNameMr}), ${formattedDate}`,
    shortDisplay: `${dayNameEn}, ${formattedDate}`,
  };
}

export function formatFollowup(followupDate?: string, prescriptionDate?: string): string {
  if (!followupDate) return '';
  const info = getFollowupDayInfo(followupDate);
  if (!info) return followupDate;

  let diffText = '';
  if (prescriptionDate) {
    let pDate: Date;
    if (/^\d{4}-\d{2}-\d{2}/.test(prescriptionDate)) {
      const parts = prescriptionDate.slice(0, 10).split('-');
      pDate = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
    } else {
      pDate = new Date(prescriptionDate);
    }
    let fDate: Date;
    if (/^\d{4}-\d{2}-\d{2}/.test(followupDate)) {
      const parts = followupDate.slice(0, 10).split('-');
      fDate = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]), 12, 0, 0);
    } else {
      fDate = new Date(followupDate);
    }

    if (!isNaN(pDate.getTime()) && !isNaN(fDate.getTime())) {
      const diffMs = fDate.getTime() - pDate.getTime();
      const diffDays = Math.round(diffMs / (1000 * 60 * 60 * 24));
      if (diffDays > 0) {
        diffText = ` (${diffDays} दिवसानंतर / After ${diffDays} days)`;
      } else if (diffDays === 0) {
        diffText = ` (आज / Today)`;
      }
    }
  }

  return `${info.dayNameEn}, ${info.formattedDate} (${info.dayNameMr})${diffText}`;
}

export function parseDosage(dosage: string): number {
  if (!dosage) return 0;
  const dosagePattern = dosage.match(/(\d+)-(\d+)-(\d+)/);
  if (dosagePattern) {
    const morning = parseInt(dosagePattern[1]) || 0;
    const afternoon = parseInt(dosagePattern[2]) || 0;
    const evening = parseInt(dosagePattern[3]) || 0;
    return morning + afternoon + evening;
  }
  const twicePattern = dosage.match(/(\d+)-(\d+)/);
  if (twicePattern) {
    const first = parseInt(twicePattern[1]) || 0;
    const second = parseInt(twicePattern[2]) || 0;
    return first + second;
  }
  const singleNumber = dosage.match(/(\d+)/);
  if (singleNumber) {
    return parseInt(singleNumber[1]) || 0;
  }
  return 0;
}

export function parseDuration(duration: string): number {
  if (!duration) return 0;
  const lowerDuration = duration.toLowerCase();
  const daysPattern = lowerDuration.match(/(\d+)\s*(?:day|days)/);
  if (daysPattern) {
    return parseInt(daysPattern[1]) || 0;
  }
  const weeksPattern = lowerDuration.match(/(\d+)\s*(?:week|weeks)/);
  if (weeksPattern) {
    return (parseInt(weeksPattern[1]) || 0) * 7;
  }
  const monthsPattern = lowerDuration.match(/(\d+)\s*(?:month|months)/);
  if (monthsPattern) {
    return (parseInt(monthsPattern[1]) || 0) * 30;
  }
  const numberOnly = lowerDuration.match(/(\d+)/);
  if (numberOnly) {
    return parseInt(numberOnly[1]) || 0;
  }
  return 0;
}

export function calculateMedicineQuantity(dosage: string, duration: string): number {
  const pillsPerDay = parseDosage(dosage);
  const numberOfDays = parseDuration(duration);
  return pillsPerDay * numberOfDays;
}


export function addPrescriptionInterval(date: string, count: number, unit: 'Days' | 'Weeks' | 'Months' = 'Days'): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isSafeInteger(count) || count <= 0) return '';
  const result = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(result.getTime()) || result.toISOString().slice(0, 10) !== date) return '';
  if (unit === 'Months') {
    const day = result.getUTCDate();
    result.setUTCDate(1);
    result.setUTCMonth(result.getUTCMonth() + count);
    const lastDay = new Date(result.getTime());
    lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
    result.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  } else {
    result.setUTCDate(result.getUTCDate() + count * (unit === 'Weeks' ? 7 : 1));
  }
  return Number.isNaN(result.getTime()) ? '' : result.toISOString().slice(0, 10);
}

export function medicineEndDate(start: string | undefined, duration: string | undefined): string {
  if (!start || !duration || /^\s*(?:SOS|STAT|as needed)\b/i.test(duration)) return '';
  return addPrescriptionInterval(start, parseDuration(duration));
}

type MedicineCourse = { start_from?: string; to_date?: string; duration?: string };

export function lastMedicineEndDate(medicines: (MedicineCourse & { schedules?: MedicineCourse[] })[], date: string): string {
  let latest = '';
  for (const medicine of medicines) {
    for (const course of medicine.schedules?.length ? medicine.schedules : [medicine]) {
      const end = course.to_date || medicineEndDate(course.start_from || medicine.start_from || date, course.duration);
      if (/^\d{4}-\d{2}-\d{2}$/.test(end) && end > latest) latest = end;
    }
  }
  return latest;
}

export function rebaseMedicineDates<T extends MedicineCourse & { schedules?: MedicineCourse[] }>(
  medicines: T[],
  previousVisitDate: string,
  newVisitDate: string,
): T[] {
  const daysBetween = (first: string, second: string) => Math.round(
    (Date.parse(second) - Date.parse(first)) / 86_400_000,
  );
  const rebase = (course: MedicineCourse) => {
    const offset = course.start_from ? daysBetween(previousVisitDate, course.start_from) : 0;
    const start = offset > 0 ? addPrescriptionInterval(newVisitDate, offset) : newVisitDate;
    const savedDuration = course.start_from && course.to_date ? daysBetween(course.start_from, course.to_date) : 0;
    const end = savedDuration > 0 ? addPrescriptionInterval(start, savedDuration) : medicineEndDate(start, course.duration);
    return { start_from: start, to_date: end };
  };
  return medicines.map((medicine) => ({
    ...medicine,
    ...rebase(medicine),
    schedules: medicine.schedules?.map((course) => ({ ...course, ...rebase(course) })),
  }));
}

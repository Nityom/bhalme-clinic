import { hospitalConfig } from '@/config/hospital';

export function getBundledDoctorSignature(doctorName?: string): string {
  const normalized = (doctorName || '').trim().toLowerCase();
  if (/minal|swati|shillpa|shilpa/i.test(normalized)) return '/sign1_web.png';
  if (/nitin/i.test(normalized)) return '/sign.png';
  return '';
}

export function resolveDoctorSignature(doctorName?: string, signature?: string): string {
  const normalize = (name?: string) => (name ?? '').trim().toLowerCase().replace(/^dr\.?\s+/, '').replace(/\s+/g, ' ');
  const doctor = hospitalConfig.doctors.find((item) => normalize(item.name) === normalize(doctorName));
  const source = signature || doctor?.signatureUrl || getBundledDoctorSignature(doctorName);
  if (!source || /^(data:|https?:\/\/)/i.test(source)) return source;
  return `/${source.replace(/^\/+/, '')}`;
}

import { hospitalConfig } from '@/config/hospital';

export function resolveDoctorSignature(doctorName?: string, signature?: string): string {
  const normalize = (name?: string) => (name ?? '').trim().toLowerCase().replace(/^dr\.?\s+/, '').replace(/\s+/g, ' ');
  const doctor = hospitalConfig.doctors.find((item) => normalize(item.name) === normalize(doctorName));
  const source = signature || doctor?.signatureUrl ||
    (doctor?.id === 'dr-nitin-bhalme' ? '/sign.png' : doctor?.id === 'dr-minal-bhalme' ? '/sign1.png' : '');
  if (!source || /^(data:|https?:\/\/)/i.test(source)) return source;
  return `/${source.replace(/^\/+/, '')}`;
}

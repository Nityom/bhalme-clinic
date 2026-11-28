import { convexToJson, type Value } from 'convex/values';

export const tables = [
  'patients', 'appointments', 'opd_queue', 'ipd_admissions', 'prescriptions', 'bills',
  'payment_transactions', 'investigations', 'review_register', 'patient_recalls',
  'patient_followups', 'crown_cutting_register', 'crown_received_register', 'medicine_sales',
] as const;

export type ArchiveTable = typeof tables[number];
export type Fields = Record<string, unknown>;
export type Row = { table: ArchiveTable; id: string; created: number; fields: Fields };
export type Archive = {
  version: 1; from: string; to: string; createdAt: string;
  rows: (Row & { inScope: boolean })[];
};
export const MAX_FILE_BYTES = 4 * 1024 * 1024;
export const MAX_SCAN_ROWS = 12000;

const dateFields: Partial<Record<ArchiveTable, string[]>> = {
  appointments: ['date', 'appointment_date'], opd_queue: ['registeredAt'],
  ipd_admissions: ['admissionDate'], prescriptions: ['prescription_date'],
  payment_transactions: ['payment_date'], investigations: ['investigation_date'],
  review_register: ['review_date'], patient_recalls: ['due_date'], patient_followups: ['followup_date'],
  crown_cutting_register: ['cutting_date'], crown_received_register: ['received_date'], medicine_sales: ['sale_date'],
};

export const links: Partial<Record<ArchiveTable, Record<string, ArchiveTable>>> = {
  opd_queue: { patientId: 'patients', appointmentId: 'appointments' },
  ipd_admissions: { patientId: 'patients' },
  prescriptions: { opd_visit_id: 'opd_queue' },
  bills: { patient_id: 'patients', prescription_id: 'prescriptions' },
  payment_transactions: { patient_id: 'patients', bill_id: 'bills' },
  investigations: { patient_id: 'patients', prescription_id: 'prescriptions' },
  review_register: { prescription_id: 'prescriptions' },
  patient_followups: { prescription_id: 'prescriptions' },
  crown_cutting_register: { prescription_id: 'prescriptions' },
  crown_received_register: { prescription_id: 'prescriptions', crown_cutting_id: 'crown_cutting_register' },
  medicine_sales: { prescription_id: 'prescriptions' },
};

const dateFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
const clinicDay = (timestamp: number) => {
  const parts = dateFormat.formatToParts(timestamp);
  return ['year', 'month', 'day'].map((part) => parts.find((p) => p.type === part)?.value).join('-');
};
function rowDate(row: Row) {
  const raw = (dateFields[row.table] ?? []).map((field) => row.fields[field]).find((value) => typeof value === 'string' && value.trim());
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = typeof raw === 'string' ? Date.parse(raw) : NaN;
  return clinicDay(Number.isFinite(parsed) ? parsed : row.created);
}
const clean = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase().replace(/\s+/g, ' ') : '';
const phone = (value: unknown) => clean(value).replace(/\D/g, '').slice(-10);
function addLookup(map: Map<string, string[]>, key: string, id: string) {
  if (!key) return;
  const matches = map.get(key);
  if (matches) matches.push(id);
  else map.set(key, [id]);
}

export function makeGraph(rows: Row[]) {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const parents = new Map<string, string[]>();
  const children = new Map<string, string[]>();
  const visitChildren = new Map<string, string[]>();
  const byReference = new Map<string, string[]>();
  const byPhone = new Map<string, string[]>();
  const byNameAndPhone = new Map<string, string[]>();
  const byQueue = new Map<string, string[]>();
  for (const row of rows) {
    if (row.table === 'patients') {
      const number = phone(row.fields.phone_number);
      addLookup(byReference, clean(row.fields.reference_number), row.id);
      addLookup(byPhone, number, row.id);
      if (number) addLookup(byNameAndPhone, `${number}:${clean(row.fields.name)}`, row.id);
    } else if (row.table === 'opd_queue') {
      addLookup(byQueue, clean(row.fields.queue_id), row.id);
    }
  }
  for (const row of rows) {
    if (row.table === 'patients') continue;
    const hard = new Set<string>();
    for (const [field, table] of Object.entries(links[row.table] ?? {})) {
      const id = row.fields[field];
      if (typeof id !== 'string') continue;
      if (byId.get(id)?.table === table) hard.add(id);
      else if (table === 'opd_queue') (byQueue.get(clean(id)) ?? []).forEach((match) => hard.add(match));
    }
    const references = byReference.get(clean(row.fields.reference_number ?? row.fields.uhid)) ?? [];
    const number = phone(row.fields.phone_number ?? row.fields.phone);
    const possible = byPhone.get(number) ?? [];
    const names = byNameAndPhone.get(`${number}:${clean(row.fields.patient_name ?? row.fields.full_name ?? row.fields.name)}`) ?? [];
    const direct = [...hard].filter((id) => byId.get(id)?.table === 'patients');
    const patientIds = direct.length ? direct : references.length ? references : names.length ? names : possible;
    const allParents = [...new Set([...hard, ...patientIds])];
    parents.set(row.id, allParents);
    allParents.forEach((id) => addLookup(children, id, row.id));
    for (const id of hard) {
      if (byId.get(id)?.table !== 'patients') addLookup(visitChildren, id, row.id);
    }
  }
  return { byId, parents, children, visitChildren };
}

function closure(ids: Set<string>, edges: Map<string, string[]>) {
  const queue = [...ids];
  for (let index = 0; index < queue.length; index++) {
    for (const id of edges.get(queue[index]) ?? []) {
      if (ids.has(id)) continue;
      ids.add(id);
      queue.push(id);
    }
  }
  return ids;
}

export function makeArchive(rows: Row[], from: string, to: string): Archive {
  const { parents, visitChildren } = makeGraph(rows);
  const inScope = closure(new Set(rows.filter((row) => {
    if (row.table === 'medicine_sales' && !row.fields.prescription_id) return false;
    const date = rowDate(row);
    return date >= from && date <= to;
  }).map((row) => row.id)), visitChildren);
  const included = closure(new Set(inScope), parents);
  return {
    version: 1, from, to, createdAt: new Date().toISOString(),
    rows: rows.filter((row) => included.has(row.id)).map((row) => ({ ...row, inScope: inScope.has(row.id) || row.table === 'patients' })),
  };
}

export function counts(rows: Pick<Row, 'table'>[]) {
  return Object.fromEntries(tables.map((table) => [table, rows.filter((row) => row.table === table).length]));
}

export function remapFields(row: Row, mapping: Map<string, string>): Fields {
  const fields = { ...row.fields };
  for (const key of Object.keys(links[row.table] ?? {})) {
    const oldId = fields[key];
    if (typeof oldId === 'string' && mapping.has(oldId)) fields[key] = mapping.get(oldId);
  }
  return fields;
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Fields;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function removalPlan(current: Row[], archive: Archive, mapping: Map<string, string>, exceptions: string[]) {
  const { byId, parents, children } = makeGraph(current);
  const selected = new Set<string>();
  const protectedPatients = new Set(exceptions.map((id) => mapping.get(id) ?? id));
  const protectedRecords = closure(new Set(protectedPatients), children);
  // A protected registration may have records linked indirectly through an OPD or prescription.
  const changed = new Set<string>();
  let alreadyAbsent = 0;
  let protectedCount = 0;
  for (const snapshot of archive.rows) {
    if (!snapshot.inScope) continue;
    const id = mapping.get(snapshot.id) ?? snapshot.id;
    const live = byId.get(id);
    if (!live) { alreadyAbsent++; continue; }
    if (protectedRecords.has(id)) { protectedCount++; continue; }
    if (live.table !== snapshot.table || canonical(convexToJson(live.fields as Value)) !== canonical(convexToJson(remapFields(snapshot, mapping) as Value))) {
      changed.add(id);
      continue;
    }
    selected.add(id);
  }
  // Retain any parent needed by live data left in place, including records outside the file.
  const retained = closure(new Set(current.filter((row) => !selected.has(row.id)).map((row) => row.id)), parents);
  const rows = current.filter((row) => selected.has(row.id) && !retained.has(row.id));
  return { rows, changed: changed.size, alreadyAbsent, retained: protectedCount + selected.size - rows.length, protectedPatients: exceptions.length };
}

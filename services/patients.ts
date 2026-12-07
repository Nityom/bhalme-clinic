import { ConvexHttpClient } from "convex/browser";
// @ts-ignore
import { api } from "@/convex/_generated/api";
import { Patient } from "@/types/patient";

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
if (!convexUrl) {
    throw new Error("NEXT_PUBLIC_CONVEX_URL is not configured.");
}
const convex = new ConvexHttpClient(convexUrl);

const formatPatient = (p: any): Patient => ({
    ...p,
    id: p._id,
    age: Number(p.age),
    reference_number: (p.reference_number || '').replace(/^CH/i, 'GNH'),
});

export const migratePatientsToGNH = async () => {
    // Prefix migration handled cleanly during read mapping
};

export const getNextPatientReference = async (): Promise<string> => {
    try {
        const next = await convex.query(api.patients.getNextReferenceNumber, {});
        return next || 'GNH0003';
    } catch (e) {
        return 'GNH0003';
    }
};

export const clearPatientsCache = () => {
    if (typeof window !== 'undefined') {
        try {
            localStorage.removeItem(PATIENTS_CACHE_KEY);
        } catch {}
    }
};

export const createPatient = async (patient: Omit<Patient, 'id' | 'created_at' | 'updated_at' | 'reference_number'>) => {
    const data = await convex.mutation(api.patients.create, {
        name: patient.name,
        age: String(patient.age),
        sex: patient.sex as "Male" | "Female" | "Other",
        phone_number: patient.phone_number,
        address: (patient as any).address,
        email: (patient as any).email,
        whatsapp_number: (patient as any).whatsapp_number,
    });
    clearPatientsCache();
    return data;
}

export const getPatientByPhoneNumber = async (phoneNumber: string, name?: string): Promise<Patient | null> => {
    try {
        const data = await convex.query(api.patients.getByPhoneAndName, {
            phone_number: phoneNumber,
            name: name ? name.trim() : undefined,
        });
        return data ? formatPatient(data) : null;
    } catch {
        const fallback = await convex.query(api.patients.getByPhoneNumber, {
            phone_number: phoneNumber,
            name: name ? name.trim() : undefined,
        });
        return fallback ? formatPatient(fallback) : null;
    }
}

export const getOrCreatePatient = async (patient: Omit<Patient, 'id' | 'created_at' | 'updated_at' | 'reference_number'>): Promise<Patient> => {
    const existingPatient = await getPatientByPhoneNumber(patient.phone_number, patient.name);
    if (existingPatient) {
        if ((patient as any).email && (patient as any).email.trim() && (patient as any).email.trim() !== (existingPatient as any).email) {
            try {
                await updatePatient(existingPatient.id, { email: (patient as any).email.trim() });
                (existingPatient as any).email = (patient as any).email.trim();
            } catch (err) {
                console.error("Failed to update patient email in getOrCreatePatient:", err);
            }
        }
        return existingPatient;
    }

    const newPatientId = await createPatient(patient);
    const newPatient = await convex.query(api.patients.getById, { id: newPatientId });
    return formatPatient(newPatient!);
}

const LEGACY_PATIENTS_CACHE_KEY = 'bhalme_patients_cache_v1';
const PATIENTS_CACHE_KEY = 'all_v3_bhalme_patients_cache_v1';
const PATIENTS_CACHE_TTL = 15 * 60 * 1000; // 15 minutes cache
let inFlightPatientsFetch: Promise<Patient[]> | null = null;

export const getPatients = async (forceRefresh = false): Promise<Patient[]> => {
    if (!forceRefresh && typeof window !== 'undefined') {
        try {
            localStorage.removeItem(LEGACY_PATIENTS_CACHE_KEY);
            const cached = localStorage.getItem(PATIENTS_CACHE_KEY);
            if (cached) {
                const { timestamp, data } = JSON.parse(cached);
                if (Date.now() - timestamp < PATIENTS_CACHE_TTL && Array.isArray(data) && data.length > 0) {
                    return data;
                }
            }
        } catch {}
    }

    if (!forceRefresh && inFlightPatientsFetch) {
        return inFlightPatientsFetch;
    }

    const fetchAll = async (): Promise<Patient[]> => {
        const data: any[] = [];
        let cursor: string | null = null;
        let isDone = false;
        while (!isDone) {
            const page: any = await convex.query(api.patients.listPage, {
                paginationOpts: { cursor, numItems: 100 },
            });
            data.push(...page.page);
            cursor = page.continueCursor;
            isDone = page.isDone;
        }
        const formatted = data.map(formatPatient);
        if (typeof window !== 'undefined') {
            try {
                localStorage.setItem(PATIENTS_CACHE_KEY, JSON.stringify({ timestamp: Date.now(), data: formatted }));
            } catch {}
        }
        return formatted;
    };

    const promise = fetchAll().finally(() => {
        inFlightPatientsFetch = null;
    });
    inFlightPatientsFetch = promise;
    return promise;
};

export const getPatientById = async (id: string): Promise<Patient | null> => {
    const data = await convex.query(api.patients.getById, { id: id as any });
    return data ? formatPatient(data) : null;
};

export const updatePatient = async (id: string, updates: Partial<Omit<Patient, 'id' | 'created_at' | 'updated_at'>>) => {
    const updateData: any = { id, ...updates };
    if (updates.age !== undefined) {
        updateData.age = String(updates.age);
    }
    const data = await convex.mutation(api.patients.update, updateData);
    clearPatientsCache();
    return formatPatient(data);
};

export const deletePatient = async (id: string) => {
    // Temporary UI-generated IDs should not be sent to the database
    if (!id || id === 'undefined' || id === 'null' || id.toString().startsWith('TMP-')) {
        clearPatientsCache();
        return true;
    }
    await convex.mutation(api.patients.remove, { id: id as any });
    clearPatientsCache();
    return true;
};

export const searchPatients = async (
    searchTerm: string,
    limit: number = 15,
    includeLastVisit: boolean = false
): Promise<Patient[]> => {
    if (!searchTerm || !searchTerm.trim()) return [];
    const data = await convex.query(api.patients.search, {
        searchTerm: searchTerm.trim(),
        limit,
        includeLastVisit,
    });
    return data.map(formatPatient);
};

export const getPhoneRefMap = async (phones: string[]): Promise<Record<string, string>> => {
    const uniquePhones = Array.from(new Set(phones.map((p) => p.trim()).filter(Boolean)));
    if (uniquePhones.length === 0) return {};
    return await convex.query(api.patients.getPhoneRefMap, { phones: uniquePhones });
};

export const getPatientByReference = async (referenceNumber: string): Promise<Patient | null> => {
    const data = await convex.query(api.patients.getByReference, { reference_number: referenceNumber });
    return data ? formatPatient(data) : null;
};
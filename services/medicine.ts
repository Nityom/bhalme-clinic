// services/medicine.ts
import { ConvexHttpClient } from "convex/browser";
// @ts-ignore
import { api } from "@/convex/_generated/api";
import { MASTER_MEDICINE_CATALOG, findMasterMedicine } from "./defaultMedicinesCatalog";

const convexUrl = process.env.NEXT_PUBLIC_CONVEX_URL;
if (!convexUrl) {
  throw new Error("NEXT_PUBLIC_CONVEX_URL is not configured.");
}
const convex = new ConvexHttpClient(convexUrl);

export type Medicine = {
  id?: string;
  name: string;
  composition?: string;
  description?: string;
  quantity?: number;
  rate?: number;
  cost_price?: number;
  selling_price?: number;
  profit_margin?: number;
  company?: string;
  created_at?: string;
  updated_at?: string;
  price?: number;
  low_stock_threshold?: number;
  strips?: number;
  quantity_per_strip?: number;
  doctor_name?: string;
  search_code?: string;
  default_dosage?: string;
  is_active?: boolean;
};

const MEDICINES_CACHE_KEY = 'bhalme_medicines_catalog_cache_v1';
const MEDICINES_CACHE_TTL = 30 * 60 * 1000; // 30 minutes cache

const clearMedicineCache = () => {
  if (typeof window !== 'undefined') {
    try {
      localStorage.removeItem(MEDICINES_CACHE_KEY);
    } catch {}
  }
};

export const addMedicine = async (medicine: Medicine) => {
  clearMedicineCache();
  const master = findMasterMedicine(medicine.name);
  const composition = medicine.composition || master?.composition || undefined;

  const data = await convex.mutation(api.medicines.create, {
    name: medicine.name,
    composition,
    description: medicine.description,
    quantity: medicine.quantity !== undefined ? Number(medicine.quantity) : undefined,
    rate: medicine.rate !== undefined ? Number(medicine.rate) : undefined,
    cost_price: medicine.cost_price ? Number(medicine.cost_price) : undefined,
    selling_price: medicine.selling_price ? Number(medicine.selling_price) : undefined,
    company: medicine.company || master?.category || undefined,
    low_stock_threshold: medicine.low_stock_threshold ? Number(medicine.low_stock_threshold) : undefined,
    strips: medicine.strips ? Number(medicine.strips) : undefined,
    quantity_per_strip: medicine.quantity_per_strip ? Number(medicine.quantity_per_strip) : undefined,
    doctor_name: medicine.doctor_name || master?.doctor_name || undefined,
    search_code: medicine.search_code?.trim().toUpperCase() || undefined,
    default_dosage: medicine.default_dosage?.trim() || undefined,
    is_active: medicine.is_active ?? true,
  });
  return data;
};

export const getAllMedicines = async (forceRefresh = false): Promise<Medicine[]> => {
  if (!forceRefresh && typeof window !== 'undefined') {
    try {
      const cached = localStorage.getItem(MEDICINES_CACHE_KEY);
      if (cached) {
        const { timestamp, data } = JSON.parse(cached);
        if (Date.now() - timestamp < MEDICINES_CACHE_TTL && Array.isArray(data) && data.length > 0) {
          return data;
        }
      }
    } catch {}
  }

  const medicineMap = new Map<string, Medicine>();

  // 1. Prepopulate with Master Catalog (242 medicines with chemical compositions)
  MASTER_MEDICINE_CATALOG.forEach((item, idx) => {
    const key = item.name.toLowerCase().trim();
    medicineMap.set(key, {
      id: `master_med_${idx + 1}`,
      name: item.name,
      composition: item.composition,
      doctor_name: item.doctor_name || 'Both Doctors',
      quantity: 100,
      rate: 0,
      price: 0,
      company: item.category || 'General',
    });
  });

  // 2. Query Convex DB and merge, taking DB data as primary
  try {
    const data = await convex.query(api.medicines.list);
    if (data && Array.isArray(data)) {
      data.forEach((item: any) => {
        const costPrice = item.cost_price ? Number(item.cost_price) : undefined;
        const sellingPrice = item.selling_price ? Number(item.selling_price) : undefined;
        let profitMargin: number | undefined;
        if (costPrice && sellingPrice && costPrice > 0) {
          profitMargin = ((sellingPrice - costPrice) / costPrice) * 100;
        }

        const key = (item.name || '').toLowerCase().trim();
        const existingMaster = medicineMap.get(key) || (item.name ? findMasterMedicine(item.name) : undefined);

        medicineMap.set(key, {
          ...item,
          id: item._id,
          name: item.name,
          composition: item.composition || existingMaster?.composition || '',
          doctor_name: item.doctor_name || existingMaster?.doctor_name || 'Both Doctors',
          quantity: item.quantity !== undefined ? Number(item.quantity) : 0,
          rate: item.rate !== undefined ? Number(item.rate) : 0,
          selling_price: sellingPrice,
          cost_price: costPrice,
          profit_margin: profitMargin,
          price: sellingPrice ? sellingPrice : Number(item.rate || 0),
          company: item.company || (existingMaster && 'category' in existingMaster ? existingMaster.category : '') || '',
          low_stock_threshold: item.low_stock_threshold !== undefined ? Number(item.low_stock_threshold) : 10,
          strips: item.strips !== undefined ? Number(item.strips) : undefined,
          quantity_per_strip: item.quantity_per_strip !== undefined ? Number(item.quantity_per_strip) : undefined,
          search_code: item.search_code || '',
          default_dosage: item.default_dosage || '',
          is_active: item.is_active !== false,
        });
      });
    }
  } catch (err) {
    console.warn('Convex medicines query error (using master catalog fallback):', err);
  }

  const result = Array.from(medicineMap.values()).sort((a, b) => {
    const aActive = a.is_active !== false ? 0 : 1;
    const bActive = b.is_active !== false ? 0 : 1;
    return aActive - bActive;
  });
  if (typeof window !== 'undefined' && result.length > 0) {
    try {
      localStorage.setItem(MEDICINES_CACHE_KEY, JSON.stringify({ timestamp: Date.now(), data: result }));
    } catch {}
  }
  return result;
};

export const updateMedicine = async (id: string, updates: Partial<Medicine>) => {
  clearMedicineCache();
  // If editing an item that originated from master catalog and hasn't been saved to Convex yet
  if (id.startsWith('master_med_')) {
    return addMedicine({
      name: updates.name || '',
      composition: updates.composition,
      description: updates.description,
      company: updates.company,
      quantity: updates.quantity,
      rate: updates.rate,
      selling_price: updates.selling_price,
      cost_price: updates.cost_price,
      doctor_name: updates.doctor_name,
      search_code: updates.search_code,
      default_dosage: updates.default_dosage,
      is_active: updates.is_active ?? true,
    });
  }

  // Only pass fields accepted by the Convex medicines.update mutation
  const validUpdate: Record<string, any> = { id: id as any };
  if (updates.name !== undefined) validUpdate.name = updates.name;
  if (updates.composition !== undefined) validUpdate.composition = updates.composition;
  if (updates.description !== undefined) validUpdate.description = updates.description;
  if (updates.quantity !== undefined) validUpdate.quantity = Number(updates.quantity);
  if (updates.rate !== undefined) validUpdate.rate = Number(updates.rate);
  if (updates.cost_price !== undefined) validUpdate.cost_price = Number(updates.cost_price);
  if (updates.selling_price !== undefined) validUpdate.selling_price = Number(updates.selling_price);
  if (updates.company !== undefined) validUpdate.company = updates.company;
  if (updates.low_stock_threshold !== undefined) validUpdate.low_stock_threshold = Number(updates.low_stock_threshold);
  if (updates.strips !== undefined) validUpdate.strips = Number(updates.strips);
  if (updates.quantity_per_strip !== undefined) validUpdate.quantity_per_strip = Number(updates.quantity_per_strip);
  if (updates.doctor_name !== undefined) validUpdate.doctor_name = updates.doctor_name;
  if (updates.search_code !== undefined) validUpdate.search_code = updates.search_code.trim().toUpperCase();
  if (updates.default_dosage !== undefined) validUpdate.default_dosage = updates.default_dosage.trim();
  if (updates.is_active !== undefined) validUpdate.is_active = Boolean(updates.is_active);

  const data = await convex.mutation(api.medicines.update, validUpdate as any);
  return data;
};

export const deleteMedicine = async (id: string) => {
  clearMedicineCache();
  if (id.startsWith('master_med_')) {
    return true;
  }
  await convex.mutation(api.medicines.remove, { id: id as any });
  return true;
};

export const getMedicineByName = async (name: string) => {
  const allMedicines = await getAllMedicines();
  const found = allMedicines.find(m => m.name.toLowerCase().includes(name.toLowerCase()));
  if (!found) throw new Error('Medicine not found');
  return found;
};

export const deductMedicineStock = async (medicineItems: Array<{ name: string, quantity: number }>) => {
  try {
    const results = [];

    for (const item of medicineItems) {
      try {
        const medicine = await getMedicineByName(item.name);

        if (medicine.quantity === undefined || medicine.quantity === null) {
          // Inventory tracking is disabled for this medicine
          results.push({
            name: item.name,
            status: 'success',
            message: 'Medicine dispensed (quantity not tracked)'
          });
          continue;
        }

        if (medicine.quantity < item.quantity) {
          results.push({
            name: item.name,
            status: 'warning',
            message: `Insufficient stock (${medicine.quantity} available, ${item.quantity} needed)`
          });
          continue;
        }

        const newQuantity = medicine.quantity - item.quantity;
        const updatedMedicine = await updateMedicine(medicine.id!, { quantity: newQuantity });

        // Record sale
        await convex.mutation(api.medicines.recordSale, {
          medicine_id: medicine.id as any,
          medicine_name: medicine.name,
          company: medicine.company,
          quantity: item.quantity,
          unit_price: medicine.price || medicine.rate || 0,
          unit_cost: medicine.cost_price || undefined,
          total_amount: (medicine.price || medicine.rate || 0) * item.quantity,
          sale_date: new Date().toISOString().split('T')[0],
        });

        results.push({
          name: item.name,
          status: 'success',
          message: `Stock updated. Remaining: ${newQuantity}`,
          medicine: updatedMedicine
        });
      } catch (error) {
        console.error(`Failed to process medicine: ${item.name}`, error);
        results.push({
          name: item.name,
          status: 'error',
          message: error instanceof Error ? error.message : 'Unknown error'
        });
      }
    }

    return results;
  } catch (error) {
    console.error('Error in deductMedicineStock:', error);
    throw error;
  }
};

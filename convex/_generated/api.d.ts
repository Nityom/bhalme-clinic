/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as appointmentCounts from "../appointmentCounts.js";
import type * as appointments from "../appointments.js";
import type * as auth from "../auth.js";
import type * as bills from "../bills.js";
import type * as clinicArchive from "../clinicArchive.js";
import type * as clinicArchiveDb from "../clinicArchiveDb.js";
import type * as clinicArchiveModel from "../clinicArchiveModel.js";
import type * as clinicDate from "../clinicDate.js";
import type * as clinicLogin from "../clinicLogin.js";
import type * as clinicSessions from "../clinicSessions.js";
import type * as clinic_settings from "../clinic_settings.js";
import type * as clinical_field_memory from "../clinical_field_memory.js";
import type * as clinical_templates from "../clinical_templates.js";
import type * as consumables from "../consumables.js";
import type * as daily_case_register from "../daily_case_register.js";
import type * as doctors from "../doctors.js";
import type * as email from "../email.js";
import type * as http from "../http.js";
import type * as inventory from "../inventory.js";
import type * as inventory_sales from "../inventory_sales.js";
import type * as investigations from "../investigations.js";
import type * as invoiceNumber from "../invoiceNumber.js";
import type * as ipd from "../ipd.js";
import type * as material_transactions from "../material_transactions.js";
import type * as medicines from "../medicines.js";
import type * as opd_queue from "../opd_queue.js";
import type * as patientReference from "../patientReference.js";
import type * as patientSales from "../patientSales.js";
import type * as patient_management from "../patient_management.js";
import type * as patients from "../patients.js";
import type * as paymentAuditNotes from "../paymentAuditNotes.js";
import type * as paymentMethods from "../paymentMethods.js";
import type * as paymentValidation from "../paymentValidation.js";
import type * as payment_transactions from "../payment_transactions.js";
import type * as prescriptionAssets from "../prescriptionAssets.js";
import type * as prescriptionFieldValidators from "../prescriptionFieldValidators.js";
import type * as prescriptions from "../prescriptions.js";
import type * as registers from "../registers.js";
import type * as staff from "../staff.js";
import type * as stockists from "../stockists.js";
import type * as treatment_links from "../treatment_links.js";
import type * as visitCategory from "../visitCategory.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  appointmentCounts: typeof appointmentCounts;
  appointments: typeof appointments;
  auth: typeof auth;
  bills: typeof bills;
  clinicArchive: typeof clinicArchive;
  clinicArchiveDb: typeof clinicArchiveDb;
  clinicArchiveModel: typeof clinicArchiveModel;
  clinicDate: typeof clinicDate;
  clinicLogin: typeof clinicLogin;
  clinicSessions: typeof clinicSessions;
  clinic_settings: typeof clinic_settings;
  clinical_field_memory: typeof clinical_field_memory;
  clinical_templates: typeof clinical_templates;
  consumables: typeof consumables;
  daily_case_register: typeof daily_case_register;
  doctors: typeof doctors;
  email: typeof email;
  http: typeof http;
  inventory: typeof inventory;
  inventory_sales: typeof inventory_sales;
  investigations: typeof investigations;
  invoiceNumber: typeof invoiceNumber;
  ipd: typeof ipd;
  material_transactions: typeof material_transactions;
  medicines: typeof medicines;
  opd_queue: typeof opd_queue;
  patientReference: typeof patientReference;
  patientSales: typeof patientSales;
  patient_management: typeof patient_management;
  patients: typeof patients;
  paymentAuditNotes: typeof paymentAuditNotes;
  paymentMethods: typeof paymentMethods;
  paymentValidation: typeof paymentValidation;
  payment_transactions: typeof payment_transactions;
  prescriptionAssets: typeof prescriptionAssets;
  prescriptionFieldValidators: typeof prescriptionFieldValidators;
  prescriptions: typeof prescriptions;
  registers: typeof registers;
  staff: typeof staff;
  stockists: typeof stockists;
  treatment_links: typeof treatment_links;
  visitCategory: typeof visitCategory;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};

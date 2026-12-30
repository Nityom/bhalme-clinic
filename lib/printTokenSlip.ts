import { normalizePatientReference } from "@/convex/patientReference";
import { hospitalConfig } from "@/config/hospital";
import { formatDate } from "@/lib/utils";

export interface TokenSlipData {
  token: string;
  name: string;
  uhid?: string;
  doctor?: string;
  department?: string;
  age?: string;
  ageUnit?: string;
  sex?: string;
  phone?: string;
  consultationFee?: number;
  paymentMode?: string;
  paymentStatus?: string;
  registeredAt?: string;
  time?: string;
}

const PRINT_IFRAME_ID = "bhalme-token-print-frame";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildTokenSlipHtml(data: TokenSlipData, origin: string): string {
  const logoSrc = new URL(hospitalConfig.branding.logoUrl || "/bhalme_logo.svg", origin).toString();
  const clinicName = hospitalConfig.name || "Bhalme Clinic";
  const fullAddress = hospitalConfig.address?.fullFormatted || "";
  const addressPrefix = `${clinicName}, `;
  const clinicAddress = fullAddress.startsWith(addressPrefix)
    ? fullAddress.slice(addressPrefix.length)
    : fullAddress;
  const clinicPhone = hospitalConfig.contacts?.mobile || hospitalConfig.contacts?.phones?.[0] || "";

  const displayDate = formatDate(data.registeredAt || new Date());
  const displayTime =
    data.time ||
    new Date().toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
    });

  const ageSexParts: string[] = [];
  if (data.age && data.age !== "—") {
    ageSexParts.push(`${data.age} ${data.ageUnit === "months" ? "M" : data.ageUnit === "days" ? "D" : "Y"}`);
  }
  if (data.sex) {
    ageSexParts.push(data.sex);
  }
  const ageSexDisplay = ageSexParts.join(" / ");

  const tokenText = String(data.token || "").replace(/^#+/, "").trim();
  const printedUhid = normalizePatientReference(data.uhid || "");

  const clinicMeta = [clinicAddress, clinicPhone && `Ph: ${clinicPhone}`].filter(Boolean).join(" · ");
  const amount = data.consultationFee ?? 0;
  const hasFee = amount > 0;
  const fee = hasFee
    ? `₹${amount.toLocaleString("en-IN")}${data.paymentMode ? ` (${data.paymentMode})` : ""}`
    : data.paymentMode === "Free / Exempt" ? "Free / Exempt" : "";

  const renderField = (fieldLabel: string, value: string, valueClass = "") => `
    <div class="field">
      <span class="field-label">${fieldLabel}</span>
      <span class="field-colon">:</span>
      <strong class="field-value${valueClass ? ` ${valueClass}` : ""}">${escapeHtml(value)}</strong>
    </div>`;

  const renderCopy = (label: string, instruction = "") => `
    <section class="copy" aria-label="${label}">
      <header class="header">
        <img src="${escapeHtml(logoSrc)}" alt="" class="logo" />
        <div class="clinic-info">
          <h1 class="clinic-name">${escapeHtml(clinicName)}</h1>
          ${clinicMeta ? `<p class="clinic-meta">${escapeHtml(clinicMeta)}</p>` : ""}
        </div>
        <div class="token">
          <div class="token-label">OPD TOKEN</div>
          <div class="token-value">${escapeHtml(tokenText)}</div>
        </div>
      </header>

      <div class="patient-row">
        <span class="patient-label">Patient Name</span>
        <span class="field-colon">:</span>
        <strong class="patient-name">${escapeHtml(data.name)}</strong>
      </div>

      <div class="details-grid">
        <div class="col col-left">
          ${data.doctor ? renderField("Doctor", data.doctor) : ""}
          ${printedUhid ? renderField("UHID", printedUhid, "uhid") : ""}
          ${fee ? renderField(hasFee ? "Fee Paid" : "Fee", fee) : ""}
        </div>
        <div class="col col-right">
          ${ageSexDisplay ? renderField("Age / Gender", ageSexDisplay) : ""}
          ${renderField("Date &amp; Time", `${displayDate} ${displayTime}`)}
        </div>
      </div>

      ${instruction ? `<p class="instruction">${escapeHtml(instruction)}</p>` : ""}
    </section>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>OPD Token ${escapeHtml(tokenText)} - ${escapeHtml(data.name)}</title>
  <style>
    @page {
      size: auto;
      margin: 3mm;
    }
    * {
      box-sizing: border-box;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      background: #ffffff;
      color: #000000;
      font-family: "Courier New", Courier, monospace;
      line-height: 1.25;
      overflow-wrap: anywhere;
    }
    .slip {
      width: 100%;
      max-width: 152mm;
      margin: 0 auto;
      /* Keep the header below the printer's leading non-printable area. */
      padding: 6mm 2mm 0;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .copy {
      border: 0;
      padding: 1.5mm 0;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .header {
      display: grid;
      grid-template-columns: 12mm minmax(0, 1fr) auto;
      align-items: center;
      gap: 0 3mm;
      padding-bottom: 2mm;
      border-bottom: 1px dashed #000000;
    }
    .logo {
      display: block;
      width: 12mm;
      height: 12mm;
      object-fit: contain;
    }
    .clinic-info {
      min-width: 0;
    }
    .clinic-name {
      margin: 0;
      font-size: 15pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.03em;
      line-height: 1.15;
    }
    .clinic-meta {
      margin: 0.8mm 0 0;
      font-size: 9pt;
      line-height: 1.25;
    }
    .token {
      text-align: right;
      white-space: nowrap;
      padding-left: 2mm;
    }
    .token-label {
      font-size: 9pt;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      line-height: 1.1;
    }
    .token-value {
      margin-top: 0.5mm;
      font-size: 25pt;
      font-weight: 700;
      line-height: 1;
      font-variant-numeric: tabular-nums;
    }
    .patient-row {
      display: grid;
      grid-template-columns: auto auto minmax(0, 1fr);
      align-items: baseline;
      gap: 0;
      padding: 2mm 0;
      border-bottom: 1px dashed #000000;
    }
    .patient-label {
      font-size: 10pt;
      font-weight: 400;
      white-space: nowrap;
    }
    .patient-name {
      font-size: 12.5pt;
      font-weight: 700;
      line-height: 1.2;
      word-break: break-word;
    }
    .details-grid {
      display: grid;
      grid-template-columns: minmax(0, 0.95fr) minmax(0, 1.05fr);
      gap: 1mm 4mm;
      padding-top: 2mm;
      font-size: 9.5pt;
    }
    .col {
      display: grid;
      gap: 1mm;
      align-content: start;
      min-width: 0;
    }
    .field {
      display: grid;
      grid-template-columns: 9ch 2ch minmax(0, 1fr);
      align-items: baseline;
    }
    .col-right .field {
      grid-template-columns: 12.5ch 2ch minmax(0, 1fr);
    }
    .field-label {
      white-space: nowrap;
    }
    .field-colon {
      text-align: center;
      padding: 0 0.5ch;
      white-space: nowrap;
    }
    .field-value {
      font-weight: 700;
      min-width: 0;
      word-break: break-word;
    }
    .uhid {
      word-break: break-all;
    }
    .instruction {
      margin: 2mm 0 0;
      padding-top: 1.5mm;
      border-top: 1px dashed #000000;
      font-size: 9pt;
      text-align: center;
    }
    .cut-line {
      margin: 4.5mm 0;
      border: 0;
      border-top: 1px dashed #000000;
      break-before: avoid;
      break-after: avoid;
      page-break-before: avoid;
      page-break-after: avoid;
    }
    @media (max-width: 105mm) {
      .details-grid {
        grid-template-columns: minmax(0, 1fr);
      }
      .col-left .field,
      .col-right .field {
        grid-template-columns: 12.5ch 2ch minmax(0, 1fr);
      }
    }
    @media print {
      html, body {
        background: #ffffff !important;
        color: #000000 !important;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
      }
      .slip, .copy {
        break-inside: avoid;
        page-break-inside: avoid;
      }
      .cut-line {
        break-before: avoid;
        break-after: avoid;
        page-break-before: avoid;
        page-break-after: avoid;
      }
    }
  </style>
</head>
<body>
  <main class="slip">
    ${renderCopy("First copy", "Please wait for your token to be called.")}
    <hr class="cut-line" />
    ${renderCopy("Second copy")}
  </main>
</body>
</html>`;
}

async function waitForImages(doc: Document): Promise<void> {
  const images = Array.from(doc.images || []);
  if (images.length === 0) return;

  await Promise.race([
    Promise.all(
      images.map(async (img) => {
        if (!img.complete) {
          await new Promise<void>((resolve) => {
            img.addEventListener("load", () => resolve(), { once: true });
            img.addEventListener("error", () => resolve(), { once: true });
          });
        }
        if (typeof img.decode === "function") {
          await img.decode().catch(() => {});
        }
      })
    ),
    new Promise<void>((resolve) => window.setTimeout(resolve, 1500)),
  ]);
}

/**
 * Prints an OPD token slip with Bhalme Clinic branding, token number, and patient name
 * via a hidden iframe so popup blockers do not interfere after async registration calls.
 */
export async function printTokenSlip(data: TokenSlipData): Promise<void> {
  if (typeof window === "undefined" || typeof document === "undefined") return;

  const existingFrame = document.getElementById(PRINT_IFRAME_ID);
  if (existingFrame) {
    existingFrame.remove();
  }

  const iframe = document.createElement("iframe");
  iframe.id = PRINT_IFRAME_ID;
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.style.opacity = "0";
  iframe.style.pointerEvents = "none";

  const cleanup = () => {
    window.setTimeout(() => {
      if (iframe.parentNode) {
        iframe.remove();
      }
    }, 300);
  };

  await new Promise<void>((resolve) => {
    let resolved = false;
    const finish = () => {
      if (!resolved) {
        resolved = true;
        resolve();
      }
    };

    iframe.addEventListener(
      "load",
      async () => {
        try {
          const frameWin = iframe.contentWindow;
          const frameDoc = iframe.contentDocument || frameWin?.document;
          if (!frameWin || !frameDoc) {
            cleanup();
            finish();
            return;
          }

          await waitForImages(frameDoc);
          frameWin.addEventListener("afterprint", cleanup, { once: true });
          frameWin.focus();
          frameWin.print();
          window.setTimeout(cleanup, 60_000);
        } catch (err) {
          console.error("Token slip print failed:", err);
          cleanup();
        } finally {
          finish();
        }
      },
      { once: true }
    );

    iframe.srcdoc = buildTokenSlipHtml(data, window.location.origin);
    document.body.appendChild(iframe);
  });
}

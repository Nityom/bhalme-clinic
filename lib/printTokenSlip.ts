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

  const tokenText = data.token.startsWith("#") ? data.token : `#${data.token}`;
  const printedUhid = normalizePatientReference(data.uhid || "");

  const clinicMeta = [clinicAddress, clinicPhone && `Ph: ${clinicPhone}`].filter(Boolean).join(" · ");
  const amount = data.consultationFee ?? 0;
  const hasFee = amount > 0;
  const fee = hasFee
    ? `₹${amount.toLocaleString("en-IN")}${data.paymentMode ? ` (${data.paymentMode})` : ""}`
    : data.paymentMode === "Free / Exempt" ? "Free / Exempt" : "";
  const renderCopy = (label: string, instruction = "") => `
    <section class="copy" aria-label="${label}">
      <div class="header">
        <img src="${escapeHtml(logoSrc)}" alt="" class="logo" />
        <h1 class="clinic-name">${escapeHtml(clinicName)}</h1>
        <div class="token">
          <div class="token-heading"><span class="label">OPD</span> <strong class="token-value">${escapeHtml(tokenText)}</strong></div>
          <div class="label">${label}</div>
        </div>
        ${clinicMeta ? `<p class="clinic-meta">${escapeHtml(clinicMeta)}</p>` : ""}
      </div>
      <div class="patient-name">${escapeHtml(data.name)}</div>

      <div class="details">
        ${data.doctor ? `<div class="detail"><span>Doctor</span> <strong>${escapeHtml(data.doctor)}</strong></div>` : ""}
        ${printedUhid || ageSexDisplay ? `<div class="identity">
          ${printedUhid ? `<div class="detail"><span>UHID</span> <strong class="uhid">${escapeHtml(printedUhid)}</strong></div>` : ""}
          ${ageSexDisplay ? `<div class="detail"><span>Age / Gender</span> <strong>${escapeHtml(ageSexDisplay)}</strong></div>` : ""}
        </div>` : ""}
        ${fee ? `<div class="detail"><span>${hasFee ? "Fee Paid" : "Fee"}</span> <strong>${escapeHtml(fee)}</strong></div>` : ""}
        <div class="detail"><span>Date &amp; Time</span> <strong>${escapeHtml(displayDate)} ${escapeHtml(displayTime)}</strong></div>
      </div>
      ${instruction ? `<p class="instruction">${instruction}</p>` : ""}
    </section>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Token ${escapeHtml(tokenText)} - ${escapeHtml(data.name)}</title>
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
      color: #000;
      font-family: Arial, Helvetica, sans-serif;
      line-height: 1.08;
      overflow-wrap: anywhere;
    }
    .slip {
      width: 100%;
      max-width: 152mm;
      margin: 0 auto;
      /* Keep the header below the printer's leading non-printable area. */
      padding: 6mm 2mm 0;
    }
    .copy {
      border: 1.5px solid #000;
      padding: 1.6mm 2.4mm;
      break-inside: avoid;
    }
    .header {
      display: grid;
      grid-template-columns: 11mm minmax(0, 1fr) auto;
      align-items: center;
      gap: 0 1.8mm;
      padding-bottom: 1.1mm;
    }
    .logo {
      grid-row: span 2;
      display: block;
      width: 11mm;
      height: 11mm;
      object-fit: contain;
    }
    .clinic-name {
      margin: 0;
      font-size: 17pt;
      font-weight: 800;
      text-transform: uppercase;
    }
    .clinic-meta {
      grid-column: 2 / -1;
      margin: 0;
      font-size: 13.5pt;
    }
    .label {
      font-size: 13pt;
      font-weight: 700;
      text-transform: uppercase;
    }
    .patient-name {
      border-block: 1.5px solid #000;
      padding: 0.7mm 0;
      font-size: 17pt;
      font-weight: 800;
    }
    .token {
      text-align: right;
      white-space: nowrap;
    }
    .token-heading {
      display: flex;
      justify-content: flex-end;
      align-items: baseline;
      gap: 1.3mm;
    }
    .token-value {
      font-size: 28pt;
      font-weight: 800;
      line-height: 1;
      font-variant-numeric: tabular-nums;
    }
    .details {
      display: grid;
      gap: 0.3mm;
      padding-top: 0.8mm;
      font-size: 14pt;
    }
    .detail {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 1.5mm;
    }
    .detail > span {
      flex-shrink: 0;
    }
    .detail > strong {
      text-align: right;
    }
    .identity {
      display: flex;
      gap: 0.5mm 3mm;
      flex-wrap: wrap;
    }
    .identity .detail {
      flex: 1 1 auto;
    }
    .identity .uhid {
      word-break: break-all;
    }
    .instruction {
      margin: 0.9mm 0 0;
      font-size: 13pt;
      text-align: center;
    }
    .cut-line {
      margin: 2.5mm 0;
      border: 0;
      border-top: 1.5px dashed #000;
      break-before: avoid;
      break-after: avoid;
    }
  </style>
</head>
<body>
  <main class="slip">
    ${renderCopy("Patient copy", "Please wait for your token to be called.")}
    <hr class="cut-line" />
    ${renderCopy("Clinic copy")}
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

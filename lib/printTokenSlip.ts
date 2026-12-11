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

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Token ${escapeHtml(tokenText)} - ${escapeHtml(data.name)}</title>
  <style>
    @page {
      size: auto;
      margin: 2mm;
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
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      line-height: 1.12;
      overflow-wrap: anywhere;
    }
    .slip {
      width: 100%;
      max-width: 76mm;
      margin: 0 auto;
      /* Keep the header below the printer's leading non-printable area. */
      padding: 4mm 1mm 0;
    }
    .header {
      display: grid;
      grid-template-columns: 9mm minmax(0, 1fr);
      align-items: center;
      gap: 1.5mm;
      margin-bottom: 1mm;
    }
    .logo {
      display: block;
      width: 9mm;
      height: 9mm;
      object-fit: contain;
    }
    .clinic-name {
      margin: 0;
      font-size: 11pt;
      font-weight: 800;
      text-transform: uppercase;
    }
    .clinic-meta {
      margin: 0.4mm 0 0;
      font-size: 8pt;
    }
    .token-box {
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 2mm;
      border: 1px solid #000;
      border-radius: 1.5mm;
      padding: 0.65mm 1mm;
      margin-bottom: 1mm;
      break-inside: avoid;
    }
    .token-label {
      max-width: 22mm;
      font-size: 8pt;
      font-weight: 700;
      text-transform: uppercase;
    }
    .token-value {
      font-size: 24pt;
      font-weight: 800;
      line-height: 1;
      font-variant-numeric: tabular-nums;
    }
    .patient-box {
      text-align: center;
      margin-bottom: 1mm;
      break-inside: avoid;
    }
    .field-label {
      font-size: 8pt;
      font-weight: 700;
      text-transform: uppercase;
    }
    .patient-name {
      font-size: 10pt;
      font-weight: 800;
    }
    .details {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      font-size: 8pt;
      margin-bottom: 1mm;
    }
    .details tr {
      break-inside: avoid;
    }
    .details td {
      padding: 0.25mm 0;
      vertical-align: top;
    }
    .details td.k {
      padding-right: 1mm;
      width: 38%;
    }
    .details td.v {
      font-weight: 700;
      text-align: right;
    }
    .details .uhid {
      word-break: break-all;
    }
    .footer {
      border-top: 1px dashed #000;
      padding-top: 0.75mm;
      text-align: center;
      font-size: 7.5pt;
    }
  </style>
</head>
<body>
  <div class="slip">
    <div class="header">
      <img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(clinicName)} logo" class="logo" />
      <div>
        <h1 class="clinic-name">${escapeHtml(clinicName)}</h1>
        ${clinicAddress ? `<p class="clinic-meta">${escapeHtml(clinicAddress)}</p>` : ""}
        ${clinicPhone ? `<p class="clinic-meta">Ph: ${escapeHtml(clinicPhone)}</p>` : ""}
      </div>
    </div>

    <div class="token-box">
      <div class="token-label">OPD Token Number</div>
      <div class="token-value">${escapeHtml(tokenText)}</div>
    </div>

    <div class="patient-box">
      <div class="field-label">Patient Name</div>
      <div class="patient-name">${escapeHtml(data.name)}</div>
    </div>

    <table class="details">
      ${data.doctor ? `<tr><td class="k">Doctor</td><td class="v">${escapeHtml(data.doctor)}</td></tr>` : ""}
      ${printedUhid ? `<tr><td class="k">UHID</td><td class="v uhid">${escapeHtml(printedUhid)}</td></tr>` : ""}
      ${ageSexDisplay ? `<tr><td class="k">Age / Gender</td><td class="v">${escapeHtml(ageSexDisplay)}</td></tr>` : ""}
      ${typeof data.consultationFee === "number" && data.consultationFee > 0 ? `<tr><td class="k">Fee Paid</td><td class="v">₹${escapeHtml(data.consultationFee.toLocaleString("en-IN"))}${data.paymentMode ? ` (${escapeHtml(data.paymentMode)})` : ""}</td></tr>` : data.paymentMode === "Free / Exempt" ? `<tr><td class="k">Fee</td><td class="v">Free / Exempt</td></tr>` : ""}
      <tr><td class="k">Date &amp; Time</td><td class="v">${escapeHtml(displayDate)} ${escapeHtml(displayTime)}</td></tr>
    </table>

    <div class="footer">Please wait for your token to be called.</div>
  </div>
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

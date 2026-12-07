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
  const clinicAddress = hospitalConfig.address?.fullFormatted || "";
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

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>Token ${escapeHtml(tokenText)} - ${escapeHtml(data.name)}</title>
  <style>
    @page {
      size: A4 portrait;
      margin: 12mm;
    }
    * {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      margin: 0;
      padding: 0;
      width: 100%;
      background: #ffffff;
      color: #0f172a;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    }
    .slip {
      width: 100%;
      max-width: 115mm;
      margin: 0 auto;
      border: 2px solid #0f172a;
      border-radius: 10px;
      padding: 7mm 9mm;
      background: #ffffff;
    }
    .header {
      text-align: center;
      border-bottom: 1.5px dashed #94a3b8;
      padding-bottom: 4.5mm;
      margin-bottom: 5mm;
    }
    .logo {
      display: block;
      height: 24mm;
      width: auto;
      margin: 0 auto 2mm auto;
      object-fit: contain;
    }
    .clinic-name {
      margin: 0;
      font-size: 18px;
      font-weight: 900;
      letter-spacing: 0.05em;
      text-transform: uppercase;
      color: #0f172a;
    }
    .clinic-meta {
      margin: 1mm 0 0 0;
      font-size: 10.5px;
      font-weight: 600;
      line-height: 1.35;
      color: #334155;
    }
    .token-box {
      text-align: center;
      background: #f1f5f9;
      border: 2px solid #0f172a;
      border-radius: 10px;
      padding: 4.5mm 4mm;
      margin-bottom: 5mm;
    }
    .token-label {
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: #334155;
      margin-bottom: 1mm;
    }
    .token-value {
      font-size: 54px;
      font-weight: 900;
      line-height: 1;
      color: #0f172a;
      font-variant-numeric: tabular-nums;
    }
    .patient-box {
      text-align: center;
      padding-bottom: 4.5mm;
      margin-bottom: 4.5mm;
      border-bottom: 1.5px dashed #94a3b8;
    }
    .field-label {
      font-size: 10.5px;
      font-weight: 800;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #475569;
    }
    .patient-name {
      margin-top: 1.5mm;
      font-size: 22px;
      font-weight: 900;
      line-height: 1.2;
      color: #0f172a;
      word-break: break-word;
    }
    .details {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
      margin-bottom: 4.5mm;
    }
    .details td {
      padding: 1.5mm 0;
      vertical-align: top;
      border-bottom: 1px solid #e2e8f0;
    }
    .details tr:last-child td {
      border-bottom: none;
    }
    .details td.k {
      color: #475569;
      font-weight: 700;
      width: 36%;
    }
    .details td.v {
      color: #0f172a;
      font-weight: 800;
      text-align: right;
    }
    .footer {
      border-top: 1px solid #cbd5e1;
      padding-top: 3mm;
      text-align: center;
      font-size: 10.5px;
      font-weight: 600;
      color: #334155;
    }
  </style>
</head>
<body>
  <div class="slip">
    <div class="header">
      <img src="${escapeHtml(logoSrc)}" alt="${escapeHtml(clinicName)} logo" class="logo" />
      <h1 class="clinic-name">${escapeHtml(clinicName)}</h1>
      ${clinicAddress ? `<p class="clinic-meta">${escapeHtml(clinicAddress)}</p>` : ""}
      ${clinicPhone ? `<p class="clinic-meta">Ph: ${escapeHtml(clinicPhone)}</p>` : ""}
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
      ${data.uhid ? `<tr><td class="k">UHID</td><td class="v">${escapeHtml(data.uhid)}</td></tr>` : ""}
      ${ageSexDisplay ? `<tr><td class="k">Age / Gender</td><td class="v">${escapeHtml(ageSexDisplay)}</td></tr>` : ""}
      ${typeof data.consultationFee === "number" && data.consultationFee > 0 ? `<tr><td class="k">Fee Paid</td><td class="v">₹${escapeHtml(data.consultationFee.toLocaleString("en-IN"))}${data.paymentMode ? ` (${escapeHtml(data.paymentMode)})` : ""}</td></tr>` : data.paymentMode === "Free / Exempt" ? `<tr><td class="k">Fee</td><td class="v">Free / Exempt</td></tr>` : ""}
      <tr><td class="k">Date &amp; Time</td><td class="v">${escapeHtml(displayDate)} ${escapeHtml(displayTime)}</td></tr>
    </table>

    <div class="footer">Please wait for your token number to be called.</div>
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

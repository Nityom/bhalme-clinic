import type { ClinicalSectionPreset } from '@/services/clinicalSectionPresets';

const toSvgDataUrl = (svg: string) =>
  `data:image/svg+xml;utf8,${encodeURIComponent(svg.trim())}`;

const BODY_CHART_SVG = toSvgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="960" height="520" viewBox="0 0 960 520">
  <rect width="960" height="520" fill="#ffffff"/>
  <g stroke="#334155" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <text x="240" y="34" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#0f172a" stroke="none">ANTERIOR (FRONT)</text>
    <circle cx="240" cy="82" r="28"/>
    <path d="M226 110 L226 126 L174 146 L142 252 L162 258 L192 178 L194 282 L182 448 L210 448 L228 310 L252 310 L270 448 L298 448 L286 282 L288 178 L318 258 L338 252 L306 146 L254 126 L254 110"/>
    <line x1="194" y1="210" x2="286" y2="210" stroke="#94a3b8" stroke-dasharray="4 4"/>
    <line x1="240" y1="126" x2="240" y2="295" stroke="#94a3b8" stroke-dasharray="4 4"/>
    <text x="720" y="34" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#0f172a" stroke="none">POSTERIOR (BACK)</text>
    <circle cx="720" cy="82" r="28"/>
    <path d="M706 110 L706 126 L654 146 L622 252 L642 258 L672 178 L674 282 L662 448 L690 448 L708 310 L732 310 L750 448 L778 448 L766 282 L768 178 L798 258 L818 252 L786 146 L734 126 L734 110"/>
    <line x1="674" y1="195" x2="766" y2="195" stroke="#94a3b8" stroke-dasharray="4 4"/>
    <line x1="720" y1="126" x2="720" y2="295" stroke="#94a3b8" stroke-dasharray="4 4"/>
  </g>
  <line x1="480" y1="24" x2="480" y2="496" stroke="#cbd5e1" stroke-width="1.5" stroke-dasharray="6 6"/>
</svg>
`);

const FACE_SCALP_SVG = toSvgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="960" height="520" viewBox="0 0 960 520">
  <rect width="960" height="520" fill="#ffffff"/>
  <g stroke="#334155" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <text x="250" y="36" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#0f172a" stroke="none">FACIAL MAP</text>
    <ellipse cx="250" cy="235" rx="105" ry="138"/>
    <path d="M148 195 Q250 130 352 195" stroke="#94a3b8" stroke-dasharray="4 4"/>
    <ellipse cx="206" cy="212" rx="22" ry="10"/>
    <ellipse cx="294" cy="212" rx="22" ry="10"/>
    <path d="M250 205 L242 262 L258 262"/>
    <path d="M214 304 Q250 322 286 304"/>
    <path d="M192 370 L185 455 M308 370 L315 455"/>
    <text x="710" y="36" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#0f172a" stroke="none">SCALP / VERTEX MAP</text>
    <circle cx="710" cy="245" r="128"/>
    <line x1="710" y1="105" x2="710" y2="385" stroke="#94a3b8" stroke-dasharray="4 4"/>
    <line x1="570" y1="245" x2="850" y2="245" stroke="#94a3b8" stroke-dasharray="4 4"/>
    <text x="710" y="96" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" fill="#64748b" stroke="none">Frontal</text>
    <text x="710" y="405" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" fill="#64748b" stroke="none">Occipital</text>
    <text x="556" y="249" text-anchor="end" font-family="Arial, sans-serif" font-size="12" fill="#64748b" stroke="none">R</text>
    <text x="864" y="249" text-anchor="start" font-family="Arial, sans-serif" font-size="12" fill="#64748b" stroke="none">L</text>
  </g>
</svg>
`);

const HAND_FOOT_SVG = toSvgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="960" height="520" viewBox="0 0 960 520">
  <rect width="960" height="520" fill="#ffffff"/>
  <g stroke="#334155" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <text x="240" y="36" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#0f172a" stroke="none">HAND / PALMAR-DORSAL</text>
    <path d="M180 430 L175 290 L130 230 C122 220 135 206 146 216 L185 256 L185 125 C185 110 205 110 205 125 L208 232 L222 100 C223 85 243 85 244 100 L244 228 L262 110 C264 95 284 96 283 112 L276 238 L302 145 C306 132 325 137 321 151 L295 290 L285 430 Z"/>
    <text x="720" y="36" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#0f172a" stroke="none">PLANTAR / FOOT MAP</text>
    <path d="M675 438 C640 432 630 375 645 315 C655 270 638 205 648 145 C656 100 692 84 726 98 C762 114 786 155 776 220 C768 272 752 330 742 395 C735 430 706 442 675 438 Z"/>
  </g>
</svg>
`);

const PELVIC_UTERUS_SVG = toSvgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="960" height="520" viewBox="0 0 960 520">
  <rect width="960" height="520" fill="#ffffff"/>
  <text x="480" y="36" text-anchor="middle" font-family="Arial, sans-serif" font-size="16" font-weight="bold" fill="#0f172a">UTERUS, ADNEXA &amp; CERVIX DIAGRAM</text>
  <g stroke="#334155" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M395 150 C440 112 520 112 565 150 C585 170 572 225 545 275 C525 312 515 345 515 415 L445 415 C445 345 435 312 415 275 C388 225 375 170 395 150 Z"/>
    <path d="M430 170 C458 152 502 152 530 170 C524 218 504 265 490 315 L470 315 C456 265 436 218 430 170 Z" stroke="#94a3b8" stroke-dasharray="4 4"/>
    <path d="M395 156 C335 140 275 150 245 190"/>
    <path d="M565 156 C625 140 685 150 715 190"/>
    <ellipse cx="268" cy="222" rx="38" ry="24"/>
    <ellipse cx="692" cy="222" rx="38" ry="24"/>
    <ellipse cx="480" cy="445" rx="36" ry="18" stroke="#64748b"/>
    <text x="268" y="266" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" fill="#475569" stroke="none">Right Ovary</text>
    <text x="692" y="266" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" fill="#475569" stroke="none">Left Ovary</text>
    <text x="480" y="484" text-anchor="middle" font-family="Arial, sans-serif" font-size="12" fill="#475569" stroke="none">Cervix / Vaginal Canal</text>
  </g>
</svg>
`);

const LESION_GRID_SVG = toSvgDataUrl(`
<svg xmlns="http://www.w3.org/2000/svg" width="960" height="520" viewBox="0 0 960 520">
  <rect width="960" height="520" fill="#ffffff"/>
  <rect x="30" y="30" width="900" height="460" rx="8" fill="none" stroke="#94a3b8" stroke-width="1.5"/>
  <line x1="480" y1="30" x2="480" y2="490" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="5 5"/>
  <line x1="30" y1="260" x2="930" y2="260" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="5 5"/>
  <text x="52" y="58" font-family="Arial, sans-serif" font-size="14" font-weight="bold" fill="#334155">1. Primary Site / Lesion Distribution</text>
  <text x="502" y="58" font-family="Arial, sans-serif" font-size="14" font-weight="bold" fill="#334155">2. Morphology &amp; Margins</text>
  <text x="52" y="288" font-family="Arial, sans-serif" font-size="14" font-weight="bold" fill="#334155">3. Follow-up / Progression</text>
  <text x="502" y="288" font-family="Arial, sans-serif" font-size="14" font-weight="bold" fill="#334155">4. Clinical Notes / Measurements</text>
</svg>
`);

export const DRAWING_BOARD_PRESETS: ClinicalSectionPreset[] = [
  {
    id: 'preset_drawing_body_chart',
    name: 'Body Chart (Front & Back)',
    category: 'Dermatology',
    description: 'Anterior and posterior body outline to mark lesion spread',
    data: BODY_CHART_SVG,
  },
  {
    id: 'preset_drawing_face_scalp',
    name: 'Face & Scalp Map',
    category: 'Dermatology',
    description: 'Frontal face and scalp vertex diagram for acne, melasma, or hair loss',
    data: FACE_SCALP_SVG,
  },
  {
    id: 'preset_drawing_hand_foot',
    name: 'Hand & Foot Map',
    category: 'Dermatology',
    description: 'Palmar hand and plantar foot contours for localized lesions',
    data: HAND_FOOT_SVG,
  },
  {
    id: 'preset_drawing_pelvic_uterus',
    name: 'Pelvic & Uterus Diagram',
    category: 'Obstetrics & Gynaecology',
    description: 'Uterus, ovaries, fallopian tubes & cervix annotation template',
    data: PELVIC_UTERUS_SVG,
  },
  {
    id: 'preset_drawing_lesion_grid',
    name: '4-Panel Clinical Comparison Grid',
    category: 'General',
    description: 'Four labeled quadrants for lesion sketches & follow-up progression',
    data: LESION_GRID_SVG,
  },
];

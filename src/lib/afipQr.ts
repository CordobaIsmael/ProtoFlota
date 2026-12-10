import jsQR from 'jsqr';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface AfipQrData {
  rawUrl: string;
  ver: number;
  fecha: string | null; // YYYY-MM-DD
  cuitEmisor: string | null;
  ptoVta: number;
  tipoCmp: number;
  tipoCmpLabel: string;
  tipoCmpLetter: string;
  nroCmp: number;
  formattedNumber: string; // e.g. A-0001-00004821
  importe: number;
  importeArs: number;
  moneda: string;
  cotizacion: number;
  nroDocRec: string | null;
  codAut: string | null;
}

const TIPO_CMP_MAP: Record<number, { label: string; letter: string }> = {
  1: { label: 'Factura A', letter: 'A' },
  2: { label: 'Nota de Débito A', letter: 'ND-A' },
  3: { label: 'Nota de Crédito A', letter: 'NC-A' },
  4: { label: 'Recibo A', letter: 'R-A' },
  6: { label: 'Factura B', letter: 'B' },
  7: { label: 'Nota de Débito B', letter: 'ND-B' },
  8: { label: 'Nota de Crédito B', letter: 'NC-B' },
  9: { label: 'Recibo B', letter: 'R-B' },
  11: { label: 'Factura C', letter: 'C' },
  12: { label: 'Nota de Débito C', letter: 'ND-C' },
  13: { label: 'Nota de Crédito C', letter: 'NC-C' },
  15: { label: 'Recibo C', letter: 'R-C' },
  51: { label: 'Factura M', letter: 'M' },
  52: { label: 'Nota de Débito M', letter: 'ND-M' },
  53: { label: 'Nota de Crédito M', letter: 'NC-M' },
  81: { label: 'Tique Factura A', letter: 'TA' },
  82: { label: 'Tique Factura B', letter: 'TB' },
  83: { label: 'Tique', letter: 'T' },
  111: { label: 'Tique Factura C', letter: 'TC' },
  201: { label: 'Factura MiPyME A', letter: 'FCE-A' },
  206: { label: 'Factura MiPyME B', letter: 'FCE-B' },
  211: { label: 'Factura MiPyME C', letter: 'FCE-C' },
};

export function formatCuit(raw: string | number | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const digits = String(raw).replace(/\D/g, '');
  if (digits.length === 11) {
    return `${digits.slice(0, 2)}-${digits.slice(2, 10)}-${digits.slice(10)}`;
  }
  return digits || null;
}

function decodeBase64Json(b64: string): Record<string, unknown> | null {
  try {
    // URLSearchParams.get('p') already percent-decodes and turns unescaped '+' into spaces.
    let normalized = b64.trim().replace(/ /g, '+').replace(/-/g, '+').replace(/_/g, '/');
    while (normalized.length % 4 !== 0) normalized += '=';
    const bin = atob(normalized);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const jsonStr = new TextDecoder('utf-8').decode(bytes);
    return JSON.parse(jsonStr) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function isOfficialAfipHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return (
    h === 'afip.gob.ar' ||
    h.endsWith('.afip.gob.ar') ||
    h === 'arca.gob.ar' ||
    h.endsWith('.arca.gob.ar')
  );
}

export function parseAfipQrContent(qrText: string): AfipQrData | null {
  const trimmed = qrText.trim();
  if (!trimmed || trimmed.length > 4096) return null;

  let encodedParam: string | null = null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' || !isOfficialAfipHost(url.hostname)) {
      return null;
    }
    encodedParam = url.searchParams.get('p');
  } catch {
    return null;
  }

  if (!encodedParam || encodedParam.length > 3072) return null;

  const payload = decodeBase64Json(encodedParam);
  if (!payload || typeof payload !== 'object') return null;

  const ptoVta = Number(payload.ptoVta ?? 0);
  const tipoCmp = Number(payload.tipoCmp ?? 0);
  const nroCmp = Number(payload.nroCmp ?? 0);
  const importe = Number(payload.importe ?? 0);

  if (
    !Number.isInteger(ptoVta) ||
    ptoVta < 0 ||
    ptoVta > 99999 ||
    !Number.isInteger(tipoCmp) ||
    tipoCmp <= 0 ||
    !Number.isInteger(nroCmp) ||
    nroCmp <= 0 ||
    nroCmp > 99999999 ||
    !Number.isFinite(importe) ||
    importe < 0 ||
    importe > 1_000_000_000
  ) {
    return null;
  }

  const moneda = String(payload.moneda || 'PES').toUpperCase().slice(0, 6);
  const rawCtz = Number(payload.ctz ?? 1);
  const cotizacion = Number.isFinite(rawCtz) && rawCtz > 0 ? rawCtz : 1;
  const importeArs = moneda === 'PES' ? importe : Math.round(importe * cotizacion * 100) / 100;
  const rawFecha = typeof payload.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(payload.fecha)
    ? payload.fecha
    : null;

  const tipoInfo = TIPO_CMP_MAP[tipoCmp] ?? { label: `Comprobante ${tipoCmp}`, letter: `C${tipoCmp}` };
  const ptoStr = String(ptoVta).padStart(ptoVta >= 10000 ? 5 : 4, '0');
  const nroStr = String(nroCmp).padStart(8, '0');
  const formattedNumber = `${tipoInfo.letter}-${ptoStr}-${nroStr}`;

  const rawVer = Number(payload.ver ?? 1);
  return {
    rawUrl: trimmed,
    ver: Number.isFinite(rawVer) && rawVer > 0 ? rawVer : 1,
    fecha: rawFecha,
    cuitEmisor: formatCuit(payload.cuit as string | number | undefined),
    ptoVta,
    tipoCmp,
    tipoCmpLabel: tipoInfo.label,
    tipoCmpLetter: tipoInfo.letter,
    nroCmp,
    formattedNumber,
    importe,
    importeArs,
    moneda,
    cotizacion,
    nroDocRec: formatCuit(payload.nroDocRec as string | number | undefined),
    codAut: payload.codAut !== undefined && payload.codAut !== null ? String(payload.codAut).replace(/[^\w-]/g, '') : null,
  };
}

function tryJsQrOnCrop(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  highContrast = false
): string | null {
  const safeX = Math.max(0, Math.floor(x));
  const safeY = Math.max(0, Math.floor(y));
  const safeW = Math.min(ctx.canvas.width - safeX, Math.floor(w));
  const safeH = Math.min(ctx.canvas.height - safeY, Math.floor(h));
  if (safeW < 40 || safeH < 40) return null;

  const imgData = ctx.getImageData(safeX, safeY, safeW, safeH);

  if (highContrast) {
    const d = imgData.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      const v = lum > 145 ? 255 : 0;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
    }
  }

  const decoded = jsQR(imgData.data, safeW, safeH, {
    inversionAttempts: 'attemptBoth',
  });
  return decoded?.data ?? null;
}

async function tryNativeBarcodeDetector(canvas: HTMLCanvasElement): Promise<string | null> {
  const win = window as Window & {
    BarcodeDetector?: new (opts?: { formats?: string[] }) => {
      detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>>;
    };
  };
  if (typeof win.BarcodeDetector !== 'function') return null;
  try {
    const detector = new win.BarcodeDetector({ formats: ['qr_code'] });
    const results = await detector.detect(canvas);
    for (const r of results) {
      if (r.rawValue && parseAfipQrContent(r.rawValue)) {
        return r.rawValue;
      }
    }
    return results[0]?.rawValue ?? null;
  } catch {
    return null;
  }
}

async function scanCanvasForAfipQr(canvas: HTMLCanvasElement): Promise<AfipQrData | null> {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;

  // 0. Fast native BarcodeDetector pass (Chrome/Edge/Android)
  const nativeRaw = await tryNativeBarcodeDetector(canvas);
  if (nativeRaw) {
    const parsed = parseAfipQrContent(nativeRaw);
    if (parsed) return parsed;
  }

  const W = canvas.width;
  const H = canvas.height;

  // Strategic regions in order of probability on Argentine AFIP/ARCA invoices:
  // 1) Bottom-left (standard A4 AFIP layout), 2) Bottom-right, 3) Bottom half (fuel thermal tickets), 4) Full image
  const crops: Array<[number, number, number, number, boolean]> = [
    [0, H * 0.55, W * 0.48, H * 0.45, false],
    [W * 0.48, H * 0.55, W * 0.52, H * 0.45, false],
    [0, H * 0.45, W, H * 0.55, false],
    [0, 0, W, H, false],
    // High-contrast fallback for shadowed phone camera photos
    [0, H * 0.5, W * 0.5, H * 0.5, true],
    [0, 0, W, H, true],
  ];

  for (const [cx, cy, cw, ch, hc] of crops) {
    const raw = tryJsQrOnCrop(ctx, cx, cy, cw, ch, hc);
    if (raw) {
      const parsed = parseAfipQrContent(raw);
      if (parsed) return parsed;
    }
  }

  return null;
}

async function renderPdfPageToCanvas(
  pdf: pdfjsLib.PDFDocumentProxy,
  pageNumber: number,
  scale: number
): Promise<HTMLCanvasElement> {
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(viewport.width);
  canvas.height = Math.round(viewport.height);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas no disponible');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({ canvasContext: ctx, viewport, canvas }).promise;
  return canvas;
}

export async function extractAfipQrFromFile(file: File): Promise<AfipQrData | null> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

  if (isPdf) {
    const buf = await file.arrayBuffer();
    const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(buf) });
    const pdf = await loadingTask.promise;

    try {
      // Check page 1 and (if multi-page) last page, since AFIP puts totals & QR on last page
      const pagesToCheck = pdf.numPages > 1 ? [1, pdf.numPages] : [1];

      for (const pageNum of pagesToCheck) {
        const canvas = await renderPdfPageToCanvas(pdf, pageNum, 2.5);
        const found = await scanCanvasForAfipQr(canvas);
        if (found) return found;
      }

      // High-res retry for very small QR codes on page 1 or last page
      for (const pageNum of pagesToCheck) {
        const canvas = await renderPdfPageToCanvas(pdf, pageNum, 3.6);
        const found = await scanCanvasForAfipQr(canvas);
        if (found) return found;
      }

      return null;
    } finally {
      await loadingTask.destroy();
    }
  }

  // Image file (JPG, PNG, WebP) from mobile camera or desktop
  const bitmap = await createImageBitmap(file);
  try {
    const maxDim = 2200;
    let targetW = bitmap.width;
    let targetH = bitmap.height;
    if (targetW > maxDim || targetH > maxDim) {
      const scale = maxDim / Math.max(targetW, targetH);
      targetW = Math.round(targetW * scale);
      targetH = Math.round(targetH * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(bitmap, 0, 0, targetW, targetH);

    return await scanCanvasForAfipQr(canvas);
  } finally {
    bitmap.close();
  }
}

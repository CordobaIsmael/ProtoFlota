import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { formatDateAr } from './compliance';
import type { CompanyName, OtCategory, OtType } from '../types/fleet';

export const DEFAULT_OT_CONDITIONS = `Sin excepción, requerimos que al momento de devolver la flota:
- Se entregue informe correspondiente al trabajo realizado.
- Se entregue la factura correspondiente.
- Se entregue esta orden de trabajo adjunta a la factura.`;

export interface WorkOrderPdfInput {
  company: CompanyName;
  otType: OtType;
  otNumber: number;
  issueDate: string; // YYYY-MM-DD
  category: OtCategory;
  providerName: string;
  driverName: string | null;
  vehiclePlate: string | null;
  vehicleDetail?: string | null;
  semiPlate: string | null;
  tasks: string;
  fuelLiters?: number | null;
  authorizedBy: string;
  conditionsText?: string | null;
}

function safeText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')
    .trim();
}

function wrapLines(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const result: string[] = [];
  const paragraphs = safeText(text).split('\n');

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      result.push('');
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = '';
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth) {
        current = candidate;
      } else {
        if (current) result.push(current);
        current = word;
      }
    }
    if (current) result.push(current);
  }
  return result;
}

export async function generateWorkOrderPdf(input: WorkOrderPdfInput): Promise<{
  blob: Blob;
  bytes: Uint8Array;
  filename: string;
}> {
  const pdf = await PDFDocument.create();
  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const A4_W = 595.28;
  const A4_H = 841.89;
  const page = pdf.addPage([A4_W, A4_H]);

  const margin = 42;
  const contentW = A4_W - margin * 2;
  const isOtapeya = input.company === 'OTAPEYA';

  // === 1. OFFICIAL LETTERHEAD ===
  const headerBottomY = A4_H - 115;

  if (!isOtapeya) {
    // Load official Expreso Interprovincial S.R.L. logo
    try {
      const resp = await fetch('/logo-interprovincial.png');
      if (resp.ok) {
        const logoBytes = await resp.arrayBuffer();
        const logoImg = await pdf.embedPng(logoBytes);
        const logoH = 54;
        const logoW = (logoImg.width / logoImg.height) * logoH;
        page.drawImage(logoImg, {
          x: margin,
          y: headerBottomY + 14,
          width: logoW,
          height: logoH,
        });
      }
    } catch {
      // Fallback text if logo fails to load
      page.drawText('EXPRESO INTERPROVINCIAL S.R.L.', {
        x: margin,
        y: A4_H - 68,
        size: 14,
        font: fontBold,
        color: rgb(0.06, 0.09, 0.16),
      });
    }

    const rightTitle = 'INTERPROVINCIAL SRL';
    const rightAddr = 'Don Bosco 2255 - BAHIA BLANCA';
    const rightTel = 'Tel. / Fax 0291 - 5161388';
    page.drawText(rightTitle, {
      x: A4_W - margin - fontBold.widthOfTextAtSize(rightTitle, 13),
      y: A4_H - 54,
      size: 13,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });
    page.drawText(rightAddr, {
      x: A4_W - margin - fontRegular.widthOfTextAtSize(rightAddr, 9.5),
      y: A4_H - 70,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.28, 0.34, 0.42),
    });
    page.drawText(rightTel, {
      x: A4_W - margin - fontRegular.widthOfTextAtSize(rightTel, 9.5),
      y: A4_H - 84,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.28, 0.34, 0.42),
    });
  } else {
    // Official Otapeya Logística SA letterhead
    page.drawRectangle({
      x: margin,
      y: headerBottomY + 12,
      width: contentW,
      height: 62,
      color: rgb(0.95, 0.94, 0.99),
      borderColor: rgb(0.49, 0.23, 0.93),
      borderWidth: 1.2,
    });
    page.drawText('OTAPEYA LOGISTICA SA', {
      x: margin + 16,
      y: A4_H - 64,
      size: 16,
      font: fontBold,
      color: rgb(0.29, 0.11, 0.58),
    });
    page.drawText('CUIT: 33-71733189-9', {
      x: margin + 16,
      y: A4_H - 82,
      size: 10,
      font: fontBold,
      color: rgb(0.25, 0.28, 0.35),
    });
    const addr1 = 'Don Bosco 2255 - BAHIA BLANCA';
    const addr2 = 'Cel. 291-5161388';
    page.drawText(addr1, {
      x: A4_W - margin - 16 - fontRegular.widthOfTextAtSize(addr1, 9.5),
      y: A4_H - 64,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.25, 0.28, 0.35),
    });
    page.drawText(addr2, {
      x: A4_W - margin - 16 - fontRegular.widthOfTextAtSize(addr2, 9.5),
      y: A4_H - 80,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.25, 0.28, 0.35),
    });
  }

  // Divider line
  page.drawLine({
    start: { x: margin, y: headerBottomY },
    end: { x: A4_W - margin, y: headerBottomY },
    thickness: 1.5,
    color: isOtapeya ? rgb(0.49, 0.23, 0.93) : rgb(0.06, 0.09, 0.16),
  });

  // === 2. OT NUMBER & TITLE ===
  let y = headerBottomY - 36;
  const isGasoil = input.otType === 'GASOIL';

  page.drawText(isGasoil ? 'ORDEN DE GASOIL' : 'ORDEN DE TRABAJO', {
    x: margin,
    y,
    size: 19,
    font: fontBold,
    color: rgb(0.06, 0.09, 0.16),
  });

  // OT Number Box on Right
  const numText = `N° ${input.otNumber}`;
  const numBoxW = Math.max(115, fontBold.widthOfTextAtSize(numText, 16) + 28);
  page.drawRectangle({
    x: A4_W - margin - numBoxW,
    y: y - 8,
    width: numBoxW,
    height: 32,
    color: isOtapeya ? rgb(0.29, 0.11, 0.58) : rgb(0.06, 0.09, 0.16),
  });
  page.drawText(safeText(numText), {
    x: A4_W - margin - numBoxW + (numBoxW - fontBold.widthOfTextAtSize(safeText(numText), 15)) / 2,
    y: y + 2,
    size: 15,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  y -= 18;
  if (isOtapeya) {
    page.drawText('(Aplica facturación a OTAPEYA)', {
      x: margin,
      y,
      size: 11,
      font: fontBold,
      color: rgb(0.42, 0.15, 0.78),
    });
    y -= 18;
  }

  const dateLine = `Bahía Blanca, ${formatDateAr(input.issueDate)}`;
  page.drawText(safeText(dateLine), {
    x: margin,
    y,
    size: 10.5,
    font: fontRegular,
    color: rgb(0.25, 0.3, 0.38),
  });

  const catTag = `RUBRO: ${input.category}`;
  const catW = fontBold.widthOfTextAtSize(catTag, 8.5) + 16;
  page.drawRectangle({
    x: A4_W - margin - catW,
    y: y - 4,
    width: catW,
    height: 17,
    color: rgb(0.92, 0.95, 0.98),
    borderColor: rgb(0.8, 0.85, 0.9),
    borderWidth: 0.7,
  });
  page.drawText(catTag, {
    x: A4_W - margin - catW + 8,
    y: y + 1.5,
    size: 8.5,
    font: fontBold,
    color: rgb(0.15, 0.25, 0.38),
  });

  // === 3. PROVIDER & VEHICLE / DRIVER CARD ===
  y -= 28;
  const infoRows: { label: string; value: string }[] = [
    { label: 'ASIGNADO A:', value: input.providerName },
    { label: 'CHOFER:', value: input.driverName || 'No especificado' },
    {
      label: 'DOMINIO / UNIDAD:',
      value: input.vehiclePlate
        ? `${input.vehiclePlate}${input.vehicleDetail ? ` (${input.vehicleDetail})` : ''}`
        : 'Sin dominio asignado',
    },
  ];
  if (input.semiPlate) {
    infoRows.push({ label: 'SEMIRREMOLQUE:', value: input.semiPlate });
  }
  if (input.fuelLiters && input.fuelLiters > 0) {
    infoRows.push({ label: 'COMBUSTIBLE AUTORIZADO:', value: `${input.fuelLiters} litros de gasoil` });
  }

  const infoBoxH = infoRows.length * 24 + 16;
  page.drawRectangle({
    x: margin,
    y: y - infoBoxH,
    width: contentW,
    height: infoBoxH,
    color: rgb(0.97, 0.98, 0.99),
    borderColor: rgb(0.82, 0.86, 0.91),
    borderWidth: 1,
  });

  let rowY = y - 22;
  for (const row of infoRows) {
    page.drawText(safeText(row.label), {
      x: margin + 14,
      y: rowY,
      size: 9.5,
      font: fontBold,
      color: rgb(0.32, 0.38, 0.46),
    });
    page.drawText(safeText(row.value), {
      x: margin + 165,
      y: rowY,
      size: 10.5,
      font: fontBold,
      color: rgb(0.06, 0.09, 0.16),
    });
    rowY -= 24;
  }

  y -= infoBoxH + 24;

  // === 4. TAREAS A REALIZAR ===
  page.drawText('TAREAS A REALIZAR / AUTORIZACION:', {
    x: margin,
    y,
    size: 10.5,
    font: fontBold,
    color: rgb(0.06, 0.09, 0.16),
  });
  y -= 10;

  const taskLines = wrapLines(input.tasks, fontRegular, 10.5, contentW - 28);
  const taskBoxH = Math.max(120, taskLines.length * 16 + 26);

  page.drawRectangle({
    x: margin,
    y: y - taskBoxH,
    width: contentW,
    height: taskBoxH,
    color: rgb(1, 1, 1),
    borderColor: rgb(0.75, 0.8, 0.86),
    borderWidth: 1,
  });

  let taskY = y - 20;
  for (const line of taskLines) {
    if (taskY < y - taskBoxH + 10) break;
    page.drawText(line, {
      x: margin + 14,
      y: taskY,
      size: 10.5,
      font: fontRegular,
      color: rgb(0.1, 0.14, 0.2),
    });
    taskY -= 16;
  }

  y -= taskBoxH + 26;

  // === 5. CONDICIONES ===
  const condText = input.conditionsText?.trim() || DEFAULT_OT_CONDITIONS;
  const condLines = wrapLines(condText, fontRegular, 9.2, contentW - 28);
  const condBoxH = condLines.length * 14 + 34;

  page.drawRectangle({
    x: margin,
    y: y - condBoxH,
    width: contentW,
    height: condBoxH,
    color: rgb(0.99, 0.97, 0.92),
    borderColor: rgb(0.92, 0.78, 0.45),
    borderWidth: 1,
  });

  page.drawText('CONDICIONES OBLIGATORIAS:', {
    x: margin + 14,
    y: y - 18,
    size: 9.5,
    font: fontBold,
    color: rgb(0.55, 0.32, 0.02),
  });

  let condY = y - 34;
  for (const line of condLines) {
    page.drawText(line, {
      x: margin + 14,
      y: condY,
      size: 9.2,
      font: fontRegular,
      color: rgb(0.28, 0.2, 0.08),
    });
    condY -= 14;
  }

  // === 6. SIGNATURE & AUTHORIZATION FOOTER ===
  const footerY = 105;
  page.drawLine({
    start: { x: margin, y: footerY + 26 },
    end: { x: margin + 210, y: footerY + 26 },
    thickness: 0.8,
    color: rgb(0.55, 0.6, 0.68),
  });
  page.drawText(safeText(`Autorizado por: ${input.authorizedBy || 'Administración'}`), {
    x: margin,
    y: footerY + 12,
    size: 9.5,
    font: fontBold,
    color: rgb(0.15, 0.2, 0.28),
  });
  page.drawText(isOtapeya ? 'Otapeya Logística SA' : 'Expreso Interprovincial SRL', {
    x: margin,
    y: footerY - 2,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.45, 0.5, 0.58),
  });

  page.drawLine({
    start: { x: A4_W - margin - 210, y: footerY + 26 },
    end: { x: A4_W - margin, y: footerY + 26 },
    thickness: 0.8,
    color: rgb(0.55, 0.6, 0.68),
  });
  page.drawText('Firma y Sello del Proveedor / Retira', {
    x: A4_W - margin - 210,
    y: footerY + 12,
    size: 9,
    font: fontRegular,
    color: rgb(0.35, 0.4, 0.48),
  });

  page.drawText('Documento emitido digitalmente por ProtoFlota — Bahía Blanca', {
    x: margin,
    y: 36,
    size: 7.5,
    font: fontRegular,
    color: rgb(0.55, 0.6, 0.68),
  });

  const rawBytes = await pdf.save();
  const bytes = new Uint8Array(rawBytes.byteLength);
  bytes.set(rawBytes);
  const blob = new Blob([bytes], { type: 'application/pdf' });

  const plateTag = (input.vehiclePlate || 'SIN_PATENTE').replace(/[^a-zA-Z0-9]/g, '');
  const companyTag = isOtapeya ? 'Otapeya' : 'Interprovincial';
  const typePrefix = isGasoil ? 'OT_GASOIL' : 'OT';
  const filename = `${typePrefix}_${input.otNumber}_${companyTag}_${plateTag}.pdf`;

  return { blob, bytes, filename };
}

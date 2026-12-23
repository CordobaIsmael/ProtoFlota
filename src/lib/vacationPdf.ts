import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { formatDateAr, todayLocalIso } from './compliance';
import { addDaysIso, computeVacationEntitlement } from './driverHr';
import type { Driver, DriverLeave } from '../types/fleet';

function safeText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[^\x20-\x7E\xA0-\xFF\n]/g, '')
    .trim();
}

function wrapLines(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const result: string[] = [];
  for (const para of safeText(text).split('\n')) {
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

export interface VacationPdfResult {
  blob: Blob;
  filename: string;
}

/**
 * Generates an official Argentine "Notificación de Licencia Anual Ordinaria (Vacaciones)"
 * ready to print and sign under LCT Art. 154 / CCT 40/89 for Interprovincial or Otapeya.
 */
export async function generateVacationNoticePdf(
  driver: Driver,
  leave: DriverLeave
): Promise<VacationPdfResult> {
  const pdf = await PDFDocument.create();
  const A4_W = 595.28;
  const A4_H = 841.89;
  const page = pdf.addPage([A4_W, A4_H]);

  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const margin = 46;
  const contentW = A4_W - margin * 2;
  const ink = rgb(0.06, 0.09, 0.14);
  const muted = rgb(0.32, 0.38, 0.46);
  const border = rgb(0.78, 0.82, 0.86);
  const softBg = rgb(0.96, 0.97, 0.98);

  const isInter = leave.company === 'INTERPROVINCIAL';
  const companyFull = isInter ? 'EXPRESO INTERPROVINCIAL S.R.L.' : 'OTAPEYA LOGISTICA S.A.';
  const companySub = isInter
    ? 'Don Bosco 2255 - Bahía Blanca (Bs. As.) · Tel. 0291-5161388'
    : 'CUIT 33-71733189-9 · Bahía Blanca (Bs. As.)';

  let y = A4_H - margin;

  // Top Header Box
  page.drawRectangle({
    x: margin,
    y: y - 56,
    width: contentW,
    height: 56,
    color: rgb(0.055, 0.082, 0.106),
  });
  page.drawRectangle({
    x: margin,
    y: y - 56,
    width: 4,
    height: 56,
    color: isInter ? rgb(0.78, 0.43, 0.0) : rgb(0.12, 0.31, 0.45),
  });

  page.drawText(safeText(companyFull), {
    x: margin + 16,
    y: y - 24,
    size: 13.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText(safeText(companySub), {
    x: margin + 16,
    y: y - 41,
    size: 9,
    font: fontRegular,
    color: rgb(0.76, 0.81, 0.86),
  });

  const dateLine = `Bahía Blanca, ${formatDateAr(todayLocalIso())}`;
  page.drawText(safeText(dateLine), {
    x: A4_W - margin - 14 - fontRegular.widthOfTextAtSize(safeText(dateLine), 9),
    y: y - 24,
    size: 9,
    font: fontRegular,
    color: rgb(0.86, 0.9, 0.94),
  });

  y -= 82;

  // Title
  const title = 'NOTIFICACION DE LICENCIA ANUAL ORDINARIA (VACACIONES)';
  page.drawText(title, {
    x: margin,
    y,
    size: 12.5,
    font: fontBold,
    color: ink,
  });
  y -= 15;
  page.drawText('Art. 150 / 154 Ley de Contrato de Trabajo N° 20.744 · CCT 40/89', {
    x: margin,
    y,
    size: 9,
    font: fontRegular,
    color: muted,
  });
  y -= 14;
  page.drawLine({
    start: { x: margin, y },
    end: { x: A4_W - margin, y },
    thickness: 1,
    color: border,
  });

  y -= 24;

  // Employee Data Box
  const periodYear = leave.vacation_period ?? Number(leave.start_date.slice(0, 4));
  const entitlement = computeVacationEntitlement(driver.hire_date, periodYear);
  const returnDateIso = addDaysIso(leave.end_date, 1);

  page.drawRectangle({
    x: margin,
    y: y - 92,
    width: contentW,
    height: 92,
    color: softBg,
    borderColor: border,
    borderWidth: 0.8,
  });

  const leftColX = margin + 14;
  const rightColX = margin + contentW / 2 + 10;

  const drawKv = (x: number, rowY: number, label: string, val: string) => {
    page.drawText(safeText(label), { x, y: rowY, size: 8, font: fontBold, color: muted });
    page.drawText(safeText(val), { x, y: rowY - 12, size: 10, font: fontBold, color: ink });
  };

  drawKv(leftColX, y - 16, 'TRABAJADOR / CHOFER', driver.full_name);
  drawKv(rightColX, y - 16, 'DNI / CUIL', `${driver.dni}${driver.cuil_cuit ? ` · ${driver.cuil_cuit}` : ''}`);
  drawKv(
    leftColX,
    y - 54,
    'PUESTO / MODALIDAD',
    driver.job_role || (driver.employment_type === 'PROPIO' ? 'Personal de Nómina' : 'Tercero')
  );
  drawKv(
    rightColX,
    y - 54,
    'FECHA DE INGRESO / ANTIGUEDAD',
    driver.hire_date
      ? `${formatDateAr(driver.hire_date)} (${entitlement.seniorityLabel})`
      : 'Sin registrar'
  );

  y -= 116;

  // Body formal notification text
  const introText = `Por medio de la presente notificamos a Ud. que hará uso de su Licencia Anual Ordinaria (Vacaciones) correspondiente al período ${periodYear}, conforme al siguiente detalle:`;
  for (const line of wrapLines(introText, fontRegular, 10.5, contentW)) {
    page.drawText(line, { x: margin, y, size: 10.5, font: fontRegular, color: ink });
    y -= 15;
  }

  y -= 12;

  // Vacation Schedule Highlight Grid (4 cells)
  const boxH = 58;
  const colW = contentW / 4;
  page.drawRectangle({
    x: margin,
    y: y - boxH,
    width: contentW,
    height: boxH,
    color: rgb(1, 1, 1),
    borderColor: rgb(0.08, 0.12, 0.16),
    borderWidth: 1.1,
  });

  const cells = [
    { label: 'PERIODO', val: String(periodYear) },
    { label: 'DESDE (INICIO)', val: formatDateAr(leave.start_date) },
    { label: 'HASTA (FIN)', val: formatDateAr(leave.end_date) },
    { label: 'REINCORPORACION', val: formatDateAr(returnDateIso) },
  ];

  cells.forEach((cell, idx) => {
    const cx = margin + idx * colW;
    if (idx > 0) {
      page.drawLine({
        start: { x: cx, y },
        end: { x: cx, y: y - boxH },
        thickness: 0.6,
        color: border,
      });
    }
    page.drawText(safeText(cell.label), {
      x: cx + 10,
      y: y - 18,
      size: 7.5,
      font: fontBold,
      color: muted,
    });
    page.drawText(safeText(cell.val), {
      x: cx + 10,
      y: y - 38,
      size: 11.5,
      font: fontBold,
      color: ink,
    });
  });

  y -= boxH + 18;

  // Summary line
  const summaryLines = [
    `Cantidad de días corridos otorgados en esta notificación: ${leave.days_count} día(s).`,
    entitlement.entitledDays !== null
      ? `Total correspondiente al período ${periodYear} según antigüedad: ${entitlement.entitledDays} día(s) (${entitlement.ruleLabel}).`
      : null,
    leave.replacement_driver_name
      ? `Cobertura / reemplazo operativo asignado: ${leave.replacement_driver_name}.`
      : null,
    leave.notes ? `Observaciones: ${leave.notes}` : null,
  ].filter((x): x is string => Boolean(x));

  for (const para of summaryLines) {
    for (const line of wrapLines(para, fontRegular, 10, contentW)) {
      page.drawText(line, { x: margin, y, size: 10, font: fontRegular, color: ink });
      y -= 14;
    }
    y -= 4;
  }

  y -= 10;

  // Legal acknowledgment clause
  const legalClause =
    'Deberá reintegrarse a sus tareas habituales el día indicado en el casillero REINCORPORACION (o primer día hábil siguiente si correspondiere). Se firman dos (2) ejemplares de un mismo tenor y a un solo efecto, quedando uno en poder del empleador para su archivo en el legajo personal y el restante en poder del trabajador.';
  page.drawRectangle({
    x: margin,
    y: y - 58,
    width: contentW,
    height: 58,
    color: softBg,
    borderColor: border,
    borderWidth: 0.7,
  });
  let ly = y - 15;
  for (const line of wrapLines(legalClause, fontRegular, 8.8, contentW - 20)) {
    page.drawText(line, { x: margin + 10, y: ly, size: 8.8, font: fontRegular, color: muted });
    ly -= 12.5;
  }

  // Dual Signature Blocks near bottom
  const sigY = 170;
  const sigW = (contentW - 40) / 2;

  // Left: Employer
  page.drawLine({
    start: { x: margin, y: sigY },
    end: { x: margin + sigW, y: sigY },
    thickness: 0.9,
    color: ink,
  });
  page.drawText('FIRMA Y SELLO DEL EMPLEADOR', {
    x: margin,
    y: sigY - 14,
    size: 8.5,
    font: fontBold,
    color: ink,
  });
  page.drawText(safeText(companyFull), {
    x: margin,
    y: sigY - 26,
    size: 8,
    font: fontRegular,
    color: muted,
  });

  // Right: Worker
  const rightSigX = margin + sigW + 40;
  page.drawLine({
    start: { x: rightSigX, y: sigY },
    end: { x: rightSigX + sigW, y: sigY },
    thickness: 0.9,
    color: ink,
  });
  page.drawText('NOTIFICADO - FIRMA DEL TRABAJADOR', {
    x: rightSigX,
    y: sigY - 14,
    size: 8.5,
    font: fontBold,
    color: ink,
  });
  page.drawText(safeText(`Aclaración: ${driver.full_name}`), {
    x: rightSigX,
    y: sigY - 26,
    size: 8,
    font: fontRegular,
    color: muted,
  });
  page.drawText(safeText(`DNI: ${driver.dni}    ·    Fecha: ____/____/________`), {
    x: rightSigX,
    y: sigY - 38,
    size: 8,
    font: fontRegular,
    color: muted,
  });

  // Footer
  page.drawText('Documento generado con ProtoFlota · Archivo de Legajo Personal', {
    x: margin,
    y: 42,
    size: 7.5,
    font: fontRegular,
    color: muted,
  });

  const bytes = await pdf.save();
  const cleanBytes = new Uint8Array(bytes.byteLength);
  cleanBytes.set(bytes);
  const blob = new Blob([cleanBytes], { type: 'application/pdf' });
  const safeDriver = driver.full_name.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '');
  const filename = `Notificacion_Vacaciones_${periodYear}_${safeDriver}_${leave.start_date}.pdf`;
  return { blob, filename };
}

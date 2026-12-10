import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { formatDateAr, statusLabel, todayLocalIso } from './compliance';
import { supabase } from './supabase';
import type { Driver, EvaluatedItem, Vehicle } from '../types/fleet';

export interface BundleSectionInput {
  sectionTitle: string;
  entityTitle: string;
  entitySubtitle: string;
  aptitude: 'APTO' | 'POR_VENCER' | 'NO_APTO';
  items: EvaluatedItem[];
}

export interface GeneratePdfBundleOptions {
  driver?: Driver | null;
  tractor?: Vehicle | null;
  semi?: Vehicle | null;
  sections: BundleSectionInput[];
  includeCoverPage?: boolean;
  onProgress?: (label: string, current: number, total: number) => void;
}

export interface GeneratedPdfResult {
  blob: Blob;
  url: string;
  filename: string;
  pageCount: number;
  mergedFilesCount: number;
  skippedNoFileCount: number;
  warnings: string[];
}

// WinAnsi safe text (keeps Spanish accents áéíóúñÁÉÍÓÚÑ¡¿°, strips unsupported glyphs/emojis)
function safeText(input: string): string {
  return input
    .normalize('NFC')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

function truncateText(text: string, maxLen: number): string {
  const clean = safeText(text);
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3)}...`;
}

async function blobToNormalizedJpeg(blob: Blob): Promise<{ bytes: Uint8Array; width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  const maxDim = 1650;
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
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('No se pudo inicializar el procesador de imágenes');
  }

  // White background for transparent PNGs
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, targetW, targetH);
  ctx.drawImage(bitmap, 0, 0, targetW, targetH);
  bitmap.close();

  const jpegBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Error convirtiendo imagen a JPEG'))),
      'image/jpeg',
      0.88
    );
  });

  const buf = await jpegBlob.arrayBuffer();
  return { bytes: new Uint8Array(buf), width: targetW, height: targetH };
}

function statusRgb(status: string) {
  switch (status) {
    case 'APTO':
    case 'VIGENTE':
      return { bg: rgb(0.86, 0.97, 0.91), fg: rgb(0.05, 0.45, 0.25) };
    case 'POR_VENCER':
      return { bg: rgb(0.99, 0.95, 0.8), fg: rgb(0.65, 0.38, 0.02) };
    default:
      return { bg: rgb(0.99, 0.89, 0.91), fg: rgb(0.75, 0.1, 0.2) };
  }
}

function drawCoverHeader(
  page: PDFPage,
  fontBold: PDFFont,
  fontRegular: PDFFont,
  overallAptitude: 'APTO' | 'POR_VENCER' | 'NO_APTO',
  pageSubtitle?: string
) {
  const { width, height } = page.getSize();
  // Top dark banner
  page.drawRectangle({
    x: 0,
    y: height - 86,
    width,
    height: 86,
    color: rgb(0.06, 0.09, 0.16),
  });

  page.drawText('PROTOFLOTA', {
    x: 40,
    y: height - 38,
    size: 18,
    font: fontBold,
    color: rgb(0.22, 0.74, 0.97),
  });

  page.drawText(
    safeText(pageSubtitle || 'CARPETA DIGITAL DE DOCUMENTACION HABILITANTE'),
    {
      x: 40,
      y: height - 58,
      size: 10.5,
      font: fontBold,
      color: rgb(1, 1, 1),
    }
  );

  const nowStr = new Date().toLocaleString('es-AR', {
    dateStyle: 'short',
    timeStyle: 'short',
  });
  page.drawText(safeText(`Emitido: ${nowStr}`), {
    x: 40,
    y: height - 74,
    size: 8.5,
    font: fontRegular,
    color: rgb(0.75, 0.82, 0.9),
  });

  // Overall status pill on right
  const badgeText =
    overallAptitude === 'APTO'
      ? 'APTO PARA OPERAR'
      : overallAptitude === 'POR_VENCER'
        ? 'APTO CON AVISOS'
        : 'INCOMPLETO / NO APTO';
  const colors = statusRgb(overallAptitude);
  const pillWidth = 148;
  page.drawRectangle({
    x: width - pillWidth - 36,
    y: height - 58,
    width: pillWidth,
    height: 28,
    color: colors.bg,
    borderWidth: 0,
  });
  const textW = fontBold.widthOfTextAtSize(badgeText, 9);
  page.drawText(badgeText, {
    x: width - pillWidth - 36 + (pillWidth - textW) / 2,
    y: height - 47,
    size: 9,
    font: fontBold,
    color: colors.fg,
  });
}

export async function generateUnifiedPdfBundle(
  options: GeneratePdfBundleOptions
): Promise<GeneratedPdfResult> {
  const { sections, includeCoverPage = true, onProgress } = options;
  const mergedPdf = await PDFDocument.create();
  const fontRegular = await mergedPdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await mergedPdf.embedFont(StandardFonts.HelveticaBold);

  const A4_W = 595.28;
  const A4_H = 841.89;

  // Overall aptitude across all chosen sections
  let overallAptitude: 'APTO' | 'POR_VENCER' | 'NO_APTO' = 'APTO';
  if (sections.some((s) => s.aptitude === 'NO_APTO')) overallAptitude = 'NO_APTO';
  else if (sections.some((s) => s.aptitude === 'POR_VENCER')) overallAptitude = 'POR_VENCER';

  const allItemsToAttach: { sectionTitle: string; entityTitle: string; item: EvaluatedItem }[] = [];
  for (const sec of sections) {
    for (const item of sec.items) {
      allItemsToAttach.push({
        sectionTitle: sec.sectionTitle,
        entityTitle: sec.entityTitle,
        item,
      });
    }
  }

  const filesWithAttachments = allItemsToAttach.filter((entry) => Boolean(entry.item.document?.file_path));
  const skippedNoFileCount = allItemsToAttach.length - filesWithAttachments.length;

  // 1. Build Cover / Index pages
  if (includeCoverPage) {
    onProgress?.('Generando carátula e índice documental...', 0, filesWithAttachments.length + 1);
    let page = mergedPdf.addPage([A4_W, A4_H]);
    drawCoverHeader(page, fontBold, fontRegular, overallAptitude);
    let cursorY = A4_H - 110;

    const ensureSpace = (needed: number) => {
      if (cursorY - needed < 52) {
        page = mergedPdf.addPage([A4_W, A4_H]);
        drawCoverHeader(page, fontBold, fontRegular, overallAptitude, 'CARPETA DIGITAL — INDICE (CONTINUACION)');
        cursorY = A4_H - 110;
      }
    };

    for (const sec of sections) {
      ensureSpace(65);
      // Section header box
      page.drawRectangle({
        x: 36,
        y: cursorY - 26,
        width: A4_W - 72,
        height: 28,
        color: rgb(0.94, 0.96, 0.98),
        borderColor: rgb(0.82, 0.86, 0.91),
        borderWidth: 0.8,
      });

      page.drawText(truncateText(`${sec.sectionTitle}: ${sec.entityTitle}`, 62), {
        x: 44,
        y: cursorY - 12,
        size: 10,
        font: fontBold,
        color: rgb(0.06, 0.09, 0.16),
      });

      if (sec.entitySubtitle) {
        page.drawText(truncateText(sec.entitySubtitle, 78), {
          x: 44,
          y: cursorY - 22,
          size: 7.5,
          font: fontRegular,
          color: rgb(0.35, 0.42, 0.5),
        });
      }

      const secColors = statusRgb(sec.aptitude);
      const secLbl = statusLabel(sec.aptitude);
      const secW = fontBold.widthOfTextAtSize(secLbl, 8) + 12;
      page.drawRectangle({
        x: A4_W - 44 - secW,
        y: cursorY - 20,
        width: secW,
        height: 15,
        color: secColors.bg,
      });
      page.drawText(secLbl, {
        x: A4_W - 44 - secW + 6,
        y: cursorY - 15.5,
        size: 8,
        font: fontBold,
        color: secColors.fg,
      });

      cursorY -= 36;

      for (const item of sec.items) {
        ensureSpace(26);
        const hasFile = Boolean(item.document?.file_path);
        const stColors = statusRgb(item.status);
        const stLbl = statusLabel(item.status);

        // Row bottom divider
        page.drawLine({
          start: { x: 40, y: cursorY - 16 },
          end: { x: A4_W - 40, y: cursorY - 16 },
          thickness: 0.5,
          color: rgb(0.9, 0.92, 0.94),
        });

        page.drawText(truncateText(item.requirement.name, 46), {
          x: 44,
          y: cursorY - 4,
          size: 8.8,
          font: fontBold,
          color: rgb(0.12, 0.16, 0.22),
        });

        const detailParts: string[] = [];
        if (item.requirement.has_expiration) {
          detailParts.push(
            item.document?.expiration_date
              ? `Vto: ${formatDateAr(item.document.expiration_date)}`
              : 'Sin vencimiento cargado'
          );
        } else {
          detailParts.push('Sin vencimiento');
        }
        if (item.requirement.requires_clause_check) {
          detailParts.push(
            item.document?.clause_verified
              ? 'Clausula Interprovincial: OK'
              : 'FALTA Clausula Interprovincial'
          );
        }
        if (item.document?.document_number) {
          detailParts.push(`Ref: ${item.document.document_number}`);
        }

        page.drawText(truncateText(detailParts.join('  |  '), 72), {
          x: 44,
          y: cursorY - 13,
          size: 7.3,
          font: fontRegular,
          color: rgb(0.4, 0.46, 0.54),
        });

        // Attachment indicator
        const attachTxt = hasFile ? 'ADJUNTO' : 'SIN ARCHIVO';
        page.drawText(attachTxt, {
          x: A4_W - 186,
          y: cursorY - 7,
          size: 7.5,
          font: fontBold,
          color: hasFile ? rgb(0.02, 0.46, 0.65) : rgb(0.55, 0.58, 0.63),
        });

        // Status badge
        const badgeW = 76;
        page.drawRectangle({
          x: A4_W - 40 - badgeW,
          y: cursorY - 12,
          width: badgeW,
          height: 14,
          color: stColors.bg,
        });
        const tw = fontBold.widthOfTextAtSize(stLbl, 7.2);
        page.drawText(stLbl, {
          x: A4_W - 40 - badgeW + (badgeW - tw) / 2,
          y: cursorY - 7.5,
          size: 7.2,
          font: fontBold,
          color: stColors.fg,
        });

        cursorY -= 23;
      }

      cursorY -= 12;
    }

    // Footer note on last cover page
    page.drawText(
      safeText(
        `Adjuntos unificados en las paginas siguientes: ${filesWithAttachments.length} archivo(s). Sin archivo cargado: ${skippedNoFileCount}.`
      ),
      {
        x: 40,
        y: 28,
        size: 8,
        font: fontRegular,
        color: rgb(0.45, 0.5, 0.56),
      }
    );
  }

  // 2. Download and merge every attached PDF & image
  let mergedFilesCount = 0;
  const warnings: string[] = [];

  for (let i = 0; i < filesWithAttachments.length; i++) {
    const entry = filesWithAttachments[i];
    const doc = entry.item.document!;
    const filePath = doc.file_path!;
    const label = `${entry.sectionTitle} — ${entry.item.requirement.name}`;

    onProgress?.(`Unificando: ${label}`, i + 1, filesWithAttachments.length + 1);

    try {
      const { data: fileBlob, error: dlErr } = await supabase.storage
        .from('documentos')
        .download(filePath);

      if (dlErr || !fileBlob) {
        throw new Error(dlErr?.message || 'No se pudo descargar el archivo desde Storage');
      }

      const lowerPath = (doc.file_name || filePath).toLowerCase();
      const isPdf = fileBlob.type === 'application/pdf' || lowerPath.endsWith('.pdf');

      if (isPdf) {
        const arrayBuf = await fileBlob.arrayBuffer();
        const srcPdf = await PDFDocument.load(arrayBuf, { ignoreEncryption: true });
        if (srcPdf.isEncrypted) {
          throw new Error('El PDF está protegido o encriptado y no puede unificarse automáticamente');
        }
        const copiedPages = await mergedPdf.copyPages(srcPdf, srcPdf.getPageIndices());
        for (const p of copiedPages) {
          mergedPdf.addPage(p);
        }
        mergedFilesCount++;
      } else {
        // Image (JPG, PNG, WebP) -> normalize to JPEG & fit cleanly on A4
        const { bytes, width: imgW, height: imgH } = await blobToNormalizedJpeg(fileBlob);
        const embeddedImg = await mergedPdf.embedJpg(bytes);

        const isLandscape = imgW > imgH * 1.25;
        const pageW = isLandscape ? A4_H : A4_W;
        const pageH = isLandscape ? A4_W : A4_H;
        const imgPage = mergedPdf.addPage([pageW, pageH]);

        // Clean top label banner
        const bannerH = 44;
        imgPage.drawRectangle({
          x: 0,
          y: pageH - bannerH,
          width: pageW,
          height: bannerH,
          color: rgb(0.06, 0.09, 0.16),
        });
        imgPage.drawText(
          truncateText(`${entry.sectionTitle} (${entry.entityTitle}) — ${entry.item.requirement.name}`, 85),
          {
            x: 24,
            y: pageH - 20,
            size: 10,
            font: fontBold,
            color: rgb(1, 1, 1),
          }
        );
        const metaLine = [
          entry.item.requirement.has_expiration && doc.expiration_date
            ? `Vencimiento: ${formatDateAr(doc.expiration_date)}`
            : null,
          doc.document_number ? `Ref: ${doc.document_number}` : null,
          `Estado: ${statusLabel(entry.item.status)}`,
        ]
          .filter(Boolean)
          .join('   |   ');

        imgPage.drawText(safeText(metaLine), {
          x: 24,
          y: pageH - 34,
          size: 8,
          font: fontRegular,
          color: rgb(0.75, 0.85, 0.95),
        });

        // Fit image cleanly within margins below banner
        const margin = 28;
        const availW = pageW - margin * 2;
        const availH = pageH - bannerH - margin * 2;
        const scale = Math.min(availW / imgW, availH / imgH);
        const drawW = imgW * scale;
        const drawH = imgH * scale;
        const drawX = (pageW - drawW) / 2;
        const drawY = margin + (availH - drawH) / 2;

        imgPage.drawImage(embeddedImg, {
          x: drawX,
          y: drawY,
          width: drawW,
          height: drawH,
        });

        mergedFilesCount++;
      }
    } catch (err) {
      const reason = err instanceof Error ? err.message : 'Archivo ilegible';
      warnings.push(`${label}: ${reason}`);

      // Insert fallback notice page so the bundle doesn't fail silently
      const errPage = mergedPdf.addPage([A4_W, A4_H]);
      errPage.drawRectangle({
        x: 36,
        y: A4_H - 160,
        width: A4_W - 72,
        height: 110,
        color: rgb(0.99, 0.92, 0.92),
        borderColor: rgb(0.85, 0.3, 0.35),
        borderWidth: 1,
      });
      errPage.drawText(truncateText(`No se pudo incrustar: ${label}`, 70), {
        x: 50,
        y: A4_H - 85,
        size: 11,
        font: fontBold,
        color: rgb(0.7, 0.1, 0.15),
      });
      errPage.drawText(truncateText(`Detalle: ${reason}`, 80), {
        x: 50,
        y: A4_H - 108,
        size: 9,
        font: fontRegular,
        color: rgb(0.35, 0.1, 0.12),
      });
      errPage.drawText('Revisa o vuelve a subir este archivo desde ProtoFlota.', {
        x: 50,
        y: A4_H - 128,
        size: 8.5,
        font: fontRegular,
        color: rgb(0.4, 0.4, 0.45),
      });
    }
  }

  // Save final PDF
  const pdfBytes = await mergedPdf.save();
  const safeBytes = new Uint8Array(pdfBytes.byteLength);
  safeBytes.set(pdfBytes);
  const blob = new Blob([safeBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);

  // Build smart filename
  const nameParts = ['Legajo'];
  if (options.driver) {
    nameParts.push(options.driver.full_name.replace(/[^a-zA-Z0-9]+/g, '_'));
  }
  if (options.tractor) {
    nameParts.push(options.tractor.plate);
  }
  if (options.semi) {
    nameParts.push(options.semi.plate);
  }
  const dateTag = todayLocalIso();
  const filename = `${nameParts.join('_')}_${dateTag}.pdf`;

  return {
    blob,
    url,
    filename,
    pageCount: mergedPdf.getPageCount(),
    mergedFilesCount,
    skippedNoFileCount,
    warnings,
  };
}

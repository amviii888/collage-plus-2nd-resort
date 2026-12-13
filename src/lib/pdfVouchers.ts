import jsPDF from 'jspdf';
import { BarcodeFormat, EncodeHintType, QRCodeWriter } from '@zxing/library';

export interface VoucherCodeItem {
  code: string;
  type?: string;
  courseTitle?: string;
  unitTitle?: string;
  collectionTitle?: string;
  scopeTitle?: string;
  price?: number;
  viewLimit?: number;
  allowedViews?: number;
}

export function sanitizeExportFileSegment(raw: string, fallback = 'Share_Codes'): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
  return cleaned || fallback;
}

function hasArabicText(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text || '');
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2
): string[] {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [''];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        let clipped = word;
        while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
          clipped = clipped.slice(0, -1);
        }
        lines.push(clipped.length < word.length ? `${clipped}…` : clipped);
        current = '';
      }
      if (lines.length >= maxLines) break;
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  } else if (current && lines.length === maxLines) {
    let last = lines[maxLines - 1];
    while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1);
    }
    lines[maxLines - 1] = `${last}…`;
  }

  return lines;
}

function drawQrCodeBW(
  ctx: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  size: number
) {
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x, y, size, size);
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#000000';
  ctx.strokeRect(x, y, size, size);

  try {
    const writer = new QRCodeWriter();
    const hints = new Map<EncodeHintType, any>();
    hints.set(EncodeHintType.MARGIN, 1);
    const matrix = writer.encode(value, BarcodeFormat.QR_CODE, 0, 0, hints);
    const mw = matrix.getWidth();
    const mh = matrix.getHeight();

    const pad = 12;
    const inner = size - pad * 2;
    const cellW = inner / mw;
    const cellH = inner / mh;

    ctx.fillStyle = '#000000';
    for (let row = 0; row < mh; row++) {
      for (let col = 0; col < mw; col++) {
        if (matrix.get(col, row)) {
          const rx = x + pad + col * cellW;
          const ry = y + pad + row * cellH;
          ctx.fillRect(Math.floor(rx), Math.floor(ry), Math.ceil(cellW), Math.ceil(cellH));
        }
      }
    }
  } catch {
    // Simple black outline fallback already drawn
  }
  ctx.restore();
}

export async function generateShareCodesPdfVouchers({
  codes,
  teacherName,
  appName = 'Mol5saty',
  courseTitle,
  fileNamePrefix,
}: {
  codes: VoucherCodeItem[];
  teacherName?: string;
  appName?: string;
  courseTitle?: string;
  fileNamePrefix?: string;
}) {
  if (!codes || codes.length === 0) return;

  if (typeof document !== 'undefined' && (document as any).fonts?.ready) {
    try {
      await (document as any).fonts.ready;
    } catch {}
  }

  const CARDS_PER_PAGE = 10; // 2 columns x 5 rows per A4 page (simple B&W printable grid)
  const totalPages = Math.ceil(codes.length / CARDS_PER_PAGE);

  // 2x A4 resolution (96 DPI * 2)
  const PAGE_W = 1588;
  const PAGE_H = 2246;
  const MARGIN_X = 56;
  const HEADER_H = 120;
  const GRID_TOP = 146;
  const GRID_BOTTOM = 2192;
  const GAP_X = 30;
  const GAP_Y = 22;
  const CARD_W = Math.floor((PAGE_W - MARGIN_X * 2 - GAP_X) / 2);
  const CARD_H = Math.floor((GRID_BOTTOM - GRID_TOP - GAP_Y * 4) / 5);

  const textFontFamily = `'Cairo', 'Tajawal', 'Segoe UI', Tahoma, Arial, sans-serif`;
  const monoFontFamily = `'JetBrains Mono', 'SFMono-Regular', Consolas, 'Courier New', monospace`;

  const resolvedTitle =
    courseTitle ||
    codes[0]?.courseTitle ||
    codes[0]?.collectionTitle ||
    codes[0]?.unitTitle ||
    codes[0]?.scopeTitle ||
    'Share_Codes';

  const cleanTeacherName = (teacherName || '').trim();
  const cleanApp = sanitizeExportFileSegment(appName, 'Mol5saty');
  const cleanCourse = sanitizeExportFileSegment(fileNamePrefix || resolvedTitle, 'Share_Codes');
  const finalFileName = cleanCourse.toLowerCase().includes(cleanApp.toLowerCase())
    ? `${cleanCourse}_${new Date().toISOString().split('T')[0]}.pdf`
    : `${cleanApp}_${cleanCourse}_${new Date().toISOString().split('T')[0]}.pdf`;

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const canvas = document.createElement('canvas');
  canvas.width = PAGE_W;
  canvas.height = PAGE_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize canvas context for PDF export.');
  }

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    const pageCodes = codes.slice(pageIdx * CARDS_PER_PAGE, (pageIdx + 1) * CARDS_PER_PAGE);

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    // Simple Black & White Page Header
    ctx.fillStyle = '#000000';
    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `800 26px ${textFontFamily}`;
    ctx.fillText(appName, MARGIN_X, 68);

    ctx.font = `600 20px ${textFontFamily}`;
    const headerCourseIsRtl = hasArabicText(resolvedTitle);
    ctx.direction = headerCourseIsRtl ? 'rtl' : 'ltr';
    ctx.textAlign = 'left';
    const headerTitleLine = wrapTextLines(ctx, resolvedTitle, PAGE_W - MARGIN_X * 2 - 260, 1)[0];
    ctx.fillText(headerTitleLine, MARGIN_X, 102);

    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.font = `700 20px ${textFontFamily}`;
    ctx.fillText(`Page ${pageIdx + 1} / ${totalPages} (${codes.length})`, PAGE_W - MARGIN_X, 88);

    ctx.beginPath();
    ctx.moveTo(MARGIN_X, HEADER_H);
    ctx.lineTo(PAGE_W - MARGIN_X, HEADER_H);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#000000';
    ctx.stroke();

    // Render 2x5 Simple Black & White Card Grid
    pageCodes.forEach((c, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      const x = MARGIN_X + col * (CARD_W + GAP_X);
      const y = GRID_TOP + row * (CARD_H + GAP_Y);

      ctx.save();

      // Simple straight B&W cut rectangle border (zero colors, zero fancy shapes)
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x, y, CARD_W, CARD_H);
      ctx.setLineDash([10, 6]);
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#000000';
      ctx.strokeRect(x, y, CARD_W, CARD_H);
      ctx.setLineDash([]);

      // Split into Left side (App Name, Course, Teacher, Views) & Right side (QR + Code)
      const rightPanelW = 224;
      const splitX = x + CARD_W - rightPanelW;

      ctx.beginPath();
      ctx.moveTo(splitX, y + 18);
      ctx.lineTo(splitX, y + CARD_H - 18);
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#000000';
      ctx.stroke();

      // --- LEFT SIDE: App Name, Course Name, Teacher Name, Views ---
      const leftX = x + 26;
      const leftMaxW = splitX - leftX - 22;

      // 1. App Name
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = `900 22px ${textFontFamily}`;
      ctx.fillStyle = '#000000';
      ctx.fillText(appName, leftX, y + 24);

      // Thin horizontal black line under app name
      ctx.beginPath();
      ctx.moveTo(leftX, y + 60);
      ctx.lineTo(splitX - 22, y + 60);
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#000000';
      ctx.stroke();

      // 2. Course / Scope Name
      const rawScope =
        (c.type === 'unit'
          ? `${c.unitTitle || 'وحدة دراسية'}${c.courseTitle ? ` - ${c.courseTitle}` : ''}`
          : c.type === 'collection'
          ? `${c.collectionTitle || 'باقة مقررات'}`
          : `${c.courseTitle || c.scopeTitle || 'الكورس'}`
        ).trim();

      const scopeIsRtl = hasArabicText(rawScope);
      ctx.direction = scopeIsRtl ? 'rtl' : 'ltr';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.font = `800 23px ${textFontFamily}`;
      ctx.fillStyle = '#000000';
      const scopeLines = wrapTextLines(ctx, rawScope, leftMaxW, 2);
      scopeLines.forEach((line, lIdx) => {
        ctx.fillText(line, leftX, y + 76 + lIdx * 34);
      });

      // 3. Teacher / Professor Name
      if (cleanTeacherName) {
        const teacherLabel = hasArabicText(cleanTeacherName)
          ? `الأستاذ: ${cleanTeacherName}`
          : `Prof: ${cleanTeacherName}`;
        ctx.direction = hasArabicText(teacherLabel) ? 'rtl' : 'ltr';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.font = `700 20px ${textFontFamily}`;
        ctx.fillStyle = '#000000';
        const teacherY = y + 76 + scopeLines.length * 34 + 14;
        const teacherLines = wrapTextLines(ctx, teacherLabel, leftMaxW, 1);
        ctx.fillText(teacherLines[0], leftX, teacherY);
      }

      // 4. Views Count (plain crisp B&W text at bottom-left)
      const rawLimit = Number(c.allowedViews ?? c.viewLimit ?? 3);
      const limitVal =
        Number.isFinite(rawLimit) && rawLimit > 0
          ? Math.min(3, Math.max(1, Math.round(rawLimit)))
          : 3;
      const viewsText =
        limitVal === 1 ? '1 مشاهدة متاحة' : `${limitVal} مشاهدات متاحة`;

      ctx.direction = 'rtl';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.font = `700 21px ${textFontFamily}`;
      ctx.fillStyle = '#000000';
      ctx.fillText(viewsText, leftX, y + CARD_H - 24);

      // --- RIGHT SIDE: Scannable QR Code + Code Text Underneath ---
      const qrSize = 172;
      const rightCenterX = splitX + rightPanelW / 2;
      const qrX = Math.round(rightCenterX - qrSize / 2);
      const qrY = y + 54;
      drawQrCodeBW(ctx, c.code, qrX, qrY, qrSize);

      ctx.direction = 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      let codeFontPx = 26;
      ctx.font = `900 ${codeFontPx}px ${monoFontFamily}`;
      while (codeFontPx > 15 && ctx.measureText(c.code).width > rightPanelW - 20) {
        codeFontPx -= 1;
        ctx.font = `900 ${codeFontPx}px ${monoFontFamily}`;
      }
      ctx.fillStyle = '#000000';
      ctx.fillText(c.code, rightCenterX, qrY + qrSize + 20);

      ctx.restore();
    });

    ctx.restore();

    const imgData = canvas.toDataURL('image/png');
    if (pageIdx > 0) {
      pdf.addPage();
    }
    pdf.addImage(imgData, 'PNG', 0, 0, 210, 297);
  }

  pdf.save(finalFileName);
}

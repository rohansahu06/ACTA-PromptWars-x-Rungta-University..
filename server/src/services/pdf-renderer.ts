import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import type { SourceReference } from '../../../src/shared/types.js';

const SYSTEM_REGULAR_FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const SYSTEM_BOLD_FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
const SYSTEM_MONO_FONT = '/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf';

let cachedFonts: { regular: string; bold: string; mono: string } | null = null;

function resolveFonts(): { regular: string; bold: string; mono: string } {
  if (cachedFonts) return cachedFonts;
  if (
    fs.existsSync(SYSTEM_REGULAR_FONT) &&
    fs.existsSync(SYSTEM_BOLD_FONT) &&
    fs.existsSync(SYSTEM_MONO_FONT)
  ) {
    cachedFonts = {
      regular: SYSTEM_REGULAR_FONT,
      bold: SYSTEM_BOLD_FONT,
      mono: SYSTEM_MONO_FONT,
    };
  } else {
    cachedFonts = {
      regular: 'Helvetica',
      bold: 'Helvetica-Bold',
      mono: 'Courier',
    };
  }
  return cachedFonts;
}

export function sanitizePdfFileName(raw: string | undefined, fallbackTitle: string): string {
  const base = (raw || fallbackTitle || 'acta-report')
    .replace(/\.pdf$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return `${base || 'acta-report'}.pdf`;
}

function cleanPdfText(input: string, usingUnicodeFont: boolean): string {
  const normalized = input
    .replace(/\r\n/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ');

  if (usingUnicodeFont) {
    return normalized.replace(/[\u{10000}-\u{10FFFF}]/gu, '');
  }
  return normalized.replace(/[^\x09\x0A\x0D\x20-\xFF]/g, '');
}

function stripInlineMarkdown(text: string): {
  plain: string;
  links: Array<{ label: string; url: string }>;
} {
  const links: Array<{ label: string; url: string }> = [];
  const plain = text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, (_m, label: string, url: string) => {
      links.push({ label, url });
      return `${label} (${url})`;
    })
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1');
  return { plain, links };
}

function renderInlineParagraph(
  doc: PDFKit.PDFDocument,
  rawText: string,
  fonts: { regular: string; bold: string; mono: string },
  usingUnicodeFont: boolean,
  options: { x?: number; width?: number; fontSize?: number; color?: string; indent?: number } = {},
) {
  const fontSize = options.fontSize ?? 10.5;
  const color = options.color ?? '#1E293B';
  const width = options.width ?? doc.page.width - doc.page.margins.left - doc.page.margins.right;
  const x = options.x ?? doc.page.margins.left;

  const tokens = rawText
    .split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)]+\)|`[^`]+`)/g)
    .filter(Boolean);

  if (tokens.length === 0) return;

  doc.fontSize(fontSize);

  tokens.forEach((token, idx) => {
    const isLast = idx === tokens.length - 1;
    const baseOpts: PDFKit.Mixins.TextOptions = {
      width,
      lineGap: 3.5,
      continued: !isLast,
      ...(idx === 0 && options.indent ? { indent: options.indent } : {}),
    };

    if (token.startsWith('**') && token.endsWith('**') && token.length >= 4) {
      const inner = cleanPdfText(token.slice(2, -2), usingUnicodeFont);
      doc
        .font(fonts.bold)
        .fillColor('#0F172A')
        .text(inner, idx === 0 ? x : undefined, idx === 0 ? doc.y : undefined, baseOpts);
      return;
    }

    if (token.startsWith('`') && token.endsWith('`') && token.length >= 2) {
      const inner = cleanPdfText(token.slice(1, -1), usingUnicodeFont);
      doc
        .font(fonts.mono)
        .fillColor('#1D4ED8')
        .text(inner, idx === 0 ? x : undefined, idx === 0 ? doc.y : undefined, baseOpts);
      return;
    }

    const linkMatch = /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/.exec(token);
    if (linkMatch) {
      const label = cleanPdfText(linkMatch[1], usingUnicodeFont);
      doc
        .font(fonts.regular)
        .fillColor('#2563EB')
        .text(label, idx === 0 ? x : undefined, idx === 0 ? doc.y : undefined, {
          ...baseOpts,
          link: linkMatch[2],
          underline: true,
        });
      return;
    }

    const plain = cleanPdfText(token.replace(/\*([^*]+)\*/g, '$1'), usingUnicodeFont);
    doc
      .font(fonts.regular)
      .fillColor(color)
      .text(plain, idx === 0 ? x : undefined, idx === 0 ? doc.y : undefined, {
        ...baseOpts,
        underline: false,
        link: undefined,
      });
  });

  doc.moveDown(0.35);
}

function drawHeaderBanner(
  doc: PDFKit.PDFDocument,
  title: string,
  subtitle: string | undefined,
  fonts: { regular: string; bold: string; mono: string },
  usingUnicodeFont: boolean,
) {
  const pageWidth = doc.page.width;
  const margin = doc.page.margins.left;
  const contentWidth = pageWidth - margin * 2;

  doc.save();
  doc.rect(0, 0, pageWidth, 88).fill('#0B0D11');
  doc.rect(0, 88, pageWidth, 3).fill('#2563EB');

  const ox = margin;
  const oy = 24;
  const s = 0.56;
  doc
    .polygon(
      [ox + 32 * s, oy + 7 * s],
      [ox + 54 * s, oy + 49 * s],
      [ox + 45.5 * s, oy + 49 * s],
      [ox + 32 * s, oy + 23.2 * s],
      [ox + 18.5 * s, oy + 49 * s],
      [ox + 10 * s, oy + 49 * s],
    )
    .fill('#F8FAFC');
  doc
    .polygon(
      [ox + 32 * s, oy + 29 * s],
      [ox + 41 * s, oy + 44 * s],
      [ox + 23 * s, oy + 44 * s],
    )
    .fill('#2563EB');

  doc
    .font(fonts.bold)
    .fontSize(15)
    .fillColor('#FFFFFF')
    .text('ACTA', ox + 46, 26, { characterSpacing: 2.2 });
  doc
    .font(fonts.regular)
    .fontSize(8.5)
    .fillColor('#94A3B8')
    .text('AUTONOMOUS INTELLIGENCE & EXECUTION PLATFORM', ox + 46, 46, {
      characterSpacing: 0.9,
    });

  const dateLabel = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  doc
    .font(fonts.mono)
    .fontSize(8.5)
    .fillColor('#93C5FD')
    .text(dateLabel, margin, 36, { width: contentWidth, align: 'right' });

  doc.restore();

  doc.y = 112;
  doc
    .font(fonts.bold)
    .fontSize(20)
    .fillColor('#0F172A')
    .text(cleanPdfText(title, usingUnicodeFont), margin, doc.y, {
      width: contentWidth,
      lineGap: 3,
    });

  if (subtitle) {
    doc.moveDown(0.25);
    doc
      .font(fonts.regular)
      .fontSize(10.5)
      .fillColor('#475569')
      .text(cleanPdfText(subtitle, usingUnicodeFont), margin, doc.y, {
        width: contentWidth,
        lineGap: 2.5,
      });
  }

  doc.moveDown(0.5);
  doc
    .moveTo(margin, doc.y)
    .lineTo(margin + contentWidth, doc.y)
    .lineWidth(0.8)
    .strokeColor('#E2E8F0')
    .stroke();
  doc.moveDown(0.75);
}

export async function renderMarkdownPdfBuffer(options: {
  title: string;
  subtitle?: string;
  content: string;
  sources?: SourceReference[];
}): Promise<Buffer> {
  const fonts = resolveFonts();
  const usingUnicodeFont = fonts.regular !== 'Helvetica';

  return new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 54, bottom: 58, left: 52, right: 52 },
      bufferPages: true,
      info: {
        Title: options.title,
        Author: 'ACTA Autonomous Intelligence Platform',
        Creator: 'ACTA PDF Engine',
      },
    });

    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const marginLeft = doc.page.margins.left;
    const contentWidth = doc.page.width - marginLeft - doc.page.margins.right;
    const pageBottom = () => doc.page.height - doc.page.margins.bottom - 18;

    const ensureSpace = (minHeight: number) => {
      if (doc.y + minHeight > pageBottom()) {
        doc.addPage();
      }
    };

    drawHeaderBanner(doc, options.title, options.subtitle, fonts, usingUnicodeFont);

    const blocks = options.content.split(/(```[\s\S]*?```)/g).filter(Boolean);
    for (const block of blocks) {
      if (block.startsWith('```') && block.endsWith('```')) {
        const inner = block.slice(3, -3);
        const firstNl = inner.indexOf('\n');
        const code = (firstNl >= 0 ? inner.slice(firstNl + 1) : inner).trimEnd();
        const cleanedCode = cleanPdfText(code, usingUnicodeFont);

        doc.font(fonts.mono).fontSize(8.5);
        const codeHeight = doc.heightOfString(cleanedCode, { width: contentWidth - 20 }) + 18;
        ensureSpace(Math.min(codeHeight, 160));

        const boxTop = doc.y;
        doc
          .save()
          .roundedRect(marginLeft, boxTop, contentWidth, Math.min(codeHeight, pageBottom() - boxTop), 6)
          .fill('#F1F5F9')
          .restore();

        doc
          .font(fonts.mono)
          .fontSize(8.5)
          .fillColor('#0F172A')
          .text(cleanedCode, marginLeft + 10, boxTop + 9, {
            width: contentWidth - 20,
            lineGap: 2.5,
          });
        doc.moveDown(0.7);
        continue;
      }

      const lines = block.split('\n');
      let i = 0;

      while (i < lines.length) {
        const trimmed = lines[i].trim();
        if (!trimmed || trimmed === '---' || trimmed === '***') {
          if (trimmed === '---' || trimmed === '***') {
            ensureSpace(14);
            doc
              .moveTo(marginLeft, doc.y + 4)
              .lineTo(marginLeft + contentWidth, doc.y + 4)
              .lineWidth(0.5)
              .strokeColor('#E2E8F0')
              .stroke();
            doc.moveDown(0.5);
          }
          i += 1;
          continue;
        }

        if (trimmed.startsWith('### ')) {
          ensureSpace(28);
          doc.moveDown(0.35);
          const headingText = cleanPdfText(
            stripInlineMarkdown(trimmed.slice(4)).plain,
            usingUnicodeFont,
          );
          doc
            .font(fonts.bold)
            .fontSize(12)
            .fillColor('#1E3A8A')
            .text(headingText, marginLeft, doc.y, { width: contentWidth });
          doc.moveDown(0.25);
          i += 1;
          continue;
        }

        if (trimmed.startsWith('## ')) {
          ensureSpace(34);
          doc.moveDown(0.45);
          const headingText = cleanPdfText(
            stripInlineMarkdown(trimmed.slice(3)).plain,
            usingUnicodeFont,
          );
          doc
            .font(fonts.bold)
            .fontSize(13.5)
            .fillColor('#0F172A')
            .text(headingText, marginLeft, doc.y, { width: contentWidth });
          doc.moveDown(0.25);
          i += 1;
          continue;
        }

        if (trimmed.startsWith('# ')) {
          ensureSpace(40);
          doc.moveDown(0.5);
          const headingText = cleanPdfText(
            stripInlineMarkdown(trimmed.slice(2)).plain,
            usingUnicodeFont,
          );
          doc
            .font(fonts.bold)
            .fontSize(15.5)
            .fillColor('#0F172A')
            .text(headingText, marginLeft, doc.y, { width: contentWidth });
          doc.moveDown(0.3);
          i += 1;
          continue;
        }

        if (
          trimmed.startsWith('|') &&
          i + 1 < lines.length &&
          lines[i + 1].trim().startsWith('|')
        ) {
          const tableLines: string[] = [];
          while (i < lines.length && lines[i].trim().startsWith('|')) {
            tableLines.push(lines[i].trim());
            i += 1;
          }
          const parseRow = (row: string) =>
            row
              .split('|')
              .slice(1, -1)
              .map((c) => cleanPdfText(stripInlineMarkdown(c.trim()).plain, usingUnicodeFont));

          const headers = parseRow(tableLines[0]);
          const bodyRows = tableLines.slice(2).map(parseRow);
          const colCount = Math.max(1, headers.length);
          const colWidth = contentWidth / colCount;

          const drawRow = (cells: string[], isHeader: boolean, rowIdx: number) => {
            doc.font(isHeader ? fonts.bold : fonts.regular).fontSize(9);
            let maxCellH = 20;
            for (const cell of cells) {
              const h = doc.heightOfString(cell || '-', { width: colWidth - 10 }) + 10;
              if (h > maxCellH) maxCellH = h;
            }
            ensureSpace(maxCellH + 4);
            const rowTop = doc.y;
            doc
              .save()
              .rect(marginLeft, rowTop, contentWidth, maxCellH)
              .fill(isHeader ? '#0F172A' : rowIdx % 2 === 0 ? '#F8FAFC' : '#FFFFFF')
              .restore();
            doc
              .save()
              .rect(marginLeft, rowTop, contentWidth, maxCellH)
              .lineWidth(0.4)
              .strokeColor('#CBD5E1')
              .stroke()
              .restore();

            cells.forEach((cell, cIdx) => {
              doc
                .font(isHeader ? fonts.bold : fonts.regular)
                .fontSize(9)
                .fillColor(isHeader ? '#FFFFFF' : '#1E293B')
                .text(cell || '-', marginLeft + cIdx * colWidth + 5, rowTop + 5, {
                  width: colWidth - 10,
                });
            });
            doc.y = rowTop + maxCellH;
          };

          drawRow(headers, true, -1);
          bodyRows.forEach((r, rIdx) => drawRow(r, false, rIdx));
          doc.moveDown(0.5);
          continue;
        }

        if (/^[-*]\s+/.test(trimmed)) {
          ensureSpace(22);
          const itemText = trimmed.replace(/^[-*]\s+/, '');
          const bulletY = doc.y;
          doc
            .font(fonts.bold)
            .fontSize(10.5)
            .fillColor('#2563EB')
            .text('•', marginLeft + 4, bulletY);
          doc.y = bulletY;
          renderInlineParagraph(doc, itemText, fonts, usingUnicodeFont, {
            x: marginLeft + 18,
            width: contentWidth - 18,
          });
          i += 1;
          continue;
        }

        const orderedMatch = /^(\d+)\.\s+(.*)$/.exec(trimmed);
        if (orderedMatch) {
          ensureSpace(22);
          const numY = doc.y;
          doc
            .font(fonts.bold)
            .fontSize(10)
            .fillColor('#2563EB')
            .text(`${orderedMatch[1]}.`, marginLeft + 2, numY);
          doc.y = numY;
          renderInlineParagraph(doc, orderedMatch[2], fonts, usingUnicodeFont, {
            x: marginLeft + 22,
            width: contentWidth - 22,
          });
          i += 1;
          continue;
        }

        ensureSpace(24);
        renderInlineParagraph(doc, trimmed, fonts, usingUnicodeFont, {
          x: marginLeft,
          width: contentWidth,
        });
        i += 1;
      }
    }

    if (options.sources && options.sources.length > 0) {
      ensureSpace(50);
      doc.moveDown(0.5);
      doc
        .font(fonts.bold)
        .fontSize(13)
        .fillColor('#0F172A')
        .text('Verified Sources & References', marginLeft, doc.y, { width: contentWidth });
      doc.moveDown(0.3);

      options.sources.forEach((src, idx) => {
        ensureSpace(24);
        const titleClean = cleanPdfText(src.title || src.uri, usingUnicodeFont);
        doc
          .font(fonts.regular)
          .fontSize(9.5)
          .fillColor('#2563EB')
          .text(`${idx + 1}. ${titleClean}`, marginLeft + 8, doc.y, {
            width: contentWidth - 8,
            link: src.uri,
            underline: true,
          });
        doc
          .font(fonts.mono)
          .fontSize(8)
          .fillColor('#64748B')
          .text(cleanPdfText(src.uri, usingUnicodeFont), marginLeft + 20, doc.y, {
            width: contentWidth - 20,
            underline: false,
            link: undefined,
          });
        doc.moveDown(0.25);
      });
    }

    const range = doc.bufferedPageRange();
    for (let pageIdx = 0; pageIdx < range.count; pageIdx += 1) {
      doc.switchToPage(range.start + pageIdx);
      const footerY = doc.page.height - 34;
      doc
        .save()
        .moveTo(marginLeft, footerY - 6)
        .lineTo(marginLeft + contentWidth, footerY - 6)
        .lineWidth(0.5)
        .strokeColor('#E2E8F0')
        .stroke()
        .font(fonts.regular)
        .fontSize(8)
        .fillColor('#64748B')
        .text(
          `ACTA Autonomous Intelligence Platform  ·  Page ${pageIdx + 1} of ${range.count}`,
          marginLeft,
          footerY,
          { width: contentWidth, align: 'center' },
        )
        .restore();
    }

    doc.end();
  });
}

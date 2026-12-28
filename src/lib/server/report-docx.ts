import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Header,
  HeightRule,
  ImageRun,
  LevelFormat,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
  type IBorderOptions,
  type ParagraphChild,
} from "docx";
import { FIRM, SIGNATURE_FONT_WORD } from "@/lib/firm";
import { buildLetterModel, type LetterAppendix, type LetterModel } from "@/lib/report-letter";
import type { ReportOptions } from "@/lib/report-options";
import type { LetterNarrative } from "@/lib/report-schema";
import type { ReportData } from "@/lib/types";

/**
 * Builds the proposal letter as a Word document that mirrors the on-screen / printed page: the same text (from
 * buildLetterModel), the letterhead repeating on every page, the gold rule, numbered bold section headings with
 * bulleted points, the shaded baby-shelf note, the signature block, the optional supporting-data page and the
 * sources and disclaimer. Sizes are the page's CSS pixels converted to Word units (1 px = 0.75 pt = 15 twips).
 */

const FONT = "Calibri"; // the page uses Source Sans 3; Calibri is the closest face that ships with Word
const TEXT = "0F172A";
const MUTED = "64748B";
const LINE = "E2E8F0";
const hex = (c: string) => c.replace("#", "").toUpperCase();
const px = (n: number) => Math.round(n * 15); // CSS px → twips

const PAGE = { width: 12240, height: 15840, left: 1224, right: 1224, top: 1000, bottom: 860 }; // US Letter, 0.85" sides
const CONTENT_WIDTH = PAGE.width - PAGE.left - PAGE.right;

/** Text with **bold** markers → runs. `boldPhrases` are also bold wherever they appear. */
function runs(text: string, base: { size: number; color?: string; bold?: boolean; allCaps?: boolean }, boldPhrases: string[] = []): TextRun[] {
  const out: TextRun[] = [];
  const parts = text.replace(/\s+/g, " ").split("**");
  const phraseRe = boldPhrases.length ? new RegExp(`(${boldPhrases.map((b) => b.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`) : null;
  parts.forEach((part, i) => {
    if (!part) return;
    const bold = !!base.bold || i % 2 === 1;
    const pieces = phraseRe ? part.split(phraseRe) : [part];
    for (const piece of pieces) {
      if (!piece) continue;
      out.push(new TextRun({ text: piece, font: FONT, size: base.size, color: base.color ?? TEXT, bold: bold || boldPhrases.includes(piece), allCaps: base.allCaps }));
    }
  });
  return out;
}

const NO_BORDER: IBorderOptions = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const NO_BORDERS = { top: NO_BORDER, bottom: NO_BORDER, left: NO_BORDER, right: NO_BORDER };

function pngSize(png: Buffer): { w: number; h: number } {
  return { w: png.readUInt32BE(16), h: png.readUInt32BE(20) };
}

function appendixChildren(a: LetterAppendix, m: LetterModel, small: number, leading: number): (Paragraph | Table)[] {
  const brand = hex(m.theme.brand);
  const accent = hex(m.theme.accent);
  const out: (Paragraph | Table)[] = [];
  const heading = (text: string) =>
    new Paragraph({
      spacing: { before: px(16), after: px(4), line: leading },
      keepNext: true,
      children: [new TextRun({ text, font: FONT, size: 17, bold: true, allCaps: true, color: accent, characterSpacing: 15 })],
    });

  out.push(
    new Paragraph({
      pageBreakBefore: true,
      spacing: { before: 0, after: px(12) },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: accent, space: 3 } },
      children: [new TextRun({ text: "Supporting data", font: FONT, size: 27, bold: true, color: brand })],
    }),
  );

  if (a.stats) {
    // Four tiles across with small gaps between them: a table of tile cells and narrow spacer cells.
    const gap = 150;
    const tile = Math.floor((CONTENT_WIDTH - gap * 3) / 4);
    const widths = [tile, gap, tile, gap, tile, gap, CONTENT_WIDTH - tile * 3 - gap * 3];
    const tileCell = (item: [string, string, string?] | undefined, w: number) =>
      new TableCell({
        width: { size: w, type: WidthType.DXA },
        margins: { top: px(8), bottom: px(8), left: px(10), right: px(10) },
        borders: item
          ? {
              top: { style: BorderStyle.SINGLE, size: 24, color: brand },
              bottom: { style: BorderStyle.SINGLE, size: 6, color: LINE },
              left: { style: BorderStyle.SINGLE, size: 6, color: LINE },
              right: { style: BorderStyle.SINGLE, size: 6, color: LINE },
            }
          : NO_BORDERS,
        children: item
          ? [
              new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: item[0], font: FONT, size: 15, bold: true, allCaps: true, color: MUTED, characterSpacing: 10 })] }),
              new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: item[1], font: FONT, size: 27, bold: true, color: brand })] }),
              ...(item[2] ? [new Paragraph({ spacing: { after: 0 }, children: [new TextRun({ text: item[2], font: FONT, size: 15, color: "94A3B8" })] })] : []),
            ]
          : [new Paragraph({ spacing: { after: 0 }, children: [] })],
      });
    const gapCell = (w: number) => new TableCell({ width: { size: w, type: WidthType.DXA }, borders: NO_BORDERS, children: [new Paragraph({ spacing: { after: 0 }, children: [] })] });
    const rowOf = (items: ([string, string, string?] | undefined)[]) =>
      new TableRow({
        cantSplit: true,
        children: [tileCell(items[0], widths[0]), gapCell(widths[1]), tileCell(items[1], widths[2]), gapCell(widths[3]), tileCell(items[2], widths[4]), gapCell(widths[5]), tileCell(items[3], widths[6])],
      });
    const spacer = new TableRow({
      height: { value: px(12), rule: HeightRule.EXACT },
      children: widths.map((w) => new TableCell({ width: { size: w, type: WidthType.DXA }, borders: NO_BORDERS, children: [new Paragraph({ spacing: { after: 0, line: 20, lineRule: "exact" }, children: [] })] })),
    });
    const rows: TableRow[] = [];
    for (let i = 0; i < a.stats.length; i += 4) {
      if (i > 0) rows.push(spacer);
      rows.push(rowOf([a.stats[i], a.stats[i + 1], a.stats[i + 2], a.stats[i + 3]]));
    }
    out.push(new Table({ width: { size: CONTENT_WIDTH, type: WidthType.DXA }, columnWidths: widths, layout: TableLayoutType.FIXED, borders: { ...NO_BORDERS, insideHorizontal: NO_BORDER, insideVertical: NO_BORDER }, rows }));
    out.push(new Paragraph({ spacing: { after: px(8) }, children: [] }));
  }

  if (a.financials) {
    out.push(heading("Annual financials (USD)"));
    const labelW = 2700;
    const yearW = Math.floor((CONTENT_WIDTH - labelW) / a.financials.years.length);
    const widths = [labelW, ...a.financials.years.map((_, i, arr) => (i === arr.length - 1 ? CONTENT_WIDTH - labelW - yearW * (arr.length - 1) : yearW))];
    const cell = (text: string, w: number, o: { right?: boolean; head?: boolean }) =>
      new TableCell({
        width: { size: w, type: WidthType.DXA },
        margins: { top: px(4), bottom: px(4), left: 0, right: 0 },
        borders: { ...NO_BORDERS, bottom: o.head ? { style: BorderStyle.SINGLE, size: 12, color: brand } : { style: BorderStyle.SINGLE, size: 4, color: LINE } },
        children: [
          new Paragraph({
            alignment: o.right ? AlignmentType.RIGHT : AlignmentType.LEFT,
            spacing: { after: 0, line: leading },
            children: [new TextRun({ text, font: FONT, size: small, bold: !!o.head, color: o.head ? brand : TEXT })],
          }),
        ],
      });
    out.push(
      new Table({
        width: { size: CONTENT_WIDTH, type: WidthType.DXA },
        columnWidths: widths,
        layout: TableLayoutType.FIXED,
        borders: { ...NO_BORDERS, insideHorizontal: NO_BORDER, insideVertical: NO_BORDER },
        rows: [
          new TableRow({ tableHeader: true, children: [cell("Fiscal year ended", widths[0], { head: true }), ...a.financials.years.map((y, i) => cell(y, widths[i + 1], { head: true, right: true }))] }),
          ...a.financials.rows.map(
            (r) => new TableRow({ cantSplit: true, children: [cell(r.label, widths[0], {}), ...r.values.map((v, i) => cell(v, widths[i + 1], { right: true }))] }),
          ),
        ],
      }),
    );
    out.push(
      new Paragraph({
        spacing: { before: px(4), after: 0, line: leading },
        children: [new TextRun({ text: "Source: XBRL data in the company's annual reports. A dash means the company did not report that item.", font: FONT, size: 18, color: MUTED })],
      }),
    );
  }

  if (a.offerings) {
    out.push(heading("Recent registration & prospectus filings"));
    const half = Math.floor(CONTENT_WIDTH / 2);
    const rows: TableRow[] = [];
    for (let i = 0; i < a.offerings.length; i += 2) {
      const mk = (f?: { form: string; date: string; url: string }, w = half) =>
        new TableCell({
          width: { size: w, type: WidthType.DXA },
          borders: NO_BORDERS,
          margins: { top: 20, bottom: 20, left: 0, right: px(12) },
          children: [
            new Paragraph({
              spacing: { after: 0, line: leading },
              children: f
                ? [
                    new ExternalHyperlink({ link: f.url, children: [new TextRun({ text: f.form, font: FONT, size: small, color: brand, underline: { type: UnderlineType.SINGLE } })] }),
                    new TextRun({ text: ` · ${f.date}`, font: FONT, size: small, color: TEXT }),
                  ]
                : [],
            }),
          ],
        });
      rows.push(new TableRow({ cantSplit: true, children: [mk(a.offerings[i]), mk(a.offerings[i + 1], CONTENT_WIDTH - half)] }));
    }
    out.push(new Table({ width: { size: CONTENT_WIDTH, type: WidthType.DXA }, columnWidths: [half, CONTENT_WIDTH - half], layout: TableLayoutType.FIXED, borders: { ...NO_BORDERS, insideHorizontal: NO_BORDER, insideVertical: NO_BORDER }, rows }));
  }
  return out;
}

export async function buildReportDocx(input: {
  data: ReportData;
  narrative: LetterNarrative;
  options: ReportOptions;
  logo: Buffer | null;
}): Promise<Buffer> {
  const m = buildLetterModel(input.data, input.narrative, input.options);
  const brand = hex(m.theme.brand);
  const accent = hex(m.theme.accent);
  // The page is 14px (comfortable) or 13px (compact) with 1.625 / 1.375 line height; Word's "multiple" is of the font's own line height (~1.22), so scale to match.
  const base = m.compact ? 20 : 21;
  const small = 20; // the 13px blocks (address line, baby-shelf note, tables)
  const leading = m.compact ? 258 : 300;
  const body = { size: base };

  const children: (Paragraph | Table)[] = [];

  // Address, contact line, gold rule.
  children.push(
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 0, line: leading }, children: [new TextRun({ text: FIRM.addressLine, font: FONT, size: small, color: TEXT })] }),
    new Paragraph({
      alignment: AlignmentType.CENTER,
      spacing: { before: px(8), after: px(24), line: leading },
      children: [
        new ExternalHyperlink({ link: `mailto:${FIRM.email}`, children: [new TextRun({ text: FIRM.email, font: FONT, size: small, color: brand, underline: { type: UnderlineType.SINGLE } })] }),
        new TextRun({ text: `, ${FIRM.phone}`, font: FONT, size: small, color: TEXT }),
      ],
    }),
    new Paragraph({ spacing: { before: 0, after: px(16), line: 20, lineRule: "exact" }, border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: accent, space: 0 } }, children: [] }),
  );

  const para = (text: string, o: { after?: number; before?: number; bold?: string[]; keepNext?: boolean } = {}) =>
    new Paragraph({ spacing: { before: o.before ?? 0, after: o.after ?? px(12), line: leading }, keepNext: o.keepNext, children: runs(text, body, o.bold) });

  children.push(para(m.date, { after: px(16) }));
  m.recipientLines.forEach((line, i) => children.push(para(line, { after: i === m.recipientLines.length - 1 ? px(16) : 0 })));
  children.push(
    new Paragraph({
      spacing: { after: px(16), line: leading },
      children: [new TextRun({ text: "Subject: ", font: FONT, size: base, bold: true, color: TEXT }), ...runs(m.subject, body)],
    }),
  );
  children.push(para(m.salutation, { after: px(12) }));
  for (const p of m.intro) children.push(para(p.text, { bold: p.boldPhrases }));

  m.sections.forEach((s, si) => {
    children.push(
      new Paragraph({
        keepNext: true,
        spacing: { before: px(16), after: px(6), line: leading },
        children: [new TextRun({ text: `${si + 1}. `, font: FONT, size: base, bold: true, color: TEXT }), ...runs(s.heading, { ...body, bold: true })],
      }),
    );
    s.bullets.forEach((b, bi) => {
      const last = bi === s.bullets.length - 1;
      children.push(
        new Paragraph({
          numbering: { reference: "bullets", level: 0 },
          spacing: { after: last ? px(12) : px(6), line: leading },
          children: [...runs(b.label, { ...body, bold: true }), new TextRun({ text: " ", font: FONT, size: base }), ...runs(b.text, body)],
        }),
      );
    });
    if (s.note) {
      children.push(
        new Paragraph({
          spacing: { before: 0, after: px(12), line: leading },
          indent: { left: px(8), right: px(8) },
          shading: { type: ShadingType.CLEAR, color: "auto", fill: "F8FAFC" },
          border: { left: { style: BorderStyle.SINGLE, size: 24, color: accent, space: 6 } },
          children: runs(s.note, { size: small }),
        }),
      );
    }
  });

  children.push(
    new Paragraph({ keepNext: true, spacing: { before: px(16), after: px(4), line: leading }, children: runs(m.nextStepsHeading, { ...body, bold: true }) }),
  );
  m.closingParagraphs.forEach((t) => children.push(para(t)));

  children.push(
    new Paragraph({ keepNext: true, keepLines: true, spacing: { before: px(16), after: m.signature.script ? 0 : px(44), line: leading }, children: runs(m.signature.sincerely, body) }),
    ...(m.signature.script
      ? [
          // Typed script signature in the space above the name.
          new Paragraph({
            keepNext: true,
            keepLines: true,
            spacing: { before: px(4), after: px(8), line: px(40), lineRule: "exact" },
            children: [new TextRun({ text: m.signature.script, font: SIGNATURE_FONT_WORD, size: 56, color: brand })],
          }),
        ]
      : []),
    new Paragraph({ keepNext: true, keepLines: true, spacing: { after: 0, line: leading }, children: runs(m.signature.name, { ...body, bold: true }) }),
    new Paragraph({ spacing: { after: 0, line: leading }, children: runs(m.signature.title, body) }),
    ...(m.signature.email
      ? [
          new Paragraph({
            spacing: { after: 0, line: leading },
            children: [new ExternalHyperlink({ link: `mailto:${m.signature.email}`, children: [new TextRun({ text: m.signature.email, font: FONT, size: base, color: brand, underline: { type: UnderlineType.SINGLE } })] })],
          }),
        ]
      : []),
  );

  if (m.appendix) children.push(...appendixChildren(m.appendix, m, small, leading));

  // Sources and disclaimer, small and grey under a thin rule (the page's footer block).
  const fine = { size: 16, color: MUTED };
  const sourceChildren: ParagraphChild[] =
    "text" in m.sources
      ? runs(m.sources.text, fine)
      : [
          new TextRun({ text: "Sources: ", font: FONT, ...fine }),
          ...m.sources.items.flatMap((s, i): ParagraphChild[] => [
            ...(i > 0 ? [new TextRun({ text: "; ", font: FONT, ...fine })] : []),
            new ExternalHyperlink({ link: s.url, children: [new TextRun({ text: s.label, font: FONT, ...fine, underline: { type: UnderlineType.SINGLE } })] }),
            ...(s.partial ? [new TextRun({ text: " (partial)", font: FONT, ...fine })] : []),
          ]),
          new TextRun({ text: `; Yahoo Finance market data as of ${m.sources.marketDataAsOf}.`, font: FONT, ...fine }),
        ];
  children.push(
    new Paragraph({
      spacing: { before: px(24), after: 0, line: 240 },
      border: { top: { style: BorderStyle.SINGLE, size: 6, color: LINE, space: 9 } },
      children: sourceChildren,
    }),
    new Paragraph({ spacing: { before: px(4), after: 0, line: 240 }, children: runs(m.disclaimer, fine) }),
  );

  // Letterhead logo, repeated at the top of every page like the printed page.
  const logoRuns: ParagraphChild[] = [];
  if (input.logo) {
    const { w, h } = pngSize(input.logo);
    const height = 88;
    logoRuns.push(
      new ImageRun({
        type: "png",
        data: input.logo,
        transformation: { width: Math.round((height * w) / h), height },
        altText: { title: FIRM.name, description: `${FIRM.name} letterhead`, name: "logo" },
      }),
    );
  }

  const doc = new Document({
    creator: FIRM.name,
    title: `ATM proposal: ${input.data.company.name}`,
    description: "At-the-market offering proposal letter",
    styles: { default: { document: { run: { font: FONT, size: base, color: TEXT } } } },
    numbering: {
      config: [
        {
          reference: "bullets",
          levels: [
            {
              level: 0,
              format: LevelFormat.BULLET,
              text: "•",
              alignment: AlignmentType.LEFT,
              style: { run: { font: "Arial", color: TEXT }, paragraph: { indent: { left: px(36), hanging: px(18) } } },
            },
          ],
        },
      ],
    },
    sections: [
      {
        properties: { page: { size: { width: PAGE.width, height: PAGE.height }, margin: { top: PAGE.top, bottom: PAGE.bottom, left: PAGE.left, right: PAGE.right, header: 540 } } },
        headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: px(16) }, children: logoRuns })] }) },
        children,
      },
    ],
  });
  return Packer.toBuffer(doc);
}

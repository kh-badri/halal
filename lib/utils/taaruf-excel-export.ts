'use client';

import JSZip from 'jszip';

export interface TaarufExportSubQuestion {
  id: string;
  createdAt?: string;
  asker: 'pria' | 'wanita';
  question: string;
  answerPria?: string;
  answerWanita?: string;
  sentAtPria?: string;
  sentAtWanita?: string;
}

export interface TaarufExportCard {
  id: string;
  asker: 'pria' | 'wanita';
  question: string;
  answerPria: string;
  answerWanita: string;
  sentAtPria?: string;
  sentAtWanita?: string;
  subQuestions?: TaarufExportSubQuestion[];
  note: string;
  status: 'belum' | 'dibahas' | 'sepakat' | 'ulang' | 'pertimbangan';
  principle: boolean;
  category?: string;
  sessionDate?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface TaarufExcelExportInput {
  cards: TaarufExportCard[];
  priaName: string;
  wanitaName: string;
}

const STATUS_LABELS: Record<string, string> = {
  belum: 'Belum Dibahas',
  dibahas: 'Sedang Dibahas',
  pertimbangan: 'Dipertimbangkan',
  sepakat: 'Sepakat',
  ulang: 'Perlu Bahas Ulang',
};

function sanitizeXmlText(val: unknown): string {
  const raw = String(val ?? '');
  return raw
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    // Strip XML 1.0 disallowed control characters while keeping \t (0x09) and \n (0x0A)
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeXmlAttr(val: unknown): string {
  return sanitizeXmlText(val).replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function colIndexToLetter(index: number): string {
  let letter = '';
  let n = index;
  while (n >= 0) {
    letter = String.fromCharCode((n % 26) + 65) + letter;
    n = Math.floor(n / 26) - 1;
  }
  return letter;
}

function formatDateId(dateStr?: string): string {
  if (!dateStr) return '-';
  try {
    const clean = dateStr.slice(0, 10);
    const parts = clean.split('-');
    if (parts.length === 3) {
      const d = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10));
      if (!Number.isNaN(d.getTime())) {
        return d.toLocaleDateString('id-ID', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
      }
    }
    return dateStr;
  } catch {
    return dateStr;
  }
}

function formatDateTimeId(isoStr?: string): string {
  if (!isoStr) return '-';
  try {
    const d = new Date(isoStr);
    if (Number.isNaN(d.getTime())) return isoStr;
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return isoStr;
  }
}

function toLocalYmd(dateStr?: string, fallbackYmd = ''): string {
  if (!dateStr) return fallbackYmd;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr;
  try {
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return fallbackYmd || dateStr.slice(0, 10);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  } catch {
    return fallbackYmd || dateStr.slice(0, 10);
  }
}

interface CellSpec {
  value: string;
  styleIndex: number;
}

interface RowSpec {
  cells: CellSpec[];
  height?: number;
}

function estimateRowHeight(cells: CellSpec[], colWidths: number[], minHeight = 22): number {
  let maxLines = 1;
  cells.forEach((cell, idx) => {
    const width = Math.max(8, (colWidths[idx] || 18) - 3);
    const lines = String(cell.value ?? '').split('\n');
    let wrappedCount = 0;
    for (const line of lines) {
      wrappedCount += Math.max(1, Math.ceil(line.length / width));
    }
    if (wrappedCount > maxLines) {
      maxLines = wrappedCount;
    }
  });
  return Math.max(minHeight, Math.min(320, maxLines * 15 + 10));
}

function buildWorksheetXml(options: {
  rows: RowSpec[];
  colWidths: number[];
  merges?: string[];
  freezeRowCount?: number;
}): string {
  const { rows, colWidths, merges = [], freezeRowCount = 0 } = options;

  const sheetViewsXml =
    freezeRowCount > 0
      ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${freezeRowCount}" topLeftCell="A${freezeRowCount + 1}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`
      : `<sheetViews><sheetView workbookViewId="0"/></sheetViews>`;

  const colsXml = `<cols>${colWidths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
    )
    .join('')}</cols>`;

  const rowsXml = rows
    .map((row, rIdx) => {
      const rowNum = rIdx + 1;
      const height = row.height ?? estimateRowHeight(row.cells, colWidths);
      const cellsXml = row.cells
        .map((cell, cIdx) => {
          const ref = `${colIndexToLetter(cIdx)}${rowNum}`;
          const text = sanitizeXmlText(cell.value);
          return `<c r="${ref}" t="inlineStr" s="${cell.styleIndex}"><is><t xml:space="preserve">${text}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}" ht="${height}" customHeight="1">${cellsXml}</row>`;
    })
    .join('');

  const mergesXml =
    merges.length > 0
      ? `<mergeCells count="${merges.length}">${merges
          .map((m) => `<mergeCell ref="${escapeXmlAttr(m)}"/>`)
          .join('')}</mergeCells>`
      : '';

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
    sheetViewsXml +
    `<sheetFormatPr defaultRowHeight="20"/>` +
    colsXml +
    `<sheetData>${rowsXml}</sheetData>` +
    mergesXml +
    `<pageMargins left="0.5" right="0.5" top="0.7" bottom="0.7" header="0.3" footer="0.3"/>` +
    `</worksheet>`;
}

function buildStylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="0"/>
  <fonts count="5">
    <font><sz val="11"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="14"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF1E3A8A"/><name val="Calibri"/></font>
    <font><i/><sz val="10"/><color rgb="FF475569"/><name val="Calibri"/></font>
  </fonts>
  <fills count="7">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF1D4ED8"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFEFF6FF"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEFCE8"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFECFDF5"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="9">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1">
      <alignment vertical="top" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="center" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment vertical="top" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="3" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment vertical="top" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment vertical="top" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="3" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="top" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1">
      <alignment horizontal="center" vertical="top" wrapText="1"/>
    </xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1">
      <alignment vertical="center"/>
    </xf>
    <xf numFmtId="0" fontId="3" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">
      <alignment vertical="top" wrapText="1"/>
    </xf>
  </cellXfs>
  <cellStyles count="1">
    <cellStyle name="Normal" xfId="0" builtinId="0"/>
  </cellStyles>
  <dxfs count="0"/>
  <tableStyles count="0"/>
</styleSheet>`;
}

/**
 * Generates an authentic Office Open XML (.xlsx) workbook containing all Ta'aruf Q&A
 * conversations chronologically from start to finish (including sanggahan & responses).
 */
export async function generateTaarufExcelBlob({
  cards,
  priaName,
  wanitaName,
}: TaarufExcelExportInput): Promise<{ blob: Blob; filename: string }> {
  const priaDisplay = (priaName || 'Calon Pria').trim();
  const wanitaDisplay = (wanitaName || 'Calon Perempuan').trim();

  // Sort chronologically from earliest to latest ("dari awal sampai akhir")
  const sortedCards = [...cards].sort((a, b) => {
    const da = toLocalYmd(a.sessionDate || a.createdAt, '0000-00-00');
    const db = toLocalYmd(b.sessionDate || b.createdAt, '0000-00-00');
    if (da !== db) return da.localeCompare(db);
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
  });

  const firstSessionYmd =
    sortedCards.length > 0
      ? toLocalYmd(sortedCards[0].sessionDate || sortedCards[0].createdAt)
      : '';
  const lastSessionYmd =
    sortedCards.length > 0
      ? toLocalYmd(
          sortedCards[sortedCards.length - 1].sessionDate ||
            sortedCards[sortedCards.length - 1].createdAt
        )
      : '';

  const periodeText =
    firstSessionYmd && lastSessionYmd
      ? firstSessionYmd === lastSessionYmd
        ? formatDateId(firstSessionYmd)
        : `${formatDateId(firstSessionYmd)} s/d ${formatDateId(lastSessionYmd)}`
      : '-';

  const now = new Date();
  const exportTimeText = now.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  // =========================================================================
  // SHEET 1: Percakapan Ta'aruf (Chronological Full Thread)
  // =========================================================================
  const colWidths1 = [8, 17, 19, 23, 24, 22, 46, 42, 42, 36, 15, 20];
  const headers1 = [
    'No',
    'Tanggal Sesi',
    'Waktu Dibuat',
    'Tipe Pesan',
    'Penanya',
    'Kategori / Topik',
    'Pertanyaan / Sanggahan',
    `Jawaban ${priaDisplay}`,
    `Jawaban ${wanitaDisplay}`,
    'Kesimpulan / Catatan Bersama',
    'Prinsip',
    'Status Kesepakatan',
  ];

  const rows1: RowSpec[] = [
    {
      height: 28,
      cells: headers1.map((_, idx) => ({
        value:
          idx === 0
            ? "REKAP PERCAKAPAN TANYA JAWAB TA'ARUF — ROAD TO HALAL"
            : '',
        styleIndex: 7,
      })),
    },
    {
      height: 22,
      cells: headers1.map((_, idx) => ({
        value:
          idx === 0
            ? `Calon Pria: ${priaDisplay}   |   Calon Perempuan: ${wanitaDisplay}   |   Periode: ${periodeText}   |   Diekspor: ${exportTimeText}`
            : '',
        styleIndex: 0,
      })),
    },
    {
      height: 10,
      cells: headers1.map(() => ({ value: '', styleIndex: 0 })),
    },
    {
      height: 28,
      cells: headers1.map((h) => ({ value: h, styleIndex: 1 })),
    },
  ];

  let totalSubCount = 0;

  sortedCards.forEach((card, idx) => {
    const qNo = idx + 1;
    const sessionYmd = toLocalYmd(card.sessionDate || card.createdAt);
    const askerLabel =
      card.asker === 'pria'
        ? `Calon Pria (${priaDisplay})`
        : `Calon Perempuan (${wanitaDisplay})`;
    const statusLabel = STATUS_LABELS[card.status] || card.status || 'Belum Dibahas';

    rows1.push({
      cells: [
        { value: String(qNo), styleIndex: 6 },
        { value: formatDateId(sessionYmd), styleIndex: 6 },
        { value: formatDateTimeId(card.createdAt), styleIndex: 6 },
        { value: 'Pertanyaan Utama', styleIndex: 3 },
        { value: askerLabel, styleIndex: 2 },
        { value: card.category || 'Umum', styleIndex: 2 },
        { value: card.question || '', styleIndex: 3 },
        { value: card.answerPria?.trim() || '-', styleIndex: 2 },
        { value: card.answerWanita?.trim() || '-', styleIndex: 2 },
        { value: card.note?.trim() || '-', styleIndex: 2 },
        { value: card.principle ? 'Ya (Prinsip)' : 'Tidak', styleIndex: 6 },
        {
          value: statusLabel,
          styleIndex: card.status === 'sepakat' ? 5 : 6,
        },
      ],
    });

    const sortedSubs = [...(card.subQuestions || [])].sort((a, b) => {
      const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return (Number.isNaN(ta) ? 0 : ta) - (Number.isNaN(tb) ? 0 : tb);
    });

    sortedSubs.forEach((sub, sIdx) => {
      totalSubCount++;
      const subNo = `${qNo}.${sIdx + 1}`;
      const subYmd = toLocalYmd(sub.createdAt, sessionYmd);
      const subAskerLabel =
        sub.asker === 'pria'
          ? `Calon Pria (${priaDisplay})`
          : `Calon Perempuan (${wanitaDisplay})`;

      rows1.push({
        cells: [
          { value: subNo, styleIndex: 4 },
          { value: formatDateId(subYmd), styleIndex: 4 },
          { value: formatDateTimeId(sub.createdAt), styleIndex: 4 },
          { value: `↳ Sanggahan #${sIdx + 1}`, styleIndex: 4 },
          { value: subAskerLabel, styleIndex: 4 },
          { value: card.category || 'Umum', styleIndex: 4 },
          { value: `↳ ${sub.question || ''}`, styleIndex: 4 },
          { value: sub.answerPria?.trim() || '-', styleIndex: 4 },
          { value: sub.answerWanita?.trim() || '-', styleIndex: 4 },
          { value: '-', styleIndex: 4 },
          { value: '-', styleIndex: 4 },
          { value: '-', styleIndex: 4 },
        ],
      });
    });
  });

  const sheet1Xml = buildWorksheetXml({
    rows: rows1,
    colWidths: colWidths1,
    merges: ['A1:L1', 'A2:L2'],
    freezeRowCount: 4,
  });

  // =========================================================================
  // SHEET 2: Ringkasan Statistik Ta'aruf
  // =========================================================================
  const totalMain = sortedCards.length;
  const agreedCount = sortedCards.filter((c) => c.status === 'sepakat').length;
  const discussedCount = sortedCards.filter((c) => c.status === 'dibahas').length;
  const considerationCount = sortedCards.filter((c) => c.status === 'pertimbangan').length;
  const rediscussCount = sortedCards.filter((c) => c.status === 'ulang').length;
  const unhandledCount = sortedCards.filter((c) => c.status === 'belum').length;
  const principleCount = sortedCards.filter((c) => c.principle).length;
  const principleAgreedCount = sortedCards.filter((c) => c.principle && c.status === 'sepakat').length;
  const agreedPercent = totalMain > 0 ? Math.round((agreedCount / totalMain) * 100) : 0;

  const summaryItems: Array<[string, string, number?]> = [
    ['Calon Pria', priaDisplay],
    ['Calon Perempuan', wanitaDisplay],
    ['Periode Percakapan', periodeText],
    ['Waktu Ekspor', exportTimeText],
    ['Total Pertanyaan Utama', `${totalMain} pertanyaan`],
    ['Total Sanggahan / Sub-Pertanyaan', `${totalSubCount} sanggahan`],
    ['Total Poin Diskusi Keseluruhan', `${totalMain + totalSubCount} item`],
    ['Status: Sepakat', `${agreedCount} dari ${totalMain} (${agreedPercent}%)`, 5],
    ['Status: Sedang Dibahas', `${discussedCount}`],
    ['Status: Dipertimbangkan', `${considerationCount}`],
    ['Status: Perlu Bahas Ulang', `${rediscussCount}`],
    ['Status: Belum Dibahas', `${unhandledCount}`],
    [
      'Pertanyaan Prinsip (Dealbreaker)',
      `${principleAgreedCount} sepakat dari ${principleCount} pertanyaan prinsip`,
    ],
  ];

  const rows2: RowSpec[] = [
    {
      height: 28,
      cells: [
        { value: "RINGKASAN PROGRES TANYA JAWAB TA'ARUF", styleIndex: 7 },
        { value: '', styleIndex: 7 },
      ],
    },
    {
      height: 10,
      cells: [
        { value: '', styleIndex: 0 },
        { value: '', styleIndex: 0 },
      ],
    },
    {
      height: 26,
      cells: [
        { value: 'Keterangan', styleIndex: 1 },
        { value: 'Nilai / Ringkasan', styleIndex: 1 },
      ],
    },
    ...summaryItems.map(([label, val, valStyle]) => ({
      height: 24,
      cells: [
        { value: label, styleIndex: 8 },
        { value: val, styleIndex: valStyle ?? 2 },
      ],
    })),
  ];

  const sheet2Xml = buildWorksheetXml({
    rows: rows2,
    colWidths: [38, 52],
    merges: ['A1:B1'],
  });

  // =========================================================================
  // Assemble .xlsx ZIP archive
  // =========================================================================
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );

  zip.file(
    'xl/_rels/workbook.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );

  zip.file(
    'xl/workbook.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Percakapan Ta&apos;aruf" sheetId="1" r:id="rId1"/>
    <sheet name="Ringkasan" sheetId="2" r:id="rId2"/>
  </sheets>
</workbook>`
  );

  zip.file('xl/styles.xml', buildStylesXml());
  zip.file('xl/worksheets/sheet1.xml', sheet1Xml);
  zip.file('xl/worksheets/sheet2.xml', sheet2Xml);

  const rawBlob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  const dateSlug = toLocalYmd(now.toISOString(), 'terkini');
  const filename = `percakapan-taaruf-${dateSlug}.xlsx`;

  return { blob: rawBlob, filename };
}

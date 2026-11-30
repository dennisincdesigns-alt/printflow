"use client";
// Client-side exports: CSV, Excel (.xlsx via ExcelJS) and PDF (jsPDF + autotable).
// Heavy libraries are imported lazily so they never bloat normal page loads.

type Cell = string | number | boolean | null | undefined;

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function downloadCsv(filename: string, headers: string[], rows: Cell[][]) {
  const esc = (v: Cell) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    // neutralise spreadsheet formula injection
    const safe = /^[=+\-@]/.test(s) && isNaN(Number(s)) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const csv = [headers, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  saveBlob(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" }), filename);
}

export interface XlsxColumn { header: string; key: string; width?: number; type?: "money" | "number" | "date" | "text" | "percent" }
export interface XlsxSheet {
  name: string;
  title?: string;
  columns: XlsxColumn[];
  rows: Record<string, Cell>[];
  /** Columns to total. Totals are written per currency when `currencyKey` is set. */
  totals?: string[];
  currencyKey?: string;
}

const MONEY_FMT: Record<string, string> = {
  USD: '"$"#,##0.00;[Red]-"$"#,##0.00',
  ZiG: '"ZiG "#,##0.00;[Red]-"ZiG "#,##0.00',
};
const moneyFmt = (cur?: string) => (cur && MONEY_FMT[cur]) || `"${cur ?? ""} "#,##0.00`;

export async function downloadXlsx(filename: string, sheets: XlsxSheet[]) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "PrintFlow";
  wb.created = new Date();

  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31), { views: [{ state: "frozen", ySplit: s.title ? 3 : 1 }] });
    let headerRow = 1;
    if (s.title) {
      ws.mergeCells(1, 1, 1, s.columns.length);
      const t = ws.getCell(1, 1);
      t.value = s.title;
      t.font = { bold: true, size: 14, color: { argb: "FF0F172A" } };
      ws.getCell(2, 1).value = `Generated ${new Date().toLocaleString("en-GB", { timeZone: "Africa/Harare" })} (Africa/Harare)`;
      ws.getCell(2, 1).font = { italic: true, size: 9, color: { argb: "FF64748B" } };
      headerRow = 3;
    }
    const hr = ws.getRow(headerRow);
    s.columns.forEach((c, i) => {
      const cell = hr.getCell(i + 1);
      cell.value = c.header;
      cell.font = { bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
      cell.alignment = { vertical: "middle", wrapText: true };
      ws.getColumn(i + 1).width = c.width ?? Math.max(12, Math.min(40, c.header.length + 4));
    });
    hr.height = 30;

    s.rows.forEach((r, idx) => {
      const row = ws.getRow(headerRow + 1 + idx);
      const cur = s.currencyKey ? String(r[s.currencyKey] ?? "") : undefined;
      s.columns.forEach((c, i) => {
        const cell = row.getCell(i + 1);
        const v = r[c.key];
        if (c.type === "money" || c.type === "number" || c.type === "percent") {
          cell.value = v === null || v === undefined || v === "" ? null : Number(v);
          cell.numFmt = c.type === "money" ? moneyFmt(cur) : c.type === "percent" ? '0.0"%"' : "#,##0.##";
        } else if (c.type === "date" && typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) {
          cell.value = new Date(`${v.slice(0, 10)}T00:00:00Z`);
          cell.numFmt = "dd mmm yyyy";
        } else {
          cell.value = v === null || v === undefined ? "" : String(v);
        }
        if (idx % 2 === 1) cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF8FAFC" } };
      });
    });

    if (s.totals?.length && s.rows.length) {
      const currencies = s.currencyKey ? [...new Set(s.rows.map((r) => String(r[s.currencyKey!] ?? "")))] : [""];
      let rIdx = headerRow + s.rows.length + 2;
      for (const cur of currencies) {
        const row = ws.getRow(rIdx++);
        row.getCell(1).value = s.currencyKey ? `TOTAL ${cur}` : "TOTAL";
        row.font = { bold: true };
        s.columns.forEach((c, i) => {
          if (!s.totals!.includes(c.key)) return;
          const subset = s.currencyKey ? s.rows.filter((r) => String(r[s.currencyKey!] ?? "") === cur) : s.rows;
          const cell = row.getCell(i + 1);
          cell.value = Math.round(subset.reduce((a, r) => a + Number(r[c.key] ?? 0), 0) * 100) / 100;
          cell.numFmt = c.type === "money" ? moneyFmt(cur || undefined) : "#,##0.##";
          cell.border = { top: { style: "thin" }, bottom: { style: "double" } };
        });
      }
    }
    ws.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow, column: s.columns.length } };
  }

  const buf = await wb.xlsx.writeBuffer();
  saveBlob(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), filename);
}

export async function downloadPdf(filename: string, opts: {
  title: string; subtitle?: string; headers: string[]; rows: Cell[][]; summary?: [string, string][]; landscape?: boolean; foot?: Cell[][];
}) {
  const { jsPDF } = await import("jspdf");
  const autoTable = (await import("jspdf-autotable")).default;
  const doc = new jsPDF({ orientation: opts.landscape === false ? "portrait" : "landscape", unit: "pt", format: "a4" });
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, w, 56, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text("PrintFlow", 32, 34);
  doc.setFontSize(9);
  doc.text("Probottlers × Giraffe", w - 32, 34, { align: "right" });
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(14);
  doc.text(opts.title, 32, 84);
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text(`${opts.subtitle ? opts.subtitle + " · " : ""}Generated ${new Date().toLocaleString("en-GB", { timeZone: "Africa/Harare" })}`, 32, 100);
  let y = 116;
  if (opts.summary?.length) {
    autoTable(doc, {
      startY: y, theme: "plain", body: opts.summary, styles: { fontSize: 9, cellPadding: 3 },
      columnStyles: { 0: { textColor: [100, 116, 139] }, 1: { fontStyle: "bold" } }, tableWidth: 360, margin: { left: 32 },
    });
    y = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 12;
  }
  autoTable(doc, {
    startY: y, head: [opts.headers], body: opts.rows.map((r) => r.map((c) => (c === null || c === undefined ? "" : String(c)))),
    foot: opts.foot?.map((r) => r.map((c) => (c === null || c === undefined ? "" : String(c)))),
    styles: { fontSize: 7.5, cellPadding: 4, overflow: "linebreak" },
    headStyles: { fillColor: [15, 23, 42], textColor: 255 }, footStyles: { fillColor: [241, 245, 249], textColor: [15, 23, 42], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [248, 250, 252] }, margin: { left: 32, right: 32 },
    didDrawPage: () => {
      doc.setFontSize(8);
      doc.setTextColor(148, 163, 184);
      doc.text(`Page ${doc.getNumberOfPages()}`, w - 32, doc.internal.pageSize.getHeight() - 16, { align: "right" });
    },
  });
  doc.save(filename);
}

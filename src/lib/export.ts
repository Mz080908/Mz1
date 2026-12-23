export function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function toCsv(rows: Record<string, unknown>[], columns?: string[]): string {
  const keys = columns ?? Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  if (keys.length === 0) return '';
  const lines = [keys.map(csvCell).join(',')];
  for (const row of rows) lines.push(keys.map((key) => csvCell(row[key])).join(','));
  // BOM keeps Persian text readable in spreadsheet apps.
  return `\uFEFF${lines.join('\r\n')}`;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Opens a print-ready document. The user can save it as PDF through the browser's print dialog.
 * Requires a user gesture (button click) so pop-up blockers stay quiet.
 */
export function printDocument(title: string, bodyHtml: string, dir: 'rtl' | 'ltr'): void {
  const win = window.open('', '_blank', 'width=900,height=1000');
  if (!win) return;
  win.document.write(`<!doctype html><html lang="${dir === 'rtl' ? 'fa' : 'en'}" dir="${dir}"><head>
<meta charset="utf-8" /><title>${escapeHtml(title)}</title>
<style>
  body { font-family: Vazirmatn, Inter, Tahoma, sans-serif; color: #111522; margin: 32px; line-height: 1.8; }
  h1 { font-size: 22px; margin: 0 0 8px; }
  h2 { font-size: 16px; margin: 24px 0 8px; border-bottom: 1px solid #98A9C4; padding-bottom: 4px; }
  .muted { color: #536684; font-size: 12px; }
  table { border-collapse: collapse; width: 100%; font-size: 12px; margin-top: 8px; }
  th, td { border: 1px solid #c9d2e0; padding: 6px 8px; text-align: start; }
  th { background: #eef2f8; }
  .card { border: 1px solid #c9d2e0; border-radius: 8px; padding: 10px 14px; margin: 8px 0; }
  @media print { body { margin: 12mm; } }
</style></head><body>${bodyHtml}</body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 250);
}

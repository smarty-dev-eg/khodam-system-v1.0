/**
 * تصدير CSV عربي: BOM عشان Excel يقرا الحروف صح، وتنضيف علامات التنصيص.
 * كل الشاشات اللي بتصدّر بتستخدم الدالة دي عشان الملف يطلع بنفس الشكل.
 */

export type CsvCell = string | number | null | undefined;

export function toCsv(header: string[], rows: CsvCell[][]): string {
  const line = (cells: CsvCell[]) =>
    cells.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',');
  return [line(header), ...rows.map(line)].join('\r\n');
}

export function downloadCsv(filename: string, header: string[], rows: CsvCell[][]): void {
  const blob = new Blob(['\uFEFF' + toCsv(header, rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

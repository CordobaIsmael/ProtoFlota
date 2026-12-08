// UTF-8 BOM + semicolon delimiter for clean direct opening in Spanish/Argentine Excel
// Includes CSV Formula Injection protection (OWASP) for string cells.
const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;

export function downloadExcelCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
) {
  const escapeCell = (val: string | number | null | undefined): string => {
    if (val === null || val === undefined) return '';
    let str = String(val).replace(/\r?\n/g, ' ').trim();
    if (typeof val !== 'number' && FORMULA_TRIGGER_RE.test(str)) {
      str = `'${str}`;
    }
    if (str.includes(';') || str.includes('"') || str.includes(',')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    headers.map(escapeCell).join(';'),
    ...rows.map((row) => row.map(escapeCell).join(';')),
  ];

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

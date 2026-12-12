import type { AttendanceRecord, Worker } from '../../utils/attendanceLogic';

/**
 * Zero-cost local fallback shim so untouched MonthlyReportView.tsx compiles
 * and runs cleanly after Google Workspace API removal (0 billing / free tier).
 */

function triggerLocalDownload(filename: string, content: string, mimeType: string) {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function createOrUpdateGoogleSheet(
  title: string,
  records: AttendanceRecord[],
  _workers: Worker[]
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const safeName = title.replace(/[^a-zA-Z0-9_-]+/g, '_');
  const csv =
    '\uFEFFTanggal,Kode,Nama,Divisi,Jabatan,Masuk,Pulang,Status,Jam Produktif\r\n' +
    records
      .map(
        (r) =>
          `"${r.date}","${r.workerCode}","${r.workerName}","${r.department}","${r.role}","${r.checkInTime || '-'}","${r.checkOutTime || '-'}","${r.status}",${r.productiveHours || 0}`
      )
      .join('\r\n');
  triggerLocalDownload(`${safeName}.csv`, csv, 'text/csv;charset=utf-8;');
  return {
    spreadsheetId: `LOCAL-CSV-${Date.now()}`,
    spreadsheetUrl: '',
  };
}

export async function uploadReportToGoogleDrive(
  filename: string,
  content: string,
  mimeType: string = 'text/csv'
): Promise<{ fileId: string }> {
  const finalContent = mimeType.includes('csv') && !content.startsWith('\uFEFF') ? `\uFEFF${content}` : content;
  triggerLocalDownload(filename, finalContent, `${mimeType};charset=utf-8;`);
  return {
    fileId: `LOCAL-FILE-${filename}`,
  };
}

export async function sendEmailViaGmail(
  recipient: string,
  subject: string,
  htmlBody: string
): Promise<{ messageId: string }> {
  if (typeof window !== 'undefined') {
    const plainText = htmlBody
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 1400);
    const mailto = `mailto:${encodeURIComponent(recipient)}?subject=${encodeURIComponent(
      subject
    )}&body=${encodeURIComponent(plainText)}`;
    window.location.href = mailto;
  }
  return { messageId: `mailto-${Date.now()}` };
}

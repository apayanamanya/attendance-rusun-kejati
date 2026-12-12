import * as XLSX from 'xlsx';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import {
  AttendanceRecord,
  Worker,
  AnomalyLog,
  calculateDisciplineMetrics,
  CompanyProfile,
  buildDailyFieldRecap,
  formatDurationHoursMinutes,
  formatTimeDisplay,
  formatCompactDuration,
  PeriodTimecardReport,
  formatShortDateHeaderId,
  calculateWorkedMinutes,
  hasWorkerPhoto,
  isAbsenceOrLeaveStatus,
  formatAbsenceReasonSummary,
  getPdfNonPresentStatusText,
  GroupedAbsenceLeaveEntry,
  groupAbsenceLeaveEntries,
  formatDateRangeIndonesian,
  formatShortIndonesianDate,
} from './attendanceLogic';
import { COMPANY_PROFILE } from '../data/mockData';

/**
 * Scales single-line text font size down cleanly to fit within maxWidthMm,
 * truncating with an ellipsis only if it still exceeds maxWidthMm at minFontPt.
 */
function fitSingleLineText(
  doc: jsPDF,
  rawText: string,
  maxWidthMm: number,
  maxFontPt: number,
  minFontPt: number = 5
): { text: string; fontSize: number } {
  const clean = (rawText || '').trim();
  if (!clean) return { text: '', fontSize: maxFontPt };

  let fontSize = maxFontPt;
  doc.setFontSize(fontSize);
  while (fontSize > minFontPt && doc.getTextWidth(clean) > maxWidthMm) {
    fontSize = Number((fontSize - 0.35).toFixed(2));
    doc.setFontSize(fontSize);
  }

  if (doc.getTextWidth(clean) <= maxWidthMm) {
    return { text: clean, fontSize };
  }

  let truncated = clean;
  while (truncated.length > 1 && doc.getTextWidth(`${truncated}...`) > maxWidthMm) {
    truncated = truncated.slice(0, -1);
  }
  return { text: `${truncated.trimEnd()}...`, fontSize };
}

function setPdfNonPresentStatusColor(doc: jsPDF, statusLabel?: string | null) {
  const mapped = getPdfNonPresentStatusText(statusLabel);
  if (mapped === '-') {
    doc.setTextColor(148, 163, 184);
  } else if (mapped === 'Izin') {
    doc.setTextColor(37, 99, 235);
  } else if (mapped === 'Sakit') {
    doc.setTextColor(219, 39, 119);
  } else if (mapped === 'Cuti') {
    doc.setTextColor(126, 34, 206);
  } else {
    doc.setTextColor(220, 38, 38);
  }
}

/**
 * Converts any company logo URL (SVG data URI, PNG, JPEG, WebP) to a crisp PNG data URL for jsPDF.
 */
async function resolveLogoPngDataUrl(logoUrl?: string): Promise<string | null> {
  if (!logoUrl || !logoUrl.trim() || typeof document === 'undefined') return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 1800);

    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const size = 160;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.clearRect(0, 0, size, size);
        const ratio = Math.min(size / (img.width || size), size / (img.height || size));
        const w = (img.width || size) * ratio;
        const h = (img.height || size) * ratio;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };

    img.src = logoUrl;
  });
}

function drawCompanyBadgeInHeader(
  doc: jsPDF,
  profile: CompanyProfile,
  logoPngDataUrl: string | null,
  x: number,
  y: number,
  size: number
) {
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(x, y, size, size, 2.2, 2.2, 'F');

  if (logoPngDataUrl) {
    try {
      doc.addImage(logoPngDataUrl, 'PNG', x + 1, y + 1, size - 2, size - 2);
      return;
    } catch {
      // Fallback to crisp corporate initials badge
    }
  }

  doc.setFillColor(67, 56, 202);
  doc.roundedRect(x + 1, y + 1, size - 2, size - 2, 1.8, 1.8, 'F');
  const words = (profile.name || 'PT').trim().split(/\s+/);
  const initials = words
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(size * 0.62);
  doc.setTextColor(251, 191, 36);
  doc.text(initials || 'PT', x + size / 2, y + size * 0.66, { align: 'center' });
}

function drawLandscapeHeader(params: {
  doc: jsPDF;
  profile: CompanyProfile;
  logoPng: string | null;
  reportTitle: string;
  periodBadge: string;
  periodLabel: string;
  isContinuation?: boolean;
}) {
  const { doc, profile, logoPng, reportTitle, periodBadge, periodLabel, isContinuation } = params;
  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const marginX = 12;

  const headerH = isContinuation ? 18 : 28;
  doc.setFillColor(15, 23, 42); // Slate-900
  doc.rect(0, 0, pageWidth, headerH, 'F');

  // Left: Company Logo + Identity
  const logoSize = isContinuation ? 12 : 18;
  const logoY = isContinuation ? 3 : 5;
  drawCompanyBadgeInHeader(doc, profile, logoPng, marginX, logoY, logoSize);

  const textX = marginX + logoSize + 4;
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(isContinuation ? 10.5 : 13.5);
  doc.text(profile.name.toUpperCase(), textX, isContinuation ? 8 : 10.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(isContinuation ? 7.5 : 8.2);
  doc.setTextColor(203, 213, 225);

  if (isContinuation) {
    doc.text(`${reportTitle} — ${periodLabel}`, textX, 13.5);
  } else {
    doc.text(
      `${profile.subTitle}  |  Lokasi Proyek: ${profile.geofence.locationName}`,
      textX,
      16.5
    );
    doc.text(`Alamat: ${profile.address}  |  Hotline: ${profile.hotline}`, textX, 22);
  }

  // Right side: Badge & Date info
  doc.setFillColor(79, 70, 229);
  doc.roundedRect(pageWidth - marginX - 58, isContinuation ? 4 : 5.5, 58, 7, 1.5, 1.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);
  doc.text(periodBadge, pageWidth - marginX - 29, isContinuation ? 8.8 : 10.3, {
    align: 'center',
  });

  if (!isContinuation) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(203, 213, 225);
    doc.text(
      `Periode: ${periodLabel}`,
      pageWidth - marginX,
      17.5,
      { align: 'right' }
    );
    doc.text(
      `Dicetak: ${new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })} WIB`,
      pageWidth - marginX,
      22.5,
      { align: 'right' }
    );
  }
}

function drawLandscapeSignatures(
  doc: jsPDF,
  startY: number,
  marginX: number,
  middleSignerRole?: string
) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const usableWidth = pageWidth - marginX * 2;
  const colPositions = [marginX + 8, marginX + usableWidth * 0.36, marginX + usableWidth * 0.72];

  const signTitles = [
    { top: 'Dibuat Oleh,', role: 'Admin Personalia', name: '( ..................................... )' },
    {
      top: 'Diperiksa Oleh,',
      role: (middleSignerRole || 'Ketua Divisi Masing-Masing').slice(0, 38),
      name: '( ..................................... )',
    },
    { top: 'Disetujui Oleh,', role: 'Project Manager', name: '( ..................................... )' },
  ];

  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    'Dokumen resmi sistem presensi biometrik & K3. Total waktu dihitung dari selisih jam masuk dan jam selesai kerja riil.',
    marginX,
    startY
  );

  const signY = startY + 5;
  signTitles.forEach((col, i) => {
    const cx = colPositions[i];
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text(col.top, cx, signY);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(col.role, cx, signY + 4.5);

    doc.setFont('helvetica', 'normal');
    doc.text(col.name, cx, signY + 21);
  });
}

function appendAbsenceLeaveAppendixToLandscapePdf(params: {
  doc: jsPDF;
  entries: GroupedAbsenceLeaveEntry[];
  profile: CompanyProfile;
  logoPng: string | null;
  periodBadge: string;
  periodLabel: string;
  marginX: number;
  usableWidth: number;
  startY: number;
  forceNewPage?: boolean;
}): number {
  const {
    doc,
    entries,
    profile,
    logoPng,
    periodBadge,
    periodLabel,
    marginX,
    usableWidth,
    forceNewPage = false,
  } = params;
  if (!entries || entries.length === 0) return params.startY;

  const pageHeight = doc.internal.pageSize.getHeight();
  let y = params.startY;

  const drawAppendixHeader = (yPos: number) => {
    doc.setFillColor(224, 231, 255);
    doc.setDrawColor(165, 180, 252);
    doc.roundedRect(marginX, yPos, usableWidth, 7, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(49, 46, 129);
    doc.text(
      `LAMPIRAN CATATAN ABSEN, IZIN, SAKIT & JADWAL CUTI (${entries.length} CATATAN)`,
      marginX + 3,
      yPos + 4.8
    );

    const hy = yPos + 8.5;
    doc.setFillColor(30, 41, 59);
    doc.rect(marginX, hy, usableWidth, 7.2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(255, 255, 255);
    const ty = hy + 4.8;
    doc.text('NO', marginX + 2, ty);
    doc.text('PEKERJA & DIVISI', marginX + 10, ty);
    doc.text('STATUS & KATEGORI', marginX + 66, ty);
    doc.text('TANGGAL & DURASI', marginX + 114, ty);
    doc.text('ALASAN & BUKTI SURAT', marginX + 158, ty);
    doc.text('DIINPUT OLEH', marginX + 234, ty);
    return hy + 7.2;
  };

  if (forceNewPage || y + 28 > pageHeight - 20) {
    doc.addPage();
    drawLandscapeHeader({
      doc,
      profile,
      logoPng,
      reportTitle: 'LAMPIRAN CATATAN ABSEN, IZIN, SAKIT & JADWAL CUTI',
      periodBadge,
      periodLabel,
      isContinuation: true,
    });
    y = 22;
  } else {
    y += 5;
  }

  y = drawAppendixHeader(y);
  const rowH = 9.2;

  entries.forEach((entry, idx) => {
    if (y + rowH > pageHeight - 20) {
      doc.addPage();
      drawLandscapeHeader({
        doc,
        profile,
        logoPng,
        reportTitle: 'LAMPIRAN CATATAN ABSEN, IZIN, SAKIT & CUTI (LANJUTAN)',
        periodBadge,
        periodLabel,
        isContinuation: true,
      });
      y = drawAppendixHeader(22);
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(marginX, y, usableWidth, rowH, 'F');
    }
    doc.setDrawColor(226, 232, 240);
    doc.rect(marginX, y, usableWidth, rowH);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(71, 85, 105);
    doc.text(String(idx + 1), marginX + 2, y + 5.6);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`${entry.workerName}`.slice(0, 26), marginX + 10, y + 4.1);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.9);
    doc.setTextColor(71, 85, 105);
    doc.text(`${entry.workerCode} • ${entry.department}`.slice(0, 32), marginX + 10, y + 7.6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    setPdfNonPresentStatusColor(doc, entry.status);
    doc.text(entry.status, marginX + 66, y + 4.1);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);
    doc.setTextColor(51, 65, 85);
    doc.text(entry.category.slice(0, 28), marginX + 66, y + 7.6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.3);
    doc.setTextColor(15, 23, 42);
    doc.text(formatDateRangeIndonesian(entry.startDate, entry.endDate).slice(0, 26), marginX + 114, y + 4.1);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.8);
    doc.setTextColor(79, 70, 229);
    doc.text(`${entry.durationDays} Hari`, marginX + 114, y + 7.6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(15, 23, 42);
    doc.text(entry.reason.slice(0, 44), marginX + 158, y + 4.1);
    if (entry.status === 'Sakit') {
      doc.setFontSize(5.6);
      doc.setTextColor(190, 24, 93);
      const proofTxt = entry.attachmentFileName
        ? `Bukti: ${entry.attachmentFileName.slice(0, 34)}`
        : entry.hasDoctorNote
        ? 'Surat Keterangan Dokter: Ada'
        : 'Tanpa Surat Dokter';
      doc.text(proofTxt, marginX + 158, y + 7.6);
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(15, 23, 42);
    doc.text((entry.recordedBy || 'Admin HRD').slice(0, 22), marginX + 234, y + 5.6);

    y += rowH;
  });

  return y;
}

function addLandscapePageFooters(doc: jsPDF, footerTitle: string, marginX: number) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const totalPages = doc.getNumberOfPages();

  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.line(marginX, pageHeight - 10, pageWidth - marginX, pageHeight - 10);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(footerTitle, marginX, pageHeight - 5.5);
    doc.text(`Halaman ${p} dari ${totalPages} (A4 Landscape)`, pageWidth - marginX, pageHeight - 5.5, {
      align: 'right',
    });
  }
}

function sanitizeExcelSheetName(
  rawName: string,
  usedNames: Set<string>,
  prefixIndex?: number
): string {
  const cleaned = (rawName || 'Divisi')
    .replace(/[:\\/?*\[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const prefix = prefixIndex !== undefined ? `${prefixIndex}. ` : '';
  const maxBaseLen = Math.max(1, 31 - prefix.length);
  let candidate = `${prefix}${cleaned.slice(0, maxBaseLen)}`.slice(0, 31).trim();
  if (!candidate) candidate = `${prefix}Divisi`;

  let unique = candidate;
  let counter = 2;
  while (usedNames.has(unique.toLowerCase())) {
    const suffix = `_${counter++}`;
    unique = `${candidate.slice(0, 31 - suffix.length)}${suffix}`;
  }
  usedNames.add(unique.toLowerCase());
  return unique;
}

/**
 * Generates and downloads a multi-sheet Excel (.xlsx) timecard report for Daily, Weekly, or Monthly periods,
 * separating each Division ("Divisi") onto its own dedicated Excel worksheet (Lembar Kerja) plus a combined recap sheet.
 */
export function exportTimecardReportExcel(
  report: PeriodTimecardReport,
  records: AttendanceRecord[],
  _workers: Worker[],
  companyProfile?: CompanyProfile,
  is24Hour: boolean = true
) {
  const profile = companyProfile || COMPANY_PROFILE;
  const wb = XLSX.utils.book_new();
  const usedSheetNames = new Set<string>();

  const groups = report.departmentGroups || [];

  // Sheet 1: Rekap Gabungan Semua Divisi (Ringkasan Per Divisi + Grand Total)
  const recapRows: Array<Record<string, string | number>> = groups.map((grp, i) => ({
    'No': i + 1,
    'Nama Divisi': grp.groupName,
    'Perusahaan': profile.name,
    'Periode': report.periodLabel,
    'Jumlah Pekerja': grp.rows.length,
    'Total Hadir (Hari)': grp.subtotalPresentDays,
    'Total Hari Terlambat': grp.subtotalLateDays,
    'Waktu Kerja Reguler': formatDurationHoursMinutes(grp.subtotalRegularMinutes),
    'Waktu Lembur': formatDurationHoursMinutes(grp.subtotalOvertimeMinutes),
    'Total Jam Kerja (Reguler + Lembur)': formatDurationHoursMinutes(grp.subtotalWorkedMinutes),
    'Total (Menit)': grp.subtotalWorkedMinutes,
  }));

  if (report.rows.length > 0) {
    recapRows.push({
      'No': '',
      'Nama Divisi': 'GRAND TOTAL KESELURUHAN',
      'Perusahaan': profile.name,
      'Periode': report.periodLabel,
      'Jumlah Pekerja': report.workersCount,
      'Total Hadir (Hari)': report.rows.reduce((s, r) => s + r.presentDays, 0),
      'Total Hari Terlambat': report.rows.reduce((s, r) => s + r.lateDays, 0),
      'Waktu Kerja Reguler': formatDurationHoursMinutes(report.grandTotalRegularMinutes),
      'Waktu Lembur': formatDurationHoursMinutes(report.grandTotalOvertimeMinutes),
      'Total Jam Kerja (Reguler + Lembur)': formatDurationHoursMinutes(report.grandTotalWorkedMinutes),
      'Total (Menit)': report.grandTotalWorkedMinutes,
    });
  }

  const wsRecap = XLSX.utils.json_to_sheet(
    recapRows.length > 0 ? recapRows : [{ 'Info': `Belum ada data pada periode ${report.periodLabel}` }]
  );
  XLSX.utils.book_append_sheet(
    wb,
    wsRecap,
    sanitizeExcelSheetName('Rekap Semua Divisi', usedSheetNames)
  );

  // Separate Worksheet (Lembar) per Division
  groups.forEach((group, groupIdx) => {
    const sheetRows: Array<Record<string, string | number>> = [];

    group.rows.forEach((row, idx) => {
      const obj: Record<string, string | number> = {
        'No': idx + 1,
        'Divisi': group.groupName,
        'Kode ID': row.worker.code,
        'Nama Pekerja': row.worker.name,
        'Jabatan': row.worker.role,
      };

      report.dates.forEach((d) => {
        const entry = row.dailyEntries[d];
        const header = formatShortDateHeaderId(d);
        if (entry && entry.checkInTime) {
          const inStr = formatTimeDisplay(entry.checkInTime, is24Hour);
          const outStr = entry.checkOutTime ? formatTimeDisplay(entry.checkOutTime, is24Hour) : '--:--';
          const regPart = formatCompactDuration(entry.regularMinutes);
          const ovtPart =
            entry.overtimeMinutes > 0 ? ` + Lmb ${formatCompactDuration(entry.overtimeMinutes)}` : '';
          obj[header] = `${inStr}-${outStr} (Reg ${regPart}${ovtPart})`;
        } else {
          obj[header] = getPdfNonPresentStatusText(entry?.statusLabel);
        }
      });

      obj['Hari Hadir'] = row.presentDays;
      obj['Hari Terlambat'] = row.lateDays;
      obj['Waktu Kerja Reguler'] = formatDurationHoursMinutes(row.totalRegularMinutes);
      obj['Waktu Lembur'] =
        row.totalOvertimeMinutes > 0
          ? formatDurationHoursMinutes(row.totalOvertimeMinutes)
          : '0 menit';
      obj['Total Jam Kerja (Reguler + Lembur)'] = formatDurationHoursMinutes(row.totalWorkedMinutes);
      obj['Total (Menit)'] = row.totalWorkedMinutes;

      sheetRows.push(obj);
    });

    sheetRows.push({
      'No': '',
      'Divisi': `TOTAL DIVISI: ${group.groupName.toUpperCase()}`,
      'Kode ID': '',
      'Nama Pekerja': `${group.rows.length} Pekerja`,
      'Jabatan': profile.name,
      'Hari Hadir': group.subtotalPresentDays,
      'Hari Terlambat': group.subtotalLateDays,
      'Waktu Kerja Reguler': formatDurationHoursMinutes(group.subtotalRegularMinutes),
      'Waktu Lembur': formatDurationHoursMinutes(group.subtotalOvertimeMinutes),
      'Total Jam Kerja (Reguler + Lembur)': formatDurationHoursMinutes(group.subtotalWorkedMinutes),
      'Total (Menit)': group.subtotalWorkedMinutes,
    });

    const wsDiv = XLSX.utils.json_to_sheet(sheetRows);
    const tabName = sanitizeExcelSheetName(group.groupName, usedSheetNames, groupIdx + 1);
    XLSX.utils.book_append_sheet(wb, wsDiv, tabName);
  });

  // Final Sheet: Log Detail Presensi
  const dateSet = new Set(report.dates);
  const filteredRecords = records.filter((r) => dateSet.has(r.date));
  const detailRows = filteredRecords.map((r, idx) => {
    const isAbs = isAbsenceOrLeaveStatus(r.status);
    const workedMin = isAbs ? 0 : calculateWorkedMinutes(r.checkInTime, r.checkOutTime);
    const totalMin = isAbs
      ? 0
      : workedMin > 0
      ? workedMin
      : Math.round((r.productiveHours || 0) * 60) + (r.overtimeMinutes || 0);
    const ovtMin = isAbs ? 0 : Math.min(totalMin, r.overtimeMinutes || Math.round((r.overtimeHours || 0) * 60));
    const regMin = Math.max(0, totalMin - ovtMin);
    return {
      'No': idx + 1,
      'Tanggal': r.date,
      'Divisi': r.department,
      'Kode ID': r.workerCode,
      'Nama Pekerja': r.workerName,
      'Jabatan': r.role,
      'Jam Masuk': isAbs ? getPdfNonPresentStatusText(r.status) : formatTimeDisplay(r.checkInTime, is24Hour),
      'Jam Selesai': isAbs
        ? getPdfNonPresentStatusText(r.status)
        : r.checkOutTime
        ? formatTimeDisplay(r.checkOutTime, is24Hour)
        : '-',
      'Waktu Reguler': isAbs ? '-' : formatDurationHoursMinutes(regMin),
      'Waktu Lembur': ovtMin > 0 ? formatDurationHoursMinutes(ovtMin) : '-',
      'Total Jam Kerja': isAbs ? '-' : formatDurationHoursMinutes(totalMin),
      'Status': r.status,
      'Admin / Petugas': r.recordedBy || 'Petugas Pos Kios',
      'Keterangan / Alasan': formatAbsenceReasonSummary(r),
    };
  });
  const wsDetail = XLSX.utils.json_to_sheet(
    detailRows.length > 0 ? detailRows : [{ 'Info': `Belum ada log pada periode ${report.periodLabel}` }]
  );
  XLSX.utils.book_append_sheet(
    wb,
    wsDetail,
    sanitizeExcelSheetName('Log Detail Presensi', usedSheetNames)
  );

  const safeSlug = report.periodLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
  XLSX.writeFile(wb, `Laporan_${report.periodType}_Per_Divisi_${safeSlug}.xlsx`);
}

function drawDivisionSheetKpiStrip(params: {
  doc: jsPDF;
  marginX: number;
  usableWidth: number;
  y: number;
  divisionName: string;
  workersCount: number;
  presentDays: number;
  regularMinutes: number;
  overtimeMinutes: number;
  workedMinutes: number;
}) {
  const {
    doc,
    marginX,
    usableWidth,
    y,
    divisionName,
    workersCount,
    presentDays,
    regularMinutes,
    overtimeMinutes,
    workedMinutes,
  } = params;

  const kpiGap = 4;
  const kpiW = (usableWidth - kpiGap * 3) / 4;
  const kpis = [
    {
      label: 'DIVISI & ANGGOTA TIM',
      val: `${divisionName.slice(0, 20)} (${workersCount} Org • ${presentDays} Hr)`,
      color: [15, 23, 42] as const,
    },
    {
      label: 'WAKTU KERJA REGULER',
      val: formatDurationHoursMinutes(regularMinutes),
      color: [5, 150, 105] as const,
    },
    {
      label: 'WAKTU LEMBUR',
      val: formatDurationHoursMinutes(overtimeMinutes),
      color: [217, 119, 6] as const,
    },
    {
      label: 'TOTAL JAM KERJA (REG + LMB)',
      val: formatDurationHoursMinutes(workedMinutes),
      color: [79, 70, 229] as const,
    },
  ];

  kpis.forEach((box, idx) => {
    const bx = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(bx, y, kpiW, 13.5, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.4);
    doc.setTextColor(100, 116, 139);
    doc.text(box.label, bx + 3, y + 4.5);

    doc.setFontSize(idx === 0 ? 8.8 : 10);
    doc.setTextColor(box.color[0], box.color[1], box.color[2]);
    doc.text(box.val, bx + 3, y + 10.8);
  });
}

/**
 * Generates a wide A4 Landscape PDF report with Company Logo for Daily, Weekly, or Monthly periods,
 * separated onto distinct pages/sheets per Division ("Per Lembar Divisi") with Regular, Overtime, Total Hours,
 * Admin / Petugas attribution, and optional Lampiran Absen/Izin/Sakit/Cuti.
 */
export async function exportTimecardReportPDF(
  report: PeriodTimecardReport,
  companyProfile?: CompanyProfile,
  is24Hour: boolean = true,
  periodRecords?: AttendanceRecord[]
) {
  const profile = companyProfile || COMPANY_PROFILE;
  const logoPng = await resolveLogoPngDataUrl(profile.logoUrl);

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm
  const marginX = 12;
  const usableWidth = pageWidth - marginX * 2; // 273mm

  const badgeMap: Record<PeriodTimecardReport['periodType'], string> = {
    daily: 'LAPORAN HARIAN',
    weekly: 'LAPORAN MINGGUAN',
    monthly: 'LAPORAN BULANAN',
  };
  const titleMap: Record<PeriodTimecardReport['periodType'], string> = {
    daily: 'LAPORAN PRESENSI HARIAN PER DIVISI: REGULER, LEMBUR & TOTAL JAM',
    weekly: 'LAPORAN TIME CARD MINGGUAN PER DIVISI: REGULER, LEMBUR & TOTAL JAM',
    monthly: 'LAPORAN BULANAN PER DIVISI: REGULER, LEMBUR & KALKULASI TOTAL JAM',
  };

  const groups = report.departmentGroups || [];
  const totalDivisionSheets = groups.length;

  if (totalDivisionSheets === 0) {
    drawLandscapeHeader({
      doc,
      profile,
      logoPng,
      reportTitle: titleMap[report.periodType],
      periodBadge: badgeMap[report.periodType],
      periodLabel: report.periodLabel,
    });
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text('Belum ada data pekerja atau presensi untuk periode ini.', marginX, 46);
    addLandscapePageFooters(
      doc,
      `${profile.name} — ${badgeMap[report.periodType]} (${report.periodLabel})`,
      marginX
    );
    const safeSlug = report.periodLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
    doc.save(`Laporan_${report.periodType}_Per_Divisi_${safeSlug}.pdf`);
    return;
  }

  groups.forEach((group, groupIdx) => {
    if (groupIdx > 0) {
      doc.addPage();
    }

    const sheetTag = `LEMBAR ${groupIdx + 1}/${totalDivisionSheets} • DIVISI: ${group.groupName.toUpperCase()}`;
    const sheetTitle = `${titleMap[report.periodType]} — DIVISI: ${group.groupName.toUpperCase()}`;

    drawLandscapeHeader({
      doc,
      profile,
      logoPng,
      reportTitle: sheetTitle,
      periodBadge: `${badgeMap[report.periodType]} (${groupIdx + 1}/${totalDivisionSheets})`,
      periodLabel: report.periodLabel,
    });

    // Division Sheet Title Bar
    doc.setFillColor(224, 231, 255);
    doc.setDrawColor(165, 180, 252);
    doc.roundedRect(marginX, 31, usableWidth, 7.5, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(49, 46, 129);
    doc.text(`${sheetTag} (${group.rows.length} Pekerja)`, marginX + 3.5, 36);
    doc.setFontSize(7.2);
    doc.text(titleMap[report.periodType], pageWidth - marginX - 3.5, 36, { align: 'right' });

    // Per-Division KPI Strip
    drawDivisionSheetKpiStrip({
      doc,
      marginX,
      usableWidth,
      y: 40.5,
      divisionName: group.groupName,
      workersCount: group.rows.length,
      presentDays: group.subtotalPresentDays,
      regularMinutes: group.subtotalRegularMinutes,
      overtimeMinutes: group.subtotalOvertimeMinutes,
      workedMinutes: group.subtotalWorkedMinutes,
    });

    let y = 57.5;

    const ensurePageSpace = (
      neededHeight: number,
      onNewPageHeader: (newY: number) => number
    ) => {
      if (y + neededHeight > pageHeight - 24) {
        doc.addPage();
        drawLandscapeHeader({
          doc,
          profile,
          logoPng,
          reportTitle: `${sheetTitle} (LANJUTAN)`,
          periodBadge: `${badgeMap[report.periodType]} (${groupIdx + 1}/${totalDivisionSheets})`,
          periodLabel: report.periodLabel,
          isContinuation: true,
        });
        y = onNewPageHeader(22);
      }
    };

    if (report.periodType === 'daily') {
      const targetDate = report.dates[0];
      const drawDailyHeader = (yPos: number) => {
        doc.setFillColor(30, 41, 59);
        doc.rect(marginX, yPos, usableWidth, 7.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.6);
        doc.setTextColor(255, 255, 255);
        const ty = yPos + 5;
        doc.text('NO', marginX + 2, ty);
        doc.text('KODE', marginX + 9, ty);
        doc.text('NAMA PEKERJA', marginX + 27, ty);
        doc.text('JABATAN', marginX + 64, ty);
        doc.text('MASUK', marginX + 100, ty);
        doc.text('SELESAI', marginX + 118, ty);
        doc.text('REGULER', marginX + 137, ty);
        doc.text('LEMBUR', marginX + 163, ty);
        doc.text('TOTAL JAM', marginX + 188, ty);
        doc.text('ADMIN', marginX + 216, ty);
        doc.text('STATUS', marginX + 247, ty);
        return yPos + 7.5;
      };

      y = drawDailyHeader(y);
      const rowH = 7.5;

      group.rows.forEach((row, idx) => {
        ensurePageSpace(rowH, drawDailyHeader);

        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(marginX, y, usableWidth, rowH, 'F');
        }
        doc.setDrawColor(226, 232, 240);
        doc.rect(marginX, y, usableWidth, rowH);

        const entry = row.dailyEntries[targetDate];
        const isPresent = Boolean(entry && entry.checkInTime);
        const nonPresentTxt = getPdfNonPresentStatusText(entry?.statusLabel);
        const ty = y + 5;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(15, 23, 42);
        doc.text(String(idx + 1), marginX + 2, ty);

        doc.setFont('helvetica', 'bold');
        doc.text(row.worker.code.slice(0, 9), marginX + 9, ty);
        doc.text(row.worker.name.slice(0, 19), marginX + 27, ty);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(71, 85, 105);
        doc.text(row.worker.role.slice(0, 19), marginX + 64, ty);

        if (isPresent) {
          doc.setFont('helvetica', 'normal');
          doc.setTextColor(15, 23, 42);
          doc.text(formatTimeDisplay(entry!.checkInTime, is24Hour), marginX + 100, ty);
          doc.text(
            entry!.checkOutTime ? formatTimeDisplay(entry!.checkOutTime, is24Hour) : '--:--',
            marginX + 118,
            ty
          );
        } else {
          doc.setFont('helvetica', 'bold');
          setPdfNonPresentStatusColor(doc, entry?.statusLabel);
          doc.text(nonPresentTxt, marginX + 100, ty);
          doc.text(nonPresentTxt, marginX + 118, ty);
        }

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(5, 150, 105);
        doc.text(
          isPresent && entry?.regularMinutes ? formatDurationHoursMinutes(entry.regularMinutes) : '-',
          marginX + 137,
          ty
        );

        doc.setTextColor(
          isPresent && entry?.overtimeMinutes ? 180 : 100,
          isPresent && entry?.overtimeMinutes ? 83 : 116,
          isPresent && entry?.overtimeMinutes ? 9 : 139
        );
        doc.text(
          isPresent && entry?.overtimeMinutes ? formatDurationHoursMinutes(entry.overtimeMinutes) : '-',
          marginX + 163,
          ty
        );

        doc.setTextColor(67, 56, 202);
        doc.text(
          isPresent && entry?.totalWorkedMinutes ? formatDurationHoursMinutes(entry.totalWorkedMinutes) : '-',
          marginX + 188,
          ty
        );

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.4);
        doc.setTextColor(51, 65, 85);
        doc.text((entry?.recordedBy || '-').slice(0, 16), marginX + 216, ty);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        if (entry?.statusLabel === 'Hadir') doc.setTextColor(5, 150, 105);
        else if (entry?.statusLabel === 'Terlambat') doc.setTextColor(217, 119, 6);
        else if (entry?.statusLabel === 'Lembur') doc.setTextColor(79, 70, 229);
        else setPdfNonPresentStatusColor(doc, entry?.statusLabel);
        doc.text(isPresent ? entry!.statusLabel : nonPresentTxt, marginX + 247, ty);

        y += rowH;
      });

      // Sheet Total Row
      ensurePageSpace(8.5, drawDailyHeader);
      doc.setFillColor(15, 23, 42);
      doc.rect(marginX, y, usableWidth, 8.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.4);
      doc.setTextColor(255, 255, 255);
      doc.text(`TOTAL DIVISI ${group.groupName.toUpperCase()} (${group.rows.length} Pekerja)`, marginX + 27, y + 5.4);
      doc.setTextColor(110, 231, 183);
      doc.text(formatDurationHoursMinutes(group.subtotalRegularMinutes), marginX + 137, y + 5.4);
      doc.setTextColor(252, 211, 77);
      doc.text(formatDurationHoursMinutes(group.subtotalOvertimeMinutes), marginX + 163, y + 5.4);
      doc.setTextColor(199, 210, 254);
      doc.text(formatDurationHoursMinutes(group.subtotalWorkedMinutes), marginX + 188, y + 5.4);
      y += 8.2;
    } else if (report.periodType === 'weekly') {
      const workerColW = 50;
      const summaryColW = 46;
      const dayColW = (usableWidth - workerColW - summaryColW) / 7;

      const drawWeeklyHeader = (yPos: number) => {
        doc.setFillColor(30, 41, 59);
        doc.rect(marginX, yPos, usableWidth, 9, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(255, 255, 255);

        doc.text('NO & PEKERJA', marginX + 2, yPos + 5.8);
        report.dates.forEach((d, dIdx) => {
          const cx = marginX + workerColW + dIdx * dayColW + dayColW / 2;
          doc.text(formatShortDateHeaderId(d), cx, yPos + 5.8, { align: 'center' });
        });

        const sumX = marginX + workerColW + 7 * dayColW;
        doc.text('REG / LEMBUR / TOTAL', sumX + summaryColW / 2, yPos + 5.8, { align: 'center' });
        return yPos + 9;
      };

      y = drawWeeklyHeader(y);
      const rowH = 12;

      group.rows.forEach((row, idx) => {
        ensurePageSpace(rowH, drawWeeklyHeader);

        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(marginX, y, usableWidth, rowH, 'F');
        }
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.2);
        doc.rect(marginX, y, usableWidth, rowH);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.2);
        doc.setTextColor(15, 23, 42);
        doc.text(`${idx + 1}. ${row.worker.name.slice(0, 18)}`, marginX + 2, y + 4.5);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6);
        doc.setTextColor(71, 85, 105);
        doc.text(`${row.worker.code} • ${row.worker.role.slice(0, 17)}`, marginX + 2, y + 8.8);

        report.dates.forEach((d, dIdx) => {
          const cellX = marginX + workerColW + dIdx * dayColW;
          doc.line(cellX, y, cellX, y + rowH);

          const entry = row.dailyEntries[d];
          const centerX = cellX + dayColW / 2;
          if (entry && entry.checkInTime) {
            const inShort = entry.checkInTime.substring(0, 5);
            const outShort = entry.checkOutTime ? entry.checkOutTime.substring(0, 5) : '--:--';
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.5);
            doc.setTextColor(15, 23, 42);
            doc.text(`${inShort}-${outShort}`, centerX, y + 4.1, { align: 'center' });

            doc.setFont('helvetica', 'normal');
            doc.setFontSize(5.7);
            doc.setTextColor(5, 150, 105);
            const regTag = `R:${formatCompactDuration(entry.regularMinutes)}`;
            const ovtTag =
              entry.overtimeMinutes > 0 ? ` +L:${formatCompactDuration(entry.overtimeMinutes)}` : '';
            doc.text(`${regTag}${ovtTag}`, centerX, y + 7.7, { align: 'center' });

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(5.7);
            doc.setTextColor(
              entry.statusLabel === 'Terlambat' ? 217 : 67,
              entry.statusLabel === 'Terlambat' ? 119 : 56,
              entry.statusLabel === 'Terlambat' ? 6 : 202
            );
            doc.text(`Tot ${formatCompactDuration(entry.totalWorkedMinutes)}`, centerX, y + 10.8, {
              align: 'center',
            });
          } else {
            const label = getPdfNonPresentStatusText(entry?.statusLabel);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.4);
            setPdfNonPresentStatusColor(doc, entry?.statusLabel);
            doc.text(label, centerX, y + 6.8, { align: 'center' });
          }
        });

        const sumX = marginX + workerColW + 7 * dayColW;
        doc.line(sumX, y, sumX, y + rowH);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.6);
        doc.setTextColor(67, 56, 202);
        doc.text(`Tot: ${formatDurationHoursMinutes(row.totalWorkedMinutes)}`, sumX + 2, y + 4.1);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.9);
        doc.setTextColor(5, 150, 105);
        doc.text(`Reg: ${formatDurationHoursMinutes(row.totalRegularMinutes)}`, sumX + 2, y + 7.6);
        doc.setTextColor(180, 83, 9);
        doc.text(
          `Lmb: ${row.totalOvertimeMinutes > 0 ? formatCompactDuration(row.totalOvertimeMinutes) : '-'} (${row.presentDays} hr)`,
          sumX + 2,
          y + 10.8
        );

        y += rowH;
      });

      ensurePageSpace(8.5, drawWeeklyHeader);
      doc.setFillColor(15, 23, 42);
      doc.rect(marginX, y, usableWidth, 8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(255, 255, 255);
      doc.text(`TOTAL DIVISI ${group.groupName.toUpperCase()} (${group.rows.length} Pekerja)`, marginX + 3, y + 5.2);
      doc.setTextColor(110, 231, 183);
      doc.text(`Reguler: ${formatDurationHoursMinutes(group.subtotalRegularMinutes)}`, marginX + 118, y + 5.2);
      doc.setTextColor(252, 211, 77);
      doc.text(`Lembur: ${formatDurationHoursMinutes(group.subtotalOvertimeMinutes)}`, marginX + 170, y + 5.2);
      doc.setTextColor(199, 210, 254);
      doc.text(`Total: ${formatDurationHoursMinutes(group.subtotalWorkedMinutes)}`, marginX + 224, y + 5.2);
      y += 8;
    } else {
      // MONTHLY REPORT FOR THIS DIVISION SHEET
      const drawMonthlySummaryHeader = (yPos: number) => {
        doc.setFillColor(30, 41, 59);
        doc.rect(marginX, yPos, usableWidth, 8, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.8);
        doc.setTextColor(255, 255, 255);
        const ty = yPos + 5.3;
        doc.text('NO', marginX + 2, ty);
        doc.text('KODE', marginX + 10, ty);
        doc.text('NAMA PEKERJA', marginX + 31, ty);
        doc.text('JABATAN', marginX + 75, ty);
        doc.text('HADIR', marginX + 128, ty);
        doc.text('TELAT', marginX + 148, ty);
        doc.text('WAKTU REGULER', marginX + 170, ty);
        doc.text('WAKTU LEMBUR', marginX + 204, ty);
        doc.text('TOTAL JAM KERJA', marginX + 238, ty);
        return yPos + 8;
      };

      y = drawMonthlySummaryHeader(y);
      const sumRowH = 7.5;

      group.rows.forEach((row, idx) => {
        ensurePageSpace(sumRowH, drawMonthlySummaryHeader);

        if (idx % 2 === 1) {
          doc.setFillColor(248, 250, 252);
          doc.rect(marginX, y, usableWidth, sumRowH, 'F');
        }
        doc.setDrawColor(226, 232, 240);
        doc.rect(marginX, y, usableWidth, sumRowH);
        const ty = y + 5;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(15, 23, 42);
        doc.text(String(idx + 1), marginX + 2, ty);

        doc.setFont('helvetica', 'bold');
        doc.text(row.worker.code, marginX + 10, ty);
        doc.text(row.worker.name.slice(0, 22), marginX + 31, ty);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(71, 85, 105);
        doc.text(row.worker.role.slice(0, 27), marginX + 75, ty);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(5, 150, 105);
        doc.text(`${row.presentDays} Hari`, marginX + 128, ty);

        doc.setTextColor(
          row.lateDays > 0 ? 217 : 100,
          row.lateDays > 0 ? 119 : 116,
          row.lateDays > 0 ? 6 : 139
        );
        doc.text(
          row.lateDays > 0 ? `${row.lateDays}x (${formatCompactDuration(row.totalLateMinutes)})` : '0',
          marginX + 148,
          ty
        );

        doc.setTextColor(5, 150, 105);
        doc.text(formatDurationHoursMinutes(row.totalRegularMinutes), marginX + 170, ty);

        doc.setTextColor(
          row.totalOvertimeMinutes > 0 ? 180 : 100,
          row.totalOvertimeMinutes > 0 ? 83 : 116,
          row.totalOvertimeMinutes > 0 ? 9 : 139
        );
        doc.text(
          row.totalOvertimeMinutes > 0 ? formatDurationHoursMinutes(row.totalOvertimeMinutes) : '-',
          marginX + 204,
          ty
        );

        doc.setTextColor(67, 56, 202);
        doc.text(formatDurationHoursMinutes(row.totalWorkedMinutes), marginX + 238, ty);

        y += sumRowH;
      });

      ensurePageSpace(8.5, drawMonthlySummaryHeader);
      doc.setFillColor(15, 23, 42);
      doc.rect(marginX, y, usableWidth, 8.2, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.setTextColor(255, 255, 255);
      doc.text(`TOTAL DIVISI ${group.groupName.toUpperCase()} (${group.rows.length} Pekerja)`, marginX + 31, y + 5.4);
      doc.setTextColor(110, 231, 183);
      doc.text(formatDurationHoursMinutes(group.subtotalRegularMinutes), marginX + 170, y + 5.4);
      doc.setTextColor(252, 211, 77);
      doc.text(formatDurationHoursMinutes(group.subtotalOvertimeMinutes), marginX + 204, y + 5.4);
      doc.setTextColor(199, 210, 254);
      doc.text(formatDurationHoursMinutes(group.subtotalWorkedMinutes), marginX + 238, y + 5.4);
      y += 8.2;

      // Daily matrix halves strictly for THIS division group
      const halfIdx = Math.min(16, Math.ceil(report.dates.length / 2));
      const dateHalves = [report.dates.slice(0, halfIdx), report.dates.slice(halfIdx)];

      dateHalves.forEach((sliceDates, halfIndex) => {
        if (sliceDates.length === 0) return;
        doc.addPage();
        drawLandscapeHeader({
          doc,
          profile,
          logoPng,
          reportTitle: `MATRIKS HARIAN DIVISI: ${group.groupName.toUpperCase()} (${halfIndex === 0 ? 'Tgl 01-16' : 'Tgl 17-Akhir'})`,
          periodBadge: `${badgeMap.monthly} (${groupIdx + 1}/${totalDivisionSheets})`,
          periodLabel: report.periodLabel,
          isContinuation: true,
        });

        const workerColW = 44;
        const totalColW = halfIndex === 1 ? 34 : 0;
        const dateColW = (usableWidth - workerColW - totalColW) / sliceDates.length;

        const drawMatrixHeader = (yPos: number) => {
          doc.setFillColor(30, 41, 59);
          doc.rect(marginX, yPos, usableWidth, 8, 'F');
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.8);
          doc.setTextColor(255, 255, 255);
          doc.text('PEKERJA', marginX + 2, yPos + 5.2);

          sliceDates.forEach((d, dIdx) => {
            const cx = marginX + workerColW + dIdx * dateColW + dateColW / 2;
            doc.text(d.slice(8, 10), cx, yPos + 5.2, { align: 'center' });
          });

          if (halfIndex === 1) {
            doc.text(
              'REG / LMB / TOT',
              marginX + workerColW + sliceDates.length * dateColW + totalColW / 2,
              yPos + 5.2,
              { align: 'center' }
            );
          }
          return yPos + 8;
        };

        let my = drawMatrixHeader(23);
        const cellRowH = 11.5;

        group.rows.forEach((row, idx) => {
          if (my + cellRowH > pageHeight - 24) {
            doc.addPage();
            drawLandscapeHeader({
              doc,
              profile,
              logoPng,
              reportTitle: `MATRIKS DIVISI ${group.groupName.toUpperCase()} (LANJUTAN)`,
              periodBadge: `${badgeMap.monthly} (${groupIdx + 1}/${totalDivisionSheets})`,
              periodLabel: report.periodLabel,
              isContinuation: true,
            });
            my = drawMatrixHeader(23);
          }

          if (idx % 2 === 1) {
            doc.setFillColor(248, 250, 252);
            doc.rect(marginX, my, usableWidth, cellRowH, 'F');
          }
          doc.setDrawColor(203, 213, 225);
          doc.rect(marginX, my, usableWidth, cellRowH);

          doc.setFont('helvetica', 'bold');
          doc.setFontSize(6.5);
          doc.setTextColor(15, 23, 42);
          doc.text(row.worker.name.slice(0, 18), marginX + 2, my + 4.5);
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(5.6);
          doc.setTextColor(71, 85, 105);
          doc.text(row.worker.code, marginX + 2, my + 8.8);

          sliceDates.forEach((d, dIdx) => {
            const cx0 = marginX + workerColW + dIdx * dateColW;
            const cxCenter = cx0 + dateColW / 2;
            doc.line(cx0, my, cx0, my + cellRowH);

            const entry = row.dailyEntries[d];
            if (entry && entry.checkInTime) {
              doc.setFont('helvetica', 'bold');
              doc.setFontSize(5.5);
              doc.setTextColor(15, 23, 42);
              doc.text(entry.checkInTime.substring(0, 5), cxCenter, my + 4, { align: 'center' });
              doc.setFont('helvetica', 'normal');
              doc.setTextColor(71, 85, 105);
              doc.text(
                entry.checkOutTime ? entry.checkOutTime.substring(0, 5) : '--:--',
                cxCenter,
                my + 7.2,
                { align: 'center' }
              );
              doc.setFontSize(4.9);
              doc.setTextColor(
                entry.overtimeMinutes > 0 ? 180 : 67,
                entry.overtimeMinutes > 0 ? 83 : 56,
                entry.overtimeMinutes > 0 ? 9 : 202
              );
              doc.text(
                `${formatCompactDuration(entry.totalWorkedMinutes)}${entry.overtimeMinutes > 0 ? '*' : ''}`,
                cxCenter,
                my + 10.2,
                { align: 'center' }
              );
            } else {
              const label = getPdfNonPresentStatusText(entry?.statusLabel);
              doc.setFont('helvetica', 'bold');
              doc.setFontSize(5.4);
              setPdfNonPresentStatusColor(doc, entry?.statusLabel);
              doc.text(label, cxCenter, my + 6.8, { align: 'center' });
            }
          });

          if (halfIndex === 1) {
            const tx0 = marginX + workerColW + sliceDates.length * dateColW;
            doc.line(tx0, my, tx0, my + cellRowH);
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.1);
            doc.setTextColor(67, 56, 202);
            doc.text(
              `T: ${formatCompactDuration(row.totalWorkedMinutes)}`,
              tx0 + totalColW / 2,
              my + 4.1,
              { align: 'center' }
            );
            doc.setFont('helvetica', 'normal');
            doc.setFontSize(5.2);
            doc.setTextColor(5, 150, 105);
            doc.text(
              `R: ${formatCompactDuration(row.totalRegularMinutes)}`,
              tx0 + totalColW / 2,
              my + 7.3,
              { align: 'center' }
            );
            doc.setTextColor(180, 83, 9);
            doc.text(
              `L: ${row.totalOvertimeMinutes > 0 ? formatCompactDuration(row.totalOvertimeMinutes) : '-'}`,
              tx0 + totalColW / 2,
              my + 10.3,
              { align: 'center' }
            );
          }

          my += cellRowH;
        });
        y = my;
      });
    }

    // Place signatures cleanly on the end of THIS division's sheet
    if (y + 34 > pageHeight - 14) {
      doc.addPage();
      drawLandscapeHeader({
        doc,
        profile,
        logoPng,
        reportTitle: `${sheetTitle} (PENGESAHAN)`,
        periodBadge: `${badgeMap[report.periodType]} (${groupIdx + 1}/${totalDivisionSheets})`,
        periodLabel: report.periodLabel,
        isContinuation: true,
      });
      y = 26;
    } else {
      y += 7;
    }
    drawLandscapeSignatures(doc, y, marginX, `Ketua Divisi ${group.groupName}`);
  });

  // If more than 1 division sheet exists, add a concise Final Recap Sheet comparing all divisions + Grand Total
  if (totalDivisionSheets > 1) {
    doc.addPage();
    drawLandscapeHeader({
      doc,
      profile,
      logoPng,
      reportTitle: 'REKAPITULASI GABUNGAN SEMUA DIVISI & GRAND TOTAL',
      periodBadge: 'REKAP GABUNGAN',
      periodLabel: report.periodLabel,
    });

    let ry = 36;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 23, 42);
    doc.text('RINGKASAN AKUMULASI PER LEMBAR DIVISI (GRAND TOTAL)', marginX, ry);

    ry += 5;
    doc.setFillColor(30, 41, 59);
    doc.rect(marginX, ry, usableWidth, 8, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(255, 255, 255);
    doc.text('LEMBAR', marginX + 3, ry + 5.2);
    doc.text('NAMA DIVISI', marginX + 26, ry + 5.2);
    doc.text('PEKERJA', marginX + 104, ry + 5.2);
    doc.text('TOTAL HADIR', marginX + 132, ry + 5.2);
    doc.text('WAKTU REGULER', marginX + 165, ry + 5.2);
    doc.text('WAKTU LEMBUR', marginX + 205, ry + 5.2);
    doc.text('TOTAL JAM KERJA', marginX + 242, ry + 5.2);
    ry += 8;

    groups.forEach((grp, i) => {
      if (i % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, ry, usableWidth, 7.5, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.rect(marginX, ry, usableWidth, 7.5);
      const ty = ry + 5;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(79, 70, 229);
      doc.text(`Lembar ${i + 1}`, marginX + 3, ty);
      doc.setTextColor(15, 23, 42);
      doc.text(grp.groupName.slice(0, 34), marginX + 26, ty);
      doc.setFont('helvetica', 'normal');
      doc.text(`${grp.rows.length} Orang`, marginX + 104, ty);
      doc.text(`${grp.subtotalPresentDays} Hari`, marginX + 132, ty);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(5, 150, 105);
      doc.text(formatDurationHoursMinutes(grp.subtotalRegularMinutes), marginX + 165, ty);
      doc.setTextColor(180, 83, 9);
      doc.text(formatDurationHoursMinutes(grp.subtotalOvertimeMinutes), marginX + 205, ty);
      doc.setTextColor(67, 56, 202);
      doc.text(formatDurationHoursMinutes(grp.subtotalWorkedMinutes), marginX + 242, ty);
      ry += 7.5;
    });

    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, ry, usableWidth, 8.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(255, 255, 255);
    doc.text('GRAND TOTAL KESELURUHAN', marginX + 26, ry + 5.5);
    doc.text(`${report.workersCount} Orang`, marginX + 104, ry + 5.5);
    doc.text(`${report.rows.reduce((s, r) => s + r.presentDays, 0)} Hari`, marginX + 132, ry + 5.5);
    doc.setTextColor(110, 231, 183);
    doc.text(formatDurationHoursMinutes(report.grandTotalRegularMinutes), marginX + 165, ry + 5.5);
    doc.setTextColor(252, 211, 77);
    doc.text(formatDurationHoursMinutes(report.grandTotalOvertimeMinutes), marginX + 205, ry + 5.5);
    doc.setTextColor(199, 210, 254);
    doc.text(formatDurationHoursMinutes(report.grandTotalWorkedMinutes), marginX + 242, ry + 5.5);
    ry += 14;

    drawLandscapeSignatures(doc, ry, marginX, 'Ketua Divisi Masing-Masing');
  }

  // Optional Lampiran Catatan Absen, Izin, Sakit & Cuti for this period
  if (periodRecords && periodRecords.length > 0) {
    const dateSet = new Set(report.dates);
    const periodAbsenceEntries = groupAbsenceLeaveEntries(
      periodRecords.filter((r) => dateSet.has(r.date))
    );
    if (periodAbsenceEntries.length > 0) {
      const endY = appendAbsenceLeaveAppendixToLandscapePdf({
        doc,
        entries: periodAbsenceEntries,
        profile,
        logoPng,
        periodBadge: 'LAMPIRAN IZIN/SAKIT',
        periodLabel: report.periodLabel,
        marginX,
        usableWidth,
        startY: 22,
        forceNewPage: true,
      });
      if (endY + 34 > pageHeight - 14) {
        doc.addPage();
        drawLandscapeHeader({
          doc,
          profile,
          logoPng,
          reportTitle: 'PENGESAHAN LAMPIRAN ABSEN, IZIN, SAKIT & CUTI',
          periodBadge: 'LAMPIRAN IZIN/SAKIT',
          periodLabel: report.periodLabel,
          isContinuation: true,
        });
        drawLandscapeSignatures(doc, 26, marginX, 'Ketua Divisi Masing-Masing');
      } else {
        drawLandscapeSignatures(doc, endY + 8, marginX, 'Ketua Divisi Masing-Masing');
      }
    }
  }

  addLandscapePageFooters(
    doc,
    `${profile.name} — ${badgeMap[report.periodType]} Per Lembar Divisi (${report.periodLabel})`,
    marginX
  );

  const safeSlug = report.periodLabel.replace(/[^a-zA-Z0-9_-]+/g, '_');
  doc.save(`Laporan_${report.periodType}_Per_Divisi_Landscape_${safeSlug}.pdf`);
}

/**
 * Generates and downloads a multi-sheet Excel (.xlsx) file.
 */
export function exportAttendanceToExcel(
  records: AttendanceRecord[],
  workers: Worker[],
  anomalies: AnomalyLog[] = [],
  filename: string = 'Rekap_Kehadiran_Pekerja.xlsx',
  companyProfile?: CompanyProfile
) {
  const wb = XLSX.utils.book_new();

  // 1. Sheet: Rekap Presensi
  const presenceRows = records.map((r, idx) => ({
    'No': idx + 1,
    'ID Presensi': r.id,
    'Tanggal': r.date,
    'Kode Pekerja': r.workerCode,
    'Nama Lengkap': r.workerName,
    'Divisi/Departemen': r.department,
    'Jabatan': r.role,
    'Jam Masuk': isAbsenceOrLeaveStatus(r.status) ? getPdfNonPresentStatusText(r.status) : r.checkInTime,
    'Jam Keluar': isAbsenceOrLeaveStatus(r.status) ? getPdfNonPresentStatusText(r.status) : r.checkOutTime || '-',
    'Status': r.status,
    'Keterlambatan (Menit)': r.lateMinutes,
    'Jam Produktif': r.productiveHours,
    'Lembur (Menit)': r.overtimeMinutes,
    'Admin / Petugas': r.recordedBy || 'Petugas Pos Kios',
    'Metode Validasi': r.verificationMethod,
    'Skor Biometrik': `${r.biometricMatchScore}%`,
    'Anomali/Catatan': formatAbsenceReasonSummary(r),
    'Status Sync': r.isOfflineSync ? 'Sync Offline' : 'Real-time Online',
  }));
  const wsPresence = XLSX.utils.json_to_sheet(
    presenceRows.length > 0 ? presenceRows : [{ 'Info': 'Belum ada data presensi' }]
  );
  XLSX.utils.book_append_sheet(wb, wsPresence, 'Data Presensi');

  // 2. Sheet: Rekap Penggajian (Payroll Summary)
  const workerSummaryMap = new Map<
    string,
    {
      worker: Worker;
      totalDays: number;
      totalLateMinutes: number;
      totalProductiveHours: number;
      totalOvertimeHours: number;
    }
  >();

  workers.forEach((w) => {
    workerSummaryMap.set(w.id, {
      worker: w,
      totalDays: 0,
      totalLateMinutes: 0,
      totalProductiveHours: 0,
      totalOvertimeHours: 0,
    });
  });

  records.forEach((r) => {
    const summary = workerSummaryMap.get(r.workerId);
    if (summary) {
      if (r.status === 'Hadir' || r.status === 'Terlambat' || r.status === 'Lembur') {
        summary.totalDays += 1;
        summary.totalLateMinutes += r.lateMinutes || 0;
        summary.totalProductiveHours += r.productiveHours || 0;
        summary.totalOvertimeHours += (r.overtimeMinutes || 0) / 60;
      }
    }
  });

  const summaryRows = Array.from(workerSummaryMap.values()).map((s, idx) => ({
    'No': idx + 1,
    'Kode': s.worker.code,
    'Nama Pekerja': s.worker.name,
    'Divisi': s.worker.department,
    'Jabatan': s.worker.role,
    'Total Hari Hadir': s.totalDays,
    'Total Keterlambatan (Menit)': s.totalLateMinutes,
    'Total Jam Produktif': Number(s.totalProductiveHours.toFixed(1)),
    'Total Jam Lembur': Number(s.totalOvertimeHours.toFixed(1)),
  }));
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Rekap Jam Kerja');

  if (anomalies && anomalies.length > 0) {
    const anomalyRows = anomalies.map((a, idx) => ({
      'No': idx + 1,
      'ID Insiden': a.id,
      'Waktu': a.timestamp,
      'Kode Pekerja': a.workerCode,
      'Nama Pekerja': a.workerName,
      'Kategori Anomali': a.type,
      'Tingkat Urgensi': a.severity,
      'Deskripsi Temuan': a.description,
      'Status Audit': a.resolved ? 'Telah Diverifikasi' : 'Menunggu Investigasi',
      'Pemeriksa': a.resolvedBy || '-',
    }));
    const wsAnomaly = XLSX.utils.json_to_sheet(anomalyRows);
    XLSX.utils.book_append_sheet(wb, wsAnomaly, 'Audit Anomali');
  }

  if (companyProfile) {
    const infoSheet = XLSX.utils.json_to_sheet([
      {
        'Perusahaan': companyProfile.name,
        'Sub Judul': companyProfile.subTitle,
        'Alamat': companyProfile.address,
        'Lokasi Site': companyProfile.geofence.locationName,
      },
    ]);
    XLSX.utils.book_append_sheet(wb, infoSheet, 'Profil Perusahaan');
  }

  XLSX.writeFile(wb, filename);
}

/**
 * Generates an official Landscape PDF report for attendance with company logo.
 */
export async function exportAttendanceReportPDF(
  records: AttendanceRecord[],
  workers: Worker[],
  periodLabel: string = 'Bulan Ini',
  companyProfile?: CompanyProfile
) {
  const profile = companyProfile || COMPANY_PROFILE;
  const logoPng = await resolveLogoPngDataUrl(profile.logoUrl);

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const marginX = 12;
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const usableWidth = pageWidth - marginX * 2;

  drawLandscapeHeader({
    doc,
    profile,
    logoPng,
    reportTitle: 'LAPORAN REKAPITULASI PRESENSI & PRODUKTIVITAS PEKERJA',
    periodBadge: 'LAPORAN RESMI',
    periodLabel,
  });

  const metrics = calculateDisciplineMetrics(records, workers.length);
  doc.setFillColor(241, 245, 249);
  doc.roundedRect(marginX, 34, usableWidth, 16, 2, 2, 'F');

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text('TOTAL PEKERJA', marginX + 6, 40);
  doc.text('TINGKAT KEHADIRAN', marginX + 75, 40);
  doc.text('SKOR KEDISIPLINAN', marginX + 145, 40);
  doc.text('TOTAL JAM PRODUKTIF', marginX + 215, 40);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`${workers.length} Orang`, marginX + 6, 47);
  doc.text(`${metrics.punctualityRate}% Tepat Waktu`, marginX + 75, 47);
  doc.text(`${metrics.disciplineScore}/100`, marginX + 145, 47);
  doc.text(`${metrics.totalProductiveHours} Jam`, marginX + 215, 47);

  let y = 58;
  doc.setFillColor(30, 41, 59);
  doc.rect(marginX, y - 4.5, usableWidth, 7.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 255, 255);

  doc.text('NO', marginX + 2, y);
  doc.text('TANGGAL', marginX + 12, y);
  doc.text('KODE', marginX + 38, y);
  doc.text('NAMA PEKERJA', marginX + 60, y);
  doc.text('DEPARTEMEN', marginX + 115, y);
  doc.text('MASUK', marginX + 170, y);
  doc.text('SELESAI', marginX + 195, y);
  doc.text('DURASI', marginX + 220, y);
  doc.text('STATUS', marginX + 248, y);

  y += 6;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);

  records.slice(0, 45).forEach((r, idx) => {
    if (y > pageHeight - 36) {
      doc.addPage();
      drawLandscapeHeader({
        doc,
        profile,
        logoPng,
        reportTitle: 'LANJUTAN LAPORAN PRESENSI PEKERJA',
        periodBadge: 'LAPORAN RESMI',
        periodLabel,
        isContinuation: true,
      });
      y = 26;
    }

    if (idx % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(marginX, y - 3.8, usableWidth, 5.8, 'F');
    }

    const isAbs = isAbsenceOrLeaveStatus(r.status);
    const workedMin = isAbs ? 0 : calculateWorkedMinutes(r.checkInTime, r.checkOutTime);
    doc.setTextColor(15, 23, 42);
    doc.text(String(idx + 1), marginX + 2, y);
    doc.text(r.date, marginX + 12, y);
    doc.text(r.workerCode, marginX + 38, y);
    doc.text(r.workerName.slice(0, 25), marginX + 60, y);
    doc.text(r.department.slice(0, 24), marginX + 115, y);
    if (isAbs) {
      const label = getPdfNonPresentStatusText(r.status);
      setPdfNonPresentStatusColor(doc, r.status);
      doc.text(label, marginX + 170, y);
      doc.text(label, marginX + 195, y);
      doc.setTextColor(100, 116, 139);
      doc.text('-', marginX + 220, y);
    } else {
      doc.text(r.checkInTime.substring(0, 5), marginX + 170, y);
      doc.text(r.checkOutTime ? r.checkOutTime.substring(0, 5) : '--:--', marginX + 195, y);
      doc.text(workedMin > 0 ? formatCompactDuration(workedMin) : `${r.productiveHours}j`, marginX + 220, y);
    }

    if (r.status === 'Hadir') doc.setTextColor(16, 149, 106);
    else if (r.status === 'Terlambat') doc.setTextColor(217, 119, 6);
    else setPdfNonPresentStatusColor(doc, r.status);
    doc.text(r.status, marginX + 248, y);

    y += 5.8;
  });

  drawLandscapeSignatures(doc, Math.min(y + 8, pageHeight - 34), marginX, 'Ketua Divisi Masing-Masing');
  addLandscapePageFooters(doc, `${profile.name} — Laporan Presensi (${periodLabel})`, marginX);
  doc.save(`Laporan_Presensi_Landscape_${periodLabel.replace(/\s+/g, '_')}.pdf`);
}

/**
 * Generates an executive Landscape PDF report for the Analytics Dashboard with company logo.
 */
export async function exportAnalyticsReportPDF(
  records: AttendanceRecord[],
  workers: Worker[],
  companyProfile?: CompanyProfile
) {
  const profile = companyProfile || COMPANY_PROFILE;
  const logoPng = await resolveLogoPngDataUrl(profile.logoUrl);

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const marginX = 12;
  const pageWidth = doc.internal.pageSize.getWidth();
  const usableWidth = pageWidth - marginX * 2;
  const activeDaysCount = Math.max(1, new Set(records.map((r) => r.date)).size);
  const expectedTotalManDays = workers.length * activeDaysCount;
  const metrics = calculateDisciplineMetrics(records, expectedTotalManDays);

  drawLandscapeHeader({
    doc,
    profile,
    logoPng,
    reportTitle: 'RINGKASAN ANALITIK KEDISIPLINAN & PRODUKTIVITAS PEKERJA',
    periodBadge: 'ANALITIK K3',
    periodLabel: new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }),
  });

  let y = 36;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Indikator Kinerja Utama (KPI Kehadiran)', marginX, y);

  y += 5;
  const cardWidth = (usableWidth - 9) / 4;
  const kpis = [
    {
      label: 'Tingkat Kedisiplinan',
      val: `${metrics.disciplineScore}%`,
      desc: `Target ${expectedTotalManDays} jadwal (${metrics.totalAbsent} belum absen)`,
    },
    {
      label: 'Rasio Tepat Waktu',
      val: `${metrics.punctualityRate}%`,
      desc: `${metrics.totalOnTime} tepat waktu dari ${expectedTotalManDays} jadwal`,
    },
    { label: 'Total Jam Kerja', val: `${metrics.totalProductiveHours} Jam`, desc: 'Jam produktif netto' },
    { label: 'Total Jam Lembur', val: `${metrics.totalOvertimeHours} Jam`, desc: 'Di luar shift regular' },
  ];

  kpis.forEach((kpi, i) => {
    const x = marginX + i * (cardWidth + 3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, cardWidth, 20, 2, 2, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(kpi.label, x + 4, y + 6);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(15, 23, 42);
    doc.text(kpi.val, x + 4, y + 13.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(71, 85, 105);
    doc.text(kpi.desc, x + 4, y + 18);
  });

  y += 30;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Peringkat Kedisiplinan per Departemen / Divisi', marginX, y);

  const departments = Array.from(new Set(workers.map((w) => w.department)));
  y += 5;
  doc.setFillColor(30, 41, 59);
  doc.rect(marginX, y, usableWidth, 7.5, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);

  const ty = y + 5;
  doc.text('DIVISI / DEPARTEMEN', marginX + 4, ty);
  doc.text('TOTAL TENAGA', marginX + 95, ty);
  doc.text('HADIR', marginX + 136, ty);
  doc.text('TERLAMBAT', marginX + 170, ty);
  doc.text('BELUM ABSEN', marginX + 204, ty);
  doc.text('SKOR KEDISIPLINAN', marginX + 238, ty);

  y += 7.5;
  departments.forEach((dept, i) => {
    const deptWorkers = workers.filter((w) => w.department === dept);
    const deptRecords = records.filter((r) => deptWorkers.some((w) => w.id === r.workerId));
    const deptExpected = deptWorkers.length * activeDaysCount;
    const deptMetrics = calculateDisciplineMetrics(deptRecords, deptExpected);
    const deptScore = deptMetrics.punctualityRate;

    if (i % 2 === 1) {
      doc.setFillColor(248, 250, 252);
      doc.rect(marginX, y, usableWidth, 7, 'F');
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(dept, marginX + 4, y + 4.8);
    doc.text(`${deptWorkers.length} org`, marginX + 95, y + 4.8);
    doc.text(`${deptMetrics.totalPresent} scan`, marginX + 136, y + 4.8);
    doc.text(`${deptMetrics.totalLate} org`, marginX + 170, y + 4.8);
    doc.text(`${deptMetrics.totalAbsent}`, marginX + 204, y + 4.8);

    doc.setFont('helvetica', 'bold');
    if (deptScore >= 80) doc.setTextColor(16, 149, 106);
    else if (deptScore >= 60) doc.setTextColor(217, 119, 6);
    else doc.setTextColor(220, 38, 38);
    doc.text(`${deptScore}%`, marginX + 238, y + 4.8);

    y += 7;
  });

  drawLandscapeSignatures(doc, y + 10, marginX, 'Ketua Divisi Masing-Masing');
  addLandscapePageFooters(doc, `${profile.name} — Analitik & Produktivitas`, marginX);
  doc.save('Laporan_Analitik_Produktivitas_Landscape.pdf');
}

/**
 * Generates a print-ready A4 Landscape PDF daily attendance recap specifically formatted
 * for physical field/construction site reporting, including Company Logo, Total Waktu, Paraf, and 3-column sign-off.
 */
export async function exportDailyFieldAttendancePDF(
  records: AttendanceRecord[],
  workers: Worker[],
  dateStr: string = new Date().toISOString().split('T')[0],
  companyProfile?: CompanyProfile,
  is24Hour: boolean = true
) {
  const profile = companyProfile || COMPANY_PROFILE;
  const logoPng = await resolveLogoPngDataUrl(profile.logoUrl);

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm
  const marginX = 12;
  const usableWidth = pageWidth - marginX * 2; // 273mm

  let formattedDateLabel = dateStr;
  const dateParts = dateStr.split('-').map(Number);
  if (dateParts.length === 3 && !dateParts.some(isNaN)) {
    const localDate = new Date(dateParts[0], dateParts[1] - 1, dateParts[2]);
    formattedDateLabel = localDate.toLocaleDateString('id-ID', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  // Group workers by Division (Divisi) so each Division gets a dedicated sheet
  const divisionMap = new Map<string, Worker[]>();
  workers.forEach((w) => {
    const dept = (w.department || 'Umum').trim() || 'Umum';
    const list = divisionMap.get(dept) || [];
    list.push(w);
    divisionMap.set(dept, list);
  });
  const divisionEntries = Array.from(divisionMap.entries()).sort((a, b) => a[0].localeCompare(b[0]));

  const drawTableHeader = (yPos: number) => {
    doc.setFillColor(30, 41, 59);
    doc.rect(marginX, yPos, usableWidth, 7.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.6);
    doc.setTextColor(255, 255, 255);

    const textY = yPos + 5;
    doc.text('NO', marginX + 2, textY);
    doc.text('KODE', marginX + 9, textY);
    doc.text('NAMA PEKERJA', marginX + 27, textY);
    doc.text('JABATAN', marginX + 66, textY);
    doc.text('JAM MASUK', marginX + 104, textY);
    doc.text('JAM SELESAI', marginX + 125, textY);
    doc.text('TOTAL WAKTU', marginX + 147, textY);
    doc.text('STATUS', marginX + 173, textY);
    doc.text('ADMIN', marginX + 195, textY);
    doc.text('TELAT / LEMBUR', marginX + 221, textY);
    doc.text('PARAF', marginX + 254, textY);

    return yPos + 7.5;
  };

  if (divisionEntries.length === 0) {
    drawLandscapeHeader({
      doc,
      profile,
      logoPng,
      reportTitle: 'REKAPITULASI ABSENSI HARIAN PEKERJA LAPANGAN (CETAK FISIK)',
      periodBadge: 'ABSENSI LAPANGAN',
      periodLabel: formattedDateLabel,
    });
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text('Belum ada data pekerja terdaftar.', marginX, 46);
    addLandscapePageFooters(doc, `${profile.name} — Rekap Absensi Harian (${dateStr})`, marginX);
    doc.save(`Rekap_Absensi_Harian_Per_Divisi_${dateStr}.pdf`);
    return;
  }

  const totalSheets = divisionEntries.length;

  divisionEntries.forEach(([deptName, grpWorkers], sheetIdx) => {
    if (sheetIdx > 0) {
      doc.addPage();
    }

    const recap = buildDailyFieldRecap(records, grpWorkers, dateStr);
    const sheetBadge = `PARAF LAPANGAN (${sheetIdx + 1}/${totalSheets})`;
    const sheetTitle = `ABSENSI HARIAN LAPANGAN — DIVISI: ${deptName.toUpperCase()}`;

    drawLandscapeHeader({
      doc,
      profile,
      logoPng,
      reportTitle: sheetTitle,
      periodBadge: sheetBadge,
      periodLabel: formattedDateLabel,
    });

    doc.setFillColor(224, 231, 255);
    doc.setDrawColor(165, 180, 252);
    doc.roundedRect(marginX, 30.5, usableWidth, 7, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(49, 46, 129);
    doc.text(
      `LEMBAR ${sheetIdx + 1}/${totalSheets} • DIVISI: ${deptName.toUpperCase()} (${grpWorkers.length} Pekerja)`,
      marginX + 3.5,
      35.2
    );

    const boxGap = 3;
    const boxWidth = (usableWidth - boxGap * 5) / 6;
    const kpiBoxes = [
      { label: 'TOTAL PEKERJA', value: `${recap.totalWorkers}`, color: [15, 23, 42] as const },
      { label: 'HADIR', value: `${recap.hadirCount}`, color: [5, 150, 105] as const },
      { label: 'TERLAMBAT', value: `${recap.terlambatCount}`, color: [217, 119, 6] as const },
      { label: 'LEMBUR', value: `${recap.lemburCount}`, color: [79, 70, 229] as const },
      { label: 'IZIN/SAKIT/CUTI', value: `${recap.izinSakitCutiCount}`, color: [37, 99, 235] as const },
      { label: 'ALFA / BELUM', value: `${recap.alfaCount}`, color: [220, 38, 38] as const },
    ];

    const kpiY = 39.5;
    kpiBoxes.forEach((box, idx) => {
      const bx = marginX + idx * (boxWidth + boxGap);
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.roundedRect(bx, kpiY, boxWidth, 13.5, 1.5, 1.5, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.2);
      doc.setTextColor(100, 116, 139);
      doc.text(box.label, bx + 2.5, kpiY + 4.5);

      doc.setFontSize(11);
      doc.setTextColor(box.color[0], box.color[1], box.color[2]);
      doc.text(box.value, bx + 2.5, kpiY + 11);
    });

    let y = drawTableHeader(56);
    const rowHeight = 7.4;
    const maxContentY = pageHeight - 24;

    recap.rows.forEach((row, idx) => {
      if (y + rowHeight > maxContentY) {
        doc.addPage();
        drawLandscapeHeader({
          doc,
          profile,
          logoPng,
          reportTitle: `${sheetTitle} (LANJUTAN)`,
          periodBadge: sheetBadge,
          periodLabel: formattedDateLabel,
          isContinuation: true,
        });
        y = drawTableHeader(23);
      }

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, usableWidth, rowHeight, 'F');
      }

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.2);
      doc.rect(marginX, y, usableWidth, rowHeight);
      doc.line(marginX + 250, y, marginX + 250, y + rowHeight);

      const textY = y + 5;
      const isPresent = Boolean(row.checkInTime);
      const nonPresentTxt = getPdfNonPresentStatusText(row.statusLabel);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7);
      doc.setTextColor(15, 23, 42);
      doc.text(String(idx + 1), marginX + 2, textY);

      doc.setFont('helvetica', 'bold');
      doc.text(row.worker.code.slice(0, 9), marginX + 9, textY);
      doc.text(row.worker.name.slice(0, 20), marginX + 27, textY);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      doc.text(row.worker.role.slice(0, 20), marginX + 66, textY);

      if (isPresent) {
        doc.setTextColor(15, 23, 42);
        doc.text(
          formatTimeDisplay(row.checkInTime, is24Hour).substring(0, 8),
          marginX + 104,
          textY
        );
        doc.text(
          row.checkOutTime ? formatTimeDisplay(row.checkOutTime, is24Hour).substring(0, 8) : '--:--',
          marginX + 125,
          textY
        );
      } else {
        doc.setFont('helvetica', 'bold');
        setPdfNonPresentStatusColor(doc, row.statusLabel);
        doc.text(nonPresentTxt, marginX + 104, textY);
        doc.text(nonPresentTxt, marginX + 125, textY);
      }

      const workedMin = isPresent ? calculateWorkedMinutes(row.checkInTime, row.checkOutTime) : 0;
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(67, 56, 202);
      doc.text(workedMin > 0 ? formatDurationHoursMinutes(workedMin) : '-', marginX + 147, textY);

      if (row.statusLabel === 'Hadir') doc.setTextColor(5, 150, 105);
      else if (row.statusLabel === 'Terlambat') doc.setTextColor(217, 119, 6);
      else if (row.statusLabel === 'Lembur') doc.setTextColor(79, 70, 229);
      else setPdfNonPresentStatusColor(doc, row.statusLabel);

      doc.text(isPresent ? row.statusLabel : nonPresentTxt, marginX + 173, textY);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.3);
      doc.setTextColor(51, 65, 85);
      doc.text((row.recordedBy || '-').slice(0, 14), marginX + 195, textY);

      doc.setFontSize(6.5);
      const notesArr: string[] = [];
      if (row.lateMinutes > 0) notesArr.push(`Telat ${formatCompactDuration(row.lateMinutes)}`);
      if (row.overtimeMinutes > 0) notesArr.push(`Lembur ${formatCompactDuration(row.overtimeMinutes)}`);
      const detailTxt = notesArr.length > 0 ? notesArr.join(' | ') : '-';
      doc.setTextColor(71, 85, 105);
      doc.text(detailTxt.slice(0, 17), marginX + 221, textY);

      doc.setTextColor(148, 163, 184);
      doc.setFontSize(6.2);
      doc.text(`${idx + 1}. ............`, marginX + 253, textY);

      y += rowHeight;
    });

    // Attach division's absence/leave appendix on same sheet if any exist
    const deptAbsenceRecords = recap.rows
      .map((r) => r.record)
      .filter((r): r is AttendanceRecord => Boolean(r && isAbsenceOrLeaveStatus(r.status)));
    const deptAbsenceEntries = groupAbsenceLeaveEntries(deptAbsenceRecords);
    if (deptAbsenceEntries.length > 0) {
      y = appendAbsenceLeaveAppendixToLandscapePdf({
        doc,
        entries: deptAbsenceEntries,
        profile,
        logoPng,
        periodBadge: sheetBadge,
        periodLabel: formattedDateLabel,
        marginX,
        usableWidth,
        startY: y + 2,
      });
    }

    if (y + 34 > pageHeight - 14) {
      doc.addPage();
      drawLandscapeHeader({
        doc,
        profile,
        logoPng,
        reportTitle: `${sheetTitle} (PENGESAHAN)`,
        periodBadge: sheetBadge,
        periodLabel: formattedDateLabel,
        isContinuation: true,
      });
      y = 26;
    } else {
      y += 7;
    }

    drawLandscapeSignatures(doc, y, marginX, `Ketua Divisi ${deptName}`);
  });

  addLandscapePageFooters(doc, `${profile.name} — Rekap Absensi Harian Per Divisi (${dateStr})`, marginX);
  doc.save(`Rekap_Absensi_Harian_Per_Divisi_${dateStr}.pdf`);
}

/**
 * Generates and downloads a direct one-click A4 Landscape PDF of the current day's
 * AttendanceDashboard overview (company header, 6 KPI summary cards, active filtered log table,
 * and 3-column approval signature block). Works reliably inside sandboxed iframes where window.print() is blocked.
 */
export async function exportDailyDashboardOverviewPDF(params: {
  workers: Worker[];
  todayRecords: AttendanceRecord[];
  filteredRecords: AttendanceRecord[];
  dateStr: string;
  formattedDate: string;
  filterSummary: string;
  documentTitle: string;
  companyProfile?: CompanyProfile;
  is24Hour?: boolean;
}): Promise<{ filename: string; recordCount: number; pageCount: number }> {
  const {
    workers,
    todayRecords,
    filteredRecords,
    formattedDate,
    filterSummary,
    documentTitle,
    companyProfile,
    is24Hour = true,
  } = params;

  const profile = companyProfile || COMPANY_PROFILE;
  const logoPng = await resolveLogoPngDataUrl(profile.logoUrl);

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth(); // 297mm
  const pageHeight = doc.internal.pageSize.getHeight(); // 210mm
  const marginX = 12;
  const usableWidth = pageWidth - marginX * 2; // 273mm

  const metrics = calculateDisciplineMetrics(todayRecords, workers.length);
  const activeOnSite = todayRecords.filter(
    (r) => !isAbsenceOrLeaveStatus(r.status) && !r.checkOutTime
  ).length;
  const presentPct = Math.round((metrics.totalPresent / (workers.length || 1)) * 100);

  drawLandscapeHeader({
    doc,
    profile,
    logoPng,
    reportTitle: 'RINGKASAN PRESENSI HARIAN LAPANGAN (DASHBOARD OVERVIEW)',
    periodBadge: 'RINGKASAN HARIAN',
    periodLabel: formattedDate,
    isContinuation: false,
  });

  let y = 31;

  // Filter summary strip
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(marginX, y, usableWidth, 6.5, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(51, 65, 85);
  doc.text(`Filter Aktif: ${filterSummary}`, marginX + 3, y + 4.3);
  doc.setFont('helvetica', 'normal');
  doc.text(
    `Format Jam: ${is24Hour ? '24 Jam (WIB)' : '12 Jam (AM/PM)'}`,
    pageWidth - marginX - 3,
    y + 4.3,
    { align: 'right' }
  );

  y += 9;

  // 6 KPI Cards Row
  const kpiCards: Array<{
    label: string;
    value: string;
    sub: string;
    accent: [number, number, number];
  }> = [
    {
      label: 'TOTAL TENAGA KERJA',
      value: String(workers.length),
      sub: 'Terdaftar di Proyek',
      accent: [79, 70, 229],
    },
    {
      label: 'HADIR HARI INI',
      value: String(metrics.totalPresent),
      sub: `${presentPct}% dari total`,
      accent: [5, 150, 105],
    },
    {
      label: 'TEPAT WAKTU',
      value: String(metrics.totalOnTime),
      sub: `${metrics.punctualityRate}% Punctual`,
      accent: [37, 99, 235],
    },
    {
      label: 'TERLAMBAT',
      value: String(metrics.totalLate),
      sub: 'Perlu konfirmasi HRD',
      accent: [217, 119, 6],
    },
    {
      label: 'AKTIF DI LAPANGAN',
      value: String(activeOnSite),
      sub: 'Belum check-out',
      accent: [8, 145, 178],
    },
    {
      label: 'BELUM ABSEN',
      value: String(metrics.totalAbsent),
      sub: 'Belum terdeteksi di pos',
      accent: [220, 38, 38],
    },
  ];

  const kpiGap = 3;
  const kpiW = (usableWidth - kpiGap * (kpiCards.length - 1)) / kpiCards.length;
  const kpiH = 18;

  kpiCards.forEach((card, idx) => {
    const cx = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(cx, y, kpiW, kpiH, 2, 2, 'FD');

    // Top accent bar
    doc.setFillColor(...card.accent);
    doc.rect(cx + 0.5, y + 0.5, kpiW - 1, 1.6, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, cx + 2.5, y + 5.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(...card.accent);
    doc.text(card.value, cx + 2.5, y + 12.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.2);
    doc.setTextColor(71, 85, 105);
    doc.text(card.sub, cx + 2.5, y + 16.2);
  });

  y += kpiH + 5;

  const drawOverviewTableHeader = (yPos: number) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, yPos, usableWidth, 7.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.7);
    doc.setTextColor(255, 255, 255);

    const textY = yPos + 5;
    doc.text('NO', marginX + 2, textY);
    doc.text('KODE', marginX + 9, textY);
    doc.text('NAMA PEKERJA', marginX + 28, textY);
    doc.text('DIVISI / JABATAN', marginX + 71, textY);
    doc.text('JAM MASUK', marginX + 123, textY);
    doc.text('JAM KELUAR', marginX + 146, textY);
    doc.text('STATUS', marginX + 170, textY);
    doc.text('ADMIN / PETUGAS', marginX + 190, textY);
    doc.text('CATATAN / ANOMALI', marginX + 225, textY);
  };

  drawOverviewTableHeader(y);
  y += 7.5;

  if (filteredRecords.length === 0) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(marginX, y, usableWidth, 12, 'FD');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Tidak ada catatan presensi yang cocok dengan filter hari ini.',
      marginX + usableWidth / 2,
      y + 7.2,
      { align: 'center' }
    );
    y += 12;
  } else {
    const rowHeight = 8;
    filteredRecords.forEach((r, idx) => {
      if (y + rowHeight > pageHeight - 20) {
        doc.addPage();
        drawLandscapeHeader({
          doc,
          profile,
          logoPng,
          reportTitle: 'RINGKASAN PRESENSI HARIAN LAPANGAN (LANJUTAN)',
          periodBadge: 'RINGKASAN HARIAN',
          periodLabel: formattedDate,
          isContinuation: true,
        });
        y = 24;
        drawOverviewTableHeader(y);
        y += 7.5;
      }

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, usableWidth, rowHeight, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.line(marginX, y + rowHeight, marginX + usableWidth, y + rowHeight);

      const textY = y + 5.2;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.1);
      doc.setTextColor(71, 85, 105);
      doc.text(String(idx + 1), marginX + 2, textY);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(55, 48, 163);
      doc.text((r.workerCode || '-').slice(0, 10), marginX + 9, textY);

      doc.setTextColor(15, 23, 42);
      doc.text((r.workerName || '-').slice(0, 22), marginX + 28, textY);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.5);
      doc.setTextColor(51, 65, 85);
      doc.text(`${r.role} • ${r.department}`.slice(0, 29), marginX + 71, textY);

      const isAbsence = isAbsenceOrLeaveStatus(r.status);
      const nonPresentLabel = getPdfNonPresentStatusText(r.status);

      // Jam Masuk + telat info
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.1);
      if (isAbsence) {
        setPdfNonPresentStatusColor(doc, r.status);
        doc.text(nonPresentLabel, marginX + 123, textY);
      } else {
        doc.setTextColor(15, 23, 42);
        const checkInDisplay = formatTimeDisplay(r.checkInTime, is24Hour);
        doc.text(checkInDisplay, marginX + 123, r.lateMinutes > 0 ? y + 3.8 : textY);
        if (r.lateMinutes > 0) {
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(5.7);
          doc.setTextColor(217, 119, 6);
          doc.text(`+${formatCompactDuration(r.lateMinutes)}`, marginX + 123, y + 6.9);
        }
      }

      // Jam Keluar + lembur info
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.1);
      if (isAbsence) {
        setPdfNonPresentStatusColor(doc, r.status);
        doc.text(nonPresentLabel, marginX + 146, textY);
      } else if (r.checkOutTime) {
        doc.setTextColor(15, 23, 42);
        doc.text(formatTimeDisplay(r.checkOutTime, is24Hour), marginX + 146, r.overtimeHours ? y + 3.8 : textY);
      } else {
        doc.setTextColor(8, 145, 178);
        doc.text('Di Lokasi', marginX + 146, r.overtimeHours ? y + 3.8 : textY);
      }
      if (!isAbsence && r.overtimeHours) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(5.7);
        doc.setTextColor(217, 119, 6);
        doc.text(`Lembur ${r.overtimeHours}j`, marginX + 146, y + 6.9);
      }

      // Status
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.1);
      if (r.status === 'Hadir') doc.setTextColor(5, 150, 105);
      else if (r.status === 'Terlambat') doc.setTextColor(217, 119, 6);
      else if (r.status === 'Lembur') doc.setTextColor(79, 70, 229);
      else setPdfNonPresentStatusColor(doc, r.status);
      doc.text(r.status, marginX + 170, textY);

      // Admin / Petugas
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(15, 23, 42);
      doc.text((r.recordedBy || 'Petugas Pos Kios').slice(0, 19), marginX + 190, y + 3.9);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.5);
      doc.setTextColor(100, 116, 139);
      doc.text(isAbsence ? 'Input HRD' : r.verificationMethod, marginX + 190, y + 6.9);

      // Notes / Absence Reasons / Anomalies
      const noteText = formatAbsenceReasonSummary(r);
      if (r.anomalyFlags && r.anomalyFlags.length > 0) {
        doc.setTextColor(180, 83, 9);
      } else if (isAbsence) {
        doc.setTextColor(15, 23, 42);
      } else {
        doc.setTextColor(71, 85, 105);
      }
      doc.setFontSize(6.4);
      doc.text(noteText.slice(0, 36), marginX + 225, textY);

      y += rowHeight;
    });
  }

  // Attach Lampiran Catatan Absen, Izin, Sakit & Cuti when present
  const absenceEntries = groupAbsenceLeaveEntries(filteredRecords);
  if (absenceEntries.length > 0) {
    y = appendAbsenceLeaveAppendixToLandscapePdf({
      doc,
      entries: absenceEntries,
      profile,
      logoPng,
      periodBadge: 'LAMPIRAN IZIN/SAKIT',
      periodLabel: formattedDate,
      marginX,
      usableWidth,
      startY: y + 2,
    });
  }

  // Signature block
  if (y + 34 > pageHeight - 14) {
    doc.addPage();
    drawLandscapeHeader({
      doc,
      profile,
      logoPng,
      reportTitle: 'RINGKASAN PRESENSI HARIAN LAPANGAN (PENGESAHAN)',
      periodBadge: 'RINGKASAN HARIAN',
      periodLabel: formattedDate,
      isContinuation: true,
    });
    y = 26;
  } else {
    y += 7;
  }

  drawLandscapeSignatures(doc, y, marginX, 'Ketua Divisi Masing-Masing');

  addLandscapePageFooters(
    doc,
    `${profile.name} — Ringkasan Presensi Harian (${formattedDate})`,
    marginX
  );

  const filename = `${documentTitle}.pdf`;
  doc.save(filename);

  return {
    filename,
    recordCount: filteredRecords.length,
    pageCount: doc.getNumberOfPages(),
  };
}

/**
 * Generates a dedicated print-ready A4 Landscape PDF for Lampiran Absen, Izin, Sakit & Jadwal Cuti
 * (either full summary or individual worker proof slip), embedding uploaded image proofs of surat sakit,
 * showing "Diinput Oleh" (Admin name), and closing with the standard 3-column signature block.
 */
export async function exportAbsenceLeaveReportPDF(params: {
  entries: GroupedAbsenceLeaveEntry[];
  companyProfile?: CompanyProfile;
  titleLabel?: string;
  periodLabel?: string;
}): Promise<{ filename: string; entryCount: number; pageCount: number }> {
  const { entries, companyProfile, titleLabel, periodLabel } = params;
  const profile = companyProfile || COMPANY_PROFILE;
  const logoPng = await resolveLogoPngDataUrl(profile.logoUrl);

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 12;
  const usableWidth = pageWidth - marginX * 2;
  const isSingle = entries.length === 1;
  const singleEntry = isSingle ? entries[0] : null;

  const resolvedPeriod =
    periodLabel ||
    (singleEntry
      ? formatDateRangeIndonesian(singleEntry.startDate, singleEntry.endDate)
      : formatShortIndonesianDate(new Date().toISOString().slice(0, 10)));

  const resolvedTitle =
    titleLabel ||
    (singleEntry
      ? `BUKTI CATATAN ${singleEntry.status.toUpperCase()} PEKERJA — ${singleEntry.workerName.toUpperCase()}`
      : 'LAMPIRAN REKAP CATATAN ABSEN, IZIN, SAKIT & JADWAL CUTI');

  drawLandscapeHeader({
    doc,
    profile,
    logoPng,
    reportTitle: resolvedTitle,
    periodBadge: singleEntry ? `LAMPIRAN ${singleEntry.status.toUpperCase()}` : 'LAMPIRAN ABSEN',
    periodLabel: resolvedPeriod,
  });

  let y = 32;

  if (entries.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text('Belum ada catatan absen, izin, sakit, atau cuti untuk dicetak.', marginX, 48);
    drawLandscapeSignatures(doc, 65, marginX, 'Ketua Divisi Masing-Masing');
  } else {
    y = appendAbsenceLeaveAppendixToLandscapePdf({
      doc,
      entries,
      profile,
      logoPng,
      periodBadge: singleEntry ? `LAMPIRAN ${singleEntry.status.toUpperCase()}` : 'LAMPIRAN ABSEN',
      periodLabel: resolvedPeriod,
      marginX,
      usableWidth,
      startY: y,
      forceNewPage: false,
    });

    // Embed uploaded image proofs of Surat Sakit directly onto hardcopy PDF
    const imageProofEntries = entries.filter(
      (e) =>
        e.attachmentDataUrl &&
        (e.attachmentMimeType?.startsWith('image/') || e.attachmentDataUrl.startsWith('data:image/'))
    );

    for (const proofEntry of imageProofEntries) {
      if (y + 82 > pageHeight - 18) {
        doc.addPage();
        drawLandscapeHeader({
          doc,
          profile,
          logoPng,
          reportTitle: 'LAMPIRAN FOTO BUKTI SURAT SAKIT PEKERJA',
          periodBadge: 'BUKTI SURAT SAKIT',
          periodLabel: resolvedPeriod,
          isContinuation: true,
        });
        y = 24;
      } else {
        y += 6;
      }

      doc.setFillColor(253, 242, 248);
      doc.setDrawColor(249, 168, 212);
      doc.roundedRect(marginX, y, usableWidth, 74, 2, 2, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(157, 23, 77);
      doc.text(
        `BUKTI SURAT SAKIT: ${proofEntry.workerName} (${proofEntry.workerCode}) — Divisi ${proofEntry.department}`,
        marginX + 4,
        y + 6
      );
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(71, 85, 105);
      doc.text(
        `Tanggal: ${formatDateRangeIndonesian(proofEntry.startDate, proofEntry.endDate)} (${proofEntry.durationDays} Hari) • File: ${proofEntry.attachmentFileName || 'Foto Surat Sakit'} • Diinput oleh: ${proofEntry.recordedBy || 'Admin HRD'}`,
        marginX + 4,
        y + 10.5
      );

      try {
        const fmt = proofEntry.attachmentDataUrl!.includes('image/png') ? 'PNG' : 'JPEG';
        doc.addImage(proofEntry.attachmentDataUrl!, fmt, marginX + 4, y + 13, 95, 57, undefined, 'FAST');
      } catch {
        doc.setFont('helvetica', 'italic');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          `[Lampiran bukti: ${proofEntry.attachmentFileName || 'Dokumen terlampir di sistem'}]`,
          marginX + 4,
          y + 24
        );
      }

      y += 76;
    }

    // Also note any PDF-format surat sakit references clearly
    const pdfProofEntries = entries.filter(
      (e) => e.attachmentDataUrl && e.attachmentMimeType === 'application/pdf'
    );
    if (pdfProofEntries.length > 0) {
      if (y + 18 > pageHeight - 18) {
        doc.addPage();
        drawLandscapeHeader({
          doc,
          profile,
          logoPng,
          reportTitle: 'REFERENSI LAMPIRAN PDF SURAT SAKIT',
          periodBadge: 'BUKTI SURAT SAKIT',
          periodLabel: resolvedPeriod,
          isContinuation: true,
        });
        y = 24;
      } else {
        y += 4;
      }
      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      const boxH = 8 + pdfProofEntries.length * 4.5;
      doc.roundedRect(marginX, y, usableWidth, boxH, 1.5, 1.5, 'FD');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(15, 23, 42);
      doc.text('REFERENSI DOKUMEN PDF SURAT SAKIT TERLAMPIR DI SISTEM:', marginX + 3, y + 5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.6);
      doc.setTextColor(71, 85, 105);
      pdfProofEntries.forEach((pe, idx) => {
        doc.text(
          `${idx + 1}. ${pe.workerName} (${pe.workerCode}) — ${pe.attachmentFileName || 'surat-sakit.pdf'} (Diinput oleh: ${pe.recordedBy || 'Admin HRD'})`,
          marginX + 4,
          y + 9.5 + idx * 4.2
        );
      });
      y += boxH + 2;
    }

    if (y + 34 > pageHeight - 14) {
      doc.addPage();
      drawLandscapeHeader({
        doc,
        profile,
        logoPng,
        reportTitle: `${resolvedTitle} (PENGESAHAN)`,
        periodBadge: singleEntry ? `LAMPIRAN ${singleEntry.status.toUpperCase()}` : 'LAMPIRAN ABSEN',
        periodLabel: resolvedPeriod,
        isContinuation: true,
      });
      y = 26;
    } else {
      y += 8;
    }

    const middleRole = singleEntry
      ? `Ketua Divisi ${singleEntry.department}`
      : 'Ketua Divisi Masing-Masing';
    drawLandscapeSignatures(doc, y, marginX, middleRole);
  }

  addLandscapePageFooters(
    doc,
    `${profile.name} — Lampiran Catatan Absen, Izin, Sakit & Cuti`,
    marginX
  );

  const safeSlug = singleEntry
    ? `${singleEntry.status}_${singleEntry.workerCode}_${singleEntry.startDate}`.replace(/[^a-zA-Z0-9_-]+/g, '_')
    : `Lampiran_Absen_Izin_Sakit_Cuti_${new Date().toISOString().slice(0, 10)}`;
  const filename = `${safeSlug}.pdf`;
  doc.save(filename);

  return {
    filename,
    entryCount: entries.length,
    pageCount: doc.getNumberOfPages(),
  };
}

/**
 * Generates a print-ready A4 PDF document for K3 Helmet Stickers (Round Ø 65mm or Square 65x65mm)
 * and CR80 ID Cards (Portrait or Landscape), downloading directly without relying on browser window.print().
 */
export async function exportIdCardsAndStickersPDF(params: {
  workers: Worker[];
  companyProfile: CompanyProfile;
  formatType: 'id_card' | 'helmet_sticker';
  cardOrientation: 'portrait' | 'landscape';
  cardSize?: 'large' | 'cr80';
  stickerShape: 'round' | 'square';
  stickerSize?: 'large' | 'standard';
  qrCodeUrls?: Record<string, string>;
}): Promise<{ pageCount: number; itemCount: number; filename: string }> {
  const {
    workers,
    companyProfile,
    formatType,
    cardOrientation,
    cardSize = 'large',
    stickerShape,
    stickerSize = 'large',
    qrCodeUrls = {},
  } = params;

  const profile = companyProfile || COMPANY_PROFILE;
  const logoPng = await resolveLogoPngDataUrl(profile.logoUrl);

  // Deduplicate workers before resolving QR & photos
  const uniqueWorkers = new Map<string, Worker>();
  workers.forEach((w) => {
    if (!uniqueWorkers.has(w.id)) uniqueWorkers.set(w.id, w);
  });

  const resolvedQrs: Record<string, string> = { ...qrCodeUrls };
  const resolvedPhotos: Record<string, string | null> = {};

  await Promise.all(
    Array.from(uniqueWorkers.values()).map(async (w) => {
      if (!resolvedQrs[w.id]) {
        try {
          const payload = JSON.stringify({
            code: w.code,
            id: w.id,
            name: w.name,
            dept: w.department,
            token: w.faceFeatureToken,
          });
          resolvedQrs[w.id] = await QRCode.toDataURL(payload, {
            errorCorrectionLevel: 'H',
            margin: 1,
            width: 320,
            color: { dark: '#0f172a', light: '#ffffff' },
          });
        } catch {
          // Ignore QR failure
        }
      }
      if (hasWorkerPhoto(w.avatarUrl)) {
        resolvedPhotos[w.id] = await resolveLogoPngDataUrl(w.avatarUrl);
      }
    })
  );

  const isLargeLandscapePdf =
    formatType === 'id_card' && cardOrientation === 'landscape' && cardSize === 'large';

  const doc = new jsPDF({
    orientation: isLargeLandscapePdf ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  const drawA4SheetHeader = (pageIdx: number, totalPages: number) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(0, 0, pageWidth, 10.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(255, 255, 255);
    const sizeTag = cardSize === 'large' ? 'BESAR LANYARD' : 'CR80 ATM';
    const stickerMm = stickerSize === 'large' ? '85mm' : '65mm';
    const title =
      formatType === 'helmet_sticker'
        ? `STIKER QR PEKERJA (${stickerShape === 'round' ? `BULAT Ø ${stickerMm}` : `KOTAK ${stickerMm}`})`
        : `KARTU IDENTITAS (${cardOrientation === 'portrait' ? 'PORTRAIT' : 'LANDSCAPE'} • ${sizeTag})`;
    doc.text(`${profile.name.toUpperCase()} — ${title}`, 8, 6.8);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.2);
    doc.setTextColor(203, 213, 225);
    doc.text(`Hal. ${pageIdx + 1}/${totalPages} • ${workers.length} Unit (A4 100% Skala)`, pageWidth - 8, 6.8, {
      align: 'right',
    });

    doc.setFont('helvetica', 'italic');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Cetak ukuran 100% (Actual Size) pada kertas stiker vinyl / PVC A4 tanpa fit-to-page agar ukuran presisi.',
      pageWidth / 2,
      pageHeight - 4.5,
      { align: 'center' }
    );
  };

  if (formatType === 'helmet_sticker') {
    const isLargeSticker = stickerSize === 'large';
    const size = isLargeSticker ? 85 : 65; // 85mm Besar (6/hal) or 65mm Standar (12/hal)
    const cols = isLargeSticker ? 2 : 3;
    const rowsPerPage = isLargeSticker ? 3 : 4;
    const perPage = cols * rowsPerPage;
    const gapX = isLargeSticker ? 14 : 3;
    const gapY = isLargeSticker ? 6.5 : 3.5;
    const s = size / 65; // ~1.308x for 85mm, 1.0x for 65mm
    const startX = (pageWidth - (cols * size + (cols - 1) * gapX)) / 2;
    const startY = isLargeSticker ? 16 : 14.5;
    const totalPages = Math.max(1, Math.ceil(workers.length / perPage));

    drawA4SheetHeader(0, totalPages);

    workers.forEach((worker, idx) => {
      const pageIdx = Math.floor(idx / perPage);
      const posOnPage = idx % perPage;
      if (idx > 0 && posOnPage === 0) {
        doc.addPage();
        drawA4SheetHeader(pageIdx, totalPages);
      }

      const col = posOnPage % cols;
      const row = Math.floor(posOnPage / cols);
      const x = startX + col * (size + gapX);
      const y = startY + row * (size + gapY);
      const cx = x + size / 2;
      const cy = y + size / 2;
      const isRound = stickerShape === 'round';

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(30, 41, 59);
      doc.setLineWidth(0.5);
      if (isRound) {
        doc.circle(cx, cy, size / 2, 'FD');
        doc.setDrawColor(203, 213, 225);
        doc.setLineWidth(0.25);
        doc.circle(cx, cy, size / 2 - 1.8 * s, 'S');
      } else {
        doc.roundedRect(x, y, size, size, 4.5 * s, 4.5 * s, 'FD');
      }

      // 1. Company Name Only (Top)
      const companyY = y + (isRound ? 10.5 : 6.4) * s;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize((isRound ? 6.4 : 7.4) * s);
      doc.setTextColor(15, 23, 42);
      doc.text(profile.name.slice(0, isRound ? 22 : 28).toUpperCase(), cx, companyY, {
        align: 'center',
      });

      // 2. Large Dominant QR Code (Center)
      const qrSize = (isRound ? 35.5 : 41) * s;
      const qrX = cx - qrSize / 2;
      const qrY = isRound ? cy - qrSize / 2 : y + 10.2 * s;
      const qrUrl = resolvedQrs[worker.id];
      if (qrUrl) {
        try {
          doc.addImage(qrUrl, 'PNG', qrX, qrY, qrSize, qrSize);
        } catch {
          doc.rect(qrX, qrY, qrSize, qrSize);
        }
      }

      // 3. Worker Name Only (Bottom)
      const nameY = isRound ? y + size - 8.2 * s : y + size - 5.2 * s;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize((isRound ? 8.6 : 9.8) * s);
      doc.setTextColor(15, 23, 42);
      doc.text(worker.name.slice(0, isRound ? 20 : 26), cx, nameY, { align: 'center' });
    });

    const filename = `Stiker_QR_${stickerShape === 'round' ? 'Bulat' : 'Kotak'}_${size}mm_A4.pdf`;
    doc.save(filename);
    return { pageCount: totalPages, itemCount: workers.length, filename };
  }

  // PORTRAIT ID CARD: Large Lanyard (84x128mm, 4/page) OR CR80 (56x86mm, 9/page)
  if (cardOrientation === 'portrait') {
    const isLarge = cardSize === 'large';
    const cardW = isLarge ? 84 : 56;
    const cardH = isLarge ? 128 : 86;
    const cols = isLarge ? 2 : 3;
    const rowsPerPage = isLarge ? 2 : 3;
    const perPage = cols * rowsPerPage;
    const gapX = isLarge ? 12 : 8;
    const gapY = isLarge ? 8 : 5;
    const s = cardW / 56; // scale factor (1.5x for large, 1.0x for cr80)
    const startX = (pageWidth - (cols * cardW + (cols - 1) * gapX)) / 2;
    const startY = isLarge ? 15 : 14;
    const totalPages = Math.max(1, Math.ceil(workers.length / perPage));
    const radius = 3 * s;

    drawA4SheetHeader(0, totalPages);

    workers.forEach((worker, idx) => {
      const pageIdx = Math.floor(idx / perPage);
      const posOnPage = idx % perPage;
      if (idx > 0 && posOnPage === 0) {
        doc.addPage();
        drawA4SheetHeader(pageIdx, totalPages);
      }

      const col = posOnPage % cols;
      const row = Math.floor(posOnPage / cols);
      const x = startX + col * (cardW + gapX);
      const y = startY + row * (cardH + gapY);
      const cx = x + cardW / 2;

      // 1. Base white card background
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(x, y, cardW, cardH, radius, radius, 'F');

      // 2. Top dark header band with gold bottom accent
      const headerH = 16.5 * s;
      doc.setFillColor(15, 23, 42);
      doc.roundedRect(x, y, cardW, headerH, radius, radius, 'F');
      doc.rect(x, y + headerH - radius, cardW, radius, 'F');
      doc.setFillColor(251, 191, 36);
      doc.rect(x, y + headerH - 0.8 * s, cardW, 0.8 * s, 'F');

      const hasLogo = Boolean(logoPng);
      if (logoPng) {
        try {
          doc.setFillColor(255, 255, 255);
          doc.roundedRect(x + 2.8 * s, y + 3 * s, 9.5 * s, 9.5 * s, 1.4 * s, 1.4 * s, 'F');
          doc.addImage(logoPng, 'PNG', x + 3.4 * s, y + 3.6 * s, 8.3 * s, 8.3 * s);
        } catch {
          // Ignore logo error
        }
      }

      const headerTextX = hasLogo ? x + 14 * s : cx;
      const headerMaxW = hasLogo ? cardW - 16.5 * s : cardW - 6 * s;
      const alignOpt = hasLogo ? undefined : ({ align: 'center' } as const);

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(4.9 * s);
      doc.setTextColor(251, 191, 36);
      doc.text('KARTU IDENTITAS PEKERJA', headerTextX, y + 5.6 * s, alignOpt);

      doc.setFont('helvetica', 'bold');
      doc.setTextColor(255, 255, 255);
      const compFit = fitSingleLineText(doc, profile.name.toUpperCase(), headerMaxW, 6.8 * s, 4.8 * s);
      doc.setFontSize(compFit.fontSize);
      doc.text(compFit.text, headerTextX, y + 10.1 * s, alignOpt);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(203, 213, 225);
      const subFit = fitSingleLineText(doc, profile.subTitle || '', headerMaxW, 4.6 * s, 3.8 * s);
      doc.setFontSize(subFit.fontSize);
      doc.text(subFit.text, headerTextX, y + 13.7 * s, alignOpt);

      // 3. Body vertical layout (zero-overlap guaranteed between header & footer)
      const footerH = 7.4 * s;
      const bodyTop = y + headerH + 2.4 * s;
      const bodyBottom = y + cardH - footerH - 2.2 * s;
      const photo = resolvedPhotos[worker.id];
      const hasBlood = Boolean(worker.bloodType?.trim());
      let cursorY = bodyTop;

      if (photo) {
        const photoSize = 15.5 * s;
        try {
          doc.addImage(photo, 'PNG', cx - photoSize / 2, cursorY, photoSize, photoSize);
          doc.setDrawColor(79, 70, 229);
          doc.setLineWidth(0.45);
          doc.roundedRect(cx - photoSize / 2, cursorY, photoSize, photoSize, 2 * s, 2 * s, 'S');
          if (hasBlood) {
            // Compact blood badge neatly anchored at top-right of photo
            const bx = cx + photoSize / 2 - 4.5 * s;
            const by = cursorY - 0.8 * s;
            doc.setFillColor(220, 38, 38);
            doc.roundedRect(bx, by, 7.6 * s, 3.8 * s, 1 * s, 1 * s, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(4.5 * s);
            doc.setTextColor(255, 255, 255);
            doc.text(worker.bloodType.trim(), bx + 3.8 * s, by + 2.7 * s, { align: 'center' });
          }
          cursorY += photoSize + 2.4 * s;
        } catch {
          cursorY += 1.5 * s;
        }
      } else if (hasBlood) {
        doc.setFillColor(220, 38, 38);
        doc.roundedRect(cx - 8.5 * s, cursorY, 17 * s, 4.6 * s, 1.2 * s, 1.2 * s, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(5.2 * s);
        doc.setTextColor(255, 255, 255);
        doc.text(`GOL. ${worker.bloodType.trim()}`, cx, cursorY + 3.2 * s, { align: 'center' });
        cursorY += 6.6 * s;
      } else {
        cursorY += 1.5 * s;
      }

      const textMaxW = cardW - 6 * s;

      // Worker Name
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      const nameFit = fitSingleLineText(doc, worker.name, textMaxW, 8.8 * s, 5.8 * s);
      doc.setFontSize(nameFit.fontSize);
      doc.text(nameFit.text, cx, cursorY + 2.4 * s, { align: 'center' });
      cursorY += 5.4 * s;

      // Worker Role
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(67, 56, 202);
      const roleFit = fitSingleLineText(doc, worker.role.toUpperCase(), textMaxW, 6.2 * s, 4.6 * s);
      doc.setFontSize(roleFit.fontSize);
      doc.text(roleFit.text, cx, cursorY + 1.1 * s, { align: 'center' });
      cursorY += 3.9 * s;

      // Worker Division (Divisi)
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(71, 85, 105);
      const deptFit = fitSingleLineText(doc, `Divisi ${worker.department}`, textMaxW, 5.6 * s, 4.4 * s);
      doc.setFontSize(deptFit.fontSize);
      doc.text(deptFit.text, cx, cursorY + 0.8 * s, { align: 'center' });
      cursorY += 3.2 * s;

      // Code pill reserved at bottom of body, QR cleanly sized into remaining space
      const codePillH = 5.2 * s;
      const codePillY = bodyBottom - codePillH;
      const availableForQrBox = Math.max(15 * s, codePillY - cursorY - 2 * s);
      const qrBoxSize = Math.min(photo ? 22.5 * s : 28.5 * s, availableForQrBox);
      const qrBoxY = cursorY + (availableForQrBox - qrBoxSize) / 2;
      const qrPad = 1.6 * s;
      const qrImgSize = qrBoxSize - qrPad * 2;

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.3);
      doc.roundedRect(cx - qrBoxSize / 2, qrBoxY, qrBoxSize, qrBoxSize, 1.8 * s, 1.8 * s, 'FD');

      const qrUrl = resolvedQrs[worker.id];
      if (qrUrl) {
        try {
          doc.addImage(qrUrl, 'PNG', cx - qrImgSize / 2, qrBoxY + qrPad, qrImgSize, qrImgSize);
        } catch {
          // Ignore
        }
      }

      // Worker Code Badge Pill
      const codePillW = Math.min(cardW - 14 * s, 26 * s);
      doc.setFillColor(15, 23, 42);
      doc.roundedRect(cx - codePillW / 2, codePillY, codePillW, codePillH, 1.4 * s, 1.4 * s, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(255, 255, 255);
      const codeFit = fitSingleLineText(doc, worker.code, codePillW - 3 * s, 6.8 * s, 5 * s);
      doc.setFontSize(codeFit.fontSize);
      doc.text(codeFit.text, cx, codePillY + codePillH * 0.69, { align: 'center' });

      // 4. Bottom yellow safety footer (clean rounded bottom corners, no Darurat/Ketua)
      doc.setFillColor(251, 191, 36);
      doc.roundedRect(x, y + cardH - footerH, cardW, footerH, radius, radius, 'F');
      doc.rect(x, y + cardH - footerH, cardW, radius, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      const footFit = fitSingleLineText(
        doc,
        'SAFETY FIRST • UTAMAKAN KESELAMATAN KERJA',
        cardW - 5 * s,
        4.7 * s,
        3.8 * s
      );
      doc.setFontSize(footFit.fontSize);
      doc.text(footFit.text, cx, y + cardH - footerH / 2 + 1.1 * s, { align: 'center' });

      // 5. Final crisp outer card border stroked on top so corners are always sharp & clean
      doc.setDrawColor(148, 163, 184);
      doc.setLineWidth(0.45);
      doc.roundedRect(x, y, cardW, cardH, radius, radius, 'S');
    });

    const filename = `ID_Card_Portrait_${cardSize === 'large' ? 'Besar_Lanyard' : 'CR80'}_A4.pdf`;
    doc.save(filename);
    return { pageCount: totalPages, itemCount: workers.length, filename };
  }

  // LANDSCAPE ID CARD: Large Lanyard (128x80mm, 4/page on A4 Landscape) OR CR80 (88x55mm, 8/page on A4 Portrait)
  const isLarge = cardSize === 'large';
  const cardW = isLarge ? 128 : 88;
  const cardH = isLarge ? 80 : 55;
  const cols = 2;
  const rowsPerPage = isLarge ? 2 : 4;
  const perPage = cols * rowsPerPage;
  const gapX = isLarge ? 12 : 8;
  const gapY = isLarge ? 10 : 6;
  const s = cardW / 88; // ~1.45x for large lanyard, 1.0x for cr80
  const startX = (pageWidth - (cols * cardW + (cols - 1) * gapX)) / 2;
  const startY = isLarge ? 16 : 15;
  const totalPages = Math.max(1, Math.ceil(workers.length / perPage));
  const radius = 3 * s;

  drawA4SheetHeader(0, totalPages);

  workers.forEach((worker, idx) => {
    const pageIdx = Math.floor(idx / perPage);
    const posOnPage = idx % perPage;
    if (idx > 0 && posOnPage === 0) {
      doc.addPage();
      drawA4SheetHeader(pageIdx, totalPages);
    }

    const col = posOnPage % cols;
    const row = Math.floor(posOnPage / cols);
    const x = startX + col * (cardW + gapX);
    const y = startY + row * (cardH + gapY);

    // 1. Base white card background
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, y, cardW, cardH, radius, radius, 'F');

    // 2. Top Header Band with gold accent
    const headerH = 13.2 * s;
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(x, y, cardW, headerH, radius, radius, 'F');
    doc.rect(x, y + headerH - radius, cardW, radius, 'F');
    doc.setFillColor(251, 191, 36);
    doc.rect(x, y + headerH - 0.8 * s, cardW, 0.8 * s, 'F');

    if (logoPng) {
      try {
        doc.setFillColor(255, 255, 255);
        doc.roundedRect(x + 2.8 * s, y + 2 * s, 8.6 * s, 8.6 * s, 1.2 * s, 1.2 * s, 'F');
        doc.addImage(logoPng, 'PNG', x + 3.3 * s, y + 2.5 * s, 7.6 * s, 7.6 * s);
      } catch {
        // Ignore
      }
    }

    // Right code pill in header
    const pillW = 19 * s;
    const pillH = 5.8 * s;
    const pillX = x + cardW - pillW - 3 * s;
    const pillY = y + 3.2 * s;
    doc.setFillColor(67, 56, 202);
    doc.roundedRect(pillX, pillY, pillW, pillH, 1.4 * s, 1.4 * s, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(255, 255, 255);
    const codeFit = fitSingleLineText(doc, worker.code, pillW - 2.5 * s, 6.4 * s, 4.6 * s);
    doc.setFontSize(codeFit.fontSize);
    doc.text(codeFit.text, pillX + pillW / 2, pillY + pillH * 0.68, { align: 'center' });

    // Header company title clamped safely before code pill
    const hx = logoPng ? x + 13.2 * s : x + 3.8 * s;
    const headerMaxW = pillX - hx - 2.5 * s;
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(251, 191, 36);
    const compFit = fitSingleLineText(doc, profile.name.toUpperCase(), headerMaxW, 7.2 * s, 4.8 * s);
    doc.setFontSize(compFit.fontSize);
    doc.text(compFit.text, hx, y + 5.7 * s);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(203, 213, 225);
    const subFit = fitSingleLineText(
      doc,
      'KARTU IDENTITAS PRESENSI & BIOMETRIK PEKERJA',
      headerMaxW,
      5 * s,
      3.8 * s
    );
    doc.setFontSize(subFit.fontSize);
    doc.text(subFit.text, hx, y + 9.8 * s);

    // 3. Body geometry (strictly bounded between headerH and footerH)
    const footerH = 6.2 * s;
    const bodyTop = y + headerH + 2.2 * s;
    const bodyH = cardH - headerH - footerH - 4.4 * s;

    // Right QR framed box sized cleanly inside bodyH
    const qrFrameH = Math.min(bodyH, 29 * s);
    const qrImgSize = qrFrameH - 5.2 * s;
    const qrFrameW = qrImgSize + 3.2 * s;
    const qrFrameX = x + cardW - qrFrameW - 3.5 * s;
    const qrFrameY = bodyTop + (bodyH - qrFrameH) / 2;

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(qrFrameX, qrFrameY, qrFrameW, qrFrameH, 1.8 * s, 1.8 * s, 'FD');

    const qrUrl = resolvedQrs[worker.id];
    if (qrUrl) {
      try {
        doc.addImage(
          qrUrl,
          'PNG',
          qrFrameX + (qrFrameW - qrImgSize) / 2,
          qrFrameY + 1.2 * s,
          qrImgSize,
          qrImgSize
        );
      } catch {
        // Ignore
      }
    }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(4.6 * s);
    doc.setTextColor(71, 85, 105);
    doc.text('SCAN PRESENSI', qrFrameX + qrFrameW / 2, qrFrameY + qrFrameH - 1.3 * s, {
      align: 'center',
    });

    // Left Body (Optional Photo + Worker Name, Role, Division, optional Blood Type — NO Darurat/Ketua)
    const photo = resolvedPhotos[worker.id];
    let infoX = x + 4 * s;
    if (photo) {
      const photoSize = Math.min(20.5 * s, bodyH - 2 * s);
      const photoY = bodyTop + (bodyH - photoSize) / 2;
      try {
        doc.addImage(photo, 'PNG', x + 3.6 * s, photoY, photoSize, photoSize);
        doc.setDrawColor(79, 70, 229);
        doc.setLineWidth(0.45);
        doc.roundedRect(x + 3.6 * s, photoY, photoSize, photoSize, 1.6 * s, 1.6 * s, 'S');
        infoX = x + 3.6 * s + photoSize + 2.8 * s;
      } catch {
        // Ignore
      }
    }

    const infoMaxW = Math.max(20 * s, qrFrameX - infoX - 3 * s);
    const hasBloodType = Boolean(worker.bloodType?.trim());
    const contentBlockH = (hasBloodType ? 5.6 * s : 0) + 15.5 * s;
    let textY = bodyTop + Math.max(2 * s, (bodyH - contentBlockH) / 2);

    if (hasBloodType) {
      doc.setFillColor(220, 38, 38);
      doc.roundedRect(infoX, textY, 15.5 * s, 4.4 * s, 1 * s, 1 * s, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5 * s);
      doc.setTextColor(255, 255, 255);
      doc.text(`GOL. ${worker.bloodType.trim()}`, infoX + 7.75 * s, textY + 3.05 * s, {
        align: 'center',
      });
      textY += 7.6 * s;
    } else {
      textY += 3.5 * s;
    }

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    const nameFit = fitSingleLineText(doc, worker.name, infoMaxW, 9.8 * s, 6 * s);
    doc.setFontSize(nameFit.fontSize);
    doc.text(nameFit.text, infoX, textY);

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(67, 56, 202);
    const roleFit = fitSingleLineText(doc, worker.role, infoMaxW, 7.2 * s, 5 * s);
    doc.setFontSize(roleFit.fontSize);
    doc.text(roleFit.text, infoX, textY + 5 * s);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    const deptFit = fitSingleLineText(doc, `Divisi ${worker.department}`, infoMaxW, 6.4 * s, 4.6 * s);
    doc.setFontSize(deptFit.fontSize);
    doc.text(deptFit.text, infoX, textY + 9.6 * s);

    // 4. Footer Banner (clean rounded bottom corners)
    doc.setFillColor(251, 191, 36);
    doc.roundedRect(x, y + cardH - footerH, cardW, footerH, radius, radius, 'F');
    doc.rect(x, y + cardH - footerH, cardW, radius, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    const footFit = fitSingleLineText(
      doc,
      'UTAMAKAN KESELAMATAN & KESEHATAN KERJA • TIDAK DAPAT DIPINDAHTANGANKAN',
      cardW - 6 * s,
      5.2 * s,
      4 * s
    );
    doc.setFontSize(footFit.fontSize);
    doc.text(footFit.text, x + cardW / 2, y + cardH - footerH / 2 + 1.1 * s, {
      align: 'center',
    });

    // 5. Final crisp outer border stroked on top
    doc.setDrawColor(148, 163, 184);
    doc.setLineWidth(0.45);
    doc.roundedRect(x, y, cardW, cardH, radius, radius, 'S');
  });

  const filename = `ID_Card_Landscape_${cardSize === 'large' ? 'Besar_Lanyard' : 'CR80'}_A4.pdf`;
  doc.save(filename);
  return { pageCount: totalPages, itemCount: workers.length, filename };
}

import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import type { Student, AttendanceRecord, StudentDailyPerformance } from '../types/database';
import { isPresentStatus } from './statuses';
import { computePerformanceSummary } from './performanceStats';

export function exportAttendanceCsv(params: {
  className: string;
  dateRange: { start: string; end: string };
  students: Student[];
  records: AttendanceRecord[];
  appName: string;
}): void {
  const { className, dateRange, students, records, appName } = params;

  const headers = [
    'Roll No',
    'Student Name',
    'Phone',
    'Total Sessions',
    'Present',
    'Absent',
    'Late',
    'Leave',
    'Attendance %',
  ];

  const rows = students.map((s) => {
    const studentRecs = records.filter((r) => r.student_id === s.id);
    const total = studentRecs.length;
    const present = studentRecs.filter((r) => isPresentStatus(r.status)).length;
    const absent = studentRecs.filter((r) => r.status === 'absent').length;
    const late = studentRecs.filter((r) => r.status === 'late').length;
    const leave = studentRecs.filter((r) => r.status === 'leave').length;
    const pct = total > 0 ? ((present / total) * 100).toFixed(1) + '%' : 'N/A';

    return [
      `"${s.roll_no || ''}"`,
      `"${s.name}"`,
      `"${s.parent_phone || ''}"`,
      total,
      present,
      absent,
      late,
      leave,
      `"${pct}"`,
    ].join(',');
  });

  const metadata = [
    `"${appName} - Attendance Report"`,
    `"Class: ${className}"`,
    `"Date Range: ${dateRange.start} to ${dateRange.end}"`,
    `"Generated: ${new Date().toISOString()}"`,
    '',
  ];

  const csvContent = [...metadata, headers.join(','), ...rows].join('\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `attendance_${className.toLowerCase().replace(/\s+/g, '_')}_${dateRange.start}_${dateRange.end}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}


function escapeSpreadsheetXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function exportAttendanceExcel(params: {
  className: string;
  dateRange: { start: string; end: string };
  students: Student[];
  records: AttendanceRecord[];
  appName: string;
}): void {
  const { className, dateRange, students, records, appName } = params;
  const dates: string[] = [];
  const cursor = new Date(`${dateRange.start}T12:00:00`);
  const lastDate = new Date(`${dateRange.end}T12:00:00`);
  while (cursor <= lastDate) {
    dates.push(cursor.toISOString().slice(0, 10));
    cursor.setDate(cursor.getDate() + 1);
  }

  const recordMap = new Map(
    records.map((record) => [`${record.student_id}|${record.attendance_date}`, record.status])
  );
  const xmlCell = (value: string | number, type: 'String' | 'Number' = 'String') =>
    `<Cell><Data ss:Type="${type}">${type === 'String' ? escapeSpreadsheetXml(String(value)) : value}</Data></Cell>`;
  const headerCell = (value: string) =>
    `<Cell ss:StyleID="Header"><Data ss:Type="String">${escapeSpreadsheetXml(value)}</Data></Cell>`;

  const detailRows = students.map((student) => {
    const studentRecords = records.filter((record) => record.student_id === student.id);
    const present = studentRecords.filter((record) => isPresentStatus(record.status)).length;
    const absent = studentRecords.filter((record) => record.status === 'absent').length;
    const late = studentRecords.filter((record) => record.status === 'late').length;
    const leave = studentRecords.filter((record) => record.status === 'leave').length;
    const total = studentRecords.length;
    const rate = total ? Number(((present / total) * 100).toFixed(1)) : 0;
    const dailyCells = dates.map((date) => {
      const status = recordMap.get(`${student.id}|${date}`);
      const label = status
        ? ({ present: 'Present', absent: 'Absent', late: 'Late', leave: 'Leave' } as const)[status]
        : '-';
      return xmlCell(label);
    });
    return `<Row>${[
      xmlCell(student.roll_no || '-'),
      xmlCell(student.name),
      ...dailyCells,
      xmlCell(total, 'Number'),
      xmlCell(present, 'Number'),
      xmlCell(absent, 'Number'),
      xmlCell(late, 'Number'),
      xmlCell(leave, 'Number'),
      xmlCell(rate, 'Number'),
    ].join('')}</Row>`;
  });

  const summaryRows = students.map((student) => {
    const studentRecords = records.filter((record) => record.student_id === student.id);
    const present = studentRecords.filter((record) => isPresentStatus(record.status)).length;
    const absent = studentRecords.filter((record) => record.status === 'absent').length;
    const late = studentRecords.filter((record) => record.status === 'late').length;
    const leave = studentRecords.filter((record) => record.status === 'leave').length;
    const total = studentRecords.length;
    const rate = total ? Number(((present / total) * 100).toFixed(1)) : 0;
    return `<Row>${[
      xmlCell(student.roll_no || '-'),
      xmlCell(student.name),
      xmlCell(total, 'Number'),
      xmlCell(present, 'Number'),
      xmlCell(absent, 'Number'),
      xmlCell(late, 'Number'),
      xmlCell(leave, 'Number'),
      xmlCell(rate, 'Number'),
    ].join('')}</Row>`;
  });

  const detailHeaders = [
    headerCell('Roll No'),
    headerCell('Student Name'),
    ...dates.map(headerCell),
    ...['Total Sessions', 'Present', 'Absent', 'Late', 'Leave', 'Attendance %'].map(headerCell),
  ].join('');
  const summaryHeaders = [
    'Roll No', 'Student Name', 'Total Sessions', 'Present', 'Absent', 'Late', 'Leave', 'Attendance %',
  ].map(headerCell).join('');

  const workbook = `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Center"/><Font ss:FontName="Arial" ss:Size="10"/></Style>
  <Style ss:ID="Header"><Interior ss:Color="#DBEAFE" ss:Pattern="Solid"/><Font ss:Bold="1" ss:Color="#1E3A8A"/><Alignment ss:Horizontal="Center" ss:Vertical="Center" ss:WrapText="1"/></Style>
 </Styles>
 <Worksheet ss:Name="Daily Attendance">
  <Table>
   <Row><Cell ss:MergeAcross="${Math.max(1, dates.length + 7)}"><Data ss:Type="String">${escapeSpreadsheetXml(appName)} - ${escapeSpreadsheetXml(className)}</Data></Cell></Row>
   <Row><Cell ss:MergeAcross="${Math.max(1, dates.length + 7)}"><Data ss:Type="String">Period: ${dateRange.start} to ${dateRange.end}</Data></Cell></Row>
   <Row>${detailHeaders}</Row>
   ${detailRows.join('\n   ')}
  </Table>
  <WorksheetOptions xmlns="urn:schemas-microsoft-com:office:excel"><FreezePanes/><FrozenNoSplit/><SplitHorizontal>3</SplitHorizontal><TopRowBottomPane>3</TopRowBottomPane><ActivePane>2</ActivePane></WorksheetOptions>
 </Worksheet>
 <Worksheet ss:Name="Summary">
  <Table>
   <Row><Cell ss:MergeAcross="7"><Data ss:Type="String">${escapeSpreadsheetXml(appName)} - Attendance Summary</Data></Cell></Row>
   <Row><Cell ss:MergeAcross="7"><Data ss:Type="String">Class: ${escapeSpreadsheetXml(className)} | Period: ${dateRange.start} to ${dateRange.end}</Data></Cell></Row>
   <Row>${summaryHeaders}</Row>
   ${summaryRows.join('\n   ')}
  </Table>
 </Worksheet>
</Workbook>`;

  const blob = new Blob(['\uFEFF', workbook], {
    type: 'application/vnd.ms-excel;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `Hazri_Attendance_${className.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${dateRange.start}_to_${dateRange.end}.xls`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function exportAttendancePdf(params: {
  className: string;
  dateRange: { start: string; end: string };
  students: Student[];
  records: AttendanceRecord[];
  appName: string;
}): void {
  const { className, dateRange, students, records, appName } = params;

  const doc = new jsPDF();

  doc.setFontSize(18);
  doc.setTextColor(37, 99, 235);
  doc.text(appName, 14, 20);

  doc.setFontSize(12);
  doc.setTextColor(50, 50, 50);
  doc.text(`Class: ${className}`, 14, 28);
  doc.text(`Period: ${dateRange.start} to ${dateRange.end}`, 14, 34);

  const tableData = students.map((s) => {
    const studentRecs = records.filter((r) => r.student_id === s.id);
    const total = studentRecs.length;
    const present = studentRecs.filter((r) => isPresentStatus(r.status)).length;
    const absent = studentRecs.filter((r) => r.status === 'absent').length;
    const late = studentRecs.filter((r) => r.status === 'late').length;
    const leave = studentRecs.filter((r) => r.status === 'leave').length;
    const pct = total > 0 ? `${((present / total) * 100).toFixed(0)}%` : '-';

    return [
      s.roll_no || '-',
      s.name,
      s.parent_phone || '-',
      total.toString(),
      present.toString(),
      absent.toString(),
      late.toString(),
      leave.toString(),
      pct,
    ];
  });

  const runAutoTable =
    typeof autoTable === 'function'
      ? autoTable
      : ((autoTable as unknown as { default?: typeof autoTable })?.default ?? autoTable);

  runAutoTable(doc, {
    startY: 40,
    head: [['Roll', 'Name', 'Phone', 'Total', 'Present', 'Absent', 'Late', 'Leave', 'Rate']],
    body: tableData,
    theme: 'grid',
    headStyles: { fillColor: [37, 99, 235], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14 },
  });

  doc.save(`HazriReport_${className.replace(/\s+/g, '_')}_${dateRange.start}.pdf`);
}

export function exportPerformancePdf(params: {
  title: string;
  subtitle: string;
  dateRange: { start: string; end: string };
  students: Student[];
  records: StudentDailyPerformance[];
  appName: string;
}): void {
  const { title, subtitle, dateRange, students, records, appName } = params;
  const doc = new jsPDF({ orientation: 'landscape' });

  doc.setFontSize(18);
  doc.setTextColor(37, 99, 235);
  doc.text(`${appName} - Daily Sabaq & Attendance Report`, 14, 18);

  doc.setFontSize(11);
  doc.setTextColor(50, 50, 50);
  doc.text(`${title} | ${subtitle}`, 14, 25);
  doc.text(`Period: ${dateRange.start} to ${dateRange.end}`, 14, 31);

  const summary = computePerformanceSummary(records);
  doc.setFontSize(10);
  doc.text(
    `Records: ${summary.totalDays} | Present: ${summary.daysPresent} | Absent: ${summary.daysAbsent} | Sabaq: ${summary.sabaqListenedCount} (${summary.totalSabaqLines} lines) | Sabqi: ${summary.sabqiListenedCount} (${summary.totalSabqiLines} lines) | Manzil: ${summary.manzilListenedCount} (${summary.totalManzilLines} lines)`,
    14,
    38
  );

  const studentMap = new Map(students.map((s) => [s.id, s]));
  const sorted = [...records].sort((a, b) => b.record_date.localeCompare(a.record_date));

  const tableData = sorted.map((r) => {
    const st = studentMap.get(r.student_id);
    const sabaqLines = r.sabaq_listened ? r.sabaq_lines ?? 0 : 0;
    const sabqiLines = r.sabqi_listened ? r.sabqi_lines ?? 0 : 0;
    const manzilLines = r.manzil_listened ? r.manzil_lines ?? 0 : 0;
    const totalLines = sabaqLines + sabqiLines + manzilLines;

    return [
      r.record_date,
      st ? `${st.roll_no ? `#${st.roll_no} ` : ''}${st.name}` : '-',
      r.attendance_status.toUpperCase(),
      r.sabaq_listened ? `Yes (${sabaqLines} lines)` : 'No (0 lines)',
      r.sabqi_listened ? `Yes (${sabqiLines} lines)` : 'No (0 lines)',
      r.manzil_listened ? `Yes (${manzilLines} lines)` : 'No (0 lines)',
      totalLines.toString(),
    ];
  });

  const runAutoTable =
    typeof autoTable === 'function'
      ? autoTable
      : ((autoTable as unknown as { default?: typeof autoTable })?.default ?? autoTable);

  runAutoTable(doc, {
    startY: 44,
    head: [['Date', 'Student', 'Attendance', 'Sabaq', 'Sabqi', 'Manzil', 'Total Lines']],
    body: tableData,
    theme: 'grid',
    styles: { fontSize: 9, cellPadding: 2.5 },
    headStyles: { fillColor: [37, 99, 235], textColor: [255, 255, 255] },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    margin: { left: 14, right: 14 },
  });

  doc.save(`SabaqReport_${dateRange.start}_to_${dateRange.end}.pdf`);
}

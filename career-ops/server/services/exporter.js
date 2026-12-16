import ExcelJS from 'exceljs';
import { getJobs } from '../db.js';

export async function exportToExcel(filters = {}) {
  const jobs = getJobs(filters);
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Jobs');

  sheet.columns = [
    { header: '#',           key: 'num',         width: 5  },
    { header: 'Title',       key: 'title',        width: 35 },
    { header: 'Company',     key: 'company',      width: 20 },
    { header: 'URL',         key: 'url',          width: 50 },
    { header: 'Location',    key: 'location',     width: 15 },
    { header: 'Salary',      key: 'salary',       width: 15 },
    { header: 'Score',       key: 'score',        width: 8  },
    { header: 'Status',      key: 'status',       width: 12 },
    { header: 'Source',      key: 'source',       width: 12 },
    { header: 'Posted Date', key: 'posted_date',  width: 14 },
    { header: 'Scanned At',  key: 'scanned_at',   width: 20 },
    { header: 'Notes',       key: 'notes',        width: 30 },
  ];

  // Header style
  sheet.getRow(1).eachCell(cell => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
  });

  jobs.forEach((job, i) => {
    const row = sheet.addRow({
      num: i + 1,
      title: job.title,
      company: job.company,
      url: job.url,
      location: job.location,
      salary: job.salary,
      score: job.score || '',
      status: job.status,
      source: job.source,
      posted_date: job.posted_date ? job.posted_date.split('T')[0] : '',
      scanned_at: job.scanned_at ? job.scanned_at.split('T')[0] : '',
      notes: job.notes || '',
    });

    // Color rows by status
    const statusColors = {
      new: 'FFFFFFFF',
      applied: 'FFD1FAE5',
      rejected: 'FFFEE2E2',
      discarded: 'FFF3F4F6',
      evaluated: 'FFFEF3C7',
    };
    const color = statusColors[job.status] || 'FFFFFFFF';
    row.eachCell(cell => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } };
    });

    // Make URL clickable
    const urlCell = row.getCell('url');
    urlCell.value = { text: job.url, hyperlink: job.url };
    urlCell.font = { color: { argb: 'FF2563EB' }, underline: true };
  });

  sheet.autoFilter = { from: 'A1', to: 'L1' };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];

  return workbook;
}

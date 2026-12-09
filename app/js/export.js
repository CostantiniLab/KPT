// Export samples and depositions to CSV or Excel.

import { downloadBlob, fmtNum, machineLabel, solventSummary, STATUSES, Q_STATUSES, today } from './util.js';

function sampleRows(polymers) {
  return polymers.map((p) => ({
    'Sample ID': p.sample_id,
    'Polymer name': p.name,
    'Date delivered': p.date_delivered,
    Collaborators: p.collaborators.map((c) => c.name).join('; '),
    Institutions: p.institutions.join('; '),
    'Question from collaborator': p.question || '',
    'Question tags': p.tags.map((t) => t.name).join('; '),
    'Question status': Q_STATUSES[p.question_status] || p.question_status,
    Location: p.locationPath.join(' > '),
    Quantity: fmtNum(p.quantity_value),
    'Quantity unit': p.quantity_value != null ? p.quantity_unit : '',
    'Mn (kg/mol)': fmtNum(p.mn),
    'Mw (kg/mol)': fmtNum(p.mw),
    'Dispersity': fmtNum(p.dispersity),
    Status: STATUSES[p.status] || p.status,
    Notes: p.notes || '',
    Depositions: p.depositions.length,
    Files: p.files.map((f) => f.filename).join('; '),
  }));
}

function depositionRows(polymers, solventsById) {
  const rows = [];
  for (const p of polymers) {
    for (const d of p.depositions) {
      rows.push({
        'Deposition ID': d.deposition_code,
        'Sample ID': p.sample_id,
        'Polymer name': p.name,
        Date: d.deposited_on,
        Machine: machineLabel(d),
        Solvents: solventSummary(d.solvents, solventsById),
        Concentration: fmtNum(d.concentration_value),
        'Concentration unit': d.concentration_value != null ? d.concentration_unit : '',
        Comments: d.comments || '',
      });
    }
  }
  return rows;
}

function toCsv(rows) {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]);
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.map(esc).join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\r\n');
}

export function exportCsv(polymers, data, which = 'samples') {
  const rows = which === 'samples' ? sampleRows(polymers) : depositionRows(polymers, data.solvents);
  // BOM so that Excel reads µ, Đ and accents correctly
  downloadBlob(new Blob(['﻿' + toCsv(rows)], { type: 'text/csv;charset=utf-8' }), `kpt-${which}-${today()}.csv`);
}

let xlsxPromise = null;
function loadXlsx() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!xlsxPromise) {
    xlsxPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = new URL('../vendor/xlsx.mini.min.js', import.meta.url).href;
      s.onload = () => resolve(window.XLSX);
      s.onerror = () => { xlsxPromise = null; reject(new Error('Could not load the Excel exporter')); };
      document.head.appendChild(s);
    });
  }
  return xlsxPromise;
}

export async function exportExcel(polymers, data) {
  const XLSX = await loadXlsx();
  const wb = XLSX.utils.book_new();
  const add = (rows, name) => {
    const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ '': 'No entries' }]);
    if (rows.length) {
      ws['!cols'] = Object.keys(rows[0]).map((k) => ({ wch: Math.min(60, Math.max(k.length, ...rows.map((r) => String(r[k] ?? '').length)) + 2) }));
    }
    XLSX.utils.book_append_sheet(wb, ws, name);
  };
  add(sampleRows(polymers), 'Samples');
  add(depositionRows(polymers, data.solvents), 'Depositions');
  XLSX.writeFile(wb, `kpt-export-${today()}.xlsx`);
}

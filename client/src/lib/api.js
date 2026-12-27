import * as XLSX from 'xlsx';

export const getToken = () => sessionStorage.getItem('hw_token') || localStorage.getItem('hw_token') || '';
export const setToken = t => { sessionStorage.setItem('hw_token', t); };
export const clearToken = () => { sessionStorage.removeItem('hw_token'); localStorage.removeItem('hw_token'); };

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

export const api = async (path, method = 'GET', body = null, isForm = false) => {
  const headers = { Authorization: `Bearer ${getToken()}` };
  if (!isForm && body !== null) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API_BASE}/api/${path.replace(/^\//, '')}`, {
    method,
    headers,
    body: body === null ? undefined : (isForm ? body : JSON.stringify(body)),
  });
  let data = null;
  try { data = await res.json(); } catch { data = {}; }
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
};

export const rs = (n, symbol = 'Rs.') =>
  `${symbol} ${Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const num = (n, dp = 2) =>
  Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 0, maximumFractionDigits: dp });

export const fmtDate = d => {
  if (!d) return '-';
  return new Date(d).toLocaleDateString('en-LK', { year: 'numeric', month: 'short', day: 'numeric' });
};

export const fmtDateTime = d => {
  if (!d) return '-';
  return new Date(d).toLocaleString('en-LK', {
    year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit',
  });
};

export const exportToExcel = (rows, filename = 'report') => {
  if (!rows?.length) return;
  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Data');
  XLSX.writeFile(wb, `${filename}-${new Date().toISOString().slice(0, 10)}.xlsx`);
};

export const parseExcelFile = file =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = e => {
      try {
        const wb = XLSX.read(e.target.result, { type: 'array' });
        const ws = wb.Sheets[wb.SheetNames[0]];
        resolve(XLSX.utils.sheet_to_json(ws));
      } catch (err) { reject(err); }
    };
    reader.onerror = reject;
    reader.readAsArrayBuffer(file);
  });

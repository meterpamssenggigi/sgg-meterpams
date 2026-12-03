// SheetJS dimuat saat dibutuhkan saja (agar aplikasi cepat dibuka)
export async function exportXlsx(filename: string, sheets: { name: string; rows: Record<string, unknown>[] }[]) {
  const XLSX = await import('xlsx')
  const wb = XLSX.utils.book_new()
  for (const s of sheets) {
    const ws = XLSX.utils.json_to_sheet(s.rows.length ? s.rows : [{ '': 'Tidak ada data' }])
    const keys = Object.keys(s.rows[0] ?? {})
    ws['!cols'] = keys.map((k) => ({
      wch: Math.min(40, Math.max(k.length, ...s.rows.slice(0, 200).map((r) => String(r[k] ?? '').length)) + 2),
    }))
    XLSX.utils.book_append_sheet(wb, ws, s.name.slice(0, 31))
  }
  XLSX.writeFile(wb, filename.endsWith('.xlsx') ? filename : filename + '.xlsx')
}

export async function readXlsx(file: File): Promise<Record<string, unknown>[]> {
  const XLSX = await import('xlsx')
  const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' })
  const ws = wb.Sheets[wb.SheetNames[0]]
  return XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' })
}

// Struk thermal 58 mm: dibaca dari tampilan struk (.receipt) lalu
//  - digambar ke PNG (untuk dibagikan ke aplikasi printer di iPhone/Android), atau
//  - dikirim langsung ke printer Bluetooth sebagai perintah ESC/POS (Chrome Android / desktop).

export type Baris =
  | { t: 'hr' }
  | { t: 'text'; text: string; align: 'left' | 'center'; bold?: boolean; big?: boolean; box?: boolean }
  | { t: 'lr'; left: string; right: string; bold?: boolean }

const KOLOM = 32 // karakter per baris printer 58 mm (font A)

/** ubah isi elemen .receipt menjadi daftar baris */
export function barisDariDom(root: HTMLElement): Baris[] {
  const out: Baris[] = []
  const walk = (el: Element, ctx: { center: boolean; bold: boolean; big: boolean }) => {
    const cls = el.classList
    if (cls.contains('hr')) { out.push({ t: 'hr' }); return }
    if (cls.contains('lr')) {
      const [a, b] = Array.from(el.children)
      out.push({ t: 'lr', left: (a?.textContent ?? '').trim(), right: (b?.textContent ?? '').trim(), bold: ctx.bold || cls.contains('b') })
      return
    }
    const c = { center: ctx.center || cls.contains('c'), bold: ctx.bold || cls.contains('b') || cls.contains('big'), big: ctx.big || cls.contains('big') }
    if (cls.contains('stamp')) { out.push({ t: 'text', text: (el.textContent ?? '').trim(), align: 'center', bold: true, box: true }); return }
    const kids = Array.from(el.children)
    if (kids.length === 0 || kids.every((k) => !['DIV', 'P'].includes(k.tagName) && !k.classList.contains('stamp'))) {
      const text = (el.textContent ?? '').replace(/\s+/g, ' ').trim()
      if (text) out.push({ t: 'text', text, align: c.center ? 'center' : 'left', bold: c.bold, big: c.big })
      return
    }
    kids.forEach((k) => walk(k, c))
  }
  Array.from(root.children).forEach((k) => walk(k, { center: false, bold: false, big: false }))
  return out
}

/** ganti karakter yang tidak ada di printer thermal */
export function ascii(s: string): string {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/³/g, '3').replace(/²/g, '2').replace(/[–—]/g, '-').replace(/→/g, '->').replace(/·/g, '-')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[^\x20-\x7e]/g, '')
}

function potong(text: string, n: number): string[] {
  const words = text.split(' ')
  const lines: string[] = []
  let cur = ''
  for (const w of words) {
    if (!cur) cur = w
    else if ((cur + ' ' + w).length <= n) cur += ' ' + w
    else { lines.push(cur); cur = w }
    while (cur.length > n) { lines.push(cur.slice(0, n)); cur = cur.slice(n) }
  }
  if (cur) lines.push(cur)
  return lines.length ? lines : ['']
}

/** baris kiri-kanan dalam lebar n kolom */
export function kiriKanan(l: string, r: string, n = KOLOM): string[] {
  if (l.length + r.length + 1 <= n) return [l + ' '.repeat(n - l.length - r.length) + r]
  return [...potong(l, n), ' '.repeat(Math.max(0, n - r.length)) + r]
}

// -------------------------------------------------------------- gambar PNG
/** gambar struk ke canvas lebar 384 px (= 58 mm pada 203 dpi) */
export async function strukKeGambar(baris: Baris[], lebar = 384): Promise<Blob> {
  const pad = 8
  const charW = (lebar - pad * 2) / KOLOM
  const FAM = '"Courier New", "Liberation Mono", ui-monospace, monospace'
  // ukuran huruf disesuaikan agar tepat 32 karakter per baris (lebar huruf tiap HP bisa berbeda)
  const ukur = document.createElement('canvas').getContext('2d')!
  ukur.font = `bold 20px ${FAM}`
  const fs = Math.floor((20 * charW) / Math.max(ukur.measureText('0000000000').width / 10, 1) * 10) / 10
  const lh = Math.round(fs * 1.3)
  const font = (bold?: boolean, big?: boolean) => `${bold ? 'bold ' : ''}${big ? Math.round(fs * 1.25) : fs}px ${FAM}`
  type Langkah = { h: number; draw: (c: CanvasRenderingContext2D, y: number) => void }
  const plan: Langkah[] = []
  const baris1 = (text: string, opt: { bold?: boolean; big?: boolean; center?: boolean; box?: boolean }) => {
    const tinggi = opt.big ? Math.round(lh * 1.3) : opt.box ? lh + 10 : lh
    plan.push({ h: tinggi, draw: (c, y) => {
      c.font = font(opt.bold, opt.big)
      c.textAlign = opt.center ? 'center' : 'left'
      const x = opt.center ? lebar / 2 : pad
      const base = y + tinggi - Math.round((tinggi - fs) / 2) - 3
      c.fillText(text, x, base, lebar - pad * 2)
      if (opt.box) { const w = c.measureText(text).width + 24; c.lineWidth = 3; c.strokeRect(lebar / 2 - w / 2, y + 2, w, tinggi - 4); c.lineWidth = 1 }
    } })
  }
  for (const b of baris) {
    if (b.t === 'hr') {
      plan.push({ h: Math.round(lh * 0.7), draw: (c, y) => { c.setLineDash([6, 4]); c.beginPath(); c.moveTo(pad, y + lh * 0.35); c.lineTo(lebar - pad, y + lh * 0.35); c.stroke(); c.setLineDash([]) } })
    } else if (b.t === 'lr') {
      for (const line of kiriKanan(ascii(b.left), ascii(b.right))) baris1(line, { bold: b.bold })
    } else {
      const n = b.big ? Math.floor(KOLOM / 1.25) : b.box ? KOLOM - 4 : KOLOM
      for (const line of potong(ascii(b.text), n)) baris1(line, { bold: b.bold, big: b.big, center: b.align === 'center', box: b.box })
    }
  }
  const canvas = document.createElement('canvas')
  canvas.width = lebar
  canvas.height = Math.ceil(pad * 2 + plan.reduce((s, p) => s + p.h, 0) + lh * 2)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#000'; ctx.strokeStyle = '#000'
  let y = pad
  for (const p of plan) { p.draw(ctx, y); y += p.h }
  return await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('Gagal membuat gambar'))), 'image/png'))
}

/** bagikan gambar struk (menu Bagikan iPhone/Android → pilih aplikasi printer), atau unduh bila tidak didukung */
export async function bagikanGambar(blob: Blob, nama: string): Promise<'share' | 'download'> {
  const file = new File([blob], nama + '.png', { type: 'image/png' })
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean }
  if (nav.share && nav.canShare?.({ files: [file] })) {
    try { await nav.share({ files: [file], title: nama }); return 'share' } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'share'
    }
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a'); a.href = url; a.download = file.name; a.click()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  return 'download'
}

// -------------------------------------------------------------- ESC/POS
const ESC = 0x1b, GS = 0x1d, LF = 0x0a

export function strukKeEscPos(baris: Baris[]): Uint8Array {
  const out: number[] = [ESC, 0x40] // init
  const teks = (s: string) => { for (const ch of ascii(s)) out.push(ch.charCodeAt(0)) }
  const align = (a: 0 | 1) => out.push(ESC, 0x61, a)
  const bold = (on: boolean) => out.push(ESC, 0x45, on ? 1 : 0)
  for (const b of baris) {
    if (b.t === 'hr') { align(0); teks('-'.repeat(KOLOM)); out.push(LF); continue }
    if (b.t === 'lr') {
      align(0); bold(Boolean(b.bold))
      for (const line of kiriKanan(ascii(b.left), ascii(b.right))) { teks(line); out.push(LF) }
      bold(false); continue
    }
    align(b.align === 'center' ? 1 : 0); bold(Boolean(b.bold))
    if (b.big) out.push(GS, 0x21, 0x01) // tinggi ganda
    const n = b.box ? KOLOM - 4 : KOLOM
    for (const line of potong(ascii(b.text), n)) { teks(b.box ? `[ ${line} ]` : line); out.push(LF) }
    if (b.big) out.push(GS, 0x21, 0x00)
    bold(false)
  }
  align(0)
  out.push(LF, LF, LF, GS, 0x56, 0x42, 0x00) // beri jarak lalu potong (diabaikan printer tanpa pemotong)
  return new Uint8Array(out)
}

// layanan BLE yang umum dipakai printer thermal murah (58 mm)
const LAYANAN = [
  '000018f0-0000-1000-8000-00805f9b34fb',
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2',
  '0000ff00-0000-1000-8000-00805f9b34fb',
  '0000fee7-0000-1000-8000-00805f9b34fb',
  '49535343-fe7d-4ae5-8fa9-9fafd205e455',
]

let tersambung: { device: any; char: any } | null = null

export const bluetoothTersedia = () => typeof navigator !== 'undefined' && 'bluetooth' in navigator

async function cariKarakteristik(server: any): Promise<any> {
  const services = await server.getPrimaryServices()
  for (const s of services) {
    for (const c of await s.getCharacteristics()) {
      if (c.properties.write || c.properties.writeWithoutResponse) return c
    }
  }
  throw new Error('Printer tidak menyediakan jalur tulis. Pastikan printer thermal Bluetooth (BLE).')
}

/** kirim struk ke printer Bluetooth (dipilih sekali, diingat selama aplikasi terbuka) */
export async function cetakBluetooth(baris: Baris[]): Promise<string> {
  if (!bluetoothTersedia()) throw new Error('Browser ini tidak mendukung Bluetooth. Gunakan Chrome di Android.')
  const bt = (navigator as any).bluetooth
  if (!tersambung || !tersambung.device.gatt.connected) {
    const device = tersambung?.device ?? await bt.requestDevice({ acceptAllDevices: true, optionalServices: LAYANAN })
    const server = await device.gatt.connect()
    tersambung = { device, char: await cariKarakteristik(server) }
  }
  const data = strukKeEscPos(baris)
  const char = tersambung.char
  for (let i = 0; i < data.length; i += 100) {
    const part = data.slice(i, i + 100)
    if (char.properties.writeWithoutResponse) await char.writeValueWithoutResponse(part)
    else await char.writeValue(part)
    await new Promise((r) => setTimeout(r, 20))
  }
  return tersambung.device.name ?? 'printer'
}

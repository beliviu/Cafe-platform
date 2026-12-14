/*
 * Kode kafe untuk app pelanggan (SQL usulan 23): kode pendek unik, tautan /k/<kode>, dan penyimpanannya.
 * Aturan format & kata terlarang sama dengan database (owner_set_app_code).
 */
import { friendlyError } from './db.js'

export const APP_CODE_PATTERN = /^[a-z0-9][a-z0-9-]{1,28}[a-z0-9]$/
const RESERVED = ['admin', 'api', 'app', 'meja', 'k', 'login', 'daftar', 'www', 'dailybrew', 'pilih-kafe', 'status', 'bantuan', 'support', 'null', 'undefined']
export const APP_CODE_FORMAT_ERROR = 'Kode kafe 3–30 karakter: huruf kecil, angka, dan tanda minus'
export const APP_CODE_RESERVED_ERROR = 'Kode ini tidak boleh dipakai'
export const APP_CODE_REQUIRED = 'Kode kafe dan link app aktif setelah file supabase/usulan/23-app-multi-kafe.sql dijalankan.'

export function normalizeAppCode(input) {
  return String(input ?? '').trim().toLowerCase()
}

/** Pesan error Indonesia, atau '' bila kode (setelah dinormalkan) valid. */
export function validateAppCode(input) {
  const code = normalizeAppCode(input)
  if (!APP_CODE_PATTERN.test(code)) return APP_CODE_FORMAT_ERROR
  if (RESERVED.includes(code)) return APP_CODE_RESERVED_ERROR
  return ''
}

/** Alamat app yang jelas salah isi: masih placeholder (ATUR-...) atau alamat satu meja (/meja/<token>) — bukan alamat app. */
export function isBadAppUrl(baseUrl) {
  const base = String(baseUrl ?? '')
  return /ATUR-/i.test(base) || /\/meja(\/|$)/i.test(base)
}

/** Tautan app untuk sebuah kafe. null bila alamat app (VITE_CUSTOMER_APP_URL) atau kode belum ada, atau alamat app salah isi. */
export function appLink(code, baseUrl) {
  const clean = normalizeAppCode(code)
  const base = String(baseUrl ?? '').trim().replace(/\/+$/, '')
  return clean && base && !isBadAppUrl(base) ? `${base}/k/${clean}` : null
}

export async function setAppCode(supabase, cafeId, code) {
  const { data, error } = await supabase.rpc('owner_set_app_code', { p_cafe_id: cafeId, p_code: normalizeAppCode(code) })
  if (error) throw new Error(friendlyError(error))
  return data
}

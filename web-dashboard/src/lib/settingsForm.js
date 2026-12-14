/* Form kecil berbasis cafe_settings: simpan sebagian kolom, deteksi perubahan. Dipakai Pengaturan dan Tim → Kehadiran. */
import { useState } from 'react'
import { useAuth } from '../auth/useAuth.js'
import { useToast } from '../components/ui/index.js'
import { saveCafeSettings } from './cafeSettings.js'

export function useSettingsForm(settings, keys, onSaved) {
  const { supabase } = useAuth()
  const { toast } = useToast()
  const initial = Object.fromEntries(keys.map((key) => [key, settings[key]]))
  const [form, setForm] = useState(initial)
  const [saving, setSaving] = useState(false)
  const dirty = keys.some((key) => JSON.stringify(form[key]) !== JSON.stringify(initial[key]))

  async function save(values, successTitle) {
    setSaving(true)
    try {
      const saved = await saveCafeSettings(supabase, settings.cafe_id, values)
      onSaved(saved)
      toast({ tone: 'success', title: successTitle })
    } catch (caught) {
      toast({ tone: 'error', title: 'Pengaturan gagal disimpan', description: caught.message })
    }
    setSaving(false)
  }

  return { form, setForm, dirty, saving, save, reset: () => setForm(initial) }
}

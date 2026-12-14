/* Toleransi telat absensi staff. Tampil di Tim → Kehadiran (dulu di Pengaturan → Operasional). */
import { useState } from 'react'
import { useAuth } from '../../auth/useAuth.js'
import { Button, Card, CardHeader, ErrorState, SkeletonRows, TextField } from '../ui/index.js'
import { useCafeSettings } from '../../lib/cafeSettings.js'
import { useSettingsForm } from '../../lib/settingsForm.js'
import { SectionFooter } from './SettingsShared.jsx'

function GraceForm({ settings, onSaved }) {
  const { form, setForm, dirty, saving, save, reset } = useSettingsForm(settings, ['attendance_grace_minutes'], onSaved)
  const [error, setError] = useState('')

  function handleSubmit(event) {
    event.preventDefault()
    const value = Number(form.attendance_grace_minutes)
    if (form.attendance_grace_minutes === '' || !Number.isInteger(value) || value < 0 || value > 60) {
      setError('Isi 0–60 menit.')
      return
    }
    save({ attendance_grace_minutes: value }, 'Toleransi telat disimpan')
  }

  return (
    <Card as="form" onSubmit={handleSubmit} noValidate className="settings-card">
      <CardHeader title="Toleransi telat" description="Staff dianggap tepat waktu bila absen masuk paling lambat sekian menit setelah shift mulai." />
      <TextField label="Toleransi telat" type="number" inputMode="numeric" min={0} max={60} suffix="menit" error={error}
        value={form.attendance_grace_minutes ?? ''} onChange={(event) => { setForm({ attendance_grace_minutes: event.target.value }); setError('') }} />
      <SectionFooter dirty={dirty} saving={saving} onReset={reset}>
        <Button type="submit" loading={saving} disabled={!dirty}>Simpan</Button>
      </SectionFooter>
    </Card>
  )
}

/** Memuat cafe_settings sendiri (butuh file 04 / phase3); tersembunyi bila belum tersedia. */
export function AttendanceGraceSection({ cafeId, features }) {
  const { supabase } = useAuth()
  const state = useCafeSettings(supabase, cafeId, Boolean(features?.phase3))
  if (!features?.phase3) return null
  if (state.loading) return <Card className="settings-card"><SkeletonRows rows={2} label="Memuat pengaturan" /></Card>
  if (state.error) return <Card className="settings-card"><ErrorState compact message={state.error} onRetry={state.reload} /></Card>
  return <GraceForm key={state.settings.updated_at} settings={state.settings} onSaved={state.replace} />
}

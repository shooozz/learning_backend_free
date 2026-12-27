import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import IncidentPanel from '@/components/game/IncidentPanel'
import { getIncident } from '@/game/incidents'
import { markSolved } from '@/game/storage'
import { usePageTitle } from '@/hooks/use-page-title'

/** Тренировка: один инцидент без таймера и денег */
export default function IncidentPage() {
  const { incidentId } = useParams()
  const navigate = useNavigate()
  const incident = getIncident(incidentId)
  usePageTitle(incident ? `${incident.title} — разбор инцидента` : 'Инцидент — Roadmap Hero')

  if (!incident) return <Navigate to="/game" replace />

  return (
    <div className="mx-auto w-full max-w-5xl px-4 pb-24 pt-28 sm:px-6 lg:px-8">
      <Link
        to="/game"
        className="mb-6 inline-flex items-center gap-2 text-sm text-fg-muted transition-colors hover:text-fg"
      >
        <ArrowLeft size={14} />
        Дежурный
      </Link>
      <IncidentPanel
        key={incident.id}
        incident={incident}
        practice
        onResolved={(resolution) => {
          if (!resolution.escalated) markSolved(incident.id)
          navigate('/game')
        }}
      />
    </div>
  )
}

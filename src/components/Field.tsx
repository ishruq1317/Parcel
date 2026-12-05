import { useId, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Label } from '@/components/ui/label'

interface ControlProps {
  id: string
  'aria-invalid': boolean
  'aria-describedby': string | undefined
}

/** A visible label, the control, an optional hint and an error that says how to fix it. */
export function Field({
  label,
  error,
  hint,
  children,
  className,
}: {
  label: ReactNode
  /** i18n key of the error message */
  error?: string
  hint?: ReactNode
  children: (control: ControlProps) => ReactNode
  className?: string
}) {
  const id = useId()
  const { t } = useTranslation()
  const describedBy = [error && `${id}-error`, hint && `${id}-hint`].filter(Boolean).join(' ') || undefined
  return (
    <div className={`grid gap-1.5 ${className ?? ''}`}>
      <Label htmlFor={id}>{label}</Label>
      {children({ id, 'aria-invalid': Boolean(error), 'aria-describedby': describedBy })}
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          {hint}
        </p>
      )}
      {error && (
        <p id={`${id}-error`} role="alert" className="text-sm font-medium text-destructive">
          {t(error)}
        </p>
      )}
    </div>
  )
}

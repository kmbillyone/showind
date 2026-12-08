import type { FieldModel } from '../lib/models'

/**
 * The field model beside the layer picker.
 *
 * Only models that publish the current layer are offered. When the layer is available
 * from one model only, the switch disappears rather than presenting a single, disabled
 * choice: the layer name already says what is on screen, and a one-item switch implies a
 * choice that does not exist.
 */
export const FieldModelSwitch = ({
  models,
  value,
  onChange,
  t,
}: {
  models: readonly FieldModel[]
  value: string
  onChange: (id: string) => void
  t: (key: string, values?: Record<string, string | number>) => string
}) => {
  if (models.length < 2) return null
  return (
    <div
      className="field-model-switch"
      role="group"
      aria-label={t('fieldModel.label')}
    >
      {models.map((model) => (
        <button
          key={model.id}
          type="button"
          className={`field-model-option${model.id === value ? ' is-active' : ''}`}
          aria-pressed={model.id === value}
          title={`${model.name} · ${model.provider}`}
          onClick={() => onChange(model.id)}
        >
          {model.shortLabel}
        </button>
      ))}
    </div>
  )
}

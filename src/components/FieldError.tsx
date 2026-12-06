export default function FieldError({ error, visible }: { error: string; visible: boolean }) {
  return visible && error ? <span className="field-validation-error" role="status">{error}</span> : null
}

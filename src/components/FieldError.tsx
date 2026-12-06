export default function FieldError({error}: {error: string}) {
  return error ? <span className="field-validation-error" role="status">{error}</span> : null
}

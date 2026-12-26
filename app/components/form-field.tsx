import type { FormField } from '../domain/resource-form';

/**
 * One labelled form control with its hint and error, wired for assistive
 * technology: `aria-describedby` points at the hint and the error, and
 * `aria-invalid` marks a field the server refused.
 */
export function FormFieldControl({ field, value, error }: { field: FormField; value: string; error: string | undefined }) {
  const id = `field-${field.name}`;
  const hintId = field.hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  const describedBy = [hintId, errorId].filter(Boolean).join(' ') || undefined;
  const common = {
    id,
    name: field.name,
    required: field.required,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
  } as const;
  return (
    <div className="field">
      <label htmlFor={id}>
        {field.label}
        {field.required ? null : <span className="hint"> (optional)</span>}
      </label>
      {field.hint ? (
        <span className="hint" id={hintId}>
          {field.hint}
        </span>
      ) : null}
      {error ? (
        <span className="field-error" id={errorId}>
          <span className="visually-hidden">Error: </span>
          {error}
        </span>
      ) : null}
      {field.control === 'select' ? (
        <select {...common} defaultValue={value}>
          <option value="">Choose a kind</option>
          {field.options?.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : field.control === 'textarea' ? (
        <textarea {...common} defaultValue={value} maxLength={field.maxLength} />
      ) : (
        <input
          {...common}
          type={field.control === 'url' ? 'url' : 'text'}
          defaultValue={value}
          minLength={field.minLength}
          maxLength={field.maxLength}
          pattern={field.pattern}
          inputMode={field.control === 'url' ? 'url' : undefined}
          autoComplete="off"
        />
      )}
    </div>
  );
}

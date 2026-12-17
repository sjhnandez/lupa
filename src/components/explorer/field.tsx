import { useId } from 'react';

export const fieldLabelClass = 'text-sm font-medium';
export const controlClass = 'min-h-10 rounded-md border border-control bg-card px-3 text-ink';
export const buttonClass = `${controlClass} font-medium hover:underline`;

/** A labelled native select. A value that isn't among the options is shown as `other`. */
export function SelectField<Value extends string>({
  label,
  value,
  options,
  other,
  onChange,
}: {
  label: string;
  value: Value | null;
  options: readonly { value: Value; label: string }[];
  /** What a value set by a link or by the AI reads as, when no option matches it. */
  other?: string | undefined;
  onChange: (value: Value) => void;
}) {
  const id = useId();
  return (
    <div className="flex max-w-full min-w-0 flex-col items-stretch gap-1">
      <label htmlFor={id} className={fieldLabelClass}>
        {label}
      </label>
      <select
        id={id}
        value={value ?? ''}
        onChange={(event) => {
          const chosen = options.find((option) => option.value === event.target.value);
          if (chosen) onChange(chosen.value);
        }}
        className={`${controlClass} w-full truncate`}
      >
        {value === null && <option value="">{other}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  );
}

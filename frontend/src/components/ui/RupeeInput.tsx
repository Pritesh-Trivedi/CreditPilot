import React from 'react';

interface RupeeInputProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  placeholder?: string;
  helperText?: string;
  error?: string | null;
  disabled?: boolean;
  required?: boolean;
}

export function RupeeInput({
  id,
  label,
  value,
  onChange,
  onBlur,
  placeholder = '0',
  helperText,
  error,
  disabled = false,
  required = false,
}: RupeeInputProps) {
  return (
    <div>
      <label htmlFor={id} className="block text-xs font-medium text-ink mb-1">
        {label}
        {required && <span className="text-critical ml-0.5">*</span>}
      </label>
      <div className="relative">
        <span
          className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-ink-muted"
          aria-hidden="true"
        >
          ₹
        </span>
        <input
          id={id}
          type="text"
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={onBlur}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          aria-invalid={error ? 'true' : 'false'}
          aria-describedby={error ? `${id}-error` : helperText ? `${id}-help` : undefined}
          className={`w-full rounded-xl border bg-surface py-2 pl-7 pr-3 text-sm text-ink tabular-nums placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-pine/25 disabled:bg-canvas disabled:text-ink-muted ${
            error ? 'border-critical focus:border-critical' : 'border-border-strong focus:border-pine'
          }`}
        />
      </div>
      {error ? (
        <p id={`${id}-error`} className="mt-1 text-xs text-critical">
          {error}
        </p>
      ) : helperText ? (
        <p id={`${id}-help`} className="mt-1 text-xs text-ink-subtle">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}

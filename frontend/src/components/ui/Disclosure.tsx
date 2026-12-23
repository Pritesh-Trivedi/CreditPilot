import React, { useId, useState } from 'react';
import { ChevronDown } from 'lucide-react';

interface DisclosureProps {
  label: string;
  children: React.ReactNode;
  defaultOpen?: boolean;
  className?: string;
}

export function Disclosure({
  label,
  children,
  defaultOpen = false,
  className = '',
}: DisclosureProps) {
  const [open, setOpen] = useState(defaultOpen);
  const panelId = useId();

  return (
    <div className={className}>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((prev) => !prev)}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-pine hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine/30 rounded"
      >
        <span>{label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <div id={panelId} className="mt-3">
          {children}
        </div>
      )}
    </div>
  );
}

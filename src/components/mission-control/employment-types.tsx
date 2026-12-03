export const EMPLOYMENT_TYPES = [
  { code: "full_time", label: "Full-time" },
  { code: "part_time", label: "Part-time" },
  { code: "contract", label: "Contract" },
  { code: "temporary", label: "Temporary" },
  { code: "seasonal", label: "Seasonal" },
  { code: "internship", label: "Internship" },
  { code: "contract_to_hire", label: "Contract-to-hire" },
  { code: "per_diem", label: "Per diem" },
] as const;

export type EmploymentTypeCode = (typeof EMPLOYMENT_TYPES)[number]["code"];

const LABEL_BY_CODE: Record<string, string> = Object.fromEntries(
  EMPLOYMENT_TYPES.map((t) => [t.code, t.label]),
);

const VALID_CODES = new Set<string>(EMPLOYMENT_TYPES.map((t) => t.code));

/** Normalize selected codes: null when nothing is selected ("no filtering"). */
export function normalizeEmploymentTypes(
  codes: readonly string[] | null | undefined,
): EmploymentTypeCode[] | null {
  if (!codes?.length) return null;
  const picked = new Set(codes.filter((c) => VALID_CODES.has(c)));
  if (!picked.size) return null;
  return EMPLOYMENT_TYPES.map((t) => t.code).filter((c) => picked.has(c));
}

/** Toggle one code in the selection; returns null when nothing remains selected. */
export function toggleEmploymentType(
  current: readonly string[] | null | undefined,
  code: EmploymentTypeCode,
): EmploymentTypeCode[] | null {
  const set = new Set(normalizeEmploymentTypes(current) ?? []);
  if (set.has(code)) set.delete(code);
  else set.add(code);
  return normalizeEmploymentTypes([...set]);
}

/** Map stored employment_type codes to human labels. */
export function employmentTypeLabels(codes: readonly string[] | null | undefined): string[] {
  if (!codes?.length) return [];
  return codes.map((c) => LABEL_BY_CODE[c] ?? c.replace(/_/g, " ")).filter(Boolean);
}

export function EmploymentTypesField({
  value,
  includeUnknown,
  onChange,
  onIncludeUnknownChange,
  disabled = false,
}: {
  value: readonly string[] | null | undefined;
  includeUnknown: boolean | null | undefined;
  onChange: (next: EmploymentTypeCode[] | null) => void;
  onIncludeUnknownChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  const selected = new Set(normalizeEmploymentTypes(value) ?? []);
  const unknownChecked = includeUnknown ?? true;

  return (
    <div className="space-y-2 text-xs">
      <div className="space-y-1">
        <div className="text-muted-foreground">Employment types</div>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Employment types">
          {EMPLOYMENT_TYPES.map((t) => {
            const active = selected.has(t.code);
            return (
              <button
                key={t.code}
                type="button"
                disabled={disabled}
                aria-pressed={active}
                onClick={() => onChange(toggleEmploymentType(value, t.code))}
                className={`min-h-11 rounded-full border px-3 text-sm transition-colors md:min-h-9 disabled:opacity-40 ${
                  active
                    ? "border-primary bg-primary/15 text-primary"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        <p className="text-muted-foreground">
          {selected.size === 0 ? "Nothing selected — no filtering by employment type." : `${selected.size} selected.`}
        </p>
      </div>
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          disabled={disabled}
          checked={unknownChecked}
          onChange={(e) => onIncludeUnknownChange(e.target.checked)}
        />
        Include postings whose employment type isn't stated
      </label>
    </div>
  );
}

export function EmploymentTypeTags({
  types,
  className = "",
}: {
  types: readonly string[] | null | undefined;
  className?: string;
}) {
  const labels = employmentTypeLabels(types);
  if (!labels.length) return null;
  return (
    <span className={`inline-flex flex-wrap items-center gap-1 ${className}`}>
      {labels.map((label) => (
        <span key={label} className="border border-border px-1.5 py-0.5 text-[10px] text-muted-foreground">
          {label}
        </span>
      ))}
    </span>
  );
}
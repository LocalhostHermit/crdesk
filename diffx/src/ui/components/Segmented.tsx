/** Two or more mutually exclusive options side by side, the chosen one highlighted. */
export function Segmented<T extends string>({ options, value, onChange }: {
  options: [T, string][]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div className="vc-seg">
      {options.map(([v, label]) => (
        <button key={v} className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{label}</button>
      ))}
    </div>
  )
}

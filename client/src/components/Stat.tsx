/** One number with its label. Shows a dash until the number has loaded. */
export function Stat({ label, value }: { label: string; value?: number }) {
  return <div className="stat"><b>{value === undefined ? '–' : value.toLocaleString('en')}</b><span>{label}</span></div>
}

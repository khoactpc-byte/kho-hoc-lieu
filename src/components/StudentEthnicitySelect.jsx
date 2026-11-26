import useStudentEthnicities from '../hooks/useStudentEthnicities';
export default function StudentEthnicitySelect({ value = '', onChange, disabled, className, id, name = 'ethnicity' }) {
  const directory = useStudentEthnicities(!disabled);
  const retained = value && !directory.items.includes(value);
  return <span className="flex min-w-0 flex-col gap-1">
    <select id={id} name={name} value={value} disabled={disabled || directory.status === 'loading' && !directory.items.length} onChange={event => onChange(event.target.value)} className={className}>
      <option value="">{directory.status === 'loading' ? 'Đang tải dân tộc…' : 'Chọn dân tộc'}</option>
      {retained && <option value={value}>{value} (đã lưu)</option>}
      {directory.items.map(item => <option key={item} value={item}>{item}</option>)}
    </select>
    {directory.status === 'error' && <span role="alert" className="text-xs text-amber-800">{directory.error} <button type="button" onClick={directory.retry} disabled={disabled} className="underline">Tải lại dân tộc</button></span>}
  </span>;
}

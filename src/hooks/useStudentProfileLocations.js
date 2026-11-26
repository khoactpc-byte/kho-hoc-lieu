import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sharedStudentProfileLocationDirectory } from '../services/studentProfileLocations';
import { buildStudentProfileProvinceOptions, STUDENT_PROFILE_ADDRESS_GROUPS, studentProfileProvinceLabel } from '../utils/studentProfileProvinces';

export default function useStudentProfileLocations(enabled, draft = {}) {
  const directory = useRef(null);
  if (!directory.current) directory.current = sharedStudentProfileLocationDirectory;
  const [bootstrap, setBootstrap] = useState(null);
  const [status, setStatus] = useState('loading');
  const [entries, setEntries] = useState({});
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => {
    directory.current.clear();
    setBootstrap(null); setEntries({}); setStatus('loading'); setRevision(value => value + 1);
  }, []);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setStatus('loading');
    directory.current.provinces().then(data => {
      if (active) { setBootstrap(data); setStatus('ready'); }
    }).catch(() => { if (active) setStatus('error'); });
    return () => { active = false; };
  }, [enabled, revision]);

  const targetsKey = enabled
    ? JSON.stringify([...new Set(STUDENT_PROFILE_ADDRESS_GROUPS
      .filter(group => draft?.[group.province])
      .map(group => `${group.kind}:${studentProfileProvinceLabel(draft[group.province])}`))])
    : '[]';
  useEffect(() => {
    if (!enabled || !bootstrap) return;
    let active = true;
    for (const key of JSON.parse(targetsKey)) {
      const [kind, ...parts] = key.split(':');
      const province = parts.join(':');
      setEntries(previous => ({ ...previous, [key]: { status: 'loading' } }));
      directory.current.lookup(kind, province).then(data => {
        if (active) setEntries(previous => ({ ...previous, [key]: { status: 'ready', data } }));
      }).catch(error => {
        if (active) setEntries(previous => ({ ...previous, [key]: { status: 'error', error: error.message } }));
      });
    }
    return () => { active = false; };
  }, [enabled, bootstrap, targetsKey, revision]);

  const provinceOptions = useMemo(
    () => (enabled && bootstrap ? buildStudentProfileProvinceOptions(bootstrap) : buildStudentProfileProvinceOptions({})),
    [enabled, bootstrap]
  );
  const addressSignature = enabled
    ? STUDENT_PROFILE_ADDRESS_GROUPS.map(group => `${draft?.[group.province] || ''}|${group.district ? draft?.[group.district] || '' : ''}`).join(';;')
    : '';
  const fields = useMemo(() => {
    const result = {};
    for (const group of STUDENT_PROFILE_ADDRESS_GROUPS) {
      const province = enabled ? (draft?.[group.province] || '') : '';
      const entry = province ? entries[`${group.kind}:${studentProfileProvinceLabel(province)}`] : null;
      const data = entry?.status === 'ready' ? entry.data : null;
      const choices = provinceOptions[group.province] || [];
      const error = province && entry?.status === 'error' ? entry.error : '';
      result[group.province] = { choices, disabled: status !== 'ready', placeholder: status === 'error' ? 'Chưa tải được danh mục' : status !== 'ready' ? 'Đang tải danh mục…' : 'Chọn tỉnh / thành phố', error: status === 'error' ? 'Chưa tải được danh mục tỉnh/thành phố.' : '', retry };
      if (group.district) {
        result[group.district] = { choices: (data?.districts || []).map(value => ({ value, label: value })), disabled: !data, placeholder: !province ? 'Chọn tỉnh trước' : error ? 'Chưa tải được danh mục' : !data ? 'Đang tải huyện…' : 'Chọn quận / huyện', error, retry };
      }
      const district = enabled && group.district ? (draft?.[group.district] || '') : '';
      const districtValid = !group.district || Boolean(data?.districts.includes(district));
      const wards = !data || !districtValid ? [] : group.district ? data.communesByDistrict[`${data.province}|||${district}`] || [] : data.items;
      const communeless = Boolean(group.district && data && districtValid && wards.length === 0);
      result[group.ward] = { choices: wards.map(value => ({ value, label: value })), disabled: !data || !districtValid || communeless, placeholder: !province ? 'Chọn tỉnh trước' : group.district && !districtValid ? 'Chọn huyện trước' : error ? 'Chưa tải được danh mục' : !data ? 'Đang tải xã…' : communeless ? 'Huyện đảo không có xã' : 'Chọn xã / phường', error: group.district ? '' : error, retry };
    }
    return result;
  }, [enabled, addressSignature, entries, provinceOptions, status, retry]); // eslint-disable-line react-hooks/exhaustive-deps
  return { fields, provinceOptions, status, retry, lookup: directory.current.lookup };
}

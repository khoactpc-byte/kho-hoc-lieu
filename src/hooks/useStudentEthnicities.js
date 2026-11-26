import { useEffect, useState } from 'react';
import { loadStudentEthnicities } from '../services/studentEthnicities';
export default function useStudentEthnicities(enabled = true) {
  const [state, setState] = useState({ items: [], status: 'idle', error: '' });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    setState(previous => ({ ...previous, status: 'loading', error: '' }));
    loadStudentEthnicities({ force: revision > 0 }).then(items => { if (active) setState({ items, status: 'ready', error: '' }); })
      .catch(error => { if (active) setState(previous => ({ ...previous, status: 'error', error: error.message })); });
    return () => { active = false; };
  }, [enabled, revision]);
  return { ...state, retry: () => setRevision(value => value + 1) };
}

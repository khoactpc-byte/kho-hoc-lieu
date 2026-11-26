import { useEffect, useState } from 'react';

export default function useNarrowScreen(breakpoint = 768) {
  const measure = () => typeof window !== 'undefined' && window.innerWidth < breakpoint;
  const [narrow, setNarrow] = useState(measure);
  useEffect(() => {
    const update = () => setNarrow(prev => {
      const next = window.innerWidth < breakpoint;
      return prev === next ? prev : next;
    });
    const mql = typeof window.matchMedia === 'function' ? window.matchMedia(`(max-width: ${breakpoint - 1}px)`) : null;
    mql?.addEventListener?.('change', update);
    window.addEventListener('resize', update, { passive: true });
    window.addEventListener('orientationchange', update);
    return () => {
      mql?.removeEventListener?.('change', update);
      window.removeEventListener('resize', update);
      window.removeEventListener('orientationchange', update);
    };
  }, [breakpoint]);
  return narrow;
}

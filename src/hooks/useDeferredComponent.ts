import { useEffect, useState, type ComponentType } from 'react';
import { logger } from '@/lib/logger';

/**
 * Loads a component's chunk once `when` turns true; null until it is here.
 *
 * For controls outside the routes' error boundary: a failed download leaves
 * the control missing and is tried again the next time `when` turns true,
 * where React.lazy would throw and take the page down with it.
 *
 * `load` must be a stable reference (declare it outside the component).
 */
export function useDeferredComponent<P>(
  load: () => Promise<{ default: ComponentType<P> }>,
  when: boolean
): ComponentType<P> | null {
  const [component, setComponent] = useState<ComponentType<P> | null>(null);

  useEffect(() => {
    if (!when || component) return;
    let cancelled = false;
    load().then(
      (mod) => {
        if (!cancelled) setComponent(() => mod.default);
      },
      (error: unknown) => logger.error('A deferred component failed to load:', error)
    );
    return () => {
      cancelled = true;
    };
  }, [load, when, component]);

  return component;
}

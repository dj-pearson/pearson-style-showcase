import { useEffect, useState, type ComponentType } from 'react';
import { logger } from '@/lib/logger';

const FIRST_RETRY_MS = 2000;
const MAX_RETRY_MS = 60_000;

/**
 * Loads a component's chunk once `when` turns true; null until it is here.
 *
 * For controls outside the routes' error boundary, where a failed React.lazy
 * would throw and take the page down with it. By default a failed download is
 * retried, further apart each time, for as long as `when` holds. Pass `onError`
 * for something the visitor asked to open: it is called instead, so the caller
 * can close it and say so rather than have it appear a minute later.
 *
 * `load` and `onError` must be stable references.
 */
export function useDeferredComponent<P>(
  load: () => Promise<{ default: ComponentType<P> }>,
  when: boolean,
  onError?: () => void
): ComponentType<P> | null {
  const [component, setComponent] = useState<ComponentType<P> | null>(null);

  useEffect(() => {
    if (!when || component) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const attempt = (retryMs: number) => {
      load().then(
        (mod) => {
          if (!cancelled) setComponent(() => mod.default);
        },
        (error: unknown) => {
          logger.error('A deferred component failed to load:', error);
          if (cancelled) return;
          if (onError) onError();
          else timer = setTimeout(() => attempt(Math.min(retryMs * 2, MAX_RETRY_MS)), retryMs);
        }
      );
    };
    attempt(FIRST_RETRY_MS);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [load, when, component, onError]);

  return component;
}

import { useEffect, useState } from 'react';
import { useDeferredComponent } from '@/hooks/useDeferredComponent';

const loadWidget = () => import('./AccessibilityWidget');

/** Fetched even if the browser never reports itself idle. */
const MAX_WAIT_MS = 3000;

/**
 * The accessibility button, fetched when the browser first goes idle, so it
 * doesn't compete with the page. Saved preferences don't wait for it:
 * AccessibilityProvider applies those.
 */
const DeferredAccessibilityWidget = () => {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const start = () => setReady(true);
    // Safari has no requestIdleCallback.
    if (typeof window.requestIdleCallback !== 'function') {
      const timer = setTimeout(start, 1000);
      return () => clearTimeout(timer);
    }
    const id = window.requestIdleCallback(start, { timeout: MAX_WAIT_MS });
    return () => window.cancelIdleCallback(id);
  }, []);

  const Widget = useDeferredComponent(loadWidget, ready);
  return Widget ? <Widget /> : null;
};

export default DeferredAccessibilityWidget;

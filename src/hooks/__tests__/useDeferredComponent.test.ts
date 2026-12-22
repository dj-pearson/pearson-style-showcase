import { renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useDeferredComponent } from '../useDeferredComponent';

const Widget = () => null;

describe('useDeferredComponent', () => {
  it('does not load until asked, then returns the component', async () => {
    const load = vi.fn().mockResolvedValue({ default: Widget });
    const { result, rerender } = renderHook(({ when }) => useDeferredComponent(load, when), {
      initialProps: { when: false },
    });
    expect(load).not.toHaveBeenCalled();
    rerender({ when: true });
    await waitFor(() => expect(result.current).toBe(Widget));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('survives a failed download and tries again the next time', async () => {
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ default: Widget });
    const { result, rerender } = renderHook(({ when }) => useDeferredComponent(load, when), {
      initialProps: { when: true },
    });
    await waitFor(() => expect(load).toHaveBeenCalledTimes(1));
    expect(result.current).toBeNull();
    rerender({ when: false });
    rerender({ when: true });
    await waitFor(() => expect(result.current).toBe(Widget));
  });
});

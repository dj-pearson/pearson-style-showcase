import { act, renderHook, waitFor } from '@testing-library/react';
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

  it('retries a failed download by itself', async () => {
    vi.useFakeTimers();
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ default: Widget });
    const { result } = renderHook(() => useDeferredComponent(load, true));
    await act(() => vi.advanceTimersByTimeAsync(1999));
    expect(load).toHaveBeenCalledTimes(1);
    expect(result.current).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(load).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(result.current).toBe(Widget);
    vi.useRealTimers();
  });

  it('hands a failure to onError instead, and loads when asked again', async () => {
    const load = vi
      .fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue({ default: Widget });
    const onError = vi.fn();
    const { result, rerender } = renderHook(
      ({ when }) => useDeferredComponent(load, when, onError),
      { initialProps: { when: true } }
    );
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    rerender({ when: false });
    rerender({ when: true });
    await waitFor(() => expect(result.current).toBe(Widget));
  });
});

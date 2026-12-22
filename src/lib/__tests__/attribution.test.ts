import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { getAttribution, initAttribution, resetAttribution } from '../attribution';
import { acceptAll, rejectAll } from '../consent';

const KEY = 'lead-attribution';
const setReferrer = (value: string) =>
  Object.defineProperty(document, 'referrer', { value, configurable: true });

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetAttribution();
  window.history.replaceState({}, '', '/news/a?utm_source=x&utm_medium=social&token=secret');
  setReferrer('https://www.google.com/search?q=private');
});

afterEach(() => {
  vi.restoreAllMocks();
  setReferrer('');
  window.history.replaceState({}, '', '/');
});

describe('attribution', () => {
  it('captures the first page, referrer and UTM tags, and drops other query values', () => {
    expect(getAttribution()).toEqual({
      landing_page: '/news/a',
      referrer: 'https://www.google.com/search',
      utm_source: 'x',
      utm_medium: 'social',
    });
  });

  it('keeps the first touch after navigation', () => {
    getAttribution();
    window.history.replaceState({}, '', '/book-audit?utm_source=other');
    expect(getAttribution()).toMatchObject({ landing_page: '/news/a', utm_source: 'x' });
  });

  it('leaves out which scorecard result the visit began on', () => {
    window.history.replaceState(
      {},
      '',
      '/tools/crm-automation-scorecard/r/4fa85f64-5717-4562-b3fc-2c963f66afa6'
    );
    expect(getAttribution().landing_page).toBe('/tools/crm-automation-scorecard/r/id');
  });

  it('does not count this site as a referrer', () => {
    setReferrer(`${window.location.origin}/about`);
    expect(getAttribution().referrer).toBe('');
  });

  it('writes to storage only with analytics consent, and clears it on withdrawal', () => {
    initAttribution();
    expect(sessionStorage.getItem(KEY)).toBeNull();
    acceptAll();
    expect(JSON.parse(sessionStorage.getItem(KEY)!).landing_page).toBe('/news/a');
    rejectAll();
    expect(sessionStorage.getItem(KEY)).toBeNull();
  });

  it('survives a reload once consent is given', () => {
    acceptAll();
    getAttribution();
    resetAttribution();
    window.history.replaceState({}, '', '/book-audit');
    expect(getAttribution().landing_page).toBe('/news/a');
  });

  it('still works when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(getAttribution().landing_page).toBe('/news/a');
  });
});

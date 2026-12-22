import { expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useLeadSource } from '../lead-form';

const ID = '4fa85f64-5717-4562-b3fc-2c963f66afa6';

it('names the scorecard result page a lead came from, but not which result', () => {
  const from = `/tools/crm-automation-scorecard/r/${ID}`;
  const { result } = renderHook(() => useLeadSource('contact'), {
    wrapper: ({ children }) => (
      <MemoryRouter initialEntries={[{ pathname: '/connect', state: { from } }]}>
        {children}
      </MemoryRouter>
    ),
  });
  expect(result.current.referring_page).toBe('/tools/crm-automation-scorecard/r/id');
});

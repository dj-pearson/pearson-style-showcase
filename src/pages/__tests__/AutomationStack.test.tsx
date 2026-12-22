import { existsSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@/test/test-utils';
import { AUTOMATION_STACK, AUTOMATION_STACK_PUBLISHED, STACK_STATUS } from '@/lib/automation-stack';
import AutomationStack from '../AutomationStack';

const robots = () => document.querySelector('meta[name="robots"]')?.getAttribute('content');
const entry = (id: string) => AUTOMATION_STACK.find((item) => item.id === id)!;

beforeEach(() => {
  document.head.innerHTML = '';
});

afterEach(() => vi.unstubAllEnvs());

describe('AutomationStack', () => {
  it('is a 404 on the live site until it is published', () => {
    vi.stubEnv('DEV', false);
    const { unmount } = render(<AutomationStack />);
    expect(screen.queryByText(entry('voice').name)).not.toBeInTheDocument();
    expect(screen.getByText('404')).toBeInTheDocument();
    unmount();
    render(<AutomationStack published />);
    expect(screen.getByText(entry('voice').name)).toBeInTheDocument();
  });

  it('is a labelled, noindexed draft on the development server until Dan turns it on', () => {
    expect(AUTOMATION_STACK_PUBLISHED).toBe(false);
    render(<AutomationStack />);
    expect(screen.getByRole('note')).toHaveTextContent('Draft');
    expect(robots()).toContain('noindex');
    expect(screen.getAllByText('Dan to add').length).toBeGreaterThan(0);
  });

  it('drops the draft notes and is indexed once published', () => {
    render(<AutomationStack published />);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.queryByText('Dan to add')).not.toBeInTheDocument();
    expect(robots()).not.toContain('noindex');
    expect(document.getElementById('structured-data-article')).not.toBeNull();
  });

  it('says which pieces are switched off, and the code still agrees', () => {
    render(<AutomationStack />);
    expect(screen.getAllByText(`${STACK_STATUS.off}.`)).toHaveLength(2);
    expect(entry('voice').status).toBe('off');
    expect(entry('newsletter').status).toBe('off');
    // The voice engine's own default. A changed default means a changed page.
    expect(readFileSync('services/voice-engine/src/config.ts', 'utf8')).toMatch(
      /VOICE_DRY_RUN[\s\S]{0,80}true/
    );
  });

  it.each(AUTOMATION_STACK.flatMap(({ sources }) => sources))('source %s exists', (path) => {
    expect(existsSync(path)).toBe(true);
  });

  it('prints no source path, host or function name', () => {
    render(<AutomationStack />);
    const text = screen.getByRole('main').textContent ?? '';
    for (const path of AUTOMATION_STACK.flatMap(({ sources }) => sources)) {
      expect(text).not.toContain(path);
      expect(text).not.toContain(path.split('/').slice(-2, -1)[0] + '/');
    }
    expect(text).not.toMatch(/supabase|coolify|\.net\b|webhook|pg_cron|generate-ai-article/i);
  });
});

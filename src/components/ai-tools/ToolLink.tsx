import type { ReactNode } from 'react';
import type { ToolView } from '@/lib/ai-tools';

/** The vendor's site, saying so when the link carries a referral code. */
const ToolLink = ({
  tool,
  children,
}: {
  tool: Pick<ToolView, 'link' | 'referral'>;
  children: ReactNode;
}) => {
  if (!tool.link) return <>{children}</>;
  return (
    <>
      <a
        href={tool.link}
        target="_blank"
        rel={tool.referral ? 'sponsored noopener noreferrer' : 'noopener noreferrer'}
        className="inline-flex min-h-[44px] items-center text-primary underline underline-offset-4"
      >
        {children}
        <span className="sr-only"> (opens in new tab)</span>
      </a>
      {tool.referral && <span className="text-sm text-muted-foreground"> (referral link)</span>}
    </>
  );
};

export default ToolLink;

import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { scorecardResultPath } from '@/lib/scorecard';

export type SaveState = 'saving' | 'failed' | { id: string };

interface ShareResultProps {
  save: SaveState;
  onRetry: () => void;
}

/** The link to a saved result, or what happened to it. */
const ShareResult = ({ save, onRetry }: ShareResultProps) => {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  const url =
    typeof save === 'object' ? `${window.location.origin}${scorecardResultPath(save.id)}` : null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url ?? '');
      setCopied('yes');
    } catch {
      setCopied('no');
    }
  };

  return (
    <section aria-labelledby="share" className="max-w-[68ch] space-y-4">
      <h2 id="share" className="text-xl sm:text-2xl font-bold text-foreground">
        Share this result
      </h2>
      <div role="status" className="text-base leading-relaxed text-muted-foreground">
        {save === 'saving' && (
          <p className="flex items-center gap-2">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            Making a link...
          </p>
        )}
        {save === 'failed' && (
          <p>
            Your result wasn&apos;t saved, so there&apos;s no link to share and no report to email.
            Everything on this page is still right; it will be gone when you leave.
          </p>
        )}
        {url && (
          <p>
            Anyone with this link sees the result and your twelve answers. It doesn&apos;t say who
            you are or where you work.
          </p>
        )}
      </div>
      {save === 'failed' && (
        <Button variant="outline" size="lg" onClick={onRetry} className="text-base">
          Try saving again
        </Button>
      )}
      {url && (
        <div className="flex flex-col gap-3 sm:flex-row">
          <Input
            readOnly
            aria-label="Link to this result"
            value={url}
            onFocus={(event) => event.target.select()}
            className="mobile-input flex-1"
          />
          <Button variant="outline" size="lg" onClick={copy} className="text-base">
            Copy link
          </Button>
        </div>
      )}
      <p role="status" className="text-base text-muted-foreground empty:hidden">
        {copied === 'yes' && 'Link copied.'}
        {copied === 'no' && "Your browser didn't allow the copy. Select the link and copy it."}
      </p>
    </section>
  );
};

export default ShareResult;

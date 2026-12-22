import { BarChart3, Cookie, Shield, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';

export interface CookiePreferencesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  analytics: boolean;
  onAnalyticsChange: (allowed: boolean) => void;
  functional: boolean;
  onFunctionalChange: (allowed: boolean) => void;
  onRejectAll: () => void;
  onAcceptAll: () => void;
  onSave: () => void;
}

/** Category-level cookie choices. CookieConsentBanner owns the state and loads this when it opens. */
const CookiePreferencesDialog = ({
  open,
  onOpenChange,
  analytics,
  onAnalyticsChange,
  functional,
  onFunctionalChange,
  onRejectAll,
  onAcceptAll,
  onSave,
}: CookiePreferencesDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Cookie className="w-5 h-5 text-primary" aria-hidden="true" />
          Cookie Preferences
        </DialogTitle>
        <DialogDescription>
          Choose which categories of cookies you allow. You can change this at any time from the
          Cookie Policy page.
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4 py-2">
        {/* Necessary - always on */}
        <div className="flex items-start justify-between gap-4 rounded-lg border border-border p-4">
          <div className="flex items-start gap-3">
            <Shield className="w-5 h-5 text-primary mt-0.5 flex-shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold text-foreground">Strictly necessary</p>
              <p className="text-sm text-muted-foreground">
                Required for security, core functionality, and remembering your consent choice.
                Always active.
              </p>
            </div>
          </div>
          <Switch checked disabled aria-label="Strictly necessary cookies (always on)" />
        </div>

        {/* Analytics */}
        <div className="flex items-start justify-between gap-4 rounded-lg border border-border p-4">
          <div className="flex items-start gap-3">
            <BarChart3 className="w-5 h-5 text-primary mt-0.5 flex-shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold text-foreground">Analytics</p>
              <p className="text-sm text-muted-foreground">
                Google Analytics, our own visit counts and a visit log help us understand how the
                site is used so we can improve it and spot bots. We never store your full IP
                address.
              </p>
            </div>
          </div>
          <Switch
            checked={analytics}
            onCheckedChange={onAnalyticsChange}
            aria-label="Allow analytics cookies"
          />
        </div>

        {/* Functional */}
        <div className="flex items-start justify-between gap-4 rounded-lg border border-border p-4">
          <div className="flex items-start gap-3">
            <Sparkles className="w-5 h-5 text-primary mt-0.5 flex-shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold text-foreground">Functional</p>
              <p className="text-sm text-muted-foreground">
                Enables optional enhancements and diagnostic session replay used to reproduce and
                fix errors you may encounter.
              </p>
            </div>
          </div>
          <Switch
            checked={functional}
            onCheckedChange={onFunctionalChange}
            aria-label="Allow functional cookies"
          />
        </div>
      </div>

      <DialogFooter className="flex-col sm:flex-row gap-2">
        <Button variant="outline" onClick={onRejectAll} className="sm:mr-auto">
          Reject all
        </Button>
        <Button variant="outline" onClick={onAcceptAll}>
          Accept all
        </Button>
        <Button onClick={onSave}>Save preferences</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>
);

export default CookiePreferencesDialog;

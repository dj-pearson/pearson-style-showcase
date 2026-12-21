import LoadingSpinner from '@/components/LoadingSpinner';
import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Activity, MousePointerClick, Mail, MessageSquare, Wrench, Settings } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { logger } from '@/lib/logger';
import { formatDistanceToNow } from 'date-fns';
import type {
  RealtimePayload,
  AffiliateClickRow,
  NewsletterSubscriberRow,
  ContactSubmissionRow,
  AuditRequestRow,
  ToolSubmissionRow,
  AdminActionRow,
} from '@/types/supabase-realtime';

interface ActivityEvent {
  id: string;
  type:
    | 'article_view'
    | 'affiliate_click'
    | 'newsletter_signup'
    | 'contact_form'
    | 'audit_request'
    | 'tool_submission'
    | 'admin_action';
  title: string;
  description: string;
  timestamp: Date;
  metadata?: Record<string, any>;
  icon: React.ReactNode;
  color: string;
}

const auditActivity = (row: AuditRequestRow): ActivityEvent => ({
  id: `audit-${row.id}`,
  type: 'audit_request',
  title: 'Audit Requested',
  description: `${row.name || 'New lead'}, ${row.seat_count ?? 'unknown'} seats`,
  timestamp: new Date(row.submitted_at),
  icon: <MessageSquare className="h-4 w-4" />,
  color: 'text-purple-500',
});

export const LiveActivityFeed: React.FC = () => {
  const [activities, setActivities] = useState<ActivityEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    loadRecentActivities();

    // Set up real-time subscription for new activities
    const subscription = supabase
      .channel('activity-feed')
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'amazon_affiliate_clicks',
        },
        handleNewAffiliateClick
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'newsletter_subscribers',
        },
        handleNewSubscriber
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'contact_submissions',
        },
        handleNewContact
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'audit_requests',
        },
        handleNewAuditRequest
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'ai_tool_submissions',
        },
        handleNewToolSubmission
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'admin_activity_log',
        },
        handleNewAdminAction
      )
      .subscribe();

    // Refresh every 30 seconds to catch article views
    const interval = setInterval(loadRecentActivities, 30000);

    return () => {
      subscription.unsubscribe();
      clearInterval(interval);
    };
  }, []);

  const loadRecentActivities = async () => {
    try {
      const thirtyMinutesAgo = new Date();
      thirtyMinutesAgo.setMinutes(thirtyMinutesAgo.getMinutes() - 30);

      // Fetch recent affiliate clicks
      const { data: clicks } = await supabase
        .from('amazon_affiliate_clicks')
        .select('*, articles(title)')
        .gte('clicked_at', thirtyMinutesAgo.toISOString())
        .order('clicked_at', { ascending: false })
        .limit(10);

      // Fetch recent newsletter signups
      const { data: subscribers } = await supabase
        .from('newsletter_subscribers')
        .select('*')
        .gte('subscribed_at', thirtyMinutesAgo.toISOString())
        .order('subscribed_at', { ascending: false })
        .limit(10);

      // Fetch recent contact form submissions
      const { data: contacts } = await supabase
        .from('contact_submissions')
        .select('*')
        .gte('submitted_at', thirtyMinutesAgo.toISOString())
        .order('submitted_at', { ascending: false })
        .limit(10);

      // Fetch recent audit requests. The generated types predate the table
      // (20261221000301_lead_capture.sql), so it is queried untyped.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { data: auditRequests } = await (supabase.from('audit_requests' as any) as any)
        .select('id, name, seat_count, submitted_at')
        .gte('submitted_at', thirtyMinutesAgo.toISOString())
        .order('submitted_at', { ascending: false })
        .limit(10);

      // Fetch recent AI tool submissions
      const { data: toolSubmissions } = await supabase
        .from('ai_tool_submissions')
        .select('*')
        .gte('submitted_at', thirtyMinutesAgo.toISOString())
        .order('submitted_at', { ascending: false })
        .limit(10);

      // Fetch recent admin actions
      const { data: adminActions } = await supabase
        .from('admin_activity_log')
        .select('*')
        .gte('timestamp', thirtyMinutesAgo.toISOString())
        .order('timestamp', { ascending: false })
        .limit(10);

      // Combine and sort all activities
      const allActivities: ActivityEvent[] = [];

      clicks?.forEach((click) => {
        allActivities.push({
          id: `click-${click.id}`,
          type: 'affiliate_click',
          title: 'Affiliate Link Clicked',
          description: click.articles?.title || 'Unknown article',
          timestamp: new Date(click.clicked_at),
          metadata: { asin: click.asin },
          icon: <MousePointerClick className="h-4 w-4" />,
          color: 'text-blue-500',
        });
      });

      subscribers?.forEach((sub) => {
        allActivities.push({
          id: `sub-${sub.id}`,
          type: 'newsletter_signup',
          title: 'Newsletter Signup',
          description: sub.email,
          timestamp: new Date(sub.subscribed_at),
          icon: <Mail className="h-4 w-4" />,
          color: 'text-green-500',
        });
      });

      contacts?.forEach((contact: ContactSubmissionRow) => {
        allActivities.push({
          id: `contact-${contact.id}`,
          type: 'contact_form',
          title: 'Contact Form Submitted',
          description: contact.subject || contact.name || 'New contact',
          timestamp: new Date(contact.submitted_at || contact.created_at || Date.now()),
          icon: <MessageSquare className="h-4 w-4" />,
          color: 'text-purple-500',
        });
      });

      auditRequests?.forEach((row: AuditRequestRow) => {
        allActivities.push(auditActivity(row));
      });

      toolSubmissions?.forEach((tool: ToolSubmissionRow) => {
        allActivities.push({
          id: `tool-${tool.id}`,
          type: 'tool_submission',
          title: 'AI Tool Submitted',
          description: tool.tool_name || 'New tool',
          timestamp: new Date(tool.submitted_at || tool.created_at || Date.now()),
          icon: <Wrench className="h-4 w-4" />,
          color: 'text-orange-500',
        });
      });

      adminActions?.forEach((action: AdminActionRow) => {
        allActivities.push({
          id: `admin-${action.id}`,
          type: 'admin_action',
          title: formatActionName(action.action || 'action'),
          description: action.resource_title || action.action_category || action.details || '',
          timestamp: new Date(action.timestamp || action.created_at || Date.now()),
          metadata: { admin: action.admin_email || 'admin' },
          icon: <Settings className="h-4 w-4" />,
          color: 'text-gray-500',
        });
      });

      // Sort by timestamp descending and take top 50
      allActivities.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
      setActivities(allActivities.slice(0, 50));

      setIsLoading(false);
    } catch (error) {
      logger.error('Failed to load recent activities:', error);
      setIsLoading(false);
    }
  };

  const handleNewAffiliateClick = (payload: RealtimePayload<AffiliateClickRow>) => {
    const row = payload.new as AffiliateClickRow;
    const newActivity: ActivityEvent = {
      id: `click-${row.id}`,
      type: 'affiliate_click',
      title: 'Affiliate Link Clicked',
      description: 'New affiliate click',
      timestamp: new Date(row.clicked_at),
      metadata: { asin: row.asin },
      icon: <MousePointerClick className="h-4 w-4" />,
      color: 'text-blue-500',
    };
    setActivities((prev) => [newActivity, ...prev].slice(0, 50));
  };

  const handleNewSubscriber = (payload: RealtimePayload<NewsletterSubscriberRow>) => {
    const row = payload.new as NewsletterSubscriberRow;
    const newActivity: ActivityEvent = {
      id: `sub-${row.id}`,
      type: 'newsletter_signup',
      title: 'Newsletter Signup',
      description: row.email,
      timestamp: new Date(row.subscribed_at),
      icon: <Mail className="h-4 w-4" />,
      color: 'text-green-500',
    };
    setActivities((prev) => [newActivity, ...prev].slice(0, 50));
  };

  const handleNewContact = (payload: RealtimePayload<ContactSubmissionRow>) => {
    const row = payload.new as ContactSubmissionRow;
    const newActivity: ActivityEvent = {
      id: `contact-${row.id}`,
      type: 'contact_form',
      title: 'Contact Form Submitted',
      description: row.subject || row.name || 'New contact',
      timestamp: new Date(row.submitted_at || row.created_at || Date.now()),
      icon: <MessageSquare className="h-4 w-4" />,
      color: 'text-purple-500',
    };
    setActivities((prev) => [newActivity, ...prev].slice(0, 50));
  };

  const handleNewAuditRequest = (payload: RealtimePayload<AuditRequestRow>) => {
    const newActivity = auditActivity(payload.new as AuditRequestRow);
    setActivities((prev) => [newActivity, ...prev].slice(0, 50));
  };

  const handleNewToolSubmission = (payload: RealtimePayload<ToolSubmissionRow>) => {
    const row = payload.new as ToolSubmissionRow;
    const newActivity: ActivityEvent = {
      id: `tool-${row.id}`,
      type: 'tool_submission',
      title: 'AI Tool Submitted',
      description: row.tool_name || 'New tool',
      timestamp: new Date(row.submitted_at || row.created_at || Date.now()),
      icon: <Wrench className="h-4 w-4" />,
      color: 'text-orange-500',
    };
    setActivities((prev) => [newActivity, ...prev].slice(0, 50));
  };

  const handleNewAdminAction = (payload: RealtimePayload<AdminActionRow>) => {
    const row = payload.new as AdminActionRow;
    const newActivity: ActivityEvent = {
      id: `admin-${row.id}`,
      type: 'admin_action',
      title: formatActionName(row.action || 'action'),
      description: row.resource_title || row.action_category || '',
      timestamp: new Date(row.timestamp || row.created_at || Date.now()),
      metadata: { admin: row.admin_email || 'admin' },
      icon: <Settings className="h-4 w-4" />,
      color: 'text-gray-500',
    };
    setActivities((prev) => [newActivity, ...prev].slice(0, 50));
  };

  const formatActionName = (action: string): string => {
    return action
      .split('_')
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
      .join(' ');
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5" />
              Live Activity Feed
            </CardTitle>
            <CardDescription>Real-time user actions and events</CardDescription>
          </div>
          <Badge variant="outline" className="bg-green-500/10 text-green-500 border-green-500/20">
            <span className="relative flex h-2 w-2 mr-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-green-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-2 w-2 bg-green-500"></span>
            </span>
            Live
          </Badge>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <LoadingSpinner className="py-8" />
        ) : activities.length === 0 ? (
          <div className="text-center py-8 text-muted-foreground">
            <Activity className="h-12 w-12 mx-auto mb-3 opacity-50" />
            <p>No recent activity in the last 30 minutes</p>
          </div>
        ) : (
          <ScrollArea className="h-[400px] pr-4">
            <div className="space-y-3">
              {activities.map((activity, index) => (
                <div
                  key={activity.id}
                  className="flex items-start gap-3 p-3 rounded-lg border bg-card hover:bg-muted/50 transition-colors"
                  style={{
                    animation: index < 3 ? 'fadeIn 0.3s ease-in' : 'none',
                  }}
                >
                  <div className={`p-2 rounded-full bg-muted ${activity.color}`}>
                    {activity.icon}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-sm font-medium truncate">{activity.title}</p>
                      <span className="text-xs text-muted-foreground whitespace-nowrap">
                        {formatDistanceToNow(activity.timestamp, { addSuffix: true })}
                      </span>
                    </div>
                    <p className="text-sm text-muted-foreground truncate">{activity.description}</p>
                    {activity.metadata && (
                      <div className="flex flex-wrap gap-1 mt-1">
                        {Object.entries(activity.metadata).map(([key, value]) => (
                          <Badge key={key} variant="secondary" className="text-xs">
                            {key}: {String(value)}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  );
};

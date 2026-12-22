import { useQuery } from '@tanstack/react-query';
import { publicDb } from '@/integrations/supabase/public-client';
import { publicCaseStudy, type CaseStudyRow } from '@/lib/case-studies';

/** Published case studies, as they may be shown. */
export function useCaseStudies({ enabled = true } = {}) {
  return useQuery({
    queryKey: ['case-studies'],
    queryFn: async () => {
      // All columns: a named column that is not there yet would fail the read.
      const { data, error } = await publicDb
        .from('case_studies')
        .select('*')
        .eq('status', 'published')
        .order('display_order', { ascending: true });
      if (error) throw error;
      return (data as CaseStudyRow[]).map(publicCaseStudy);
    },
    staleTime: 10 * 60 * 1000,
    enabled,
  });
}

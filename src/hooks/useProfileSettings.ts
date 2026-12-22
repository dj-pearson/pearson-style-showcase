import { useQuery } from '@tanstack/react-query';
import { publicDb } from '@/integrations/supabase/public-client';

/**
 * Public profile fields shared by Navigation, Footer, AuthorByline and the
 * About page. They used to run four separate queries against the same
 * single-row table under four keys, so a first paint fetched the row twice
 * (nav + footer) and every other page added one more. One key and one column
 * list means one request per cache lifetime, shared by every consumer.
 *
 * The admin ProfileSettingsManager invalidates ['profile-settings'] after a
 * save, which matches this key.
 */
export const PROFILE_SETTINGS_QUERY_KEY = ['profile-settings', 'public'] as const;

export const PROFILE_SETTINGS_PUBLIC_COLUMNS =
  'availability_status, availability_text, linkedin_url, github_url, email, bio_headline, bio_subheadline, profile_photo_url, location, years_experience, calendly_url';

export interface PublicProfileSettings {
  availability_status: string | null;
  availability_text: string | null;
  linkedin_url: string | null;
  github_url: string | null;
  email: string | null;
  bio_headline: string | null;
  bio_subheadline: string | null;
  profile_photo_url: string | null;
  location: string | null;
  years_experience: number | null;
  calendly_url: string | null;
}

/**
 * How Dan is described wherever profile_settings has nothing to say: the
 * author byline under every article and the /about header.
 */
export const DEFAULT_BIO_HEADLINE = 'AI CRM Automation Consultant';

/**
 * Seed text from 2025-11 that predates the CRM automation position. Migration
 * 20261221000201 clears it from the row; until that has run, reading it as
 * unset keeps it off the site. Anything else typed into the admin Profile
 * Settings form is still shown.
 */
const RETIRED_BIO_TEXT = [
  'Bridging the gap between sales and technology',
  'With 15+ years closing deals and a passion for AI-powered automation, I build products that actually sell.',
];

const withoutRetiredText = (text: string | null): string | null =>
  text && RETIRED_BIO_TEXT.includes(text.trim()) ? null : text;

export const fetchPublicProfileSettings = async (): Promise<PublicProfileSettings | null> => {
  const { data, error } = await publicDb
    .from('profile_settings')
    .select(PROFILE_SETTINGS_PUBLIC_COLUMNS)
    .maybeSingle();
  if (error) throw error;
  const profile = data as PublicProfileSettings | null;
  if (!profile) return null;
  return {
    ...profile,
    bio_headline: withoutRetiredText(profile.bio_headline),
    bio_subheadline: withoutRetiredText(profile.bio_subheadline),
  };
};

export const useProfileSettings = () =>
  useQuery({
    queryKey: PROFILE_SETTINGS_QUERY_KEY,
    queryFn: fetchPublicProfileSettings,
    staleTime: 10 * 60 * 1000,
  });

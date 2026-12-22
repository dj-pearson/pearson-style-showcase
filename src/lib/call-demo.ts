/** The call-to-CRM demo's rules, declared where the edge function can ship them. */
export {
  checkExtraction,
  normalizeTranscript,
  NOT_IN_CALL,
  TRANSCRIPT_MAX,
  TRANSCRIPT_MIN,
  type BlankField,
  type CallRecord,
  type RecordField,
  type Span,
} from '../../supabase/functions/_shared/call-demo.ts';

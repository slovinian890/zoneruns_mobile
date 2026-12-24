/** What the server answers when a text has a blocked word (supabase/migrations/049_word_filter.sql). */
const NOT_ALLOWED = 'aren’t allowed here';

/** The server's own sentence for a blocked word, ready to show. Null for any other error. */
export const blockedWordsMessage = (error: string | undefined): string | null =>
  error?.includes(NOT_ALLOWED) ? error : null;

/** What Ask Dan's form and function agree on. No corpus here: the browser loads this. */
export const QUESTION_MIN = 8;
export const QUESTION_MAX = 300;

/** Published paragraphs from one article, word for word. */
export interface AnswerSource {
  slug: string;
  title: string;
  path: string;
  /** The heading goes with the text: a list of red flags reads as advice without it. */
  passages: Array<{ heading: string; text: string }>;
}

/** An empty list means the published articles don't cover the question. */
export interface AskDanAnswer {
  sources: AnswerSource[];
}

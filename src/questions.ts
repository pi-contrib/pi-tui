/** One choice of a {@link Question}. */
export type QuestionOption = {
  label: string;
  /** Shown in full below the list while the option is highlighted. */
  description?: string;
  /** Highlighted and preselected. */
  recommended?: boolean;
};

/** A question an agent asks, in the agent-neutral shape the panel renders. */
export type Question = {
  /** Echoed back in {@link QuestionAnswer.id}; use whatever key the agent expects. */
  id: string;
  question: string;
  /** Short label shown next to the title, e.g. "DB". */
  header?: string;
  options: QuestionOption[];
  /** Space ticks options; the answer lists every ticked option. */
  multiSelect?: boolean;
  /**
   * Offer "Type something." for a free-text answer. Defaults to true; always
   * on when the question has no options.
   */
  allowCustom?: boolean;
  /** Warning shown under the question, e.g. that input will be visible. */
  warning?: string;
};

export type QuestionAnswer = { id: string; answer: string };

export type QuestionUiOptions = {
  /** Agent display name: "<agentName> asks", "Skip (let <agentName> decide)". */
  agentName: string;
  /** Answer sent when the user picks Skip. */
  skipAnswer?: string;
  /** Separator between multi-select picks (and a typed answer). Default {@link DEFAULT_JOINER}. */
  joiner?: string;
};

/** Default answer sent back when the user picks "Skip". */
export const DEFAULT_SKIP_ANSWER = "No preference, use your recommendation.";

/**
 * Default separator between multi-select picks. Not ", ": agents' option labels
 * often contain commas ("Full-stack (Next.js, Remix, …)"), which would make the
 * joined answer ambiguous.
 */
export const DEFAULT_JOINER = "; ";

const RECOMMENDED_MARKER = /^\s*\(recommended\)\s*|\s*\(recommended\)\s*$/i;

/**
 * Split an agent's "(Recommended)" marker (prefix or suffix, any case) off an
 * option label.
 */
export function splitRecommended(label: string): {
  label: string;
  recommended: boolean;
} {
  const stripped = label.replace(RECOMMENDED_MARKER, "").trim();
  return { label: stripped, recommended: stripped !== label.trim() };
}

export function allowsCustom(question: Question): boolean {
  return question.allowCustom !== false || question.options.length === 0;
}

export function skipLabel(options: QuestionUiOptions): string {
  return `Skip (let ${options.agentName} decide)`;
}

export function joinAnswers(
  values: string[],
  options: Pick<QuestionUiOptions, "joiner">,
): string {
  return values.filter(Boolean).join(options.joiner ?? DEFAULT_JOINER);
}

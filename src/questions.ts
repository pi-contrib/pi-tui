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
  /** Background shown under the question, e.g. repository evidence or an example. */
  context?: string;
  options: QuestionOption[];
  /** Space ticks options; the answer lists every ticked option. */
  multiSelect?: boolean;
  /**
   * Offer "Type something." for a free-text answer. Defaults to true; always
   * on when the question has no options.
   */
  allowCustom?: boolean;
  /** Offer "Skip". Defaults to true. */
  allowSkip?: boolean;
  /** Warning shown under the question, e.g. that input will be visible. */
  warning?: string;
};

/**
 * How a question was answered, so each extension can word its reply to the
 * agent: a picked option, the user's own text, a skip, or not reached because
 * the user picked the finish action.
 */
export type AnswerKind = "option" | "custom" | "skip" | "finish";

export type QuestionAnswer = {
  id: string;
  /**
   * Ready-to-send text: the picked label(s) and typed text joined with
   * `joiner`, `skipAnswer` for a skip, or `finishAnswer` for a finish.
   */
  answer: string;
  kind: AnswerKind;
  /** Labels of the picked or ticked options, in option order. */
  selected: string[];
  /** The user's own answer exactly as typed, when they wrote one. */
  text?: string;
};

export type QuestionUiOptions = {
  /** Agent display name: "<agentName> asks", "Skip (let <agentName> decide)". */
  agentName: string;
  /** Answer sent when the user picks Skip. Default {@link DEFAULT_SKIP_ANSWER}. */
  skipAnswer?: string;
  /** Separator between multi-select picks (and a typed answer). Default {@link DEFAULT_JOINER}. */
  joiner?: string;
  /**
   * Offer a finish action with this label, e.g. "Finish questions". Picking it
   * resolves at once: the current and remaining questions get kind "finish".
   */
  finishLabel?: string;
  /** Answer for questions ended by the finish action. Default {@link DEFAULT_FINISH_ANSWER}. */
  finishAnswer?: string;
  /** Ask before Esc cancels everything. Default false. */
  confirmCancel?: boolean;
};

/**
 * Default answer sent back when the user picks "Skip". Descriptive, not an
 * instruction: pass `skipAnswer` to word what your agent should do instead.
 */
export const DEFAULT_SKIP_ANSWER = "Skipped: the user has no preference.";

/**
 * Default answer for questions the user ended early with the finish action.
 * Deliberately descriptive, not an instruction: each extension words what its
 * agent should do next (use `kind: "finish"` to detect it).
 */
export const DEFAULT_FINISH_ANSWER =
  "Not answered: the user finished the questions early.";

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

export function allowsSkip(question: Question): boolean {
  return question.allowSkip !== false;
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

/** Build the answer for picked options plus (optionally) the user's own text. */
export function choiceAnswer(
  id: string,
  selected: string[],
  text: string | undefined,
  options: Pick<QuestionUiOptions, "joiner">,
): QuestionAnswer {
  const typed = text?.trim() ? text : undefined;
  return {
    id,
    answer: joinAnswers([...selected, typed ?? ""], options),
    kind: typed ? "custom" : "option",
    selected,
    ...(typed ? { text: typed } : {}),
  };
}

export function skipAnswer(
  id: string,
  options: Pick<QuestionUiOptions, "skipAnswer">,
): QuestionAnswer {
  return {
    id,
    answer: options.skipAnswer ?? DEFAULT_SKIP_ANSWER,
    kind: "skip",
    selected: [],
  };
}

/** Answers for the current and remaining questions after the finish action. */
export function finishAnswers(
  questions: Question[],
  options: Pick<QuestionUiOptions, "finishAnswer">,
): QuestionAnswer[] {
  return questions.map(({ id }) => ({
    id,
    answer: options.finishAnswer ?? DEFAULT_FINISH_ANSWER,
    kind: "finish",
    selected: [],
  }));
}

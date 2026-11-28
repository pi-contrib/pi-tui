import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { QuestionPanel } from "./question-panel.ts";
import {
  allowsCustom,
  DEFAULT_SKIP_ANSWER,
  joinAnswers,
  type Question,
  type QuestionAnswer,
  type QuestionOption,
  type QuestionUiOptions,
  skipLabel,
} from "./questions.ts";

/** The slice of Pi's extension context that {@link askQuestions} needs. */
export type QuestionContext = {
  hasUI: boolean;
  mode: string;
  ui: Pick<ExtensionUIContext, "select" | "input"> &
    Partial<Pick<ExtensionUIContext, "custom">>;
};

export type AskQuestionsOptions = QuestionUiOptions & {
  /** Closes the panel or dialogs when aborted, e.g. on turn cancellation. */
  signal?: AbortSignal;
};

const OTHER_ANSWER = "Other (type custom answer)...";
const DONE_SELECTING = "Done selecting";

/**
 * Ask `questions` through Pi's UI and resolve with one answer per question, in
 * order. In the TUI this opens a {@link QuestionPanel} overlay docked at the
 * bottom; UIs without custom components (e.g. RPC) get plain select/input
 * dialogs with the same Other and Skip choices. Resolves undefined when the
 * user cancels, the signal aborts, or there is no UI to ask.
 */
export async function askQuestions(
  ctx: QuestionContext,
  questions: Question[],
  options: AskQuestionsOptions,
): Promise<QuestionAnswer[] | undefined> {
  const { signal } = options;
  if (signal?.aborted || !ctx.hasUI || questions.length === 0) {
    return undefined;
  }
  const answers =
    ctx.mode === "tui" && typeof ctx.ui.custom === "function"
      ? await askInPanel(ctx.ui.custom, questions, options)
      : await askInDialogs(ctx, questions, options);
  return answers && !signal?.aborted ? answers : undefined;
}

function askInPanel(
  custom: ExtensionUIContext["custom"],
  questions: Question[],
  options: AskQuestionsOptions,
): Promise<QuestionAnswer[] | undefined> {
  const { signal } = options;
  return custom<QuestionAnswer[] | undefined>(
    (tui, theme, _keybindings, done) => {
      const onAbort = () => panel.cancel();
      const panel = new QuestionPanel(
        tui,
        theme,
        questions,
        options,
        (result) => {
          signal?.removeEventListener("abort", onAbort);
          done(result);
        },
      );
      signal?.addEventListener("abort", onAbort, { once: true });
      // The turn may have been cancelled before the overlay opened.
      if (signal?.aborted) queueMicrotask(onAbort);
      return panel;
    },
    {
      overlay: true,
      // Dock at the bottom, full width, like Pi's own dialogs, instead of the
      // default centered placement.
      overlayOptions: {
        anchor: "bottom-center",
        width: "100%",
        maxHeight: "80%",
        margin: 0,
      },
      blocked: {
        kind: "question",
        message: `${options.agentName} is asking a question`,
      },
    },
  );
}

function compactLine(text: string, maxLength: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > maxLength ? `${line.slice(0, maxLength - 1)}…` : line;
}

function dialogLabel(option: QuestionOption): string {
  const tag = option.recommended ? " (recommended)" : "";
  const description = option.description?.trim();
  return description
    ? `${option.label}${tag} — ${compactLine(description, 90)}`
    : `${option.label}${tag}`;
}

async function askInDialogs(
  ctx: QuestionContext,
  questions: Question[],
  options: AskQuestionsOptions,
): Promise<QuestionAnswer[] | undefined> {
  const answers: QuestionAnswer[] = [];
  for (const [index, question] of questions.entries()) {
    const answer = await askOneInDialogs(
      ctx,
      question,
      index,
      questions.length,
      options,
    );
    if (answer === undefined) return undefined;
    answers.push({ id: question.id, answer });
  }
  return answers;
}

async function askOneInDialogs(
  ctx: QuestionContext,
  question: Question,
  index: number,
  total: number,
  options: AskQuestionsOptions,
): Promise<string | undefined> {
  const { signal } = options;
  const dialog = { signal, blockedKind: "question" as const };
  const skip = skipLabel(options);
  const skipAnswer = options.skipAnswer ?? DEFAULT_SKIP_ANSWER;
  const counter = total > 1 ? ` (${index + 1}/${total})` : "";
  const header = question.header ? ` [${question.header}]` : "";
  const warning = question.warning ? `\n${question.warning}` : "";
  const title = `${options.agentName} asks${counter}:${header} ${question.question}${warning}`;
  const labels = question.options.map(dialogLabel);
  const custom = allowsCustom(question) ? [OTHER_ANSWER] : [];
  const typeAnswer = () => ctx.ui.input(title, "Type your answer...", dialog);

  if (question.options.length === 0) {
    const reply = await typeAnswer();
    return reply === undefined ? undefined : reply.trim() || skipAnswer;
  }

  if (question.multiSelect) {
    const chosen = new Set<number>();
    const picked = () =>
      [...chosen]
        .sort((a, b) => a - b)
        .map((i) => question.options[i]?.label ?? "");
    for (;;) {
      const entries = labels.map(
        (label, i) => `${chosen.has(i) ? "[x]" : "[ ]"} ${label}`,
      );
      const selected = await ctx.ui.select(
        `${title}\n(select all that apply)`,
        [...entries, ...custom, skip, DONE_SELECTING],
        dialog,
      );
      if (selected === undefined) return undefined;
      if (selected === skip) return skipAnswer;
      if (selected === DONE_SELECTING) {
        if (chosen.size > 0) return joinAnswers(picked(), options);
        continue;
      }
      if (selected === OTHER_ANSWER) {
        const reply = await typeAnswer();
        if (reply === undefined) continue;
        const answer = joinAnswers([...picked(), reply.trim()], options);
        if (answer) return answer;
        continue;
      }
      const i = entries.indexOf(selected);
      if (i >= 0) {
        if (chosen.has(i)) chosen.delete(i);
        else chosen.add(i);
      }
    }
  }

  const selected = await ctx.ui.select(
    title,
    [...labels, ...custom, skip],
    dialog,
  );
  if (selected === undefined) return undefined;
  if (selected === skip) return skipAnswer;
  if (selected === OTHER_ANSWER) {
    const reply = await typeAnswer();
    return reply === undefined ? undefined : reply.trim() || skipAnswer;
  }
  const i = labels.indexOf(selected);
  return i >= 0 ? (question.options[i]?.label ?? selected) : selected;
}

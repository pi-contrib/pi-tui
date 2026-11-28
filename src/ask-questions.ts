import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { QuestionPanel } from "./question-panel.ts";
import {
  allowsCustom,
  allowsSkip,
  choiceAnswer,
  finishAnswers,
  type Question,
  type QuestionAnswer,
  type QuestionOption,
  type QuestionUiOptions,
  skipAnswer,
  skipLabel,
} from "./questions.ts";

/** The slice of Pi's extension context that {@link askQuestions} needs. */
export type QuestionContext = {
  hasUI: boolean;
  mode: string;
  ui: Pick<ExtensionUIContext, "select" | "input"> &
    Partial<Pick<ExtensionUIContext, "custom" | "confirm" | "editor">>;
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
 * dialogs with the same Other, Skip and finish choices. Resolves undefined
 * when the user cancels, the signal aborts, or there is no UI to ask.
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

/** One dialog step: an answer, the finish action, or a cancel. */
type DialogResult = QuestionAnswer | "finish" | undefined;

async function askInDialogs(
  ctx: QuestionContext,
  questions: Question[],
  options: AskQuestionsOptions,
): Promise<QuestionAnswer[] | undefined> {
  const answers: QuestionAnswer[] = [];
  for (let index = 0; index < questions.length; index++) {
    const question = questions[index] as Question;
    const result = await askOneInDialogs(
      ctx,
      question,
      index,
      questions.length,
      options,
    );
    if (result === "finish") {
      return [...answers, ...finishAnswers(questions.slice(index), options)];
    }
    if (result === undefined) {
      // Dismissed: confirm first when asked to, otherwise cancel everything.
      if (await confirmStop(ctx, options)) return undefined;
      index--;
      continue;
    }
    answers.push(result);
  }
  return answers;
}

async function confirmStop(
  ctx: QuestionContext,
  options: AskQuestionsOptions,
): Promise<boolean> {
  if (!options.confirmCancel || options.signal?.aborted) return true;
  if (typeof ctx.ui.confirm !== "function") return true;
  return ctx.ui.confirm(
    "Stop answering?",
    `Nothing will be sent to ${options.agentName}.`,
    { signal: options.signal },
  );
}

async function askOneInDialogs(
  ctx: QuestionContext,
  question: Question,
  index: number,
  total: number,
  options: AskQuestionsOptions,
): Promise<DialogResult> {
  const { signal } = options;
  const dialog = { signal, blockedKind: "question" as const };
  const skip = skipLabel(options);
  const counter = total > 1 ? ` (${index + 1}/${total})` : "";
  const header = question.header ? ` [${question.header}]` : "";
  const extra = [question.context, question.warning]
    .filter(Boolean)
    .map((line) => `\n${line}`)
    .join("");
  const title = `${options.agentName} asks${counter}:${header} ${question.question}${extra}`;
  const labels = question.options.map(dialogLabel);
  const custom = allowsCustom(question) ? [OTHER_ANSWER] : [];
  const actions = [
    ...(allowsSkip(question) ? [skip] : []),
    ...(options.finishLabel ? [options.finishLabel] : []),
  ];
  /** Ask for the user's own text, as typed; undefined if dismissed or blank. */
  const typeAnswer = async (): Promise<string | undefined> => {
    const reply =
      typeof ctx.ui.editor === "function"
        ? await ctx.ui.editor(title, "")
        : await ctx.ui.input(title, "Type your answer...", dialog);
    return reply?.trim() ? reply : undefined;
  };
  const action = (selected: string): DialogResult | null => {
    if (selected === skip) return skipAnswer(question.id, options);
    if (selected === options.finishLabel) return "finish";
    return null;
  };

  if (question.options.length === 0) {
    for (;;) {
      if (actions.length === 0) {
        const text = await typeAnswer();
        return text === undefined
          ? undefined
          : choiceAnswer(question.id, [], text, options);
      }
      const selected = await ctx.ui.select(
        title,
        [OTHER_ANSWER, ...actions],
        dialog,
      );
      if (selected === undefined) return undefined;
      const picked = action(selected);
      if (picked !== null) return picked;
      const text = await typeAnswer();
      if (text !== undefined) {
        return choiceAnswer(question.id, [], text, options);
      }
    }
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
        [...entries, ...custom, ...actions, DONE_SELECTING],
        dialog,
      );
      if (selected === undefined) return undefined;
      const result = action(selected);
      if (result !== null) return result;
      if (selected === DONE_SELECTING) {
        if (chosen.size > 0) {
          return choiceAnswer(question.id, picked(), undefined, options);
        }
        continue;
      }
      if (selected === OTHER_ANSWER) {
        const text = await typeAnswer();
        if (text !== undefined) {
          return choiceAnswer(question.id, picked(), text, options);
        }
        continue;
      }
      const i = entries.indexOf(selected);
      if (i >= 0) {
        if (chosen.has(i)) chosen.delete(i);
        else chosen.add(i);
      }
    }
  }

  for (;;) {
    const selected = await ctx.ui.select(
      title,
      [...labels, ...custom, ...actions],
      dialog,
    );
    if (selected === undefined) return undefined;
    const result = action(selected);
    if (result !== null) return result;
    if (selected === OTHER_ANSWER) {
      const text = await typeAnswer();
      if (text !== undefined) {
        return choiceAnswer(question.id, [], text, options);
      }
      continue;
    }
    const i = labels.indexOf(selected);
    const label = i >= 0 ? (question.options[i]?.label ?? selected) : selected;
    return choiceAnswer(question.id, [label], undefined, options);
  }
}

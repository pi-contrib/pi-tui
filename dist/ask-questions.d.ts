import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import { type Question, type QuestionAnswer, type QuestionUiOptions } from "./questions.ts";
/** The slice of Pi's extension context that {@link askQuestions} needs. */
export type QuestionContext = {
    hasUI: boolean;
    mode: string;
    ui: Pick<ExtensionUIContext, "select" | "input"> & Partial<Pick<ExtensionUIContext, "custom" | "confirm" | "editor">>;
};
export type AskQuestionsOptions = QuestionUiOptions & {
    /** Closes the panel or dialogs when aborted, e.g. on turn cancellation. */
    signal?: AbortSignal;
};
/**
 * Ask `questions` through Pi's UI and resolve with one answer per question, in
 * order. In the TUI this opens a {@link QuestionPanel} overlay docked at the
 * bottom; UIs without custom components (e.g. RPC) get plain select/input
 * dialogs with the same Other, Skip and finish choices. Resolves undefined
 * when the user cancels, the signal aborts, or there is no UI to ask.
 */
export declare function askQuestions(ctx: QuestionContext, questions: Question[], options: AskQuestionsOptions): Promise<QuestionAnswer[] | undefined>;

import { type ConfirmCancelConfig } from "./panel.ts";
import { type AskContext } from "./rpc.ts";
import type { AskResult, InferMeta, InferValues, OptBool, QuestionSchema, QuestionSet } from "./schema.ts";
import { type AskLayout } from "./state.ts";
export type { AskContext, ConfirmCancelConfig };
/** One typed step in `askQuestions(ctx, questions, { layout: "wizard", steps })`. */
export type WizardStep<S extends QuestionSchema = QuestionSchema> = {
    readonly title: string;
    readonly description?: string;
    readonly fields: readonly (keyof S & string)[];
    readonly when?: (answers: Partial<InferValues<S, true>>) => boolean;
};
type ConditionalStepKeys<Opts> = "steps" extends keyof Opts ? NonNullable<Opts["steps"]> extends readonly (infer Step)[] ? Step extends {
    readonly fields: readonly (infer K extends string)[];
} ? "when" extends keyof Step ? [Step["when"]] extends [undefined] ? never : K : never : never : never : never;
export type AskOptions<S extends QuestionSchema = QuestionSchema> = {
    /** Layout mode: `"sequential"` (default), `"wizard"`, or `"form"`. */
    readonly layout?: AskLayout;
    /** Grouped steps for `layout: "wizard"`. Every schema field must appear once. */
    readonly steps?: readonly WizardStep<S>[];
    /** Optional header title shown at the top of the panel or dialog. */
    readonly title?: string;
    /** Optional subtitle shown beneath the title. */
    readonly description?: string;
    /** Allow skipping every question by default (overridable per field). Default `false`. */
    readonly allowSkip?: boolean;
    /** Label for the skip action. Default `"Skip"`. */
    readonly skipLabel?: string;
    /**
     * Offer a finish-early action with this label (e.g. `"Finish questions"`).
     * Picking it resolves `{ status: "finished", values, meta }`.
     */
    readonly finishLabel?: string;
    /** Confirm before Esc cancels the entire prompt. Default `false`. */
    readonly confirmCancel?: ConfirmCancelConfig;
    /** Message reported as Pi's blocked status (OSC 7501). */
    readonly blockedMessage?: string;
    /** Pre-populated values overriding field defaults. */
    readonly initialValues?: Partial<InferValues<S, true>>;
    /** Closes the panel or dialogs when aborted, e.g. on turn cancellation. */
    readonly signal?: AbortSignal;
};
/**
 * Ask a {@link QuestionSet} through Pi's UI and resolve with a typed
 * {@link AskResult}.
 *
 * - In TUI mode (`ctx.mode === "tui"` with `ctx.ui.custom`), opens a
 *   bottom-docked {@link AskPanel} supporting `"sequential"`, `"wizard"`, and
 *   `"form"` layouts.
 * - In other UI modes (e.g. RPC), falls back to sequential native Pi dialogs
 *   with full `when` visibility and validation parity.
 * - Returns `{ status: "cancelled", reason }` on user cancel, `AbortSignal`,
 *   or unavailable UI.
 */
export declare function askQuestions<S extends QuestionSchema, const Opts extends AskOptions<S> = Record<never, never>>(ctx: AskContext, questionSet: QuestionSet<S>, options?: Opts & AskOptions<S>): Promise<AskResult<InferValues<S, OptBool<Opts, "allowSkip", false>, ConditionalStepKeys<Opts>>, InferMeta<S>>>;

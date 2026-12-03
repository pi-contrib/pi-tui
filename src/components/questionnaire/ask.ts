import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import {
  AskPanel,
  type AskPanelOptions,
  type AskPanelOutcome,
  type ConfirmCancelConfig,
} from "./panel.ts";
import { type AskContext, askInDialogs } from "./rpc.ts";
import type {
  AskResult,
  InferMeta,
  InferValues,
  OptBool,
  QuestionSchema,
  QuestionSet,
} from "./schema.ts";
import {
  type AskLayout,
  resolveSteps,
  type StepInput,
  validateFieldConfigs,
} from "./state.ts";

export type { AskContext, ConfirmCancelConfig };

/** One typed step in `askQuestions(ctx, questions, { layout: "wizard", steps })`. */
export type WizardStep<S extends QuestionSchema = QuestionSchema> = {
  readonly title: string;
  readonly description?: string;
  readonly fields: readonly (keyof S & string)[];
  readonly when?: (answers: Partial<InferValues<S, true>>) => boolean;
};

type ConditionalStepKeys<Opts> = "steps" extends keyof Opts
  ? NonNullable<Opts["steps"]> extends readonly (infer Step)[]
    ? Step extends { readonly fields: readonly (infer K extends string)[] }
      ? "when" extends keyof Step
        ? [Step["when"]] extends [undefined]
          ? never
          : K
        : never
      : never
    : never
  : never;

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
export async function askQuestions<
  S extends QuestionSchema,
  const Opts extends AskOptions<S> = Record<never, never>,
>(
  ctx: AskContext,
  questionSet: QuestionSet<S>,
  options?: Opts & AskOptions<S>,
): Promise<
  AskResult<
    InferValues<
      S,
      OptBool<Opts, "allowSkip", false>,
      ConditionalStepKeys<Opts>
    >,
    InferMeta<S>
  >
> {
  type Result = AskResult<
    InferValues<
      S,
      OptBool<Opts, "allowSkip", false>,
      ConditionalStepKeys<Opts>
    >,
    InferMeta<S>
  >;

  const globalAllowSkip = options?.allowSkip === true;
  // Validate field & step configuration eagerly before inspecting UI state.
  validateFieldConfigs(questionSet, globalAllowSkip);
  const resolved = resolveSteps(questionSet, {
    layout: options?.layout,
    steps: options?.steps as readonly StepInput[] | undefined,
  });

  const signal = options?.signal;
  if (signal?.aborted) {
    return { status: "cancelled", reason: "aborted" };
  }
  if (!ctx.hasUI) {
    return { status: "cancelled", reason: "no-ui" };
  }
  if (resolved.steps.length === 0) {
    return {
      status: "completed",
      values: {},
      meta: {},
    } as Result;
  }

  const panelOptions: AskPanelOptions = {
    layout: resolved.layout,
    steps: options?.steps as readonly StepInput[] | undefined,
    title: options?.title,
    description: options?.description,
    allowSkip: options?.allowSkip,
    skipLabel: options?.skipLabel,
    finishLabel: options?.finishLabel,
    confirmCancel: options?.confirmCancel,
    initialValues: options?.initialValues,
  };

  const outcome =
    ctx.mode === "tui" && typeof ctx.ui.custom === "function"
      ? await askInPanel(
          ctx.ui.custom,
          questionSet,
          panelOptions,
          options?.blockedMessage ?? options?.title ?? "Waiting for user input",
          signal,
        )
      : await askInDialogs(ctx, questionSet, resolved.steps, {
          title: options?.title,
          description: options?.description,
          allowSkip: options?.allowSkip,
          skipLabel: options?.skipLabel,
          finishLabel: options?.finishLabel,
          confirmCancel: options?.confirmCancel,
          initialValues: options?.initialValues,
          signal,
        });

  if (signal?.aborted) {
    return { status: "cancelled", reason: "aborted" };
  }
  return outcome as Result;
}

function askInPanel(
  custom: ExtensionUIContext["custom"],
  questionSet: QuestionSet<QuestionSchema>,
  options: AskPanelOptions,
  blockedMessage: string,
  signal: AbortSignal | undefined,
): Promise<AskPanelOutcome> {
  return custom<AskPanelOutcome>(
    (tui, theme, _keybindings, done) => {
      const onAbort = () => panel.cancel("aborted");
      const panel = new AskPanel(tui, theme, questionSet, options, (result) => {
        signal?.removeEventListener("abort", onAbort);
        done(result);
      });
      signal?.addEventListener("abort", onAbort, { once: true });
      if (signal?.aborted) queueMicrotask(onAbort);
      return panel;
    },
    {
      overlay: true,
      overlayOptions: {
        anchor: "bottom-center",
        width: "100%",
        maxHeight: "80%",
        margin: 0,
      },
      blocked: {
        kind: "question",
        message: blockedMessage,
      },
    },
  );
}

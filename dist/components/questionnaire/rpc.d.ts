import type { ExtensionUIContext } from "@earendil-works/pi-coding-agent";
import type { ConfirmCancelConfig } from "./panel.ts";
import type { FieldMeta, QuestionSchema, QuestionSet } from "./schema.ts";
import { type ResolvedStep } from "./state.ts";
/** The slice of Pi's extension context needed by {@link askQuestions}. */
export type AskContext = {
    hasUI: boolean;
    mode: string;
    ui: Pick<ExtensionUIContext, "select" | "input"> & Partial<Pick<ExtensionUIContext, "custom" | "confirm" | "editor">>;
};
export type RpcDialogOptions = {
    readonly title?: string;
    readonly description?: string;
    readonly allowSkip?: boolean;
    readonly skipLabel?: string;
    readonly finishLabel?: string;
    readonly confirmCancel?: ConfirmCancelConfig;
    readonly initialValues?: Readonly<Record<string, unknown>>;
    readonly signal?: AbortSignal;
};
export type RpcDialogOutcome = {
    status: "completed" | "finished";
    values: Record<string, unknown>;
    meta: Record<string, FieldMeta>;
} | {
    status: "cancelled";
    reason: "user" | "aborted";
};
/**
 * Plain-dialog fallback for non-TUI environments (e.g. RPC clients without
 * `ctx.ui.custom`). Walks visible steps and fields sequentially while honoring
 * `when`, `required`, `minSelections`/`maxSelections`, `validate`, `allowOther`,
 * `allowSkip`, `finishLabel`, and `confirmCancel`.
 */
export declare function askInDialogs(ctx: AskContext, questionSet: QuestionSet<QuestionSchema>, steps: readonly ResolvedStep[], options: RpcDialogOptions): Promise<RpcDialogOutcome>;

import type { AnswerMap, AnyField, FieldMeta, MultiSelectField, QuestionSchema, QuestionSet, SelectField } from "./schema.ts";
/** Layout strategy for {@link askQuestions}. */
export type AskLayout = "sequential" | "wizard" | "form";
/** Normalized internal step definition produced by {@link resolveSteps}. */
export type ResolvedStep = {
    readonly id: number;
    readonly title?: string;
    readonly description?: string;
    readonly fields: readonly string[];
    readonly when?: (answers: AnswerMap) => boolean;
};
/** Input wizard step shape accepted by {@link resolveSteps}. */
export type StepInput = {
    readonly title: string;
    readonly description?: string;
    readonly fields: readonly string[];
    readonly when?: (answers: AnswerMap) => boolean;
};
/** Mutable per-field draft state shared by the TUI panel and RPC dialogs. */
export type FieldDraft = {
    /** Selected option indices (0-based) for `select` (at most 1) or `multiselect`. */
    selected: Set<number>;
    /** Whether the user is using custom "Other" text on `select` or `multiselect`. */
    usingOther: boolean;
    /** Custom "Other" text on `select`/`multiselect`, or text value on `text`. */
    text: string;
    /** Boolean selection on `confirm`. */
    confirmValue: boolean | undefined;
    /** Whether the user explicitly chose Skip on this field. */
    skipped: boolean;
    /** Whether the user has actively answered or modified this field. */
    touched: boolean;
};
export type FieldValidationResult = {
    ok: true;
    value: unknown;
    meta: FieldMeta;
} | {
    ok: false;
    error: string;
};
export declare const DEFAULT_OTHER_LABEL = "Type something.";
export declare const DEFAULT_SKIP_LABEL = "Skip";
export declare const DEFAULT_YES_LABEL = "Yes";
export declare const DEFAULT_NO_LABEL = "No";
/** Whether a field allows explicit Skip given field & global options. */
export declare function isFieldSkippable(field: AnyField, globalAllowSkip: boolean): boolean;
/** Whether a field requires a non-empty answer when not skipped. */
export declare function isFieldRequired(field: AnyField): boolean;
/** Whether a select/multiselect field offers the custom "Other" option. */
export declare function allowsOther(field: SelectField | MultiSelectField): boolean;
/** Validate all field definitions eagerly so misconfigurations fail fast. */
export declare function validateFieldConfigs(questionSet: QuestionSet<QuestionSchema>, globalAllowSkip?: boolean): void;
/**
 * Resolve layout and steps into a normalized list of steps, enforcing strict
 * 1:1 field coverage whenever `steps` is explicitly provided.
 */
export declare function resolveSteps(questionSet: QuestionSet<QuestionSchema>, options?: {
    layout?: AskLayout;
    steps?: readonly StepInput[];
}): {
    layout: AskLayout;
    steps: ResolvedStep[];
};
/** Create initial drafts populated from `initialValues` and field `default`s. */
export declare function createInitialDrafts(questionSet: QuestionSet<QuestionSchema>, initialValues?: Readonly<Record<string, unknown>>): Map<string, FieldDraft>;
/** Extract the current candidate value from a field's draft (without running validation). */
export declare function extractDraftValue(field: AnyField, draft: FieldDraft): unknown;
/** Build a live snapshot of current answers across all fields for `when` / `validate`. */
export declare function buildAnswerSnapshot(questionSet: QuestionSet<QuestionSchema>, drafts: ReadonlyMap<string, FieldDraft>, hiddenKeys?: ReadonlySet<string>): Record<string, unknown>;
export type VisibleStep = ResolvedStep & {
    readonly visibleFields: readonly string[];
};
/**
 * Evaluate step-level and field-level `when` predicates in order, returning the
 * currently visible steps (dropping steps whose `when` is false or that have
 * zero visible fields) and the set of hidden field keys.
 */
export declare function evaluateVisibility(questionSet: QuestionSet<QuestionSchema>, steps: readonly ResolvedStep[], drafts: ReadonlyMap<string, FieldDraft>): {
    visibleSteps: VisibleStep[];
    hiddenFields: Set<string>;
};
/** Validate a single field draft and produce its typed value + metadata. */
export declare function validateField(field: AnyField, draft: FieldDraft, answers: AnswerMap, globalAllowSkip: boolean): FieldValidationResult;
/**
 * Assemble final `{ status, values, meta }` for either `"completed"` or `"finished"`.
 * `unreachedFields` marks fields that were not reached because the user finished early.
 */
export declare function buildFinalResult(status: "completed" | "finished", questionSet: QuestionSet<QuestionSchema>, steps: readonly ResolvedStep[], drafts: ReadonlyMap<string, FieldDraft>, globalAllowSkip: boolean, unreachedFields?: ReadonlySet<string>): {
    status: "completed" | "finished";
    values: Record<string, unknown>;
    meta: Record<string, FieldMeta>;
};

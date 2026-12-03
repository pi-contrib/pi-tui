import type {
  AnswerMap,
  AnyField,
  ConfirmField,
  FieldMeta,
  MultiSelectField,
  QuestionSchema,
  QuestionSet,
  SelectField,
  TextField,
} from "./schema.ts";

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

export type FieldValidationResult =
  | { ok: true; value: unknown; meta: FieldMeta }
  | { ok: false; error: string };

export const DEFAULT_OTHER_LABEL = "Type something.";
export const DEFAULT_SKIP_LABEL = "Skip";
export const DEFAULT_YES_LABEL = "Yes";
export const DEFAULT_NO_LABEL = "No";

/** Whether a field allows explicit Skip given field & global options. */
export function isFieldSkippable(
  field: AnyField,
  globalAllowSkip: boolean,
): boolean {
  return field.allowSkip ?? globalAllowSkip;
}

/** Whether a field requires a non-empty answer when not skipped. */
export function isFieldRequired(field: AnyField): boolean {
  return field.required !== false;
}

/** Whether a select/multiselect field offers the custom "Other" option. */
export function allowsOther(field: SelectField | MultiSelectField): boolean {
  return field.allowOther === true;
}

/** Validate all field definitions eagerly so misconfigurations fail fast. */
export function validateFieldConfigs(
  questionSet: QuestionSet<QuestionSchema>,
  globalAllowSkip = false,
): void {
  for (const key of questionSet.fieldOrder) {
    const field = questionSet.fields[key];
    if (!field) continue;

    if (field.kind === "text") {
      if (field.secret && field.multiline) {
        throw new Error(
          `Field "${key}": secret text fields cannot be multiline.`,
        );
      }
      continue;
    }

    if (field.kind === "select" || field.kind === "multiselect") {
      const canAnswer =
        field.options.length > 0 ||
        allowsOther(field) ||
        !isFieldRequired(field) ||
        isFieldSkippable(field, globalAllowSkip);
      if (!canAnswer) {
        throw new Error(
          `Field "${key}": ${field.kind} requires at least one option (or allowOther: true, required: false, or allowSkip: true).`,
        );
      }

      if (field.kind === "multiselect") {
        const min = field.minSelections;
        const max = field.maxSelections;
        if (min !== undefined && (!Number.isInteger(min) || min < 0)) {
          throw new Error(
            `Field "${key}": minSelections must be a non-negative integer.`,
          );
        }
        if (max !== undefined && (!Number.isInteger(max) || max < 0)) {
          throw new Error(
            `Field "${key}": maxSelections must be a non-negative integer.`,
          );
        }
        if (min !== undefined && max !== undefined && min > max) {
          throw new Error(
            `Field "${key}": minSelections (${min}) cannot exceed maxSelections (${max}).`,
          );
        }
      }
    }
  }
}

/**
 * Resolve layout and steps into a normalized list of steps, enforcing strict
 * 1:1 field coverage whenever `steps` is explicitly provided.
 */
export function resolveSteps(
  questionSet: QuestionSet<QuestionSchema>,
  options: {
    layout?: AskLayout;
    steps?: readonly StepInput[];
  } = {},
): { layout: AskLayout; steps: ResolvedStep[] } {
  const { fieldOrder, fields } = questionSet;
  const layout: AskLayout =
    options.layout ?? (options.steps ? "wizard" : "sequential");

  if (options.steps && layout !== "wizard") {
    throw new Error(
      `Options "steps" can only be used with layout: "wizard" (got layout: "${layout}").`,
    );
  }

  if (fieldOrder.length === 0) {
    if (options.steps && options.steps.length > 0) {
      throw new Error(
        `Wizard steps reference fields, but the question set is empty.`,
      );
    }
    return { layout, steps: [] };
  }

  if (layout === "form") {
    return {
      layout,
      steps: [{ id: 0, fields: [...fieldOrder] }],
    };
  }

  if (layout === "sequential" || !options.steps) {
    return {
      layout,
      steps: fieldOrder.map((key, id) => ({
        id,
        title: layout === "wizard" ? (fields[key]?.badge ?? key) : undefined,
        fields: [key],
      })),
    };
  }

  // Wizard with explicit steps: enforce strict 1:1 coverage.
  const seen = new Set<string>();
  const resolved: ResolvedStep[] = [];
  for (let i = 0; i < options.steps.length; i++) {
    const step = options.steps[i] as StepInput;
    if (step.fields.length === 0) {
      throw new Error(
        `Wizard step "${step.title}" must include at least one field.`,
      );
    }
    for (const key of step.fields) {
      if (!(key in fields)) {
        throw new Error(
          `Wizard step "${step.title}" references unknown field "${key}".`,
        );
      }
      if (seen.has(key)) {
        throw new Error(`Field "${key}" appears in more than one wizard step.`);
      }
      seen.add(key);
    }
    resolved.push({
      id: i,
      title: step.title,
      description: step.description,
      fields: [...step.fields],
      when: step.when,
    });
  }

  const missing = fieldOrder.filter((key) => !seen.has(key));
  if (missing.length > 0) {
    throw new Error(
      `Wizard steps must cover every field in the question set. Missing: ${missing.join(", ")}.`,
    );
  }

  return { layout, steps: resolved };
}

/** Create initial drafts populated from `initialValues` and field `default`s. */
export function createInitialDrafts(
  questionSet: QuestionSet<QuestionSchema>,
  initialValues?: Readonly<Record<string, unknown>>,
): Map<string, FieldDraft> {
  const drafts = new Map<string, FieldDraft>();

  for (const key of questionSet.fieldOrder) {
    const field = questionSet.fields[key] as AnyField;
    const hasInitial =
      initialValues !== undefined &&
      Object.hasOwn(initialValues, key) &&
      initialValues[key] !== undefined;
    const raw = hasInitial ? initialValues[key] : field.default;
    drafts.set(key, createFieldDraft(field, raw));
  }

  return drafts;
}

function createFieldDraft(field: AnyField, initial: unknown): FieldDraft {
  const base: FieldDraft = {
    selected: new Set<number>(),
    usingOther: false,
    text: "",
    confirmValue: undefined,
    skipped: false,
    touched: false,
  };

  if (initial === undefined) {
    if (field.kind === "select") {
      // Pre-select recommended option if present, else first option only as cursor (handled by UI).
      const recIndex = field.options.findIndex((o) => o.recommended);
      if (recIndex >= 0) {
        base.selected.add(recIndex);
      }
    }
    return base;
  }

  switch (field.kind) {
    case "select": {
      if (typeof initial === "string") {
        const idx = field.options.findIndex((o) => o.value === initial);
        if (idx >= 0) {
          base.selected.add(idx);
          base.touched = true;
        } else if (allowsOther(field)) {
          base.usingOther = true;
          base.text = initial;
          base.touched = true;
        }
      }
      break;
    }
    case "multiselect": {
      if (Array.isArray(initial)) {
        const otherParts: string[] = [];
        for (const item of initial) {
          if (typeof item !== "string") continue;
          const idx = field.options.findIndex((o) => o.value === item);
          if (idx >= 0) {
            base.selected.add(idx);
            base.touched = true;
          } else if (allowsOther(field)) {
            otherParts.push(item);
          }
        }
        if (otherParts.length > 0) {
          base.usingOther = true;
          base.text = otherParts.join("; ");
          base.touched = true;
        }
      }
      break;
    }
    case "text": {
      if (typeof initial === "string") {
        base.text = initial;
        base.touched = true;
      }
      break;
    }
    case "confirm": {
      if (typeof initial === "boolean") {
        base.confirmValue = initial;
        base.touched = true;
      }
      break;
    }
  }

  return base;
}

/** Extract the current candidate value from a field's draft (without running validation). */
export function extractDraftValue(field: AnyField, draft: FieldDraft): unknown {
  if (draft.skipped) return undefined;

  switch (field.kind) {
    case "select": {
      if (draft.usingOther) {
        return draft.text.trim().length > 0 ? draft.text : undefined;
      }
      const first = [...draft.selected][0];
      if (first === undefined) return undefined;
      return field.options[first]?.value;
    }
    case "multiselect": {
      const sorted = [...draft.selected].sort((a, b) => a - b);
      const values = sorted
        .map((i) => field.options[i]?.value)
        .filter((v): v is string => v !== undefined);
      const other =
        draft.usingOther && draft.text.trim().length > 0
          ? draft.text
          : undefined;
      if (other !== undefined) values.push(other);
      return values;
    }
    case "text": {
      return draft.text.length > 0 ? draft.text : undefined;
    }
    case "confirm": {
      return draft.confirmValue;
    }
  }
}

/** Build a live snapshot of current answers across all fields for `when` / `validate`. */
export function buildAnswerSnapshot(
  questionSet: QuestionSet<QuestionSchema>,
  drafts: ReadonlyMap<string, FieldDraft>,
  hiddenKeys?: ReadonlySet<string>,
): Record<string, unknown> {
  const snapshot: Record<string, unknown> = {};
  for (const key of questionSet.fieldOrder) {
    if (hiddenKeys?.has(key)) {
      snapshot[key] = undefined;
      continue;
    }
    const field = questionSet.fields[key] as AnyField;
    const draft = drafts.get(key);
    if (!draft) continue;
    snapshot[key] = extractDraftValue(field, draft);
  }
  return snapshot;
}

export type VisibleStep = ResolvedStep & {
  readonly visibleFields: readonly string[];
};

/**
 * Evaluate step-level and field-level `when` predicates in order, returning the
 * currently visible steps (dropping steps whose `when` is false or that have
 * zero visible fields) and the set of hidden field keys.
 */
export function evaluateVisibility(
  questionSet: QuestionSet<QuestionSchema>,
  steps: readonly ResolvedStep[],
  drafts: ReadonlyMap<string, FieldDraft>,
): { visibleSteps: VisibleStep[]; hiddenFields: Set<string> } {
  const hiddenFields = new Set<string>();
  const visibleSteps: VisibleStep[] = [];

  for (const step of steps) {
    const snapshot = buildAnswerSnapshot(questionSet, drafts, hiddenFields);
    if (step.when && !step.when(snapshot)) {
      for (const key of step.fields) hiddenFields.add(key);
      continue;
    }

    const visibleFields: string[] = [];
    for (const key of step.fields) {
      const field = questionSet.fields[key] as AnyField;
      const fieldSnapshot = buildAnswerSnapshot(
        questionSet,
        drafts,
        hiddenFields,
      );
      if (field.when && !field.when(fieldSnapshot)) {
        hiddenFields.add(key);
      } else {
        visibleFields.push(key);
      }
    }

    if (visibleFields.length > 0) {
      visibleSteps.push({ ...step, visibleFields });
    }
  }

  return { visibleSteps, hiddenFields };
}

/** Validate a single field draft and produce its typed value + metadata. */
export function validateField(
  field: AnyField,
  draft: FieldDraft,
  answers: AnswerMap,
  globalAllowSkip: boolean,
): FieldValidationResult {
  if (draft.skipped) {
    if (!isFieldSkippable(field, globalAllowSkip)) {
      return { ok: false, error: "This question cannot be skipped." };
    }
    return { ok: true, value: undefined, meta: { kind: "skipped" } };
  }

  switch (field.kind) {
    case "select":
      return validateSelect(field, draft, answers);
    case "multiselect":
      return validateMultiSelect(field, draft, answers);
    case "text":
      return validateText(field, draft, answers);
    case "confirm":
      return validateConfirm(field, draft, answers);
  }
}

function runCustomValidator(
  field: AnyField,
  value: unknown,
  answers: AnswerMap,
): string | undefined {
  if (!field.validate) return undefined;
  return field.validate(value as never, answers);
}

function validateSelect(
  field: SelectField,
  draft: FieldDraft,
  answers: AnswerMap,
): FieldValidationResult {
  if (draft.usingOther) {
    const hasText = draft.text.trim().length > 0;
    if (!hasText) {
      if (!isFieldRequired(field)) {
        return { ok: true, value: undefined, meta: { kind: "answered" } };
      }
      return { ok: false, error: "Please enter a custom answer." };
    }
    const err = runCustomValidator(field, draft.text, answers);
    if (err) return { ok: false, error: err };
    return {
      ok: true,
      value: draft.text,
      meta: { kind: "other", selected: [], labels: [], otherText: draft.text },
    };
  }

  const index = [...draft.selected][0];
  if (index === undefined || !field.options[index]) {
    if (!isFieldRequired(field)) {
      return {
        ok: true,
        value: undefined,
        meta: { kind: "answered", selected: [], labels: [] },
      };
    }
    return { ok: false, error: "Please select an option." };
  }

  const option = field.options[index];
  const err = runCustomValidator(field, option.value, answers);
  if (err) return { ok: false, error: err };
  return {
    ok: true,
    value: option.value,
    meta: {
      kind: "answered",
      selected: [option.value],
      labels: [option.label],
    },
  };
}

function validateMultiSelect(
  field: MultiSelectField,
  draft: FieldDraft,
  answers: AnswerMap,
): FieldValidationResult {
  const sorted = [...draft.selected].sort((a, b) => a - b);
  const pickedOptions = sorted
    .map((i) => field.options[i])
    .filter((o): o is NonNullable<typeof o> => o !== undefined);
  const selectedValues = pickedOptions.map((o) => o.value);
  const selectedLabels = pickedOptions.map((o) => o.label);
  const otherText =
    draft.usingOther && draft.text.trim().length > 0 ? draft.text : undefined;

  const combined =
    otherText !== undefined ? [...selectedValues, otherText] : selectedValues;
  const count = combined.length;

  const effectiveMin = field.minSelections ?? (isFieldRequired(field) ? 1 : 0);
  if (count < effectiveMin) {
    const noun = effectiveMin === 1 ? "option" : "options";
    return {
      ok: false,
      error: `Select at least ${effectiveMin} ${noun}.`,
    };
  }

  if (field.maxSelections !== undefined && count > field.maxSelections) {
    const noun = field.maxSelections === 1 ? "option" : "options";
    return {
      ok: false,
      error: `Select at most ${field.maxSelections} ${noun}.`,
    };
  }

  if (count === 0 && !isFieldRequired(field)) {
    return {
      ok: true,
      value: undefined,
      meta: { kind: "answered", selected: [], labels: [] },
    };
  }

  const err = runCustomValidator(field, combined, answers);
  if (err) return { ok: false, error: err };

  return {
    ok: true,
    value: combined,
    meta: {
      kind: otherText !== undefined ? "other" : "answered",
      selected: selectedValues,
      labels: selectedLabels,
      ...(otherText !== undefined ? { otherText } : {}),
    },
  };
}

function validateText(
  field: TextField,
  draft: FieldDraft,
  answers: AnswerMap,
): FieldValidationResult {
  const trimmed = draft.text.trim();
  if (trimmed.length === 0) {
    if (!isFieldRequired(field)) {
      return { ok: true, value: undefined, meta: { kind: "answered" } };
    }
    return { ok: false, error: "Please enter a response." };
  }

  const err = runCustomValidator(field, draft.text, answers);
  if (err) return { ok: false, error: err };
  return { ok: true, value: draft.text, meta: { kind: "answered" } };
}

function validateConfirm(
  field: ConfirmField,
  draft: FieldDraft,
  answers: AnswerMap,
): FieldValidationResult {
  if (draft.confirmValue === undefined) {
    if (!isFieldRequired(field)) {
      return { ok: true, value: undefined, meta: { kind: "answered" } };
    }
    return { ok: false, error: "Please choose an option." };
  }

  const err = runCustomValidator(field, draft.confirmValue, answers);
  if (err) return { ok: false, error: err };
  return { ok: true, value: draft.confirmValue, meta: { kind: "answered" } };
}

/**
 * Assemble final `{ status, values, meta }` for either `"completed"` or `"finished"`.
 * `unreachedFields` marks fields that were not reached because the user finished early.
 */
export function buildFinalResult(
  status: "completed" | "finished",
  questionSet: QuestionSet<QuestionSchema>,
  steps: readonly ResolvedStep[],
  drafts: ReadonlyMap<string, FieldDraft>,
  globalAllowSkip: boolean,
  unreachedFields: ReadonlySet<string> = new Set(),
): {
  status: "completed" | "finished";
  values: Record<string, unknown>;
  meta: Record<string, FieldMeta>;
} {
  const { hiddenFields } = evaluateVisibility(questionSet, steps, drafts);
  const snapshot = buildAnswerSnapshot(questionSet, drafts, hiddenFields);
  const values: Record<string, unknown> = {};
  const meta: Record<string, FieldMeta> = {};

  for (const key of questionSet.fieldOrder) {
    if (unreachedFields.has(key)) {
      values[key] = undefined;
      meta[key] = { kind: "unreached" };
      continue;
    }
    if (hiddenFields.has(key)) {
      values[key] = undefined;
      meta[key] = { kind: "hidden" };
      continue;
    }

    const field = questionSet.fields[key] as AnyField;
    const draft = drafts.get(key);
    if (!draft) {
      values[key] = undefined;
      meta[key] = { kind: "unreached" };
      continue;
    }

    const validated = validateField(field, draft, snapshot, globalAllowSkip);
    if (validated.ok) {
      values[key] = validated.value;
      meta[key] = validated.meta;
    } else {
      values[key] = undefined;
      meta[key] = { kind: status === "finished" ? "unreached" : "skipped" };
    }
  }

  return { status, values, meta };
}

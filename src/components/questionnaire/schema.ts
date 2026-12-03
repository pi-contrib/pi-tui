/** One selectable option on `question.select` or `question.multiselect`. */
export type SelectOption<V extends string = string> = {
  readonly value: V;
  readonly label: string;
  /** Shown in full below the option list while highlighted. */
  readonly description?: string;
  /** Highlighted and pre-positioned on select questions. */
  readonly recommended?: boolean;
};

/** Snapshot of sibling answers passed to field-level `when` and `validate`. */
export type AnswerMap = Readonly<Record<string, unknown>>;

/** Predicate controlling whether a field is shown. */
export type WhenPredicate = (answers: AnswerMap) => boolean;

/** Internal validator signature stored on field definitions. */
export type StoredValidator = (
  value: never,
  answers: AnswerMap,
) => string | undefined;

export type SelectField<
  V extends string = string,
  AllowOther extends boolean = boolean,
  Required extends boolean = boolean,
  AllowSkip extends boolean = boolean,
  When extends WhenPredicate | undefined = WhenPredicate | undefined,
> = {
  readonly kind: "select";
  readonly prompt: string;
  readonly options: readonly SelectOption<V>[];
  readonly description?: string;
  readonly badge?: string;
  readonly warning?: string;
  readonly allowOther?: AllowOther;
  readonly otherLabel?: string;
  readonly otherPlaceholder?: string;
  readonly required?: Required;
  readonly allowSkip?: AllowSkip;
  readonly default?: V;
  readonly when?: When;
  readonly validate?: StoredValidator;
};

export type MultiSelectField<
  V extends string = string,
  AllowOther extends boolean = boolean,
  Required extends boolean = boolean,
  AllowSkip extends boolean = boolean,
  When extends WhenPredicate | undefined = WhenPredicate | undefined,
> = {
  readonly kind: "multiselect";
  readonly prompt: string;
  readonly options: readonly SelectOption<V>[];
  readonly description?: string;
  readonly badge?: string;
  readonly warning?: string;
  readonly allowOther?: AllowOther;
  readonly otherLabel?: string;
  readonly otherPlaceholder?: string;
  readonly minSelections?: number;
  readonly maxSelections?: number;
  readonly required?: Required;
  readonly allowSkip?: AllowSkip;
  readonly default?: readonly V[];
  readonly when?: When;
  readonly validate?: StoredValidator;
};

export type TextField<
  Required extends boolean = boolean,
  AllowSkip extends boolean = boolean,
  When extends WhenPredicate | undefined = WhenPredicate | undefined,
> = {
  readonly kind: "text";
  readonly prompt: string;
  readonly description?: string;
  readonly badge?: string;
  readonly warning?: string;
  readonly multiline?: boolean;
  readonly secret?: boolean;
  readonly placeholder?: string;
  readonly required?: Required;
  readonly allowSkip?: AllowSkip;
  readonly default?: string;
  readonly when?: When;
  readonly validate?: StoredValidator;
};

export type ConfirmField<
  Required extends boolean = boolean,
  AllowSkip extends boolean = boolean,
  When extends WhenPredicate | undefined = WhenPredicate | undefined,
> = {
  readonly kind: "confirm";
  readonly prompt: string;
  readonly description?: string;
  readonly badge?: string;
  readonly warning?: string;
  readonly yesLabel?: string;
  readonly noLabel?: string;
  readonly required?: Required;
  readonly allowSkip?: AllowSkip;
  readonly default?: boolean;
  readonly when?: When;
  readonly validate?: StoredValidator;
};

export type AnyField =
  | SelectField<string, boolean, boolean, boolean, WhenPredicate | undefined>
  | MultiSelectField<
      string,
      boolean,
      boolean,
      boolean,
      WhenPredicate | undefined
    >
  | TextField<boolean, boolean, WhenPredicate | undefined>
  | ConfirmField<boolean, boolean, WhenPredicate | undefined>;

/** Record mapping field keys to `question.*` definitions. */
export type QuestionSchema = Readonly<Record<string, AnyField>>;

const QUESTION_SET_BRAND = Symbol("pi-tui.QuestionSet");

/**
 * Immutable question schema created by {@link defineQuestions}.
 * Covariant in `S` so concrete `QuestionSet<S>` instances are assignable to
 * `QuestionSet<QuestionSchema>`.
 */
export type QuestionSet<S extends QuestionSchema = QuestionSchema> = {
  readonly [QUESTION_SET_BRAND]: true;
  readonly fields: S;
  readonly fieldOrder: readonly string[];
};

type SelectValue<
  V extends string,
  AllowOther extends boolean,
> = true extends AllowOther ? V | (string & {}) : V;

type MultiSelectValue<
  V extends string,
  AllowOther extends boolean,
> = SelectValue<V, AllowOther>[];

type FieldBaseValue<F extends AnyField> =
  F extends SelectField<
    infer V,
    infer AllowOther,
    boolean,
    boolean,
    WhenPredicate | undefined
  >
    ? SelectValue<V, AllowOther>
    : F extends MultiSelectField<
          infer V,
          infer AllowOther,
          boolean,
          boolean,
          WhenPredicate | undefined
        >
      ? MultiSelectValue<V, AllowOther>
      : F extends TextField<boolean, boolean, WhenPredicate | undefined>
        ? string
        : F extends ConfirmField<boolean, boolean, WhenPredicate | undefined>
          ? boolean
          : never;

type IsFieldOptional<F extends AnyField> = F extends {
  readonly required?: infer R;
  readonly allowSkip?: infer S;
  readonly when?: infer W;
}
  ? false extends R
    ? true
    : true extends S
      ? true
      : [W] extends [undefined]
        ? false
        : true
  : false;

type FieldsOf<Q> =
  Q extends QuestionSet<infer S> ? S : Q extends QuestionSchema ? Q : never;

/**
 * Inferred `values` map for a {@link QuestionSet} or schema.
 *
 * - `GlobalAllowSkip`: when `true`, every field may be skipped (`| undefined`).
 * - `ConditionalKeys`: keys belonging to wizard steps with a `when` predicate (`| undefined`).
 */
export type InferValues<
  Q extends QuestionSet<QuestionSchema> | QuestionSchema,
  GlobalAllowSkip extends boolean = false,
  ConditionalKeys extends string = never,
> = {
  [K in keyof FieldsOf<Q> & string]: true extends GlobalAllowSkip
    ? FieldBaseValue<FieldsOf<Q>[K]> | undefined
    : K extends ConditionalKeys
      ? FieldBaseValue<FieldsOf<Q>[K]> | undefined
      : IsFieldOptional<FieldsOf<Q>[K]> extends true
        ? FieldBaseValue<FieldsOf<Q>[K]> | undefined
        : FieldBaseValue<FieldsOf<Q>[K]>;
};

/** How a field ended up in the final result. */
export type AnswerKind =
  | "answered"
  | "other"
  | "skipped"
  | "unreached"
  | "hidden";

/** Provenance metadata recorded for each field in `result.meta`. */
export type FieldMeta = {
  kind: AnswerKind;
  /** Picked option values, in option order, for select / multiselect. */
  selected?: string[];
  /** Picked option labels, in option order, for select / multiselect. */
  labels?: string[];
  /** Free-text typed via `allowOther`, verbatim. */
  otherText?: string;
};

/** Inferred `meta` map for a {@link QuestionSet} or schema. */
export type InferMeta<Q extends QuestionSet<QuestionSchema> | QuestionSchema> =
  {
    [K in keyof FieldsOf<Q> & string]: FieldMeta;
  };

/** Why an `askQuestions()` call did not produce answers. */
export type CancelReason = "user" | "aborted" | "no-ui";

export type CompletedAskResult<Values, Meta> = {
  status: "completed";
  values: Values;
  meta: Meta;
};

export type FinishedAskResult<Values, Meta> = {
  status: "finished";
  values: Partial<Values>;
  meta: Meta;
};

export type CancelledAskResult = {
  status: "cancelled";
  reason: CancelReason;
};

export type AskResult<Values, Meta> =
  | CompletedAskResult<Values, Meta>
  | FinishedAskResult<Values, Meta>
  | CancelledAskResult;

/** Extract a literal boolean option from a config object, falling back to `Default` when omitted. */
export type OptBool<
  C,
  K extends string,
  Default extends boolean,
> = K extends keyof C
  ? Extract<C[K], boolean> extends never
    ? Default
    : undefined extends C[K]
      ? Extract<C[K], boolean> | Default
      : Extract<C[K], boolean>
  : Default;

/** Extract whether a `when` predicate was provided on a config object. */
type OptWhen<C> = "when" extends keyof C
  ? Exclude<C["when"], undefined> extends never
    ? undefined
    : WhenPredicate
  : undefined;

type SelectConfigBase<O extends readonly SelectOption<string>[]> = {
  readonly prompt: string;
  readonly options: O;
  readonly description?: string;
  readonly badge?: string;
  readonly warning?: string;
  readonly allowOther?: boolean;
  readonly otherLabel?: string;
  readonly otherPlaceholder?: string;
  readonly required?: boolean;
  readonly allowSkip?: boolean;
  readonly default?: NoInfer<O[number]["value"]>;
  readonly when?: WhenPredicate;
};

type MultiSelectConfigBase<O extends readonly SelectOption<string>[]> = {
  readonly prompt: string;
  readonly options: O;
  readonly description?: string;
  readonly badge?: string;
  readonly warning?: string;
  readonly allowOther?: boolean;
  readonly otherLabel?: string;
  readonly otherPlaceholder?: string;
  readonly minSelections?: number;
  readonly maxSelections?: number;
  readonly required?: boolean;
  readonly allowSkip?: boolean;
  readonly default?: readonly NoInfer<O[number]["value"]>[];
  readonly when?: WhenPredicate;
};

type TextConfig = {
  readonly prompt: string;
  readonly description?: string;
  readonly badge?: string;
  readonly warning?: string;
  readonly multiline?: boolean;
  readonly secret?: boolean;
  readonly placeholder?: string;
  readonly required?: boolean;
  readonly allowSkip?: boolean;
  readonly default?: string;
  readonly when?: WhenPredicate;
  readonly validate?: (value: string, answers: AnswerMap) => string | undefined;
};

type ConfirmConfig = {
  readonly prompt: string;
  readonly description?: string;
  readonly badge?: string;
  readonly warning?: string;
  readonly yesLabel?: string;
  readonly noLabel?: string;
  readonly required?: boolean;
  readonly allowSkip?: boolean;
  readonly default?: boolean;
  readonly when?: WhenPredicate;
  readonly validate?: (
    value: boolean,
    answers: AnswerMap,
  ) => string | undefined;
};

type SelectConfigWithOther<O extends readonly SelectOption<string>[]> =
  SelectConfigBase<O> & {
    readonly allowOther: true;
    readonly validate?: (
      value: NoInfer<O[number]["value"] | (string & {})>,
      answers: AnswerMap,
    ) => string | undefined;
  };

type SelectConfigStrict<O extends readonly SelectOption<string>[]> =
  SelectConfigBase<O> & {
    readonly allowOther?: false;
    readonly validate?: (
      value: NoInfer<O[number]["value"]>,
      answers: AnswerMap,
    ) => string | undefined;
  };

type SelectConfigDynamic<O extends readonly SelectOption<string>[]> =
  SelectConfigBase<O> & {
    readonly allowOther?: boolean;
    readonly validate?: (
      value: NoInfer<O[number]["value"] | (string & {})>,
      answers: AnswerMap,
    ) => string | undefined;
  };

type MultiSelectConfigWithOther<O extends readonly SelectOption<string>[]> =
  MultiSelectConfigBase<O> & {
    readonly allowOther: true;
    readonly validate?: (
      value: NoInfer<(O[number]["value"] | (string & {}))[]>,
      answers: AnswerMap,
    ) => string | undefined;
  };

type MultiSelectConfigStrict<O extends readonly SelectOption<string>[]> =
  MultiSelectConfigBase<O> & {
    readonly allowOther?: false;
    readonly validate?: (
      value: NoInfer<O[number]["value"][]>,
      answers: AnswerMap,
    ) => string | undefined;
  };

type MultiSelectConfigDynamic<O extends readonly SelectOption<string>[]> =
  MultiSelectConfigBase<O> & {
    readonly allowOther?: boolean;
    readonly validate?: (
      value: NoInfer<(O[number]["value"] | (string & {}))[]>,
      answers: AnswerMap,
    ) => string | undefined;
  };

function buildSelect<
  const O extends readonly SelectOption<string>[],
  const C extends SelectConfigWithOther<O>,
>(
  config: C & { readonly options: O },
): SelectField<
  O[number]["value"],
  true,
  OptBool<C, "required", true>,
  OptBool<C, "allowSkip", false>,
  OptWhen<C>
>;
function buildSelect<
  const O extends readonly SelectOption<string>[],
  const C extends SelectConfigStrict<O>,
>(
  config: C & { readonly options: O },
): SelectField<
  O[number]["value"],
  false,
  OptBool<C, "required", true>,
  OptBool<C, "allowSkip", false>,
  OptWhen<C>
>;
function buildSelect<
  const O extends readonly SelectOption<string>[],
  const C extends SelectConfigDynamic<O>,
>(
  config: C & { readonly options: O },
): SelectField<
  O[number]["value"],
  OptBool<C, "allowOther", false>,
  OptBool<C, "required", true>,
  OptBool<C, "allowSkip", false>,
  OptWhen<C>
>;
function buildSelect(
  config: SelectConfigBase<readonly SelectOption[]> & {
    readonly validate?: StoredValidator;
  },
): SelectField {
  return {
    kind: "select" as const,
    prompt: config.prompt,
    options: config.options,
    description: config.description,
    badge: config.badge,
    warning: config.warning,
    allowOther: config.allowOther,
    otherLabel: config.otherLabel,
    otherPlaceholder: config.otherPlaceholder,
    required: config.required,
    allowSkip: config.allowSkip,
    default: config.default,
    when: config.when,
    validate: config.validate as StoredValidator | undefined,
  };
}

function buildMultiSelect<
  const O extends readonly SelectOption<string>[],
  const C extends MultiSelectConfigWithOther<O>,
>(
  config: C & { readonly options: O },
): MultiSelectField<
  O[number]["value"],
  true,
  OptBool<C, "required", true>,
  OptBool<C, "allowSkip", false>,
  OptWhen<C>
>;
function buildMultiSelect<
  const O extends readonly SelectOption<string>[],
  const C extends MultiSelectConfigStrict<O>,
>(
  config: C & { readonly options: O },
): MultiSelectField<
  O[number]["value"],
  false,
  OptBool<C, "required", true>,
  OptBool<C, "allowSkip", false>,
  OptWhen<C>
>;
function buildMultiSelect<
  const O extends readonly SelectOption<string>[],
  const C extends MultiSelectConfigDynamic<O>,
>(
  config: C & { readonly options: O },
): MultiSelectField<
  O[number]["value"],
  OptBool<C, "allowOther", false>,
  OptBool<C, "required", true>,
  OptBool<C, "allowSkip", false>,
  OptWhen<C>
>;
function buildMultiSelect(
  config: MultiSelectConfigBase<readonly SelectOption[]> & {
    readonly validate?: StoredValidator;
  },
): MultiSelectField {
  return {
    kind: "multiselect" as const,
    prompt: config.prompt,
    options: config.options,
    description: config.description,
    badge: config.badge,
    warning: config.warning,
    allowOther: config.allowOther,
    otherLabel: config.otherLabel,
    otherPlaceholder: config.otherPlaceholder,
    minSelections: config.minSelections,
    maxSelections: config.maxSelections,
    required: config.required,
    allowSkip: config.allowSkip,
    default: config.default,
    when: config.when,
    validate: config.validate as StoredValidator | undefined,
  };
}

/** Field builders for {@link defineQuestions}. */
export const question = {
  select: buildSelect,
  multiselect: buildMultiSelect,

  text<const C extends TextConfig>(
    config: C,
  ): TextField<
    OptBool<C, "required", true>,
    OptBool<C, "allowSkip", false>,
    OptWhen<C>
  > {
    return {
      kind: "text",
      prompt: config.prompt,
      description: config.description,
      badge: config.badge,
      warning: config.warning,
      multiline: config.multiline,
      secret: config.secret,
      placeholder: config.placeholder,
      required: config.required as OptBool<C, "required", true>,
      allowSkip: config.allowSkip as OptBool<C, "allowSkip", false>,
      default: config.default,
      when: config.when as OptWhen<C>,
      validate: config.validate as StoredValidator | undefined,
    };
  },

  confirm<const C extends ConfirmConfig>(
    config: C,
  ): ConfirmField<
    OptBool<C, "required", true>,
    OptBool<C, "allowSkip", false>,
    OptWhen<C>
  > {
    return {
      kind: "confirm",
      prompt: config.prompt,
      description: config.description,
      badge: config.badge,
      warning: config.warning,
      yesLabel: config.yesLabel,
      noLabel: config.noLabel,
      required: config.required as OptBool<C, "required", true>,
      allowSkip: config.allowSkip as OptBool<C, "allowSkip", false>,
      default: config.default,
      when: config.when as OptWhen<C>,
      validate: config.validate as StoredValidator | undefined,
    };
  },
} as const;

/**
 * Define a typed set of questions for {@link askQuestions}. Works both for static object
 * literals (preserving option value literal types) and runtime-built records.
 */
export function defineQuestions<const S extends QuestionSchema>(
  fields: S,
): QuestionSet<S> {
  const fieldOrder = Object.keys(fields);
  return Object.freeze({
    [QUESTION_SET_BRAND]: true as const,
    fields: Object.freeze({ ...fields }),
    fieldOrder: Object.freeze(fieldOrder),
  });
}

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

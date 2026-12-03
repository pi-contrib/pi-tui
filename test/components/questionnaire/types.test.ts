import {
  type AnyField,
  type AskContext,
  ask,
  defineQuestions,
  type InferValues,
  q,
} from "../../../src/index.ts";

type Expect<T extends true> = T;
type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;

// 1. Exact API snippet from the design spec (no `as const` needed)
const questions = defineQuestions({
  approach: q.select({
    prompt: "Which implementation should we pursue?",
    options: [
      { value: "extend", label: "Extend the existing package" },
      { value: "new", label: "Create a new package" },
    ],
    allowOther: true,
  }),

  targets: q.multiselect({
    prompt: "Which interfaces should this support?",
    options: [
      { value: "tui", label: "Interactive terminal" },
      { value: "rpc", label: "RPC client" },
    ],
    minSelections: 1,
  }),

  constraints: q.text({
    prompt: "What constraints should the plan respect?",
    multiline: true,
    required: false,
  }),
});

type SnippetValues = InferValues<typeof questions>;
type _CheckApproach = Expect<
  Equal<SnippetValues["approach"], "extend" | "new" | (string & {})>
>;
type _CheckTargets = Expect<Equal<SnippetValues["targets"], ("tui" | "rpc")[]>>;
type _CheckConstraints = Expect<
  Equal<SnippetValues["constraints"], string | undefined>
>;

// 2. Strict select (no allowOther), confirm, conditional `when`, allowSkip, validate
const detailed = defineQuestions({
  mode: q.select({
    prompt: "Mode?",
    options: [
      { value: "fast", label: "Fast" },
      { value: "safe", label: "Safe" },
    ],
    default: "fast",
    validate: (value) => {
      const _v: "fast" | "safe" = value;
      void _v;
      return undefined;
    },
  }),
  confirm: q.confirm({
    prompt: "Proceed?",
    default: true,
  }),
  reason: q.text({
    prompt: "Why?",
    when: (answers) => answers.mode === "safe",
  }),
  token: q.text({
    prompt: "Token?",
    secret: true,
    allowSkip: true,
  }),
  extras: q.multiselect({
    prompt: "Extras?",
    options: [
      { value: "cache", label: "Cache" },
      { value: "queue", label: "Queue" },
    ],
    allowOther: true,
  }),
});

type DetailedValues = InferValues<typeof detailed>;
type _CheckMode = Expect<Equal<DetailedValues["mode"], "fast" | "safe">>;
type _CheckConfirm = Expect<Equal<DetailedValues["confirm"], boolean>>;
type _CheckReason = Expect<Equal<DetailedValues["reason"], string | undefined>>;
type _CheckToken = Expect<Equal<DetailedValues["token"], string | undefined>>;
type _CheckExtras = Expect<
  Equal<DetailedValues["extras"], ("cache" | "queue" | (string & {}))[]>
>;

// 3. Wizard steps typing, conditional steps widening, global allowSkip widening
declare const ctx: AskContext;

export async function verifyAskTypes() {
  const r1 = await ask(ctx, questions, {
    layout: "wizard",
    steps: [
      { title: "Approach", fields: ["approach"] },
      { title: "Scope", fields: ["targets", "constraints"] },
    ],
  });

  if (r1.status === "completed") {
    const _a: "extend" | "new" | (string & {}) = r1.values.approach;
    const _t: ("tui" | "rpc")[] = r1.values.targets;
    const _c: string | undefined = r1.values.constraints;
    const _m = r1.meta.approach.kind;
    void [_a, _t, _c, _m];
  } else if (r1.status === "cancelled") {
    const _reason: "user" | "aborted" | "no-ui" = r1.reason;
    void _reason;
  }

  // Conditional wizard step widens fields in that step to `| undefined`
  // and types `answers` inside `steps[].when`
  const r2 = await ask(ctx, questions, {
    layout: "wizard",
    steps: [
      { title: "Approach", fields: ["approach"] },
      {
        title: "Scope",
        fields: ["targets", "constraints"],
        when: (answers) => {
          const _approach: "extend" | "new" | (string & {}) | undefined =
            answers.approach;
          return _approach === "extend";
        },
      },
    ],
  });
  if (r2.status === "completed") {
    type _CheckConditionalTargets = Expect<
      Equal<typeof r2.values.targets, ("tui" | "rpc")[] | undefined>
    >;
    type _CheckUnconditionalApproach = Expect<
      Equal<typeof r2.values.approach, "extend" | "new" | (string & {})>
    >;
    const _ok: [_CheckConditionalTargets, _CheckUnconditionalApproach] = [
      true,
      true,
    ];
    void _ok;
  }

  // Global allowSkip widens every field to `| undefined`
  const r3 = await ask(ctx, detailed, { allowSkip: true });
  if (r3.status === "completed") {
    type _CheckGlobalSkipMode = Expect<
      Equal<typeof r3.values.mode, "fast" | "safe" | undefined>
    >;
    const _ok: _CheckGlobalSkipMode = true;
    void _ok;
  }

  // Invalid step field key is caught at compile time
  await ask(ctx, questions, {
    layout: "wizard",
    steps: [
      {
        title: "Typo",
        // @ts-expect-error "target" is not a key in `questions`
        fields: ["target"],
      },
    ],
  });

  // 4. Runtime / dynamic schema construction (delegation extensions)
  const dynamicEntries: Array<[string, AnyField]> = [
    [
      "db",
      q.select({
        prompt: "Which database?",
        options: [{ value: "pg", label: "Postgres", recommended: true }],
        allowOther: true,
      }),
    ],
    [
      "secret",
      q.text({
        prompt: "API key?",
        secret: true,
      }),
    ],
  ];
  const dynamicSchema = defineQuestions(Object.fromEntries(dynamicEntries));
  const r4 = await ask(ctx, dynamicSchema, {
    allowSkip: true,
    skipLabel: "Skip (let Claude decide)",
    finishLabel: "Finish questions",
  });
  if (r4.status === "completed" || r4.status === "finished") {
    void r4.values;
    void r4.meta;
  }
}

void [
  true as _CheckApproach,
  true as _CheckTargets,
  true as _CheckConstraints,
  true as _CheckMode,
  true as _CheckConfirm,
  true as _CheckReason,
  true as _CheckToken,
  true as _CheckExtras,
];

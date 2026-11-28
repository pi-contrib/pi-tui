/**
 * Default answer sent back when the user picks "Skip". Descriptive, not an
 * instruction: pass `skipAnswer` to word what your agent should do instead.
 */
export const DEFAULT_SKIP_ANSWER = "Skipped: the user has no preference.";
/**
 * Default answer for questions the user ended early with the finish action.
 * Deliberately descriptive, not an instruction: each extension words what its
 * agent should do next (use `kind: "finish"` to detect it).
 */
export const DEFAULT_FINISH_ANSWER = "Not answered: the user finished the questions early.";
/**
 * Default separator between multi-select picks. Not ", ": agents' option labels
 * often contain commas ("Full-stack (Next.js, Remix, …)"), which would make the
 * joined answer ambiguous.
 */
export const DEFAULT_JOINER = "; ";
const RECOMMENDED_MARKER = /^\s*\(recommended\)\s*|\s*\(recommended\)\s*$/i;
/**
 * Split an agent's "(Recommended)" marker (prefix or suffix, any case) off an
 * option label.
 */
export function splitRecommended(label) {
    const stripped = label.replace(RECOMMENDED_MARKER, "").trim();
    return { label: stripped, recommended: stripped !== label.trim() };
}
export function allowsCustom(question) {
    return question.allowCustom !== false || question.options.length === 0;
}
export function allowsSkip(question) {
    return question.allowSkip !== false;
}
export function skipLabel(options) {
    return `Skip (let ${options.agentName} decide)`;
}
export function joinAnswers(values, options) {
    return values.filter(Boolean).join(options.joiner ?? DEFAULT_JOINER);
}
/** Build the answer for picked options plus (optionally) the user's own text. */
export function choiceAnswer(id, selected, text, options) {
    const typed = text?.trim() ? text : undefined;
    return {
        id,
        answer: joinAnswers([...selected, typed ?? ""], options),
        kind: typed ? "custom" : "option",
        selected,
        ...(typed ? { text: typed } : {}),
    };
}
export function skipAnswer(id, options) {
    return {
        id,
        answer: options.skipAnswer ?? DEFAULT_SKIP_ANSWER,
        kind: "skip",
        selected: [],
    };
}
/** Answers for the current and remaining questions after the finish action. */
export function finishAnswers(questions, options) {
    return questions.map(({ id }) => ({
        id,
        answer: options.finishAnswer ?? DEFAULT_FINISH_ANSWER,
        kind: "finish",
        selected: [],
    }));
}

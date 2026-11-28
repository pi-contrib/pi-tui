/** Default answer sent back when the user picks "Skip". */
export const DEFAULT_SKIP_ANSWER = "No preference, use your recommendation.";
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
export function skipLabel(options) {
    return `Skip (let ${options.agentName} decide)`;
}
export function joinAnswers(values, options) {
    return values.filter(Boolean).join(options.joiner ?? ", ");
}

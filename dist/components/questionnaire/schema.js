const QUESTION_SET_BRAND = Symbol("pi-tui.QuestionSet");
function buildSelect(config) {
    return {
        kind: "select",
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
        validate: config.validate,
    };
}
function buildMultiSelect(config) {
    return {
        kind: "multiselect",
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
        validate: config.validate,
    };
}
/** Field builders for {@link defineQuestions}. */
export const question = {
    select: buildSelect,
    multiselect: buildMultiSelect,
    text(config) {
        return {
            kind: "text",
            prompt: config.prompt,
            description: config.description,
            badge: config.badge,
            warning: config.warning,
            multiline: config.multiline,
            secret: config.secret,
            placeholder: config.placeholder,
            required: config.required,
            allowSkip: config.allowSkip,
            default: config.default,
            when: config.when,
            validate: config.validate,
        };
    },
    confirm(config) {
        return {
            kind: "confirm",
            prompt: config.prompt,
            description: config.description,
            badge: config.badge,
            warning: config.warning,
            yesLabel: config.yesLabel,
            noLabel: config.noLabel,
            required: config.required,
            allowSkip: config.allowSkip,
            default: config.default,
            when: config.when,
            validate: config.validate,
        };
    },
};
/**
 * Define a typed set of questions for {@link askQuestions}. Works both for static object
 * literals (preserving option value literal types) and runtime-built records.
 */
export function defineQuestions(fields) {
    const fieldOrder = Object.keys(fields);
    return Object.freeze({
        [QUESTION_SET_BRAND]: true,
        fields: Object.freeze({ ...fields }),
        fieldOrder: Object.freeze(fieldOrder),
    });
}
const RECOMMENDED_MARKER = /^\s*\(recommended\)\s*|\s*\(recommended\)\s*$/i;
/**
 * Split an agent's "(Recommended)" marker (prefix or suffix, any case) off an
 * option label.
 */
export function splitRecommended(label) {
    const stripped = label.replace(RECOMMENDED_MARKER, "").trim();
    return { label: stripped, recommended: stripped !== label.trim() };
}

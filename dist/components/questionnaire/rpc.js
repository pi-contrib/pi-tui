import { allowsOther, buildAnswerSnapshot, buildFinalResult, createInitialDrafts, DEFAULT_NO_LABEL, DEFAULT_OTHER_LABEL, DEFAULT_SKIP_LABEL, DEFAULT_YES_LABEL, evaluateVisibility, isFieldRequired, isFieldSkippable, validateField, } from "./state.js";
const DONE_SELECTING = "Done selecting";
const SECRET_WARNING = "Input may be visible in plain text dialogs.";
function compactLine(text, maxLength) {
    const line = text.replace(/\s+/g, " ").trim();
    return line.length > maxLength ? `${line.slice(0, maxLength - 1)}…` : line;
}
function optionDialogLabel(option) {
    const tag = option.recommended ? " (recommended)" : "";
    const description = option.description?.trim();
    return description
        ? `${option.label}${tag} — ${compactLine(description, 90)}`
        : `${option.label}${tag}`;
}
function formatDialogTitle(params) {
    const { sessionTitle, stepTitle, fieldIndex, totalFields, field, error, extraWarning, } = params;
    const prefixParts = [];
    if (sessionTitle)
        prefixParts.push(sessionTitle);
    if (stepTitle)
        prefixParts.push(`[${stepTitle}]`);
    if (totalFields > 1)
        prefixParts.push(`(${fieldIndex + 1}/${totalFields})`);
    if (field.badge)
        prefixParts.push(`[${field.badge}]`);
    const prefix = prefixParts.length > 0 ? `${prefixParts.join(" ")}: ` : "";
    const optTag = !isFieldRequired(field) ? " (optional)" : "";
    const extras = [
        field.description,
        field.warning,
        extraWarning,
        error ? `⚠ ${error}` : undefined,
    ]
        .filter(Boolean)
        .map((line) => `\n${line}`)
        .join("");
    return `${prefix}${field.prompt}${optTag}${extras}`;
}
async function confirmStop(ctx, options) {
    if (!options.confirmCancel || options.signal?.aborted)
        return true;
    if (typeof ctx.ui.confirm !== "function")
        return true;
    const cfg = typeof options.confirmCancel === "object" ? options.confirmCancel : {};
    const title = cfg.title ?? "Stop answering?";
    const message = cfg.message ?? "Your current answers will be discarded.";
    return ctx.ui.confirm(title, message, { signal: options.signal });
}
/**
 * Plain-dialog fallback for non-TUI environments (e.g. RPC clients without
 * `ctx.ui.custom`). Walks visible steps and fields sequentially while honoring
 * `when`, `required`, `minSelections`/`maxSelections`, `validate`, `allowOther`,
 * `allowSkip`, `finishLabel`, and `confirmCancel`.
 */
export async function askInDialogs(ctx, questionSet, steps, options) {
    const globalAllowSkip = options.allowSkip === true;
    const drafts = createInitialDrafts(questionSet, options.initialValues);
    const visitedFields = new Set();
    for (let s = 0; s < steps.length; s++) {
        const step = steps[s];
        const { visibleSteps } = evaluateVisibility(questionSet, steps, drafts);
        const visibleStep = visibleSteps.find((vs) => vs.id === step.id);
        if (!visibleStep)
            continue;
        for (const key of step.fields) {
            if (options.signal?.aborted) {
                return { status: "cancelled", reason: "aborted" };
            }
            // Re-evaluate visibility before each field in case an earlier field in the
            // same step changed a `when` predicate.
            const { visibleSteps: latestVisible, hiddenFields } = evaluateVisibility(questionSet, steps, drafts);
            if (hiddenFields.has(key))
                continue;
            const flatVisible = latestVisible.flatMap((vs) => vs.visibleFields);
            const fieldIndex = Math.max(0, flatVisible.indexOf(key));
            const totalFields = flatVisible.length;
            const field = questionSet.fields[key];
            const draft = drafts.get(key);
            const action = await askOneFieldInDialogs(ctx, questionSet, steps, drafts, {
                key,
                field,
                draft,
                stepTitle: step.title,
                fieldIndex,
                totalFields,
                options,
                globalAllowSkip,
            });
            if (options.signal?.aborted) {
                return { status: "cancelled", reason: "aborted" };
            }
            if (action === "cancelled") {
                return { status: "cancelled", reason: "user" };
            }
            if (action === "finish") {
                const unreached = new Set();
                for (const k of questionSet.fieldOrder) {
                    if (!visitedFields.has(k))
                        unreached.add(k);
                }
                return buildFinalResult("finished", questionSet, steps, drafts, globalAllowSkip, unreached);
            }
            visitedFields.add(key);
        }
    }
    return buildFinalResult("completed", questionSet, steps, drafts, globalAllowSkip);
}
async function askOneFieldInDialogs(ctx, questionSet, steps, drafts, params) {
    const { field, draft, options, globalAllowSkip } = params;
    const snapshot = () => {
        const { hiddenFields } = evaluateVisibility(questionSet, steps, drafts);
        return buildAnswerSnapshot(questionSet, drafts, hiddenFields);
    };
    let error;
    for (;;) {
        if (options.signal?.aborted)
            return "cancelled";
        const title = formatDialogTitle({
            sessionTitle: options.title,
            stepTitle: params.stepTitle,
            fieldIndex: params.fieldIndex,
            totalFields: params.totalFields,
            field,
            error,
            extraWarning: field.kind === "text" && field.secret ? SECRET_WARNING : undefined,
        });
        const outcome = field.kind === "select"
            ? await promptSelectDialog(ctx, field, draft, title, options, globalAllowSkip)
            : field.kind === "multiselect"
                ? await promptMultiSelectDialog(ctx, field, draft, title, options, globalAllowSkip)
                : field.kind === "text"
                    ? await promptTextDialog(ctx, field, draft, title, options, globalAllowSkip)
                    : await promptConfirmDialog(ctx, field, draft, title, options, globalAllowSkip);
        if (outcome === "finish")
            return "finish";
        if (outcome === "cancelled") {
            if (await confirmStop(ctx, options))
                return "cancelled";
            continue;
        }
        const validated = validateField(field, draft, snapshot(), globalAllowSkip);
        if (validated.ok)
            return "answered";
        error = validated.error;
    }
}
async function promptCustomText(ctx, title, initial, placeholder, multiline, options) {
    const dialog = { signal: options.signal, blockedKind: "question" };
    if (multiline && typeof ctx.ui.editor === "function") {
        return ctx.ui.editor(title, initial);
    }
    return ctx.ui.input(title, placeholder, dialog);
}
async function promptSelectDialog(ctx, field, draft, title, options, globalAllowSkip) {
    const dialog = { signal: options.signal, blockedKind: "question" };
    const skipLabel = options.skipLabel ?? DEFAULT_SKIP_LABEL;
    const otherLabel = field.otherLabel ?? DEFAULT_OTHER_LABEL;
    const labels = field.options.map(optionDialogLabel);
    const items = [
        ...labels,
        ...(allowsOther(field) ? [otherLabel] : []),
        ...(isFieldSkippable(field, globalAllowSkip) ? [skipLabel] : []),
        ...(options.finishLabel ? [options.finishLabel] : []),
    ];
    const picked = await ctx.ui.select(title, items, dialog);
    if (picked === undefined)
        return "cancelled";
    if (isFieldSkippable(field, globalAllowSkip) && picked === skipLabel) {
        draft.skipped = true;
        draft.touched = true;
        return "answered";
    }
    if (options.finishLabel && picked === options.finishLabel) {
        return "finish";
    }
    if (allowsOther(field) && picked === otherLabel) {
        const reply = await promptCustomText(ctx, title, draft.text, field.otherPlaceholder ?? "Type your answer...", true, options);
        if (reply === undefined)
            return "cancelled";
        draft.selected.clear();
        draft.usingOther = true;
        draft.text = reply;
        draft.skipped = false;
        draft.touched = true;
        return "answered";
    }
    const idx = labels.indexOf(picked);
    draft.selected.clear();
    if (idx >= 0)
        draft.selected.add(idx);
    draft.usingOther = false;
    draft.skipped = false;
    draft.touched = true;
    return "answered";
}
async function promptMultiSelectDialog(ctx, field, draft, title, options, globalAllowSkip) {
    const dialog = { signal: options.signal, blockedKind: "question" };
    const skipLabel = options.skipLabel ?? DEFAULT_SKIP_LABEL;
    const otherLabel = field.otherLabel ?? DEFAULT_OTHER_LABEL;
    const labels = field.options.map(optionDialogLabel);
    for (;;) {
        const entries = labels.map((label, i) => `${draft.selected.has(i) ? "[x]" : "[ ]"} ${label}`);
        const otherEntry = draft.usingOther && draft.text.trim()
            ? `${otherLabel} (${compactLine(draft.text, 30)})`
            : otherLabel;
        const items = [
            ...entries,
            ...(allowsOther(field) ? [otherEntry] : []),
            ...(isFieldSkippable(field, globalAllowSkip) ? [skipLabel] : []),
            ...(options.finishLabel ? [options.finishLabel] : []),
            DONE_SELECTING,
        ];
        const selected = await ctx.ui.select(`${title}\n(select all that apply)`, items, dialog);
        if (selected === undefined)
            return "cancelled";
        if (isFieldSkippable(field, globalAllowSkip) && selected === skipLabel) {
            draft.skipped = true;
            draft.touched = true;
            return "answered";
        }
        if (options.finishLabel && selected === options.finishLabel) {
            return "finish";
        }
        if (selected === DONE_SELECTING) {
            draft.skipped = false;
            draft.touched = true;
            return "answered";
        }
        if (allowsOther(field) && selected === otherEntry) {
            const reply = await promptCustomText(ctx, title, draft.text, field.otherPlaceholder ?? "Type your answer...", true, options);
            if (reply !== undefined) {
                draft.text = reply;
                draft.usingOther = reply.trim().length > 0;
                draft.skipped = false;
                draft.touched = true;
            }
            continue;
        }
        const idx = entries.indexOf(selected);
        if (idx >= 0) {
            if (draft.selected.has(idx))
                draft.selected.delete(idx);
            else
                draft.selected.add(idx);
            draft.skipped = false;
            draft.touched = true;
        }
    }
}
async function promptTextDialog(ctx, field, draft, title, options, globalAllowSkip) {
    const dialog = { signal: options.signal, blockedKind: "question" };
    const skipLabel = options.skipLabel ?? DEFAULT_SKIP_LABEL;
    const actions = [
        ...(isFieldSkippable(field, globalAllowSkip) ? [skipLabel] : []),
        ...(options.finishLabel ? [options.finishLabel] : []),
    ];
    if (actions.length > 0) {
        const typeChoice = "Type answer...";
        const picked = await ctx.ui.select(title, [typeChoice, ...actions], dialog);
        if (picked === undefined)
            return "cancelled";
        if (isFieldSkippable(field, globalAllowSkip) && picked === skipLabel) {
            draft.skipped = true;
            draft.touched = true;
            return "answered";
        }
        if (options.finishLabel && picked === options.finishLabel) {
            return "finish";
        }
    }
    const reply = await promptCustomText(ctx, title, draft.text, field.placeholder ?? "Type your answer...", field.multiline === true, options);
    if (reply === undefined)
        return "cancelled";
    draft.text = reply;
    draft.skipped = false;
    draft.touched = true;
    return "answered";
}
async function promptConfirmDialog(ctx, field, draft, title, options, globalAllowSkip) {
    const dialog = { signal: options.signal, blockedKind: "question" };
    const yesLabel = field.yesLabel ?? DEFAULT_YES_LABEL;
    const noLabel = field.noLabel ?? DEFAULT_NO_LABEL;
    const skipLabel = options.skipLabel ?? DEFAULT_SKIP_LABEL;
    const items = [
        yesLabel,
        noLabel,
        ...(isFieldSkippable(field, globalAllowSkip) ? [skipLabel] : []),
        ...(options.finishLabel ? [options.finishLabel] : []),
    ];
    // Use select() rather than ctx.ui.confirm() because confirm() returns boolean
    // and cannot distinguish "No" from dismissing/cancelling the dialog.
    const picked = await ctx.ui.select(title, items, dialog);
    if (picked === undefined)
        return "cancelled";
    if (isFieldSkippable(field, globalAllowSkip) && picked === skipLabel) {
        draft.skipped = true;
        draft.touched = true;
        return "answered";
    }
    if (options.finishLabel && picked === options.finishLabel) {
        return "finish";
    }
    draft.confirmValue = picked === yesLabel;
    draft.skipped = false;
    draft.touched = true;
    return "answered";
}

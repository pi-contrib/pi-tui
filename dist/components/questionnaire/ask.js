import { AskPanel, } from "./panel.js";
import { askInDialogs } from "./rpc.js";
import { resolveSteps, validateFieldConfigs, } from "./state.js";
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
export async function askQuestions(ctx, questionSet, options) {
    const globalAllowSkip = options?.allowSkip === true;
    // Validate field & step configuration eagerly before inspecting UI state.
    validateFieldConfigs(questionSet, globalAllowSkip);
    const resolved = resolveSteps(questionSet, {
        layout: options?.layout,
        steps: options?.steps,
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
        };
    }
    const panelOptions = {
        layout: resolved.layout,
        steps: options?.steps,
        title: options?.title,
        description: options?.description,
        allowSkip: options?.allowSkip,
        skipLabel: options?.skipLabel,
        finishLabel: options?.finishLabel,
        confirmCancel: options?.confirmCancel,
        initialValues: options?.initialValues,
    };
    const outcome = ctx.mode === "tui" && typeof ctx.ui.custom === "function"
        ? await askInPanel(ctx.ui.custom, questionSet, panelOptions, options?.blockedMessage ?? options?.title ?? "Waiting for user input", signal)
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
    return outcome;
}
function askInPanel(custom, questionSet, options, blockedMessage, signal) {
    return custom((tui, theme, _keybindings, done) => {
        const onAbort = () => panel.cancel("aborted");
        const panel = new AskPanel(tui, theme, questionSet, options, (result) => {
            signal?.removeEventListener("abort", onAbort);
            done(result);
        });
        signal?.addEventListener("abort", onAbort, { once: true });
        if (signal?.aborted)
            queueMicrotask(onAbort);
        return panel;
    }, {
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
    });
}

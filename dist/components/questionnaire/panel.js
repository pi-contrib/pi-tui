import { DynamicBorder } from "@earendil-works/pi-coding-agent";
import { Editor, Input, Key, matchesKey, SelectList, truncateToWidth, wrapTextWithAnsi, } from "@earendil-works/pi-tui";
import { MaskedInput } from "../masked-input.js";
import { allowsOther, buildAnswerSnapshot, buildFinalResult, createInitialDrafts, DEFAULT_NO_LABEL, DEFAULT_OTHER_LABEL, DEFAULT_SKIP_LABEL, DEFAULT_YES_LABEL, evaluateVisibility, isFieldRequired, isFieldSkippable, resolveSteps, validateField, validateFieldConfigs, } from "./state.js";
const OTHER_VALUE = "__other__";
const SKIP_VALUE = "__skip__";
const FINISH_VALUE = "__finish__";
/**
 * Interactive Pi TUI component supporting `"sequential"`, `"wizard"`, and
 * `"form"` layouts with single- and multi-field steps, live `when` visibility,
 * inline validation, masked secret inputs, viewport scrolling, and mouse input.
 */
export class AskPanel {
    tui;
    theme;
    questionSet;
    options;
    layout;
    allSteps;
    done;
    border;
    drafts;
    widgets = new Map();
    errors = new Map();
    visitedSteps = new Set();
    visibleSteps = [];
    currentStepIndex = 0;
    /** Index within current step: 0..fields-1 are fields, fields.. are step action buttons (multi-field mode). */
    focusIndex = 0;
    mode = "active";
    finished = false;
    hasFocus = false;
    /** Viewport scroll offset (in body lines) for multi-field screens. */
    scrollOffset = 0;
    /** First rendered row of the scrollable body (or single-field list) in the last render. */
    bodyStartRow = 0;
    singleListRow = 0;
    hitRegions = [];
    focusedRange;
    constructor(tui, theme, questionSet, options, done) {
        const globalAllowSkip = options.allowSkip === true;
        validateFieldConfigs(questionSet, globalAllowSkip);
        const resolved = resolveSteps(questionSet, {
            layout: options.layout,
            steps: options.steps,
        });
        if (resolved.steps.length === 0) {
            throw new Error("AskPanel requires at least one question.");
        }
        this.tui = tui;
        this.theme = theme;
        this.questionSet = questionSet;
        this.options = options;
        this.layout = resolved.layout;
        this.allSteps = resolved.steps;
        this.done = done;
        this.border = new DynamicBorder((s) => theme.fg("accent", s));
        this.drafts = createInitialDrafts(questionSet, options.initialValues);
        this.recomputeVisibility();
        if (this.visibleSteps.length === 0) {
            throw new Error("AskPanel has no visible questions to ask.");
        }
        this.enterStep(0, 0);
    }
    get focused() {
        return this.hasFocus;
    }
    set focused(value) {
        this.hasFocus = value;
        this.syncChildFocus();
    }
    /** Cancel from outside, e.g. when an AbortSignal fires. */
    cancel(reason = "aborted") {
        this.complete({ status: "cancelled", reason });
    }
    get globalAllowSkip() {
        return this.options.allowSkip === true;
    }
    get skipLabel() {
        return this.options.skipLabel ?? DEFAULT_SKIP_LABEL;
    }
    get currentStep() {
        return this.visibleSteps[this.currentStepIndex];
    }
    get isMultiFieldStep() {
        return this.layout === "form" || this.currentStep.visibleFields.length > 1;
    }
    getStepActions() {
        const actions = [];
        if (this.currentStepIndex > 0)
            actions.push("back");
        actions.push("next");
        if (this.options.finishLabel)
            actions.push("finish");
        return actions;
    }
    listTheme() {
        const theme = this.theme;
        return {
            selectedPrefix: (t) => theme.fg("accent", t),
            selectedText: (t) => theme.fg("accent", t),
            description: (t) => theme.fg("muted", t),
            scrollInfo: (t) => theme.fg("dim", t),
            noMatch: (t) => theme.fg("warning", t),
        };
    }
    recomputeVisibility(anchorStepId) {
        const { visibleSteps } = evaluateVisibility(this.questionSet, this.allSteps, this.drafts);
        this.visibleSteps = visibleSteps;
        if (visibleSteps.length === 0)
            return;
        if (anchorStepId !== undefined) {
            const idx = visibleSteps.findIndex((s) => s.id === anchorStepId);
            if (idx >= 0) {
                this.currentStepIndex = idx;
            }
            else {
                this.currentStepIndex = Math.min(this.currentStepIndex, visibleSteps.length - 1);
            }
        }
        else {
            this.currentStepIndex = Math.min(this.currentStepIndex, visibleSteps.length - 1);
        }
        const step = this.currentStep;
        const maxFocus = this.isMultiFieldStep
            ? step.visibleFields.length + this.getStepActions().length - 1
            : 0;
        if (this.focusIndex > maxFocus) {
            this.focusIndex = Math.max(0, step.visibleFields.length - 1);
        }
    }
    enterStep(stepIndex, focusIndex = 0) {
        this.currentStepIndex = Math.max(0, Math.min(stepIndex, this.visibleSteps.length - 1));
        this.focusIndex = focusIndex;
        this.scrollOffset = 0;
        this.errors.clear();
        const step = this.currentStep;
        this.visitedSteps.add(step.id);
        for (const key of step.visibleFields) {
            this.ensureWidget(key);
        }
        if (!this.isMultiFieldStep) {
            const key = step.visibleFields[0];
            this.rebuildSingleFieldWidget(key);
        }
        this.syncChildFocus();
        this.tui.requestRender();
    }
    ensureWidget(key) {
        const existing = this.widgets.get(key);
        if (existing)
            return existing;
        const field = this.questionSet.fields[key];
        const draft = this.drafts.get(key);
        if (field.kind === "select" || field.kind === "multiselect") {
            const otherEditor = new Editor(this.tui, {
                borderColor: (s) => this.theme.fg("accent", s),
                selectList: this.listTheme(),
            });
            otherEditor.setText(draft.text);
            otherEditor.onChange = (text) => {
                draft.text = text;
                draft.usingOther = true;
                draft.skipped = false;
                draft.touched = true;
                this.errors.delete(key);
                this.onDraftMutated(key);
            };
            otherEditor.onSubmit = () => {
                const w = this.widgets.get(key);
                if (!w)
                    return;
                this.submitOtherEditor(key, w.otherDraftBeforeKey);
            };
            const initialCursor = this.defaultSelectCursor(field, draft);
            const widget = {
                kind: field.kind,
                cursor: initialCursor,
                editingOther: field.options.length === 0 && allowsOther(field) && !draft.skipped,
                otherEditor,
                otherDraftBeforeKey: draft.text,
                itemValues: [],
            };
            this.widgets.set(key, widget);
            return widget;
        }
        if (field.kind === "text") {
            const widget = this.createTextWidget(key, field, draft);
            this.widgets.set(key, widget);
            return widget;
        }
        const confirmWidget = {
            kind: "confirm",
            cursor: draft.confirmValue === false ? 1 : 0,
            itemValues: [],
        };
        this.widgets.set(key, confirmWidget);
        return confirmWidget;
    }
    createTextWidget(key, field, draft) {
        if (field.secret) {
            const masked = new MaskedInput({
                prompt: "> ",
                placeholder: field.placeholder ?? "",
                placeholderStyle: (t) => this.theme.fg("dim", t),
            });
            masked.setValue(draft.text);
            masked.onChange = (val) => {
                draft.text = val;
                draft.skipped = false;
                draft.touched = true;
                this.errors.delete(key);
                this.onDraftMutated(key);
            };
            masked.onSubmit = (val) => {
                draft.text = val;
                draft.skipped = false;
                draft.touched = true;
                this.onFieldSubmit(key);
            };
            masked.onEscape = () => this.requestCancel();
            return {
                kind: "text",
                control: masked,
                isEditor: false,
                draftBeforeKey: draft.text,
                actionFocus: -1,
            };
        }
        if (field.multiline) {
            const editor = new Editor(this.tui, {
                borderColor: (s) => this.theme.fg("accent", s),
                selectList: this.listTheme(),
            });
            editor.setText(draft.text);
            editor.onChange = (val) => {
                draft.text = val;
                draft.skipped = false;
                draft.touched = true;
                this.errors.delete(key);
                this.onDraftMutated(key);
            };
            editor.onSubmit = () => {
                const w = this.widgets.get(key);
                if (!w)
                    return;
                draft.text = w.draftBeforeKey;
                draft.skipped = false;
                draft.touched = true;
                this.onFieldSubmit(key);
            };
            return {
                kind: "text",
                control: editor,
                isEditor: true,
                draftBeforeKey: draft.text,
                actionFocus: -1,
            };
        }
        const input = new Input({
            prompt: "> ",
            placeholder: field.placeholder ?? "",
            placeholderStyle: (t) => this.theme.fg("dim", t),
        });
        input.setValue(draft.text);
        input.onSubmit = (val) => {
            draft.text = val;
            draft.skipped = false;
            draft.touched = true;
            this.onFieldSubmit(key);
        };
        input.onEscape = () => this.requestCancel();
        return {
            kind: "text",
            control: input,
            isEditor: false,
            draftBeforeKey: draft.text,
            actionFocus: -1,
        };
    }
    defaultSelectCursor(field, draft) {
        if (draft.selected.size > 0) {
            const first = [...draft.selected].sort((a, b) => a - b)[0];
            if (first !== undefined)
                return first;
        }
        const rec = field.options.findIndex((o) => o.recommended);
        return Math.max(0, rec);
    }
    rebuildSingleFieldWidget(key) {
        const field = this.questionSet.fields[key];
        const draft = this.drafts.get(key);
        const widget = this.ensureWidget(key);
        if ((field.kind === "select" || field.kind === "multiselect") &&
            (widget.kind === "select" || widget.kind === "multiselect")) {
            const items = field.options.map((opt, i) => {
                const box = field.kind === "multiselect"
                    ? draft.selected.has(i)
                        ? "[x] "
                        : "[ ] "
                    : "";
                const tag = opt.recommended
                    ? this.theme.fg("success", " · recommended")
                    : "";
                const num = i < 9 ? `${i + 1}. ` : "   ";
                return { value: String(i), label: `${num}${box}${opt.label}${tag}` };
            });
            const addAction = (value, label) => items.push({ value, label: this.theme.fg("muted", label) });
            if (allowsOther(field)) {
                const suffix = draft.usingOther && draft.text.trim()
                    ? this.theme.fg("dim", ` (${draft.text.trim().slice(0, 24)})`)
                    : "";
                addAction(OTHER_VALUE, `${field.otherLabel ?? DEFAULT_OTHER_LABEL}${suffix}`);
            }
            if (isFieldSkippable(field, this.globalAllowSkip)) {
                addAction(SKIP_VALUE, this.skipLabel);
            }
            if (this.options.finishLabel) {
                addAction(FINISH_VALUE, this.options.finishLabel);
            }
            widget.itemValues = items.map((item) => item.value);
            const list = new SelectList(items, items.length, this.listTheme());
            list.onSelect = (item) => this.handleSingleSelectAction(key, item.value);
            list.onCancel = () => this.requestCancel();
            list.setSelectedIndex(Math.max(0, Math.min(widget.cursor, items.length - 1)));
            widget.list = list;
            if (field.options.length === 0 && allowsOther(field) && !draft.skipped) {
                widget.editingOther = true;
                widget.otherEditor.setText(draft.text);
            }
        }
        else if (field.kind === "confirm" && widget.kind === "confirm") {
            const items = [
                { value: "yes", label: `1. ${field.yesLabel ?? DEFAULT_YES_LABEL}` },
                { value: "no", label: `2. ${field.noLabel ?? DEFAULT_NO_LABEL}` },
            ];
            const addAction = (value, label) => items.push({ value, label: this.theme.fg("muted", label) });
            if (isFieldSkippable(field, this.globalAllowSkip)) {
                addAction(SKIP_VALUE, this.skipLabel);
            }
            if (this.options.finishLabel) {
                addAction(FINISH_VALUE, this.options.finishLabel);
            }
            widget.itemValues = items.map((item) => item.value);
            const list = new SelectList(items, items.length, this.listTheme());
            list.onSelect = (item) => this.handleSingleConfirmAction(key, item.value);
            list.onCancel = () => this.requestCancel();
            list.setSelectedIndex(Math.max(0, Math.min(widget.cursor, items.length - 1)));
            widget.list = list;
        }
        else if (field.kind === "text" && widget.kind === "text") {
            widget.actionFocus = -1;
            if (widget.control instanceof Editor) {
                widget.control.setText(draft.text);
            }
            else {
                widget.control.setValue(draft.text);
            }
        }
    }
    syncChildFocus() {
        // Clear focus on all text inputs/editors first.
        for (const widget of this.widgets.values()) {
            if (widget.kind === "text") {
                widget.control.focused = false;
            }
            else if (widget.kind === "select" || widget.kind === "multiselect") {
                widget.otherEditor.focused = false;
            }
        }
        if (!this.hasFocus || this.mode !== "active")
            return;
        const step = this.currentStep;
        const fieldKey = step.visibleFields[this.focusIndex];
        if (!fieldKey)
            return;
        const widget = this.widgets.get(fieldKey);
        if (!widget)
            return;
        if (widget.kind === "text") {
            widget.control.focused =
                this.isMultiFieldStep || widget.actionFocus === -1;
        }
        else if ((widget.kind === "select" || widget.kind === "multiselect") &&
            widget.editingOther) {
            widget.otherEditor.focused = true;
        }
    }
    onDraftMutated(mutatedKey) {
        const currentId = this.currentStep.id;
        const currentKey = this.currentStep.visibleFields[this.focusIndex];
        this.recomputeVisibility(currentId);
        // Keep focus anchored on the same field if still visible.
        if (currentKey) {
            const newIdx = this.currentStep.visibleFields.indexOf(currentKey);
            if (newIdx >= 0)
                this.focusIndex = newIdx;
        }
        if (this.errors.has(mutatedKey)) {
            this.errors.delete(mutatedKey);
        }
        this.syncChildFocus();
    }
    handleSingleSelectAction(key, value) {
        const field = this.questionSet.fields[key];
        const draft = this.drafts.get(key);
        const widget = this.widgets.get(key);
        if (value === OTHER_VALUE) {
            widget.editingOther = true;
            widget.otherEditor.setText(draft.text);
            this.errors.delete(key);
            this.syncChildFocus();
            this.tui.requestRender();
            return;
        }
        if (value === SKIP_VALUE) {
            draft.skipped = true;
            draft.touched = true;
            this.errors.delete(key);
            this.onDraftMutated(key);
            this.advanceStep();
            return;
        }
        if (value === FINISH_VALUE) {
            this.finishEarly();
            return;
        }
        const picked = Number(value);
        widget.cursor = picked;
        draft.skipped = false;
        draft.touched = true;
        if (field.kind === "select") {
            draft.selected.clear();
            draft.selected.add(picked);
            draft.usingOther = false;
        }
        else {
            // Enter confirms ticked options; when none ticked, picks highlighted one.
            if (draft.selected.size === 0 && !draft.usingOther) {
                draft.selected.add(picked);
            }
        }
        this.onDraftMutated(key);
        this.validateAndAdvanceSingle(key);
    }
    handleSingleConfirmAction(key, value) {
        const draft = this.drafts.get(key);
        const widget = this.widgets.get(key);
        if (value === SKIP_VALUE) {
            draft.skipped = true;
            draft.touched = true;
            this.onDraftMutated(key);
            this.advanceStep();
            return;
        }
        if (value === FINISH_VALUE) {
            this.finishEarly();
            return;
        }
        draft.confirmValue = value === "yes";
        draft.skipped = false;
        draft.touched = true;
        widget.cursor = value === "yes" ? 0 : 1;
        this.onDraftMutated(key);
        this.validateAndAdvanceSingle(key);
    }
    submitOtherEditor(key, verbatimText) {
        const field = this.questionSet.fields[key];
        const draft = this.drafts.get(key);
        const widget = this.widgets.get(key);
        draft.text = verbatimText;
        draft.skipped = false;
        draft.touched = true;
        const hasText = verbatimText.trim().length > 0;
        draft.usingOther = hasText;
        if (field.kind === "select") {
            if (hasText) {
                draft.selected.clear();
            }
            else if (isFieldRequired(field)) {
                this.errors.set(key, "Type an answer, or press Esc to go back.");
                this.tui.requestRender();
                return;
            }
        }
        else if (!hasText &&
            draft.selected.size === 0 &&
            isFieldRequired(field)) {
            this.errors.set(key, "Type an answer, or press Esc to go back.");
            this.tui.requestRender();
            return;
        }
        this.onDraftMutated(key);
        const snapshot = this.currentSnapshot();
        const res = validateField(field, draft, snapshot, this.globalAllowSkip);
        if (!res.ok) {
            this.errors.set(key, res.error);
            this.tui.requestRender();
            return;
        }
        widget.editingOther = false;
        this.errors.delete(key);
        this.syncChildFocus();
        if (this.isMultiFieldStep) {
            this.advanceFocusOrSubmitStep();
        }
        else {
            this.advanceStep();
        }
    }
    onFieldSubmit(key) {
        this.onDraftMutated(key);
        if (!this.isMultiFieldStep) {
            this.validateAndAdvanceSingle(key);
            return;
        }
        const field = this.questionSet.fields[key];
        const draft = this.drafts.get(key);
        const res = validateField(field, draft, this.currentSnapshot(), this.globalAllowSkip);
        if (!res.ok) {
            this.errors.set(key, res.error);
            this.tui.requestRender();
            return;
        }
        this.errors.delete(key);
        this.advanceFocusOrSubmitStep();
    }
    validateAndAdvanceSingle(key) {
        const field = this.questionSet.fields[key];
        const draft = this.drafts.get(key);
        const res = validateField(field, draft, this.currentSnapshot(), this.globalAllowSkip);
        if (!res.ok) {
            this.errors.set(key, res.error);
            this.rebuildSingleFieldWidget(key);
            this.tui.requestRender();
            return;
        }
        this.errors.delete(key);
        this.advanceStep();
    }
    advanceFocusOrSubmitStep() {
        const step = this.currentStep;
        if (this.focusIndex + 1 < step.visibleFields.length) {
            this.focusIndex++;
            this.syncChildFocus();
            this.tui.requestRender();
            return;
        }
        this.validateAndSubmitMultiStep();
    }
    validateAndSubmitMultiStep() {
        const step = this.currentStep;
        const snapshot = this.currentSnapshot();
        let firstInvalidIndex = -1;
        for (let i = 0; i < step.visibleFields.length; i++) {
            const key = step.visibleFields[i];
            const field = this.questionSet.fields[key];
            const draft = this.drafts.get(key);
            const res = validateField(field, draft, snapshot, this.globalAllowSkip);
            if (!res.ok) {
                this.errors.set(key, res.error);
                if (firstInvalidIndex === -1)
                    firstInvalidIndex = i;
            }
            else {
                this.errors.delete(key);
            }
        }
        if (firstInvalidIndex >= 0) {
            this.focusIndex = firstInvalidIndex;
            this.syncChildFocus();
            this.tui.requestRender();
            return;
        }
        this.advanceStep();
    }
    advanceStep() {
        const currentId = this.currentStep.id;
        this.recomputeVisibility(currentId);
        if (this.currentStepIndex + 1 >= this.visibleSteps.length) {
            const final = buildFinalResult("completed", this.questionSet, this.allSteps, this.drafts, this.globalAllowSkip);
            this.complete(final);
            return;
        }
        this.enterStep(this.currentStepIndex + 1, 0);
    }
    goBackStep() {
        if (this.currentStepIndex === 0)
            return;
        this.enterStep(this.currentStepIndex - 1, 0);
    }
    finishEarly() {
        const unreached = new Set();
        for (let i = this.currentStepIndex; i < this.visibleSteps.length; i++) {
            const step = this.visibleSteps[i];
            for (const key of step.visibleFields) {
                // In a multi-field step, keep fields already touched before finish if valid;
                // in single-field mode, current and remaining fields are unreached.
                const draft = this.drafts.get(key);
                if (i > this.currentStepIndex ||
                    !this.isMultiFieldStep ||
                    !draft?.touched) {
                    unreached.add(key);
                }
            }
        }
        const final = buildFinalResult("finished", this.questionSet, this.allSteps, this.drafts, this.globalAllowSkip, unreached);
        this.complete(final);
    }
    currentSnapshot() {
        const { hiddenFields } = evaluateVisibility(this.questionSet, this.allSteps, this.drafts);
        return buildAnswerSnapshot(this.questionSet, this.drafts, hiddenFields);
    }
    requestCancel() {
        if (this.options.confirmCancel) {
            this.mode = "confirmCancel";
            this.syncChildFocus();
            this.tui.requestRender();
            return;
        }
        this.complete({ status: "cancelled", reason: "user" });
    }
    complete(outcome) {
        if (this.finished)
            return;
        this.finished = true;
        this.done(outcome);
    }
    handleInput(data) {
        if (this.finished)
            return;
        if (this.mode === "confirmCancel") {
            if (matchesKey(data, Key.enter)) {
                this.complete({ status: "cancelled", reason: "user" });
            }
            else if (matchesKey(data, Key.escape)) {
                this.mode = "active";
                this.syncChildFocus();
                this.tui.requestRender();
            }
            return;
        }
        if (this.isMultiFieldStep) {
            this.handleMultiFieldInput(data);
        }
        else {
            this.handleSingleFieldInput(data);
        }
    }
    handleSingleFieldInput(data) {
        const key = this.currentStep.visibleFields[0];
        const field = this.questionSet.fields[key];
        const draft = this.drafts.get(key);
        const widget = this.ensureWidget(key);
        // Inline "Other" editor mode for select / multiselect.
        if ((widget.kind === "select" || widget.kind === "multiselect") &&
            widget.editingOther) {
            if (matchesKey(data, Key.escape)) {
                draft.text = widget.otherEditor.getExpandedText();
                draft.usingOther = draft.text.trim().length > 0;
                widget.editingOther = false;
                this.errors.delete(key);
                const otherIdx = widget.itemValues.indexOf(OTHER_VALUE);
                if (otherIdx >= 0)
                    widget.cursor = otherIdx;
                this.rebuildSingleFieldWidget(key);
                this.syncChildFocus();
                this.tui.requestRender();
                return;
            }
            this.errors.delete(key);
            widget.otherDraftBeforeKey = widget.otherEditor.getExpandedText();
            widget.otherEditor.handleInput(data);
            this.tui.requestRender();
            return;
        }
        if (widget.kind === "text") {
            const textField = field;
            const singleActions = this.singleTextActions(textField);
            if (matchesKey(data, Key.escape)) {
                this.requestCancel();
                return;
            }
            if (matchesKey(data, Key.shift("tab"))) {
                if (widget.actionFocus > 0) {
                    widget.actionFocus--;
                    this.syncChildFocus();
                    this.tui.requestRender();
                    return;
                }
                if (widget.actionFocus === 0) {
                    widget.actionFocus = -1;
                    this.syncChildFocus();
                    this.tui.requestRender();
                    return;
                }
                if (this.currentStepIndex > 0) {
                    this.goBackStep();
                    return;
                }
            }
            if (matchesKey(data, Key.tab) && singleActions.length > 0) {
                widget.actionFocus =
                    widget.actionFocus + 1 >= singleActions.length
                        ? -1
                        : widget.actionFocus + 1;
                this.syncChildFocus();
                this.tui.requestRender();
                return;
            }
            if (widget.actionFocus >= 0) {
                const act = singleActions[widget.actionFocus];
                if (matchesKey(data, Key.enter) || matchesKey(data, Key.space)) {
                    if (act === "skip") {
                        draft.skipped = true;
                        draft.touched = true;
                        this.onDraftMutated(key);
                        this.advanceStep();
                    }
                    else if (act === "finish") {
                        this.finishEarly();
                    }
                }
                else if (matchesKey(data, Key.left)) {
                    widget.actionFocus = Math.max(-1, widget.actionFocus - 1);
                    this.syncChildFocus();
                    this.tui.requestRender();
                }
                else if (matchesKey(data, Key.right)) {
                    widget.actionFocus = Math.min(singleActions.length - 1, widget.actionFocus + 1);
                    this.syncChildFocus();
                    this.tui.requestRender();
                }
                return;
            }
            this.errors.delete(key);
            if (widget.isEditor && widget.control instanceof Editor) {
                widget.draftBeforeKey = widget.control.getExpandedText();
                widget.control.handleInput(data);
                draft.text = widget.control.getExpandedText();
            }
            else {
                widget.control.handleInput(data);
                if (!(widget.control instanceof Editor)) {
                    draft.text = widget.control.getValue();
                }
            }
            draft.skipped = false;
            draft.touched = true;
            this.tui.requestRender();
            return;
        }
        if (widget.kind === "confirm" && widget.list) {
            if (matchesKey(data, Key.left) || matchesKey(data, Key.shift("tab"))) {
                if (this.currentStepIndex > 0) {
                    this.goBackStep();
                    return;
                }
            }
            if (data === "y" || data === "Y" || data === "1") {
                widget.cursor = 0;
                widget.list.setSelectedIndex(0);
            }
            else if (data === "n" || data === "N" || data === "2") {
                widget.cursor = 1;
                widget.list.setSelectedIndex(1);
            }
            else {
                widget.list.handleInput(data);
                const sel = widget.list.getSelectedItem()?.value;
                if (sel) {
                    const idx = widget.itemValues.indexOf(sel);
                    if (idx >= 0)
                        widget.cursor = idx;
                }
            }
            this.tui.requestRender();
            return;
        }
        if ((widget.kind === "select" || widget.kind === "multiselect") &&
            widget.list) {
            const selField = field;
            const selectedItem = widget.list.getSelectedItem();
            const optionIndex = Number(selectedItem?.value);
            if (matchesKey(data, Key.left) || matchesKey(data, Key.shift("tab"))) {
                this.goBackStep();
                return;
            }
            if (/^[1-9]$/.test(data)) {
                const target = Number(data) - 1;
                if (target < selField.options.length) {
                    widget.cursor = target;
                    widget.list.setSelectedIndex(target);
                }
            }
            else if (matchesKey(data, Key.space) &&
                selField.kind === "multiselect" &&
                Number.isInteger(optionIndex)) {
                if (draft.selected.has(optionIndex))
                    draft.selected.delete(optionIndex);
                else
                    draft.selected.add(optionIndex);
                draft.skipped = false;
                draft.touched = true;
                this.errors.delete(key);
                widget.cursor = optionIndex;
                this.rebuildSingleFieldWidget(key);
            }
            else {
                widget.list.handleInput(data);
                const curVal = widget.list.getSelectedItem()?.value;
                if (curVal !== undefined) {
                    const idx = widget.itemValues.indexOf(curVal);
                    if (idx >= 0)
                        widget.cursor = idx;
                }
            }
            this.tui.requestRender();
        }
    }
    singleTextActions(field) {
        const actions = [];
        if (isFieldSkippable(field, this.globalAllowSkip))
            actions.push("skip");
        if (this.options.finishLabel)
            actions.push("finish");
        return actions;
    }
    handleMultiFieldInput(data) {
        const step = this.currentStep;
        const fieldCount = step.visibleFields.length;
        const stepActions = this.getStepActions();
        const totalFocusable = fieldCount + stepActions.length;
        // Ctrl+Enter or Ctrl+S submits the current step from anywhere.
        if (matchesKey(data, Key.ctrl("enter")) ||
            matchesKey(data, Key.ctrl("s"))) {
            // Sync active editor text if focused on a text or other editor.
            this.syncActiveEditorText();
            this.validateAndSubmitMultiStep();
            return;
        }
        // If focused on an active inline "Other" editor inside a select/multiselect field.
        const focusedFieldKey = this.focusIndex < fieldCount
            ? step.visibleFields[this.focusIndex]
            : undefined;
        if (focusedFieldKey) {
            const widget = this.ensureWidget(focusedFieldKey);
            if ((widget.kind === "select" || widget.kind === "multiselect") &&
                widget.editingOther) {
                if (matchesKey(data, Key.escape)) {
                    const draft = this.drafts.get(focusedFieldKey);
                    draft.text = widget.otherEditor.getExpandedText();
                    draft.usingOther = draft.text.trim().length > 0;
                    widget.editingOther = false;
                    this.errors.delete(focusedFieldKey);
                    this.syncChildFocus();
                    this.tui.requestRender();
                    return;
                }
                if (matchesKey(data, Key.tab)) {
                    const draft = this.drafts.get(focusedFieldKey);
                    draft.text = widget.otherEditor.getExpandedText();
                    draft.usingOther = draft.text.trim().length > 0;
                    widget.editingOther = false;
                    this.focusIndex = (this.focusIndex + 1) % totalFocusable;
                    this.syncChildFocus();
                    this.tui.requestRender();
                    return;
                }
                if (matchesKey(data, Key.shift("tab"))) {
                    const draft = this.drafts.get(focusedFieldKey);
                    draft.text = widget.otherEditor.getExpandedText();
                    draft.usingOther = draft.text.trim().length > 0;
                    widget.editingOther = false;
                    this.focusIndex =
                        (this.focusIndex - 1 + totalFocusable) % totalFocusable;
                    this.syncChildFocus();
                    this.tui.requestRender();
                    return;
                }
                this.errors.delete(focusedFieldKey);
                widget.otherDraftBeforeKey = widget.otherEditor.getExpandedText();
                widget.otherEditor.handleInput(data);
                this.tui.requestRender();
                return;
            }
        }
        if (matchesKey(data, Key.escape)) {
            this.requestCancel();
            return;
        }
        if (matchesKey(data, Key.tab)) {
            this.syncActiveEditorText();
            this.focusIndex = (this.focusIndex + 1) % totalFocusable;
            this.syncChildFocus();
            this.tui.requestRender();
            return;
        }
        if (matchesKey(data, Key.shift("tab"))) {
            this.syncActiveEditorText();
            if (this.focusIndex === 0 && this.currentStepIndex > 0) {
                this.goBackStep();
                return;
            }
            this.focusIndex = (this.focusIndex - 1 + totalFocusable) % totalFocusable;
            this.syncChildFocus();
            this.tui.requestRender();
            return;
        }
        // Focused on a step action button (Back / Next / Finish).
        if (this.focusIndex >= fieldCount) {
            const actionIdx = this.focusIndex - fieldCount;
            const action = stepActions[actionIdx];
            if (matchesKey(data, Key.left)) {
                if (actionIdx > 0)
                    this.focusIndex--;
                this.tui.requestRender();
                return;
            }
            if (matchesKey(data, Key.right)) {
                if (actionIdx + 1 < stepActions.length)
                    this.focusIndex++;
                this.tui.requestRender();
                return;
            }
            if (matchesKey(data, Key.up)) {
                this.focusIndex = Math.max(0, fieldCount - 1);
                this.syncChildFocus();
                this.tui.requestRender();
                return;
            }
            if (matchesKey(data, Key.enter) || matchesKey(data, Key.space)) {
                if (action === "back")
                    this.goBackStep();
                else if (action === "next")
                    this.validateAndSubmitMultiStep();
                else if (action === "finish")
                    this.finishEarly();
            }
            return;
        }
        const key = focusedFieldKey;
        const field = this.questionSet.fields[key];
        const draft = this.drafts.get(key);
        const widget = this.ensureWidget(key);
        if (widget.kind === "text") {
            this.errors.delete(key);
            if (widget.isEditor && widget.control instanceof Editor) {
                widget.draftBeforeKey = widget.control.getExpandedText();
                widget.control.handleInput(data);
                draft.text = widget.control.getExpandedText();
            }
            else {
                widget.control.handleInput(data);
                if (!(widget.control instanceof Editor)) {
                    draft.text = widget.control.getValue();
                }
            }
            draft.skipped = false;
            draft.touched = true;
            this.onDraftMutated(key);
            this.tui.requestRender();
            return;
        }
        if (widget.kind === "confirm") {
            const skippable = isFieldSkippable(field, this.globalAllowSkip);
            if (data === "y" || data === "Y") {
                draft.confirmValue = true;
                draft.skipped = false;
                draft.touched = true;
                widget.cursor = 0;
                this.onDraftMutated(key);
            }
            else if (data === "n" || data === "N") {
                draft.confirmValue = false;
                draft.skipped = false;
                draft.touched = true;
                widget.cursor = 1;
                this.onDraftMutated(key);
            }
            else if (matchesKey(data, Key.left)) {
                widget.cursor = Math.max(0, widget.cursor - 1);
                this.applyMultiConfirmCursor(key, widget, draft);
            }
            else if (matchesKey(data, Key.right)) {
                const max = skippable ? 2 : 1;
                widget.cursor = Math.min(max, widget.cursor + 1);
                this.applyMultiConfirmCursor(key, widget, draft);
            }
            else if (matchesKey(data, Key.space)) {
                if (widget.cursor === 2 && skippable) {
                    draft.skipped = true;
                    draft.touched = true;
                }
                else {
                    draft.confirmValue = !(draft.confirmValue === true);
                    draft.skipped = false;
                    draft.touched = true;
                    widget.cursor = draft.confirmValue ? 0 : 1;
                }
                this.onDraftMutated(key);
            }
            else if (matchesKey(data, Key.enter)) {
                if (draft.confirmValue === undefined && !draft.skipped) {
                    this.applyMultiConfirmCursor(key, widget, draft);
                }
                this.onFieldSubmit(key);
                return;
            }
            this.tui.requestRender();
            return;
        }
        // Multi-field select / multiselect.
        const selField = field;
        const rows = this.multiSelectRows(selField);
        if (rows.length === 0)
            return;
        if (matchesKey(data, Key.up)) {
            widget.cursor = (widget.cursor - 1 + rows.length) % rows.length;
            this.tui.requestRender();
            return;
        }
        if (matchesKey(data, Key.down)) {
            widget.cursor = (widget.cursor + 1) % rows.length;
            this.tui.requestRender();
            return;
        }
        if (/^[1-9]$/.test(data)) {
            const target = Number(data) - 1;
            if (target < selField.options.length) {
                widget.cursor = target;
                if (selField.kind === "select") {
                    draft.selected.clear();
                    draft.selected.add(target);
                    draft.usingOther = false;
                    draft.skipped = false;
                    draft.touched = true;
                    this.onDraftMutated(key);
                }
            }
            this.tui.requestRender();
            return;
        }
        const activeRow = rows[Math.min(widget.cursor, rows.length - 1)];
        if (!activeRow)
            return;
        if (matchesKey(data, Key.space)) {
            if (activeRow.kind === "option") {
                draft.skipped = false;
                draft.touched = true;
                if (selField.kind === "multiselect") {
                    if (draft.selected.has(activeRow.index)) {
                        draft.selected.delete(activeRow.index);
                    }
                    else {
                        draft.selected.add(activeRow.index);
                    }
                }
                else {
                    draft.selected.clear();
                    draft.selected.add(activeRow.index);
                    draft.usingOther = false;
                }
                this.onDraftMutated(key);
            }
            else if (activeRow.kind === "other") {
                widget.editingOther = true;
                widget.otherEditor.setText(draft.text);
                this.syncChildFocus();
            }
            else if (activeRow.kind === "skip") {
                draft.skipped = !draft.skipped;
                draft.touched = true;
                this.onDraftMutated(key);
            }
            this.tui.requestRender();
            return;
        }
        if (matchesKey(data, Key.enter)) {
            if (activeRow.kind === "other") {
                widget.editingOther = true;
                widget.otherEditor.setText(draft.text);
                this.errors.delete(key);
                this.syncChildFocus();
                this.tui.requestRender();
                return;
            }
            if (activeRow.kind === "skip") {
                draft.skipped = true;
                draft.touched = true;
                this.onFieldSubmit(key);
                return;
            }
            draft.skipped = false;
            draft.touched = true;
            if (selField.kind === "select") {
                draft.selected.clear();
                draft.selected.add(activeRow.index);
                draft.usingOther = false;
            }
            else {
                const min = selField.minSelections ?? (isFieldRequired(selField) ? 1 : 0);
                if (draft.selected.size === 0 && !draft.usingOther && min > 0) {
                    draft.selected.add(activeRow.index);
                }
            }
            this.onFieldSubmit(key);
        }
    }
    applyMultiConfirmCursor(key, widget, draft) {
        if (widget.cursor === 2) {
            draft.skipped = true;
        }
        else {
            draft.skipped = false;
            draft.confirmValue = widget.cursor === 0;
        }
        draft.touched = true;
        this.onDraftMutated(key);
    }
    syncActiveEditorText() {
        const key = this.currentStep.visibleFields[this.focusIndex];
        if (!key)
            return;
        const widget = this.widgets.get(key);
        const draft = this.drafts.get(key);
        if (!widget || !draft)
            return;
        if (widget.kind === "text") {
            draft.text =
                widget.control instanceof Editor
                    ? widget.control.getExpandedText()
                    : widget.control.getValue();
        }
        else if ((widget.kind === "select" || widget.kind === "multiselect") &&
            widget.editingOther) {
            draft.text = widget.otherEditor.getExpandedText();
            draft.usingOther = draft.text.trim().length > 0;
        }
    }
    multiSelectRows(field) {
        const rows = field.options.map((_, index) => ({ kind: "option", index }));
        if (allowsOther(field))
            rows.push({ kind: "other" });
        if (isFieldSkippable(field, this.globalAllowSkip))
            rows.push({ kind: "skip" });
        return rows;
    }
    handleMouse(event) {
        if (this.finished || this.mode !== "active")
            return undefined;
        if (!this.isMultiFieldStep) {
            const key = this.currentStep.visibleFields[0];
            const widget = this.widgets.get(key);
            if (widget &&
                (widget.kind === "select" ||
                    widget.kind === "multiselect" ||
                    widget.kind === "confirm") &&
                widget.list &&
                !((widget.kind === "select" || widget.kind === "multiselect") &&
                    widget.editingOther)) {
                if (event.type === "wheel")
                    return widget.list.handleMouse(event);
                const split = this.singleSpacerAt(key);
                const row = event.y - this.singleListRow;
                if (row < 0 || row === split)
                    return undefined;
                const listY = split !== undefined && row > split ? row - 1 : row;
                const res = widget.list.handleMouse({ ...event, y: listY });
                if (res?.handled)
                    this.tui.requestRender();
                return res;
            }
            return undefined;
        }
        if (event.type === "wheel") {
            const delta = event.wheelDelta ?? 0;
            if (delta !== 0) {
                this.scrollOffset = Math.max(0, this.scrollOffset + delta);
                this.tui.requestRender();
                return { handled: true };
            }
            return undefined;
        }
        if (event.type !== "click" && event.type !== "press")
            return undefined;
        const bodyY = event.y - this.bodyStartRow + this.scrollOffset;
        if (bodyY < 0)
            return undefined;
        for (let i = this.hitRegions.length - 1; i >= 0; i--) {
            const region = this.hitRegions[i];
            if (bodyY < region.startRow || bodyY > region.endRow)
                continue;
            if (region.kind === "stepAction") {
                if (event.type === "click") {
                    if (region.action === "back")
                        this.goBackStep();
                    else if (region.action === "next")
                        this.validateAndSubmitMultiStep();
                    else if (region.action === "finish")
                        this.finishEarly();
                }
                return { handled: true };
            }
            const fIdx = this.currentStep.visibleFields.indexOf(region.fieldKey);
            if (fIdx >= 0) {
                this.focusIndex = fIdx;
                this.syncChildFocus();
            }
            if (event.type === "click") {
                const field = this.questionSet.fields[region.fieldKey];
                const draft = this.drafts.get(region.fieldKey);
                const widget = this.ensureWidget(region.fieldKey);
                if (region.kind === "option" &&
                    (widget.kind === "select" || widget.kind === "multiselect")) {
                    widget.cursor = region.optionIndex;
                    widget.editingOther = false;
                    draft.skipped = false;
                    draft.touched = true;
                    if (field.kind === "multiselect") {
                        if (draft.selected.has(region.optionIndex)) {
                            draft.selected.delete(region.optionIndex);
                        }
                        else {
                            draft.selected.add(region.optionIndex);
                        }
                    }
                    else {
                        draft.selected.clear();
                        draft.selected.add(region.optionIndex);
                        draft.usingOther = false;
                    }
                    this.onDraftMutated(region.fieldKey);
                }
                else if (region.kind === "other" &&
                    (widget.kind === "select" || widget.kind === "multiselect")) {
                    widget.editingOther = true;
                    widget.otherEditor.setText(draft.text);
                    this.syncChildFocus();
                }
                else if (region.kind === "skip") {
                    draft.skipped = !draft.skipped;
                    draft.touched = true;
                    this.onDraftMutated(region.fieldKey);
                }
                else if (region.kind === "confirmChoice" &&
                    widget.kind === "confirm") {
                    draft.confirmValue = region.value;
                    draft.skipped = false;
                    draft.touched = true;
                    widget.cursor = region.value ? 0 : 1;
                    this.onDraftMutated(region.fieldKey);
                }
            }
            this.tui.requestRender();
            return { handled: true };
        }
        return undefined;
    }
    singleSpacerAt(key) {
        const field = this.questionSet.fields[key];
        const widget = this.widgets.get(key);
        if (!widget)
            return undefined;
        if ((field.kind === "select" || field.kind === "multiselect") &&
            (widget.kind === "select" || widget.kind === "multiselect")) {
            const optCount = field.options.length;
            return optCount > 0 && widget.itemValues.length > optCount
                ? optCount
                : undefined;
        }
        if (field.kind === "confirm" && widget.kind === "confirm") {
            return widget.itemValues.length > 2 ? 2 : undefined;
        }
        return undefined;
    }
    invalidate() {
        this.border.invalidate();
        for (const widget of this.widgets.values()) {
            if (widget.kind === "text") {
                widget.control.invalidate();
            }
            else if (widget.kind === "select" || widget.kind === "multiselect") {
                widget.list?.invalidate();
                widget.otherEditor.invalidate();
            }
            else {
                widget.list?.invalidate();
            }
        }
    }
    render(width) {
        const safeWidth = Math.max(10, width);
        const inner = Math.max(1, safeWidth - 2);
        const pad = (line) => ` ${line}`;
        const wrap = (text) => wrapTextWithAnsi(text, inner).map(pad);
        const theme = this.theme;
        const headerLines = this.renderHeader(safeWidth, wrap);
        if (this.mode === "confirmCancel") {
            const cfg = typeof this.options.confirmCancel === "object"
                ? this.options.confirmCancel
                : {};
            const cancelTitle = cfg.title ?? "Stop answering?";
            const cancelMessage = cfg.message ?? "Your current answers will be discarded.";
            return [
                ...headerLines,
                "",
                ...wrap(theme.fg("warning", `${cancelTitle} ${cancelMessage}`)),
                "",
                ...wrap(theme.fg("dim", "Enter stop • Esc keep answering")),
                ...this.border.render(safeWidth),
            ];
        }
        if (!this.isMultiFieldStep) {
            return this.renderSingleField(safeWidth, inner, headerLines, pad, wrap);
        }
        return this.renderMultiField(safeWidth, inner, headerLines, pad, wrap);
    }
    renderHeader(width, wrap) {
        const theme = this.theme;
        const lines = [...this.border.render(width)];
        const headerParts = [];
        if (this.options.title) {
            headerParts.push(theme.fg("accent", theme.bold(this.options.title)));
        }
        if (this.layout === "sequential") {
            const key = this.currentStep.visibleFields[0];
            const field = this.questionSet.fields[key];
            if (field?.badge) {
                headerParts.push(theme.fg("muted", field.badge));
            }
            if (this.visibleSteps.length > 1) {
                headerParts.push(theme.fg("dim", `Question ${this.currentStepIndex + 1} of ${this.visibleSteps.length}`));
            }
        }
        if (headerParts.length > 0) {
            lines.push(...wrap(headerParts.join(theme.fg("dim", " · "))));
        }
        if (this.options.description) {
            lines.push(...wrap(theme.fg("muted", this.options.description)));
        }
        if (this.layout === "wizard") {
            const crumbs = this.visibleSteps.map((step, i) => {
                const label = step.title ?? `Step ${i + 1}`;
                if (i === this.currentStepIndex) {
                    return theme.fg("accent", theme.bold(`${i + 1}. ${label}`));
                }
                if (i < this.currentStepIndex) {
                    return theme.fg("success", `✓ ${i + 1}. ${label}`);
                }
                return theme.fg("dim", `${i + 1}. ${label}`);
            });
            lines.push(...wrap(crumbs.join(theme.fg("dim", "  ›  "))));
            if (this.currentStep.description) {
                lines.push(...wrap(theme.fg("muted", this.currentStep.description)));
            }
        }
        return lines;
    }
    renderSingleField(width, inner, headerLines, pad, wrap) {
        const theme = this.theme;
        const key = this.currentStep.visibleFields[0];
        const field = this.questionSet.fields[key];
        const widget = this.ensureWidget(key);
        const error = this.errors.get(key);
        const lines = [...headerLines, ""];
        const optTag = !isFieldRequired(field)
            ? theme.fg("dim", " (optional)")
            : "";
        lines.push(...wrap(`${theme.bold(field.prompt)}${optTag}`));
        if (field.description) {
            lines.push(...wrap(theme.fg("muted", field.description)));
        }
        if (field.warning) {
            lines.push(...wrap(theme.fg("warning", field.warning)));
        }
        if (field.kind === "multiselect") {
            const hint = this.multiSelectHint(field);
            lines.push(...wrap(theme.fg("muted", hint)));
        }
        lines.push("");
        if (widget.kind === "text") {
            const textField = field;
            if (widget.isEditor && widget.control instanceof Editor) {
                lines.push(...widget.control.render(inner).map(pad));
            }
            else {
                lines.push(...widget.control.render(inner).map(pad));
            }
            const actions = this.singleTextActions(textField);
            if (actions.length > 0) {
                lines.push("");
                const rendered = actions.map((act, i) => {
                    const label = act === "skip"
                        ? this.skipLabel
                        : (this.options.finishLabel ?? "Finish");
                    const active = widget.actionFocus === i;
                    return active
                        ? theme.fg("accent", theme.bold(`[${label}]`))
                        : theme.fg("muted", `[${label}]`);
                });
                lines.push(...wrap(rendered.join("  ")));
            }
            if (error) {
                lines.push("", ...wrap(theme.fg("warning", error)));
            }
            const help = [
                textField.multiline
                    ? "Enter submit • Shift+Enter new line"
                    : "Enter submit",
                actions.length > 0 ? "Tab actions" : undefined,
                this.currentStepIndex > 0 ? "Shift+Tab back" : undefined,
                "Esc cancel",
            ]
                .filter(Boolean)
                .join(" • ");
            lines.push("", ...wrap(theme.fg("dim", help)), ...this.border.render(width));
            return lines;
        }
        if (widget.kind === "confirm") {
            if (!widget.list)
                this.rebuildSingleFieldWidget(key);
            this.singleListRow = lines.length;
            const listLines = widget.list?.render(width) ?? [];
            const split = this.singleSpacerAt(key);
            if (split !== undefined) {
                lines.push(...listLines.slice(0, split), "", ...listLines.slice(split));
            }
            else {
                lines.push(...listLines);
            }
            if (error) {
                lines.push("", ...wrap(theme.fg("warning", error)));
            }
            const help = [
                "↑↓/y/n choose",
                "Enter confirm",
                this.currentStepIndex > 0 ? "← back" : undefined,
                "Esc cancel",
            ]
                .filter(Boolean)
                .join(" • ");
            lines.push("", ...wrap(theme.fg("dim", help)), ...this.border.render(width));
            return lines;
        }
        // Select or multiselect single-field.
        const selField = field;
        if (!widget.list)
            this.rebuildSingleFieldWidget(key);
        this.singleListRow = lines.length;
        const listLines = widget.list?.render(width) ?? [];
        const split = this.singleSpacerAt(key);
        if (split !== undefined) {
            lines.push(...listLines.slice(0, split), "", ...listLines.slice(split));
        }
        else {
            lines.push(...listLines);
        }
        if (!widget.editingOther) {
            const selValue = widget.list?.getSelectedItem()?.value;
            const desc = selField.options[Number(selValue)]?.description?.trim();
            if (desc) {
                lines.push("", ...wrap(theme.fg("muted", desc)));
            }
        }
        else {
            const promptLabel = selField.otherPlaceholder ?? "Your answer:";
            lines.push("", pad(theme.fg("muted", promptLabel)));
            lines.push(...widget.otherEditor.render(inner).map(pad));
        }
        if (error) {
            lines.push("", ...wrap(theme.fg("warning", error)));
        }
        const help = widget.editingOther
            ? "Enter submit • Shift+Enter new line • Esc back"
            : [
                "↑↓ move",
                selField.kind === "multiselect" ? "Space toggle" : undefined,
                "Enter confirm",
                this.currentStepIndex > 0 ? "← back" : undefined,
                "Esc cancel",
            ]
                .filter(Boolean)
                .join(" • ");
        lines.push("", ...wrap(theme.fg("dim", help)), ...this.border.render(width));
        return lines;
    }
    renderMultiField(width, inner, headerLines, pad, wrap) {
        const theme = this.theme;
        const step = this.currentStep;
        const bodyLines = [];
        this.hitRegions = [];
        this.focusedRange = undefined;
        for (let i = 0; i < step.visibleFields.length; i++) {
            const key = step.visibleFields[i];
            const field = this.questionSet.fields[key];
            const draft = this.drafts.get(key);
            const widget = this.ensureWidget(key);
            const isFocused = i === this.focusIndex;
            const error = this.errors.get(key);
            if (i > 0)
                bodyLines.push("");
            const fieldStart = bodyLines.length;
            const fieldRegion = {
                startRow: fieldStart,
                endRow: fieldStart,
                kind: "field",
                fieldKey: key,
            };
            // Push outer field region before inner option/action regions so reverse
            // hit-testing always matches specific controls before the field container.
            this.hitRegions.push(fieldRegion);
            const marker = isFocused ? theme.fg("accent", "▸ ") : "  ";
            const badge = field.badge ? theme.fg("dim", ` [${field.badge}]`) : "";
            const optTag = !isFieldRequired(field)
                ? theme.fg("dim", " (optional)")
                : "";
            const skippedTag = draft.skipped ? theme.fg("muted", " · skipped") : "";
            const titleText = isFocused
                ? theme.fg("accent", theme.bold(field.prompt))
                : theme.bold(field.prompt);
            bodyLines.push(...wrap(`${marker}${titleText}${badge}${optTag}${skippedTag}`));
            if (field.description) {
                bodyLines.push(...wrap(`  ${theme.fg("muted", field.description)}`));
            }
            if (field.warning) {
                bodyLines.push(...wrap(`  ${theme.fg("warning", field.warning)}`));
            }
            const contentWidth = Math.max(1, inner - 2);
            const indent = (line) => `   ${line}`;
            if (widget.kind === "text") {
                const rendered = widget.control.render(contentWidth);
                bodyLines.push(...rendered.map(indent));
            }
            else if (widget.kind === "confirm") {
                const cf = field;
                const yesSelected = !draft.skipped && draft.confirmValue === true;
                const noSelected = !draft.skipped && draft.confirmValue === false;
                const yesChip = `${yesSelected ? "●" : "○"} ${cf.yesLabel ?? DEFAULT_YES_LABEL}`;
                const noChip = `${noSelected ? "●" : "○"} ${cf.noLabel ?? DEFAULT_NO_LABEL}`;
                const rowIdx = bodyLines.length;
                const styledYes = isFocused && widget.cursor === 0
                    ? theme.fg("accent", theme.bold(yesChip))
                    : yesSelected
                        ? theme.fg("accent", yesChip)
                        : yesChip;
                const styledNo = isFocused && widget.cursor === 1
                    ? theme.fg("accent", theme.bold(noChip))
                    : noSelected
                        ? theme.fg("accent", noChip)
                        : noChip;
                const skipPart = isFieldSkippable(cf, this.globalAllowSkip)
                    ? `   ${isFocused && widget.cursor === 2
                        ? theme.fg("accent", theme.bold(this.skipLabel))
                        : theme.fg("muted", this.skipLabel)}`
                    : "";
                bodyLines.push(truncateToWidth(indent(`${styledYes}   ${styledNo}${skipPart}`), width, ""));
                this.hitRegions.push({
                    startRow: rowIdx,
                    endRow: rowIdx,
                    kind: "confirmChoice",
                    fieldKey: key,
                    value: true,
                });
            }
            else {
                const selField = field;
                const rows = this.multiSelectRows(selField);
                if (selField.kind === "multiselect") {
                    bodyLines.push(...wrap(`  ${theme.fg("dim", this.multiSelectHint(selField))}`));
                }
                for (let r = 0; r < rows.length; r++) {
                    const row = rows[r];
                    const isActiveRow = isFocused && r === widget.cursor && !widget.editingOther;
                    const rowStart = bodyLines.length;
                    if (row.kind === "option") {
                        const opt = selField.options[row.index];
                        const glyph = selField.kind === "multiselect"
                            ? draft.selected.has(row.index)
                                ? "[x]"
                                : "[ ]"
                            : !draft.skipped &&
                                !draft.usingOther &&
                                draft.selected.has(row.index)
                                ? "●"
                                : "○";
                        const num = row.index < 9 ? `${row.index + 1}. ` : "   ";
                        const rec = opt.recommended
                            ? theme.fg("success", " · recommended")
                            : "";
                        const prefix = isActiveRow ? theme.fg("accent", "→ ") : "  ";
                        const label = isActiveRow
                            ? theme.fg("accent", `${num}${glyph} ${opt.label}`)
                            : `${num}${glyph} ${opt.label}`;
                        bodyLines.push(truncateToWidth(indent(`${prefix}${label}${rec}`), width, ""));
                        this.hitRegions.push({
                            startRow: rowStart,
                            endRow: rowStart,
                            kind: "option",
                            fieldKey: key,
                            optionIndex: row.index,
                        });
                    }
                    else if (row.kind === "other") {
                        const prefix = isActiveRow ? theme.fg("accent", "→ ") : "  ";
                        const preview = draft.usingOther && draft.text.trim()
                            ? theme.fg("dim", ` (${draft.text.trim().slice(0, 24)})`)
                            : "";
                        const rawLabel = `${selField.otherLabel ?? DEFAULT_OTHER_LABEL}${preview}`;
                        const label = isActiveRow
                            ? theme.fg("accent", rawLabel)
                            : theme.fg("muted", rawLabel);
                        bodyLines.push(truncateToWidth(indent(`${prefix}${label}`), width, ""));
                        this.hitRegions.push({
                            startRow: rowStart,
                            endRow: rowStart,
                            kind: "other",
                            fieldKey: key,
                        });
                    }
                    else {
                        const prefix = isActiveRow ? theme.fg("accent", "→ ") : "  ";
                        const label = isActiveRow
                            ? theme.fg("accent", this.skipLabel)
                            : theme.fg("muted", this.skipLabel);
                        bodyLines.push(truncateToWidth(indent(`${prefix}${label}`), width, ""));
                        this.hitRegions.push({
                            startRow: rowStart,
                            endRow: rowStart,
                            kind: "skip",
                            fieldKey: key,
                        });
                    }
                }
                // Show highlighted option description when focused on this field.
                if (isFocused && !widget.editingOther) {
                    const activeRow = rows[widget.cursor];
                    if (activeRow?.kind === "option") {
                        const desc = selField.options[activeRow.index]?.description?.trim();
                        if (desc) {
                            bodyLines.push(...wrap(`  ${theme.fg("muted", desc)}`));
                        }
                    }
                }
                if (widget.editingOther) {
                    const promptLabel = selField.otherPlaceholder ?? "Your answer:";
                    bodyLines.push(indent(theme.fg("muted", promptLabel)));
                    bodyLines.push(...widget.otherEditor.render(contentWidth).map(indent));
                }
            }
            if (error) {
                bodyLines.push(...wrap(`  ${theme.fg("warning", error)}`));
            }
            const fieldEnd = bodyLines.length - 1;
            fieldRegion.endRow = fieldEnd;
            if (isFocused) {
                this.focusedRange = { start: fieldStart, end: fieldEnd };
            }
        }
        // Step action bar at the bottom of the body.
        bodyLines.push("");
        const actionRow = bodyLines.length;
        const stepActions = this.getStepActions();
        const isLastStep = this.currentStepIndex + 1 >= this.visibleSteps.length;
        const buttons = stepActions.map((act, idx) => {
            const isFocusedBtn = this.focusIndex === step.visibleFields.length + idx;
            const label = act === "back"
                ? "← Back"
                : act === "next"
                    ? isLastStep
                        ? "Submit"
                        : "Next →"
                    : (this.options.finishLabel ?? "Finish");
            return isFocusedBtn
                ? theme.fg("accent", theme.bold(`[ ${label} ]`))
                : theme.fg("muted", `[ ${label} ]`);
        });
        bodyLines.push(pad(buttons.join("  ")));
        if (this.focusIndex >= step.visibleFields.length) {
            this.focusedRange = { start: actionRow, end: actionRow };
        }
        for (const act of stepActions) {
            this.hitRegions.push({
                startRow: actionRow,
                endRow: actionRow,
                kind: "stepAction",
                action: act,
            });
        }
        const help = [
            "Tab/Shift+Tab switch field",
            "Enter next/submit",
            "Ctrl+Enter submit",
            "Esc cancel",
        ].join(" • ");
        const footerLines = [
            "",
            ...wrap(theme.fg("dim", help)),
            ...this.border.render(width),
        ];
        // Compute vertical viewport slice so panel respects 80% terminal height.
        const termRows = this.tui.terminal?.rows ?? 40;
        const maxTotalRows = Math.max(10, Math.floor(termRows * 0.8));
        const chromeRows = headerLines.length + 1 + footerLines.length;
        const availableBody = Math.max(4, maxTotalRows - chromeRows);
        if (bodyLines.length <= availableBody) {
            this.scrollOffset = 0;
            this.bodyStartRow = headerLines.length + 1;
            return [...headerLines, "", ...bodyLines, ...footerLines];
        }
        // Auto-scroll to keep the focused field within the viewport.
        const viewport = Math.max(2, availableBody - 2);
        if (this.focusedRange) {
            if (this.focusedRange.start < this.scrollOffset) {
                this.scrollOffset = this.focusedRange.start;
            }
            else if (this.focusedRange.end >= this.scrollOffset + viewport) {
                this.scrollOffset = Math.max(0, Math.min(this.focusedRange.start, this.focusedRange.end - viewport + 1));
            }
        }
        const maxScroll = Math.max(0, bodyLines.length - viewport);
        this.scrollOffset = Math.max(0, Math.min(this.scrollOffset, maxScroll));
        const visibleSlice = bodyLines.slice(this.scrollOffset, this.scrollOffset + viewport);
        const topHint = this.scrollOffset > 0
            ? pad(theme.fg("dim", `↑ ${this.scrollOffset} more above`))
            : "";
        const remainingBelow = Math.max(0, bodyLines.length - (this.scrollOffset + viewport));
        const bottomHint = remainingBelow > 0
            ? pad(theme.fg("dim", `↓ ${remainingBelow} more below`))
            : "";
        const out = [...headerLines, ""];
        if (topHint)
            out.push(topHint);
        this.bodyStartRow = out.length;
        out.push(...visibleSlice);
        if (bottomHint)
            out.push(bottomHint);
        out.push(...footerLines);
        return out;
    }
    multiSelectHint(field) {
        const parts = ["Select all that apply"];
        if (field.minSelections !== undefined &&
            field.maxSelections !== undefined) {
            parts.push(`(${field.minSelections}–${field.maxSelections})`);
        }
        else if (field.minSelections !== undefined && field.minSelections > 0) {
            parts.push(`(at least ${field.minSelections})`);
        }
        else if (field.maxSelections !== undefined) {
            parts.push(`(at most ${field.maxSelections})`);
        }
        return parts.join(" ");
    }
}

import { DynamicBorder } from "@earendil-works/pi-coding-agent";
import { Editor, Key, matchesKey, SelectList, wrapTextWithAnsi, } from "@earendil-works/pi-tui";
import { allowsCustom, DEFAULT_SKIP_ANSWER, joinAnswers, skipLabel, } from "./questions.js";
const OTHER = "__other__";
const SKIP = "__skip__";
/**
 * Asks questions one at a time with Pi's own SelectList: ↑↓/Enter to pick (or
 * click), Space to tick multi-select options (Enter confirms the ticked ones,
 * or picks the highlighted one when none are ticked), "Type something." for a
 * custom answer (kept alongside ticked
 * options), "Skip" to defer to the agent, ← (or Shift+Tab) to revisit the
 * previous question with its selection restored. Answering the last question
 * calls `done(answers)`; Esc calls `done(undefined)`.
 */
export class QuestionPanel {
    tui;
    theme;
    questions;
    options;
    done;
    border;
    editor;
    answers = [];
    /** Per question: selection to restore when the user revisits it. */
    saved = new Map();
    checked = new Set();
    customText;
    list;
    index = 0;
    editing = false;
    finished = false;
    hasFocus = false;
    /** Row of the first list line in the last render, for mouse hit-testing. */
    listRow = 0;
    constructor(tui, theme, questions, options, done) {
        if (questions.length === 0) {
            throw new Error("QuestionPanel needs at least one question.");
        }
        this.tui = tui;
        this.theme = theme;
        this.questions = questions;
        this.options = options;
        this.done = done;
        this.border = new DynamicBorder((s) => theme.fg("accent", s));
        this.editor = new Editor(tui, {
            borderColor: (s) => theme.fg("accent", s),
            selectList: this.listTheme(),
        });
        this.editor.onSubmit = (value) => {
            const text = value.trim();
            this.setEditing(false);
            this.customText = text || undefined;
            // Keep ticked options alongside the typed answer.
            const answer = this.question.multiSelect
                ? joinAnswers([...this.checkedLabels(), text], this.options)
                : text;
            this.answer(answer || this.skipAnswer);
        };
        this.buildList();
    }
    /** Focusable: forward focus to the inline editor so IME cursors line up. */
    get focused() {
        return this.hasFocus;
    }
    set focused(value) {
        this.hasFocus = value;
        this.editor.focused = value && this.editing;
    }
    /** Cancel from outside, e.g. when the delegation signal aborts. */
    cancel() {
        this.finish(undefined);
    }
    get question() {
        return this.questions[this.index];
    }
    get skipAnswer() {
        return this.options.skipAnswer ?? DEFAULT_SKIP_ANSWER;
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
    setEditing(editing, text = "") {
        this.editing = editing;
        this.editor.setText(text);
        this.editor.focused = editing && this.hasFocus;
    }
    buildList(cursor) {
        const question = this.question;
        const items = question.options.map((option, i) => {
            const box = question.multiSelect
                ? this.checked.has(i)
                    ? "[x] "
                    : "[ ] "
                : "";
            // Tag inline rather than via SelectList's description column, which
            // squeezes the label into a 32-column primary column. Descriptions are
            // rendered wrapped below the list for the highlighted option instead.
            const tag = option.recommended
                ? this.theme.fg("success", " · recommended")
                : "";
            return { value: String(i), label: `${box}${option.label}${tag}` };
        });
        if (allowsCustom(question)) {
            items.push({
                value: OTHER,
                label: this.theme.fg("muted", "Type something."),
            });
        }
        items.push({
            value: SKIP,
            label: this.theme.fg("muted", skipLabel(this.options)),
        });
        // Show every item so lines map 1:1 to items (agents ask a handful of options).
        this.list = new SelectList(items, items.length, this.listTheme());
        this.list.onSelect = (item) => this.select(item.value);
        this.list.onCancel = () => this.finish(undefined);
        const recommended = question.options.findIndex((option) => option.recommended);
        this.list.setSelectedIndex(cursor ?? Math.max(0, recommended));
    }
    select(value) {
        if (value === OTHER) {
            // Prefill with the earlier custom answer when the user came back here.
            this.setEditing(true, this.customText ?? "");
            this.tui.requestRender();
            return;
        }
        if (value === SKIP) {
            this.answer(this.skipAnswer);
            return;
        }
        const picked = Number(value);
        if (this.question.multiSelect) {
            // Enter confirms the ticked options; with nothing ticked it picks the
            // highlighted one. Never re-adds an option the user just unticked.
            if (this.checked.size === 0)
                this.checked.add(picked);
            this.answer(joinAnswers(this.checkedLabels(), this.options));
            return;
        }
        this.answer(this.question.options[picked]?.label ?? "");
    }
    checkedLabels() {
        return [...this.checked]
            .sort((a, b) => a - b)
            .map((i) => this.question.options[i]?.label ?? "");
    }
    /** Item index under the cursor (options, then Type something, then Skip). */
    cursorIndex() {
        const value = this.list.getSelectedItem()?.value;
        const count = this.question.options.length;
        if (value === OTHER)
            return count;
        if (value === SKIP)
            return count + (allowsCustom(this.question) ? 1 : 0);
        return Number(value) || 0;
    }
    saveCurrent() {
        this.saved.set(this.index, {
            checked: new Set(this.checked),
            cursor: this.cursorIndex(),
            customText: this.customText,
        });
    }
    /** Show question `index`, restoring whatever was picked there before. */
    show(index) {
        this.index = index;
        const state = this.saved.get(index);
        this.checked = new Set(state?.checked);
        this.customText = state?.customText;
        this.buildList(state?.cursor);
        this.tui.requestRender();
    }
    answer(answer) {
        this.saveCurrent();
        this.answers.splice(this.index);
        this.answers.push({ id: this.question.id, answer });
        if (this.index + 1 >= this.questions.length) {
            this.finish(this.answers);
            return;
        }
        this.show(this.index + 1);
    }
    /** Return to the previous question with its earlier selection restored. */
    back() {
        if (this.index === 0)
            return;
        this.saveCurrent();
        this.answers.splice(this.index - 1);
        this.show(this.index - 1);
    }
    finish(answers) {
        if (this.finished)
            return;
        this.finished = true;
        this.done(answers);
    }
    handleInput(data) {
        if (this.finished)
            return;
        if (this.editing) {
            if (matchesKey(data, Key.escape)) {
                this.setEditing(false);
            }
            else {
                this.editor.handleInput(data);
            }
            this.tui.requestRender();
            return;
        }
        const selected = this.list.getSelectedItem();
        const optionIndex = Number(selected?.value);
        if (matchesKey(data, Key.left) || matchesKey(data, Key.shift("tab"))) {
            this.back();
        }
        else if (matchesKey(data, Key.space) &&
            this.question.multiSelect &&
            Number.isInteger(optionIndex)) {
            if (this.checked.has(optionIndex))
                this.checked.delete(optionIndex);
            else
                this.checked.add(optionIndex);
            this.buildList(optionIndex);
        }
        else {
            this.list.handleInput(data);
        }
        this.tui.requestRender();
    }
    /** Forward clicks and wheel events to the list, skipping the spacer row. */
    handleMouse(event) {
        if (this.finished || this.editing)
            return undefined;
        if (event.type === "wheel")
            return this.list.handleMouse(event);
        const split = this.question.options.length;
        const row = event.y - this.listRow;
        if (row < 0 || (split > 0 && row === split))
            return undefined;
        const listY = split > 0 && row > split ? row - 1 : row;
        return this.list.handleMouse({ ...event, y: listY });
    }
    invalidate() {
        this.border.invalidate();
        this.list.invalidate();
        this.editor.invalidate?.();
    }
    render(width) {
        const theme = this.theme;
        const inner = Math.max(1, width - 2);
        const pad = (line) => ` ${line}`;
        const wrap = (text) => wrapTextWithAnsi(text, inner).map(pad);
        const question = this.question;
        const counter = this.questions.length > 1
            ? theme.fg("dim", ` · Question ${this.index + 1} of ${this.questions.length}`)
            : "";
        const header = question.header
            ? theme.fg("muted", ` · ${question.header}`)
            : "";
        const title = theme.fg("accent", theme.bold(`${this.options.agentName} asks`));
        const lines = [
            ...this.border.render(width),
            ...wrap(`${title}${header}${counter}`),
            "",
            ...wrap(theme.bold(question.question)),
        ];
        if (question.warning)
            lines.push(...wrap(theme.fg("warning", question.warning)));
        if (question.multiSelect) {
            lines.push(pad(theme.fg("muted", "Select all that apply")));
        }
        lines.push("");
        this.listRow = lines.length;
        const listLines = this.list.render(width);
        // Blank line between real options and the Type something / Skip actions.
        const split = question.options.length;
        if (split > 0) {
            lines.push(...listLines.slice(0, split), "", ...listLines.slice(split));
        }
        else {
            lines.push(...listLines);
        }
        // Show the highlighted option's description in full, wrapped.
        const value = this.list.getSelectedItem()?.value;
        const description = value === OTHER || value === SKIP
            ? undefined
            : question.options[Number(value)]?.description?.trim();
        if (description)
            lines.push("", ...wrap(theme.fg("muted", description)));
        if (this.editing) {
            lines.push("", pad(theme.fg("muted", "Your answer:")));
            lines.push(...this.editor.render(inner).map(pad));
        }
        const help = this.editing
            ? "Enter submit • Esc back"
            : [
                "↑↓ move",
                question.multiSelect ? "Space toggle" : undefined,
                "Enter confirm",
                this.index > 0 ? "← back" : undefined,
                "Esc cancel",
            ]
                .filter(Boolean)
                .join(" • ");
        lines.push("", ...wrap(theme.fg("dim", help)), ...this.border.render(width));
        return lines;
    }
}

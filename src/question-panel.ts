import { DynamicBorder, type Theme } from "@earendil-works/pi-coding-agent";
import {
  type Component,
  Editor,
  type Focusable,
  Key,
  matchesKey,
  type SelectItem,
  SelectList,
  type TUI,
  type TuiMouseEvent,
  type TuiMouseEventResult,
  wrapTextWithAnsi,
} from "@earendil-works/pi-tui";
import {
  allowsCustom,
  DEFAULT_SKIP_ANSWER,
  joinAnswers,
  type Question,
  type QuestionAnswer,
  type QuestionUiOptions,
  skipLabel,
} from "./questions.ts";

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
export class QuestionPanel implements Component, Focusable {
  private readonly tui: TUI;
  private readonly theme: Theme;
  private readonly questions: Question[];
  private readonly options: QuestionUiOptions;
  private readonly done: (answers: QuestionAnswer[] | undefined) => void;
  private readonly border: DynamicBorder;
  private readonly editor: Editor;
  private readonly answers: QuestionAnswer[] = [];
  /** Per question: selection to restore when the user revisits it. */
  private readonly saved = new Map<
    number,
    { checked: Set<number>; cursor: number; customText?: string }
  >();
  private checked = new Set<number>();
  private customText: string | undefined;
  private list!: SelectList;
  private index = 0;
  private editing = false;
  private finished = false;
  private hasFocus = false;
  /** Row of the first list line in the last render, for mouse hit-testing. */
  private listRow = 0;

  constructor(
    tui: TUI,
    theme: Theme,
    questions: Question[],
    options: QuestionUiOptions,
    done: (answers: QuestionAnswer[] | undefined) => void,
  ) {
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
  get focused(): boolean {
    return this.hasFocus;
  }

  set focused(value: boolean) {
    this.hasFocus = value;
    this.editor.focused = value && this.editing;
  }

  /** Cancel from outside, e.g. when the delegation signal aborts. */
  cancel(): void {
    this.finish(undefined);
  }

  private get question(): Question {
    return this.questions[this.index] as Question;
  }

  private get skipAnswer(): string {
    return this.options.skipAnswer ?? DEFAULT_SKIP_ANSWER;
  }

  private listTheme() {
    const theme = this.theme;
    return {
      selectedPrefix: (t: string) => theme.fg("accent", t),
      selectedText: (t: string) => theme.fg("accent", t),
      description: (t: string) => theme.fg("muted", t),
      scrollInfo: (t: string) => theme.fg("dim", t),
      noMatch: (t: string) => theme.fg("warning", t),
    };
  }

  private setEditing(editing: boolean, text = ""): void {
    this.editing = editing;
    this.editor.setText(text);
    this.editor.focused = editing && this.hasFocus;
  }

  private buildList(cursor?: number): void {
    const question = this.question;
    const items: SelectItem[] = question.options.map((option, i) => {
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
    const recommended = question.options.findIndex(
      (option) => option.recommended,
    );
    this.list.setSelectedIndex(cursor ?? Math.max(0, recommended));
  }

  private select(value: string): void {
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
      if (this.checked.size === 0) this.checked.add(picked);
      this.answer(joinAnswers(this.checkedLabels(), this.options));
      return;
    }
    this.answer(this.question.options[picked]?.label ?? "");
  }

  private checkedLabels(): string[] {
    return [...this.checked]
      .sort((a, b) => a - b)
      .map((i) => this.question.options[i]?.label ?? "");
  }

  /** Item index under the cursor (options, then Type something, then Skip). */
  private cursorIndex(): number {
    const value = this.list.getSelectedItem()?.value;
    const count = this.question.options.length;
    if (value === OTHER) return count;
    if (value === SKIP) return count + (allowsCustom(this.question) ? 1 : 0);
    return Number(value) || 0;
  }

  private saveCurrent(): void {
    this.saved.set(this.index, {
      checked: new Set(this.checked),
      cursor: this.cursorIndex(),
      customText: this.customText,
    });
  }

  /** Show question `index`, restoring whatever was picked there before. */
  private show(index: number): void {
    this.index = index;
    const state = this.saved.get(index);
    this.checked = new Set(state?.checked);
    this.customText = state?.customText;
    this.buildList(state?.cursor);
    this.tui.requestRender();
  }

  private answer(answer: string): void {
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
  private back(): void {
    if (this.index === 0) return;
    this.saveCurrent();
    this.answers.splice(this.index - 1);
    this.show(this.index - 1);
  }

  private finish(answers: QuestionAnswer[] | undefined): void {
    if (this.finished) return;
    this.finished = true;
    this.done(answers);
  }

  handleInput(data: string): void {
    if (this.finished) return;
    if (this.editing) {
      if (matchesKey(data, Key.escape)) {
        this.setEditing(false);
      } else {
        this.editor.handleInput(data);
      }
      this.tui.requestRender();
      return;
    }
    const selected = this.list.getSelectedItem();
    const optionIndex = Number(selected?.value);
    if (matchesKey(data, Key.left) || matchesKey(data, Key.shift("tab"))) {
      this.back();
    } else if (
      matchesKey(data, Key.space) &&
      this.question.multiSelect &&
      Number.isInteger(optionIndex)
    ) {
      if (this.checked.has(optionIndex)) this.checked.delete(optionIndex);
      else this.checked.add(optionIndex);
      this.buildList(optionIndex);
    } else {
      this.list.handleInput(data);
    }
    this.tui.requestRender();
  }

  /** Forward clicks and wheel events to the list, skipping the spacer row. */
  handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
    if (this.finished || this.editing) return undefined;
    if (event.type === "wheel") return this.list.handleMouse(event);
    const split = this.question.options.length;
    const row = event.y - this.listRow;
    if (row < 0 || (split > 0 && row === split)) return undefined;
    const listY = split > 0 && row > split ? row - 1 : row;
    return this.list.handleMouse({ ...event, y: listY });
  }

  invalidate(): void {
    this.border.invalidate();
    this.list.invalidate();
    this.editor.invalidate?.();
  }

  render(width: number): string[] {
    const theme = this.theme;
    const inner = Math.max(1, width - 2);
    const pad = (line: string) => ` ${line}`;
    const wrap = (text: string) => wrapTextWithAnsi(text, inner).map(pad);
    const question = this.question;
    const counter =
      this.questions.length > 1
        ? theme.fg(
            "dim",
            ` · Question ${this.index + 1} of ${this.questions.length}`,
          )
        : "";
    const header = question.header
      ? theme.fg("muted", ` · ${question.header}`)
      : "";
    const title = theme.fg(
      "accent",
      theme.bold(`${this.options.agentName} asks`),
    );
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
    } else {
      lines.push(...listLines);
    }
    // Show the highlighted option's description in full, wrapped.
    const value = this.list.getSelectedItem()?.value;
    const description =
      value === OTHER || value === SKIP
        ? undefined
        : question.options[Number(value)]?.description?.trim();
    if (description) lines.push("", ...wrap(theme.fg("muted", description)));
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
    lines.push(
      "",
      ...wrap(theme.fg("dim", help)),
      ...this.border.render(width),
    );
    return lines;
  }
}

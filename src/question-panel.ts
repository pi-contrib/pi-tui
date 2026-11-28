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
  allowsSkip,
  choiceAnswer,
  finishAnswers,
  type Question,
  type QuestionAnswer,
  type QuestionUiOptions,
  skipAnswer,
  skipLabel,
} from "./questions.ts";

const OTHER = "__other__";
const SKIP = "__skip__";
const FINISH = "__finish__";

type Mode = "list" | "edit" | "confirm";

/**
 * Asks questions one at a time with Pi's own SelectList:
 *
 * - ↑↓ or 1-9 move the highlight (or click); only Enter answers.
 * - Space ticks multi-select options; Enter confirms the ticked ones, or picks
 *   the highlighted one when none are ticked.
 * - "Type something." opens an inline editor (Shift+Enter for a new line); the
 *   text is passed on exactly as typed, kept alongside ticked options. A
 *   question without options opens straight into the editor.
 * - "Skip" defers to the agent; the optional finish action ends all remaining
 *   questions at once.
 * - ← (or Shift+Tab) revisits the previous question with its selection and
 *   draft restored.
 *
 * Answering the last question calls `done(answers)`; Esc calls
 * `done(undefined)`, after a confirmation when `confirmCancel` is set.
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
  /** Per question: selection and draft to restore when the user revisits it. */
  private readonly saved = new Map<
    number,
    { checked: Set<number>; cursor: number; customText?: string }
  >();
  private checked = new Set<number>();
  /** Typed answer or unsent draft for the current question. */
  private customText: string | undefined;
  private list!: SelectList;
  private itemValues: string[] = [];
  private index = 0;
  private mode: Mode = "list";
  private notice: string | undefined;
  /** Editor text just before the key that submitted it (onSubmit trims). */
  private draftBeforeKey = "";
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
    this.editor.onSubmit = () => this.submitCustom(this.draftBeforeKey);
    this.show(0);
  }

  /** Focusable: forward focus to the inline editor so IME cursors line up. */
  get focused(): boolean {
    return this.hasFocus;
  }

  set focused(value: boolean) {
    this.hasFocus = value;
    this.editor.focused = value && this.mode === "edit";
  }

  /** Cancel from outside, e.g. when the delegation signal aborts. */
  cancel(): void {
    this.finish(undefined);
  }

  private get question(): Question {
    return this.questions[this.index] as Question;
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

  private setMode(mode: Mode): void {
    if (mode === "edit") this.editor.setText(this.customText ?? "");
    this.mode = mode;
    this.notice = undefined;
    this.editor.focused = mode === "edit" && this.hasFocus;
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
      const number = i < 9 ? `${i + 1}. ` : "   ";
      return {
        value: String(i),
        label: `${number}${box}${option.label}${tag}`,
      };
    });
    const action = (value: string, label: string) =>
      items.push({ value, label: this.theme.fg("muted", label) });
    if (allowsCustom(question)) action(OTHER, "Type something.");
    if (allowsSkip(question)) action(SKIP, skipLabel(this.options));
    if (this.options.finishLabel) action(FINISH, this.options.finishLabel);
    this.itemValues = items.map((item) => item.value);
    // Show every item so lines map 1:1 to items (agents ask a handful of options).
    this.list = new SelectList(items, items.length, this.listTheme());
    this.list.onSelect = (item) => this.select(item.value);
    this.list.onCancel = () => this.requestCancel();
    const recommended = question.options.findIndex(
      (option) => option.recommended,
    );
    this.list.setSelectedIndex(cursor ?? Math.max(0, recommended));
  }

  private requestCancel(): void {
    if (this.options.confirmCancel) {
      this.setMode("confirm");
      this.tui.requestRender();
      return;
    }
    this.finish(undefined);
  }

  private select(value: string): void {
    const question = this.question;
    if (value === OTHER) {
      // Prefill with the earlier answer or draft when the user came back here.
      this.setMode("edit");
      this.tui.requestRender();
      return;
    }
    if (value === SKIP) {
      this.answer(skipAnswer(question.id, this.options));
      return;
    }
    if (value === FINISH) {
      this.saveCurrent();
      this.answers.splice(this.index);
      this.answers.push(
        ...finishAnswers(this.questions.slice(this.index), this.options),
      );
      this.finish(this.answers);
      return;
    }
    const picked = Number(value);
    if (question.multiSelect) {
      // Enter confirms the ticked options; with nothing ticked it picks the
      // highlighted one. Never re-adds an option the user just unticked.
      if (this.checked.size === 0) this.checked.add(picked);
      this.answer(
        choiceAnswer(
          question.id,
          this.checkedLabels(),
          undefined,
          this.options,
        ),
      );
      return;
    }
    const label = question.options[picked]?.label ?? "";
    this.answer(choiceAnswer(question.id, [label], undefined, this.options));
  }

  private submitCustom(text: string): void {
    const question = this.question;
    const ticked = question.multiSelect ? this.checkedLabels() : [];
    if (!text.trim() && ticked.length === 0) {
      this.notice = "Type an answer, or press Esc to go back.";
      this.tui.requestRender();
      return;
    }
    this.customText = text.trim() ? text : undefined;
    this.setMode("list");
    this.answer(choiceAnswer(question.id, ticked, text, this.options));
  }

  private checkedLabels(): string[] {
    return [...this.checked]
      .sort((a, b) => a - b)
      .map((i) => this.question.options[i]?.label ?? "");
  }

  /** Item index under the cursor (options, then the actions). */
  private cursorIndex(): number {
    const value = this.list.getSelectedItem()?.value;
    return Math.max(
      0,
      value === undefined ? 0 : this.itemValues.indexOf(value),
    );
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
    // A free-text question has nothing to pick: go straight to the editor.
    this.setMode(this.question.options.length === 0 ? "edit" : "list");
    this.tui.requestRender();
  }

  private answer(answer: QuestionAnswer): void {
    this.saveCurrent();
    this.answers.splice(this.index);
    this.answers.push(answer);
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
    if (this.mode === "confirm") {
      if (matchesKey(data, Key.enter)) this.finish(undefined);
      else if (matchesKey(data, Key.escape)) this.setMode("list");
      this.tui.requestRender();
      return;
    }
    if (this.mode === "edit") {
      if (matchesKey(data, Key.escape)) {
        // Keep the draft so returning to "Type something." restores it.
        this.customText = this.editor.getExpandedText() || undefined;
        this.setMode("list");
        this.list.setSelectedIndex(Math.max(0, this.itemValues.indexOf(OTHER)));
      } else {
        this.notice = undefined;
        this.draftBeforeKey = this.editor.getExpandedText();
        this.editor.handleInput(data);
      }
      this.tui.requestRender();
      return;
    }
    const selected = this.list.getSelectedItem();
    const optionIndex = Number(selected?.value);
    if (matchesKey(data, Key.left) || matchesKey(data, Key.shift("tab"))) {
      this.back();
    } else if (/^[1-9]$/.test(data)) {
      // Digits move the highlight only; Enter is the only way to answer.
      const target = Number(data) - 1;
      if (target < this.question.options.length) {
        this.list.setSelectedIndex(target);
      }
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
    if (this.finished || this.mode !== "list") return undefined;
    if (event.type === "wheel") return this.list.handleMouse(event);
    const split = this.spacerAt();
    const row = event.y - this.listRow;
    if (row < 0 || row === split) return undefined;
    const listY = split !== undefined && row > split ? row - 1 : row;
    return this.list.handleMouse({ ...event, y: listY });
  }

  /** Row of the blank line between options and actions, if there is one. */
  private spacerAt(): number | undefined {
    const options = this.question.options.length;
    return options > 0 && this.itemValues.length > options
      ? options
      : undefined;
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
    if (question.context) {
      lines.push(...wrap(theme.fg("muted", question.context)));
    }
    if (question.warning) {
      lines.push(...wrap(theme.fg("warning", question.warning)));
    }
    if (question.multiSelect) {
      lines.push(pad(theme.fg("muted", "Select all that apply")));
    }
    lines.push("");

    if (this.mode === "confirm") {
      lines.push(
        ...wrap(
          theme.fg(
            "warning",
            `Stop answering? Nothing will be sent to ${this.options.agentName}.`,
          ),
        ),
        "",
        ...wrap(theme.fg("dim", "Enter stop • Esc keep answering")),
        ...this.border.render(width),
      );
      return lines;
    }

    this.listRow = lines.length;
    const listLines = this.list.render(width);
    // Blank line between real options and the Type something / Skip actions.
    const split = this.spacerAt();
    if (split !== undefined) {
      lines.push(...listLines.slice(0, split), "", ...listLines.slice(split));
    } else {
      lines.push(...listLines);
    }
    // Show the highlighted option's description in full, wrapped.
    const value = this.list.getSelectedItem()?.value;
    const description = question.options[Number(value)]?.description?.trim();
    if (description && this.mode === "list") {
      lines.push("", ...wrap(theme.fg("muted", description)));
    }
    if (this.mode === "edit") {
      lines.push("", pad(theme.fg("muted", "Your answer:")));
      lines.push(...this.editor.render(inner).map(pad));
      if (this.notice) lines.push(...wrap(theme.fg("warning", this.notice)));
    }
    const help =
      this.mode === "edit"
        ? "Enter submit • Shift+Enter new line • Esc back"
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

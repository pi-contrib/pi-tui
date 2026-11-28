import { type Theme } from "@earendil-works/pi-coding-agent";
import { type Component, type Focusable, type TUI, type TuiMouseEvent, type TuiMouseEventResult } from "@earendil-works/pi-tui";
import { type Question, type QuestionAnswer, type QuestionUiOptions } from "./questions.ts";
/**
 * Asks questions one at a time with Pi's own SelectList: ↑↓/Enter to pick (or
 * click), Space to tick multi-select options (Enter confirms the ticked ones,
 * or picks the highlighted one when none are ticked), "Type something." for a
 * custom answer (kept alongside ticked
 * options), "Skip" to defer to the agent, ← (or Shift+Tab) to revisit the
 * previous question with its selection restored. Answering the last question
 * calls `done(answers)`; Esc calls `done(undefined)`.
 */
export declare class QuestionPanel implements Component, Focusable {
    private readonly tui;
    private readonly theme;
    private readonly questions;
    private readonly options;
    private readonly done;
    private readonly border;
    private readonly editor;
    private readonly answers;
    /** Per question: selection to restore when the user revisits it. */
    private readonly saved;
    private checked;
    private customText;
    private list;
    private index;
    private editing;
    private finished;
    private hasFocus;
    /** Row of the first list line in the last render, for mouse hit-testing. */
    private listRow;
    constructor(tui: TUI, theme: Theme, questions: Question[], options: QuestionUiOptions, done: (answers: QuestionAnswer[] | undefined) => void);
    /** Focusable: forward focus to the inline editor so IME cursors line up. */
    get focused(): boolean;
    set focused(value: boolean);
    /** Cancel from outside, e.g. when the delegation signal aborts. */
    cancel(): void;
    private get question();
    private get skipAnswer();
    private listTheme;
    private setEditing;
    private buildList;
    private select;
    private checkedLabels;
    /** Item index under the cursor (options, then Type something, then Skip). */
    private cursorIndex;
    private saveCurrent;
    /** Show question `index`, restoring whatever was picked there before. */
    private show;
    private answer;
    /** Return to the previous question with its earlier selection restored. */
    private back;
    private finish;
    handleInput(data: string): void;
    /** Forward clicks and wheel events to the list, skipping the spacer row. */
    handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined;
    invalidate(): void;
    render(width: number): string[];
}

import { type Theme } from "@earendil-works/pi-coding-agent";
import { type Component, type Focusable, type TUI, type TuiMouseEvent, type TuiMouseEventResult } from "@earendil-works/pi-tui";
import { type Question, type QuestionAnswer, type QuestionUiOptions } from "./questions.ts";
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
export declare class QuestionPanel implements Component, Focusable {
    private readonly tui;
    private readonly theme;
    private readonly questions;
    private readonly options;
    private readonly done;
    private readonly border;
    private readonly editor;
    private readonly answers;
    /** Per question: selection and draft to restore when the user revisits it. */
    private readonly saved;
    private checked;
    /** Typed answer or unsent draft for the current question. */
    private customText;
    private list;
    private itemValues;
    private index;
    private mode;
    private notice;
    /** Editor text just before the key that submitted it (onSubmit trims). */
    private draftBeforeKey;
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
    private listTheme;
    private setMode;
    private buildList;
    private requestCancel;
    private select;
    private submitCustom;
    private checkedLabels;
    /** Item index under the cursor (options, then the actions). */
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
    /** Row of the blank line between options and actions, if there is one. */
    private spacerAt;
    invalidate(): void;
    render(width: number): string[];
}

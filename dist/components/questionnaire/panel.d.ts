import { type Theme } from "@earendil-works/pi-coding-agent";
import { type Component, type Focusable, type TUI, type TuiMouseEvent, type TuiMouseEventResult } from "@earendil-works/pi-tui";
import type { FieldMeta, QuestionSchema, QuestionSet } from "./schema.ts";
import { type AskLayout, type StepInput } from "./state.ts";
export type ConfirmCancelConfig = boolean | {
    readonly title?: string;
    readonly message?: string;
};
export type AskPanelOptions = {
    readonly layout?: AskLayout;
    readonly steps?: readonly StepInput[];
    readonly title?: string;
    readonly description?: string;
    readonly allowSkip?: boolean;
    readonly skipLabel?: string;
    readonly finishLabel?: string;
    readonly confirmCancel?: ConfirmCancelConfig;
    readonly initialValues?: Readonly<Record<string, unknown>>;
};
export type AskPanelOutcome = {
    status: "completed" | "finished";
    values: Record<string, unknown>;
    meta: Record<string, FieldMeta>;
} | {
    status: "cancelled";
    reason: "user" | "aborted";
};
/**
 * Interactive Pi TUI component supporting `"sequential"`, `"wizard"`, and
 * `"form"` layouts with single- and multi-field steps, live `when` visibility,
 * inline validation, masked secret inputs, viewport scrolling, and mouse input.
 */
export declare class AskPanel implements Component, Focusable {
    private readonly tui;
    private readonly theme;
    private readonly questionSet;
    private readonly options;
    private readonly layout;
    private readonly allSteps;
    private readonly done;
    private readonly border;
    private readonly drafts;
    private readonly widgets;
    private readonly errors;
    private readonly visitedSteps;
    private visibleSteps;
    private currentStepIndex;
    /** Index within current step: 0..fields-1 are fields, fields.. are step action buttons (multi-field mode). */
    private focusIndex;
    private mode;
    private finished;
    private hasFocus;
    /** Viewport scroll offset (in body lines) for multi-field screens. */
    private scrollOffset;
    /** First rendered row of the scrollable body (or single-field list) in the last render. */
    private bodyStartRow;
    private singleListRow;
    private hitRegions;
    private focusedRange;
    constructor(tui: TUI, theme: Theme, questionSet: QuestionSet<QuestionSchema>, options: AskPanelOptions, done: (outcome: AskPanelOutcome) => void);
    get focused(): boolean;
    set focused(value: boolean);
    /** Cancel from outside, e.g. when an AbortSignal fires. */
    cancel(reason?: "user" | "aborted"): void;
    private get globalAllowSkip();
    private get skipLabel();
    private get currentStep();
    private get isMultiFieldStep();
    private getStepActions;
    private listTheme;
    private recomputeVisibility;
    private enterStep;
    private ensureWidget;
    private createTextWidget;
    private defaultSelectCursor;
    private rebuildSingleFieldWidget;
    private syncChildFocus;
    private onDraftMutated;
    private handleSingleSelectAction;
    private handleSingleConfirmAction;
    private submitOtherEditor;
    private onFieldSubmit;
    private validateAndAdvanceSingle;
    private advanceFocusOrSubmitStep;
    private validateAndSubmitMultiStep;
    private advanceStep;
    private goBackStep;
    private finishEarly;
    private currentSnapshot;
    private requestCancel;
    private complete;
    handleInput(data: string): void;
    private handleSingleFieldInput;
    private singleTextActions;
    private handleMultiFieldInput;
    private applyMultiConfirmCursor;
    private syncActiveEditorText;
    private multiSelectRows;
    handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined;
    private singleSpacerAt;
    invalidate(): void;
    render(width: number): string[];
    private renderHeader;
    private renderSingleField;
    private renderMultiField;
    private multiSelectHint;
}

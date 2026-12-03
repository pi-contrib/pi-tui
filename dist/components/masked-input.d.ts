import { type Component, type Focusable } from "@earendil-works/pi-tui";
export type MaskedInputOptions = {
    prompt?: string;
    placeholder?: string;
    placeholderStyle?: (text: string) => string;
    maskChar?: string;
};
/**
 * Single-line text input that masks every grapheme with `•` in `render()`,
 * so secret values never appear on screen while preserving full cursor editing
 * and bracketed paste support.
 */
export declare class MaskedInput implements Component, Focusable {
    private graphemes;
    private cursor;
    private readonly prompt;
    private readonly placeholder;
    private readonly placeholderStyle;
    private readonly maskChar;
    private pasteBuffer;
    private isInPaste;
    focused: boolean;
    onSubmit?: (value: string) => void;
    onEscape?: () => void;
    onChange?: (value: string) => void;
    constructor(options?: MaskedInputOptions);
    getValue(): string;
    setValue(value: string): void;
    invalidate(): void;
    handleInput(data: string): void;
    private insertText;
    render(width: number): string[];
}

import { CURSOR_MARKER, decodeKittyPrintable, Key, matchesKey, renderFakeCursor, truncateToWidth, visibleWidth, } from "@earendil-works/pi-tui";
const graphemeSegmenter = new Intl.Segmenter(undefined, {
    granularity: "grapheme",
});
/**
 * Single-line text input that masks every grapheme with `•` in `render()`,
 * so secret values never appear on screen while preserving full cursor editing
 * and bracketed paste support.
 */
export class MaskedInput {
    graphemes = [];
    cursor = 0;
    prompt;
    placeholder;
    placeholderStyle;
    maskChar;
    pasteBuffer = "";
    isInPaste = false;
    focused = false;
    onSubmit;
    onEscape;
    onChange;
    constructor(options = {}) {
        this.prompt = options.prompt ?? "> ";
        this.placeholder = options.placeholder ?? "";
        this.placeholderStyle = options.placeholderStyle ?? ((text) => text);
        this.maskChar = options.maskChar ?? "•";
    }
    getValue() {
        return this.graphemes.join("");
    }
    setValue(value) {
        const clean = value.replace(/[\r\n]/g, "");
        this.graphemes = [...graphemeSegmenter.segment(clean)].map((s) => s.segment);
        this.cursor = this.graphemes.length;
    }
    invalidate() {
        // Stateless render; nothing cached.
    }
    handleInput(data) {
        if (data.includes("\x1b[200~")) {
            this.isInPaste = true;
            this.pasteBuffer = "";
            data = data.replace("\x1b[200~", "");
        }
        if (this.isInPaste) {
            this.pasteBuffer += data;
            const endIndex = this.pasteBuffer.indexOf("\x1b[201~");
            if (endIndex !== -1) {
                const pasted = this.pasteBuffer.slice(0, endIndex);
                const remaining = this.pasteBuffer.slice(endIndex + 6);
                this.isInPaste = false;
                this.pasteBuffer = "";
                this.insertText(pasted);
                if (remaining)
                    this.handleInput(remaining);
            }
            return;
        }
        if (matchesKey(data, Key.escape)) {
            this.onEscape?.();
            return;
        }
        if (matchesKey(data, Key.enter)) {
            this.onSubmit?.(this.getValue());
            return;
        }
        if (matchesKey(data, Key.left)) {
            if (this.cursor > 0)
                this.cursor--;
            return;
        }
        if (matchesKey(data, Key.right)) {
            if (this.cursor < this.graphemes.length)
                this.cursor++;
            return;
        }
        if (matchesKey(data, Key.home) || matchesKey(data, Key.ctrl("a"))) {
            this.cursor = 0;
            return;
        }
        if (matchesKey(data, Key.end) || matchesKey(data, Key.ctrl("e"))) {
            this.cursor = this.graphemes.length;
            return;
        }
        if (matchesKey(data, Key.backspace)) {
            if (this.cursor > 0) {
                this.graphemes.splice(this.cursor - 1, 1);
                this.cursor--;
                this.onChange?.(this.getValue());
            }
            return;
        }
        if (matchesKey(data, Key.delete)) {
            if (this.cursor < this.graphemes.length) {
                this.graphemes.splice(this.cursor, 1);
                this.onChange?.(this.getValue());
            }
            return;
        }
        if (matchesKey(data, Key.ctrl("u"))) {
            if (this.cursor > 0) {
                this.graphemes.splice(0, this.cursor);
                this.cursor = 0;
                this.onChange?.(this.getValue());
            }
            return;
        }
        if (matchesKey(data, Key.ctrl("k"))) {
            if (this.cursor < this.graphemes.length) {
                this.graphemes.splice(this.cursor);
                this.onChange?.(this.getValue());
            }
            return;
        }
        if (matchesKey(data, Key.ctrl("w"))) {
            if (this.cursor > 0) {
                let start = this.cursor;
                while (start > 0 && /\s/.test(this.graphemes[start - 1] ?? "")) {
                    start--;
                }
                while (start > 0 && !/\s/.test(this.graphemes[start - 1] ?? "")) {
                    start--;
                }
                this.graphemes.splice(start, this.cursor - start);
                this.cursor = start;
                this.onChange?.(this.getValue());
            }
            return;
        }
        const kittyChar = decodeKittyPrintable(data);
        if (kittyChar !== undefined) {
            this.insertText(kittyChar);
            return;
        }
        // Ignore escape sequences and control characters.
        if (data.startsWith("\x1b"))
            return;
        const printable = [...data]
            .filter((ch) => {
            const code = ch.charCodeAt(0);
            return code >= 0x20 && code !== 0x7f;
        })
            .join("");
        if (printable.length > 0) {
            this.insertText(printable);
        }
    }
    insertText(raw) {
        const clean = raw.replace(/[\r\n]/g, "");
        if (clean.length === 0)
            return;
        const parts = [...graphemeSegmenter.segment(clean)].map((s) => s.segment);
        this.graphemes.splice(this.cursor, 0, ...parts);
        this.cursor += parts.length;
        this.onChange?.(this.getValue());
    }
    render(width) {
        if (width <= 0)
            return [""];
        const promptWidth = visibleWidth(this.prompt);
        const available = Math.max(1, width - promptWidth);
        if (this.graphemes.length === 0) {
            if (this.focused) {
                const marker = CURSOR_MARKER;
                if (this.placeholder && available > 1) {
                    const rest = truncateToWidth(this.placeholder, available - 1, "");
                    return [
                        `${this.prompt}${marker}${renderFakeCursor(" ")}${this.placeholderStyle(rest)}`,
                    ];
                }
                return [`${this.prompt}${marker}${renderFakeCursor(" ")}`];
            }
            const ph = this.placeholder
                ? this.placeholderStyle(truncateToWidth(this.placeholder, available))
                : "";
            return [`${this.prompt}${ph}`];
        }
        const total = this.graphemes.length;
        // Reserve 1 column for cursor at end when focused.
        const maxChars = Math.max(1, available - (this.focused ? 1 : 0));
        let start = 0;
        if (this.cursor > maxChars) {
            start = this.cursor - maxChars;
        }
        const end = Math.min(total, start + maxChars);
        const visibleCount = end - start;
        const cursorInView = Math.max(0, Math.min(visibleCount, this.cursor - start));
        const before = this.maskChar.repeat(cursorInView);
        if (!this.focused) {
            const masked = this.maskChar.repeat(visibleCount);
            return [truncateToWidth(`${this.prompt}${masked}`, width, "")];
        }
        const atCursor = cursorInView < visibleCount ? this.maskChar : " ";
        const after = cursorInView < visibleCount
            ? this.maskChar.repeat(visibleCount - cursorInView - 1)
            : "";
        return [
            `${this.prompt}${before}${CURSOR_MARKER}${renderFakeCursor(atCursor)}${after}`,
        ];
    }
}

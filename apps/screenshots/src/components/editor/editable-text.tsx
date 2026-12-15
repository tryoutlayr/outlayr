"use client";
import * as React from "react";

/** Marks canvas text for Movable: a press on it edits the text instead of starting a drag. */
export const EDITABLE_TEXT_SELECTOR = '[contenteditable="plaintext-only"]';

type Props = {
  value: string;
  editable?: boolean;
  onChange?: (v: string) => void;
  style?: React.CSSProperties;
  multiline?: boolean;
  placeholder?: string;
  onFocus?: () => void;
  /** What a screen reader calls the field while it is editable, e.g. "Headline, screen 2". */
  label?: string;
  /** Replaces Enter, which otherwise adds a line (multiline) or ends the edit. */
  onEnter?: (el: HTMLDivElement) => void;
};

/** Canvas copy that is edited in place. Read-only (and exported as plain text) unless `editable`. */
export function EditableText({ value, editable, onChange, style, multiline = false, placeholder, onFocus, label, onEnter }: Props) {
  const ref = React.useRef<HTMLDivElement>(null);
  // True while this element's own input is being committed.
  const typing = React.useRef(false);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const incoming = value || "";
    if (el.textContent === incoming) return;
    // The element's own typing is left as typed while it has focus: rewriting
    // it would move the caret, and a cleared translation would refill with its
    // fallback mid-edit. A value that arrives any other way (the project file
    // changed on disk, Undo) replaces it even then. Otherwise the canvas would
    // keep showing text the project no longer holds, and the next keystroke
    // would save that stale text over the change.
    if (document.activeElement === el && typing.current) return;
    el.textContent = incoming;
  }, [value]);

  const handleInput = (e: React.FormEvent<HTMLDivElement>) => {
    if (!onChange) return;
    // A cleared contenteditable keeps a placeholder <br>, which innerText
    // reports as "\n"; that would save a blank line instead of clearing.
    const raw = e.currentTarget.textContent ? e.currentTarget.innerText : "";
    const text = (raw || "").replace(/\u00a0/g, " ");
    typing.current = true;
    onChange(multiline ? text : text.replace(/\n/g, ""));
    // React commits this edit before the next task, so any value that arrives
    // after it came from somewhere else.
    setTimeout(() => { typing.current = false; }, 0);
  };

  return (
    <div
      ref={ref}
      // Per-text base direction: RTL copy (ar, he, fa, ur) keeps its
      // punctuation on the correct side without flipping LTR locales.
      dir="auto"
      // Plain text only: pasted or dropped rich text would otherwise keep its
      // colours and fonts on the canvas while the export uses the plain copy.
      contentEditable={editable ? "plaintext-only" : false}
      suppressContentEditableWarning
      // A bare contenteditable <div> has no role, so assistive tech would
      // announce nothing. Read-only copies (thumbnails, export) stay plain text.
      role={editable ? "textbox" : undefined}
      aria-multiline={editable ? multiline : undefined}
      aria-label={editable ? label : undefined}
      data-placeholder={editable ? placeholder : undefined}
      onInput={handleInput}
      onFocus={() => onFocus?.()}
      onBlur={(e) => {
        // Edits skip syncing while focused; catch up so the canvas shows what
        // will export (e.g. clearing a translation falls back to English).
        const incoming = value || "";
        if (e.currentTarget.textContent !== incoming) e.currentTarget.textContent = incoming;
      }}
      onKeyDown={(e) => {
        // An IME confirms its composition with Enter; Safari reports that as keyCode 229, not isComposing.
        const composing = e.nativeEvent.isComposing || e.keyCode === 229;
        if (e.key === "Enter" && !composing && (onEnter || !multiline)) {
          e.preventDefault();
          if (onEnter) onEnter(e.currentTarget);
          else e.currentTarget.blur();
        }
      }}
      onMouseDown={(e) => {
        // Allow text editing without starting an Rnd drag.
        if (editable) {
          e.stopPropagation();
          onFocus?.();
        }
      }}
      onPointerDown={(e) => {
        if (editable) e.stopPropagation();
      }}
      style={{
        outline: "none",
        whiteSpace: multiline ? "pre-wrap" : "nowrap",
        cursor: editable ? "text" : "default",
        ...style,
      }}
    />
  );
}

/** Character offsets of the selection inside `el`, or its end when the selection is elsewhere. */
function selectionOffsets(el: HTMLElement): [number, number] {
  const end = el.textContent?.length ?? 0;
  const selection = window.getSelection();
  const range = selection?.rangeCount ? selection.getRangeAt(0) : null;
  if (!range || !el.contains(range.startContainer) || !el.contains(range.endContainer)) return [end, end];
  const offset = (node: Node, at: number) => {
    const before = document.createRange();
    before.selectNodeContents(el);
    before.setEnd(node, at);
    return before.toString().length;
  };
  return [offset(range.startContainer, range.startOffset), offset(range.endContainer, range.endOffset)];
}

export function HeadlineText({ value, accentColor, onChange, style, ...props }: Props & { accentColor?: string }) {
  const box = React.useRef<HTMLDivElement>(null);
  const focusAccent = React.useRef(false);
  const splitAt = accentColor ? value.indexOf("\n") : -1;
  const first = splitAt < 0 ? value : value.slice(0, splitAt);
  const rest = splitAt < 0 ? undefined : value.slice(splitAt + 1);

  const focusAccentLine = () => {
    const accent = box.current?.lastElementChild;
    if (accent instanceof HTMLElement) accent.focus();
  };
  // The first break turns one field into two, which remounts them, so focus
  // moves to the accent line once the split has rendered.
  React.useLayoutEffect(() => {
    if (!focusAccent.current) return;
    focusAccent.current = false;
    focusAccentLine();
  });

  // The first line only holds one line: Enter splits it at the caret, and the
  // text after the caret starts the accent line.
  const breakLine = (el: HTMLDivElement) => {
    const text = el.textContent ?? "";
    const [start, end] = selectionOffsets(el);
    if (rest !== undefined && start === text.length) return focusAccentLine();
    if (!onChange) return;
    focusAccent.current = true;
    onChange(`${text.slice(0, start)}\n${text.slice(end)}${rest === undefined ? "" : `\n${rest}`}`);
  };

  if (rest === undefined) {
    // Multiline so pasted lines keep their break, which splits the headline.
    return <EditableText {...props} value={value} multiline onChange={onChange} onEnter={accentColor ? breakLine : undefined} style={style} />;
  }
  return (
    <div ref={box}>
      <EditableText
        {...props}
        value={first}
        onChange={onChange ? (next) => onChange(`${next}\n${rest}`) : undefined}
        onEnter={breakLine}
        style={{ ...style, whiteSpace: "pre-wrap" }}
      />
      <EditableText
        {...props}
        label={props.label && `${props.label} (accent)`}
        placeholder={undefined}
        value={rest}
        multiline
        onChange={onChange ? (next) => onChange(`${first}\n${next}`) : undefined}
        style={{ ...style, color: accentColor }}
      />
    </div>
  );
}

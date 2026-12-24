import { type Key, useInput } from "ink";

type Bindings = Partial<
  Record<
    | "up"
    | "down"
    | "pageUp"
    | "pageDown"
    | "left"
    | "right"
    | "tab"
    | "escape"
    | "interrupt"
    | (string & {}),
    () => void
  >
>;

function nameOf(input: string, key: Key): string {
  if (key.ctrl && input === "c") return "interrupt";
  if (key.upArrow) return "up";
  if (key.downArrow) return "down";
  if (key.pageUp) return "pageUp";
  if (key.pageDown) return "pageDown";
  if (key.leftArrow) return "left";
  if (key.rightArrow) return "right";
  if (key.tab) return "tab";
  if (key.escape) return "escape";
  return input.toLowerCase();
}

export function useKeyboard(bindings: Bindings): void {
  useInput((input, key) => bindings[nameOf(input, key)]?.());
}

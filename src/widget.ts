import { type Component, type TUI, truncateToWidth } from "@earendil-works/pi-tui";

export type TodoStatus = "pending" | "in_progress" | "completed";

export interface TodoItem {
  readonly content: string;
  readonly status: TodoStatus;
}

/**
 * The subset of Pi's theme the widget needs. Pi passes its live theme proxy to
 * widget factories, so theme changes are picked up without rebuilding strings.
 */
export interface WidgetTheme {
  fg(color: string, text: string): string;
  strikethrough(text: string): string;
}

/** Active (not completed) todos shown in the widget, excluding the header. */
export const MAX_VISIBLE_TODOS = 3;

/** One completed item animating at a time keeps the widget calm. */
const MAX_ACTIVE_SWEEPS = 1;
const SWEEP_MS = 420;
const HOLD_MS = 320;
const FRAME_MS = 60;

export interface Sweep {
  readonly content: string;
  readonly startedAt: number;
}

export function sweepIsLive(elapsedMs: number): boolean {
  return elapsedMs >= 0 && elapsedMs < SWEEP_MS + HOLD_MS;
}

function strikeFraction(elapsedMs: number): number {
  return Math.min(1, Math.max(0, elapsedMs / SWEEP_MS));
}

function strikeContent(content: string, elapsedMs: number, theme: WidgetTheme): string {
  const characters = Array.from(content);
  const struckCount =
    elapsedMs >= SWEEP_MS
      ? characters.length
      : Math.round(strikeFraction(elapsedMs) * characters.length);
  const struck = characters.slice(0, struckCount).join("");
  const remaining = characters.slice(struckCount).join("");
  let line = "";
  if (struck) line += theme.strikethrough(theme.fg("muted", struck));
  if (remaining) {
    // The not-yet-struck remainder carries the success glow until the strike passes it.
    line += theme.fg(elapsedMs >= SWEEP_MS ? "muted" : "success", remaining);
  }
  return line;
}

export function openTodos(todos: TodoItem[]): TodoItem[] {
  return todos.filter((todo) => todo.status !== "completed");
}

/**
 * Render the widget lines: a compact count header, the first
 * {@link MAX_VISIBLE_TODOS} open items, then any animating completions.
 * Returns no lines once every todo is completed and animations have ended -
 * finished checklists disappear.
 * Plain text, not truncated; the component truncates to width.
 */
export function renderWidgetLines(
  todos: TodoItem[],
  sweeps: readonly Sweep[],
  theme: WidgetTheme,
  now: number,
): string[] {
  const active = sweeps.filter((sweep) => sweepIsLive(now - sweep.startedAt));
  const open = openTodos(todos);
  if (open.length === 0 && active.length === 0) return [];

  const lines: string[] = [];
  const completed = todos.length - open.length;

  let header = ` ${theme.fg("dim", "todos")} ${theme.fg("success", `${completed}/${todos.length}`)}`;
  const hidden = open.length - MAX_VISIBLE_TODOS;
  if (hidden > 0) header += ` ${theme.fg("dim", `+${hidden} more`)}`;
  lines.push(header);

  for (const todo of open.slice(0, MAX_VISIBLE_TODOS)) {
    if (todo.status === "in_progress") {
      lines.push(`   ${theme.fg("accent", "●")} ${theme.fg("text", todo.content)}`);
    } else {
      lines.push(`   ${theme.fg("dim", "○")} ${theme.fg("muted", todo.content)}`);
    }
  }

  for (const sweep of active) {
    lines.push(
      `   ${theme.fg("success", "✓")} ${strikeContent(sweep.content, now - sweep.startedAt, theme)}`,
    );
  }

  return lines;
}

/** Plain-text checklist for tool results and notifications: the full list, no ANSI. */
export function renderTodoText(todos: TodoItem[]): string[] {
  if (todos.length === 0) return ["No active todos."];
  return todos.map((todo) => {
    const marker = todo.status === "completed" ? "✓" : todo.status === "in_progress" ? "●" : "○";
    return `${marker} ${todo.content}`;
  });
}

export function todoSummary(todos: TodoItem[]): string {
  if (todos.length === 0) return "No active todos.";

  const open = openTodos(todos);
  const completed = todos.length - open.length;
  const inProgress = todos.filter((todo) => todo.status === "in_progress").length;
  if (open.length === 0)
    return `All ${todos.length} ${todos.length === 1 ? "todo" : "todos"} done.`;

  const parts = [`${completed}/${todos.length} done`];
  if (inProgress > 0) parts.push(`${inProgress} in progress`);
  return `${parts.join(", ")}.`;
}

/**
 * Compact todo checklist widget. Completed items are struck out with a short
 * left-to-right sweep, then drop out of the list; the header keeps the count.
 * Once everything is completed and the last sweep ends, the widget renders
 * nothing and reports itself empty so the owner can remove it.
 */
export class TodoWidget implements Component {
  private todos: TodoItem[] = [];
  private sweeps: Sweep[] = [];
  private timer: ReturnType<typeof setInterval> | undefined;
  private emptiedNotified = false;

  constructor(
    private readonly tui: TUI,
    private readonly theme: WidgetTheme,
    private readonly onEmpty?: () => void,
  ) {}

  setTodos(todos: TodoItem[]): void {
    this.todos = todos;
    if (openTodos(todos).length > 0) this.emptiedNotified = false;
    // An item reopened since it was completed stops animating.
    const open = new Set(openTodos(todos).map((todo) => todo.content));
    this.sweeps = this.sweeps.filter((sweep) => !open.has(sweep.content));
    this.syncTimer();
    this.tui.requestRender();
  }

  /** Start the strike-out animation for items completed in this update. */
  completeNow(contents: readonly string[], now = Date.now()): void {
    const fresh = [...new Set(contents)].slice(-MAX_ACTIVE_SWEEPS);
    this.sweeps = [
      ...this.sweeps.filter((sweep) => !fresh.includes(sweep.content)),
      ...fresh.map((content) => ({ content, startedAt: now })),
    ];
    this.syncTimer();
    this.tui.requestRender();
  }

  render(width: number): string[] {
    this.sweeps = this.sweeps.filter((sweep) => sweepIsLive(Date.now() - sweep.startedAt));
    this.syncTimer();
    const lines = renderWidgetLines(this.todos, this.sweeps, this.theme, Date.now());
    if (lines.length === 0) this.notifyEmpty();
    return lines.map((line) => truncateToWidth(line, width));
  }

  invalidate(): void {
    this.tui.requestRender();
  }

  dispose(): void {
    if (this.timer !== undefined) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
  }

  private notifyEmpty(): void {
    if (this.emptiedNotified || !this.onEmpty) return;
    this.emptiedNotified = true;
    // Defer: the callback removes the widget, which must not happen mid-render.
    queueMicrotask(this.onEmpty);
  }

  private syncTimer(): void {
    const live = this.sweeps.length > 0;
    if (live && this.timer === undefined) {
      this.timer = setInterval(() => {
        this.sweeps = this.sweeps.filter((sweep) => sweepIsLive(Date.now() - sweep.startedAt));
        if (this.sweeps.length === 0) {
          this.dispose();
        }
        this.tui.requestRender();
      }, FRAME_MS);
      this.timer.unref?.();
    } else if (!live && this.timer !== undefined) {
      this.dispose();
    }
  }
}

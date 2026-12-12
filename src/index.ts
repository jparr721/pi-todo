import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { type Static, Type } from "typebox";
import { Value } from "typebox/value";
import { renderTodoText, type TodoItem, TodoWidget, todoSummary } from "./widget.js";

const TODO_READ_TOOL = "todo_read";
const TODO_WRITE_TOOL = "todo_write";
const TODO_WIDGET_ID = "todo-list";

const todoStatusSchema = StringEnum(["pending", "in_progress", "completed"] as const);
const todoItemSchema = Type.Object({
  content: Type.String({ minLength: 1, maxLength: 500 }),
  status: todoStatusSchema,
});
const todoSnapshotSchema = Type.Object({
  todos: Type.Array(todoItemSchema, { minItems: 1 }),
});
const todoClearedSchema = Type.Object({
  cleared: Type.Literal(true),
});
const todoStateSchema = Type.Union([todoSnapshotSchema, todoClearedSchema]);

type TodoState = Static<typeof todoStateSchema>;

function sanitizeTodoContent(content: string): string {
  return Array.from(content)
    .map((character) => {
      const code = character.charCodeAt(0);
      return code > 0x1f && code !== 0x7f ? character : " ";
    })
    .join("")
    .trim();
}

function normalizeTodos(todos: TodoItem[]): TodoItem[] {
  return todos.map((todo) => {
    const content = sanitizeTodoContent(todo.content);
    if (!content) {
      throw new Error("Todo content cannot be empty.");
    }
    return { ...todo, content };
  });
}

function persistedState(todos: TodoItem[]): TodoState {
  return todos.length === 0 ? { cleared: true } : { todos };
}

function restoreTodos(ctx: ExtensionContext): TodoItem[] {
  let restored: TodoItem[] = [];

  for (const entry of ctx.sessionManager.getBranch()) {
    if (
      entry.type !== "message" ||
      entry.message.role !== "toolResult" ||
      entry.message.toolName !== TODO_WRITE_TOOL
    ) {
      continue;
    }

    if (Value.Check(todoSnapshotSchema, entry.message.details)) {
      restored = entry.message.details.todos;
    } else if (Value.Check(todoClearedSchema, entry.message.details)) {
      restored = [];
    }
  }

  return restored;
}

/** Contents completed since the previous state, for the strike-out animation. */
function newlyCompletedContents(previous: TodoItem[], next: TodoItem[]): string[] {
  const wasOpen = new Map<string, boolean>();
  for (const todo of previous) {
    if (todo.status !== "completed") wasOpen.set(todo.content, true);
  }
  return next
    .filter((todo) => todo.status === "completed" && wasOpen.get(todo.content))
    .map((todo) => todo.content);
}

export default function (pi: ExtensionAPI) {
  let todos: TodoItem[] = [];
  let widget: TodoWidget | undefined;

  const clearWidget = (ctx: ExtensionContext) => {
    widget = undefined;
    if (ctx.mode === "tui") {
      ctx.ui.setWidget(TODO_WIDGET_ID, undefined);
    }
  };

  /** Render fresh state without animations, creating the widget when needed. */
  const paintWidget = (ctx: ExtensionContext, keepForAnimation = false) => {
    if (ctx.mode !== "tui") return;
    const open = todos.some((todo) => todo.status !== "completed");
    if (todos.length === 0 || (!open && !keepForAnimation)) {
      clearWidget(ctx);
      return;
    }
    if (!widget) {
      ctx.ui.setWidget(TODO_WIDGET_ID, (tui, theme) => {
        widget = new TodoWidget(tui, theme, () => clearWidget(ctx));
        widget.setTodos(todos);
        return widget;
      });
    } else {
      widget.setTodos(todos);
    }
  };

  /** Apply a new checklist, animating items that just flipped to completed. */
  const applyTodos = (ctx: ExtensionContext, next: TodoItem[]) => {
    const completions = newlyCompletedContents(todos, next);
    todos = next;
    paintWidget(ctx, completions.length > 0);
    if (widget && completions.length > 0) {
      widget.completeNow(completions);
    }
  };

  pi.on("session_start", (_event, ctx) => {
    todos = restoreTodos(ctx);
    widget = undefined;
    paintWidget(ctx);
  });

  pi.on("session_tree", (_event, ctx) => {
    todos = restoreTodos(ctx);
    paintWidget(ctx);
  });

  pi.on("session_shutdown", (_event, ctx) => {
    clearWidget(ctx);
  });

  pi.registerTool({
    name: TODO_READ_TOOL,
    label: "Read Todos",
    description: "Read the session's current execution checklist.",
    promptSnippet: "Read the current session execution checklist",
    promptGuidelines: [
      "Use todo_read before changing an existing checklist when its current contents are not already known.",
    ],
    parameters: Type.Object({}),
    async execute() {
      return {
        content: [
          { type: "text", text: [todoSummary(todos), ...renderTodoText(todos)].join("\n") },
        ],
        details: { todos },
      };
    },
  });

  pi.registerTool({
    name: TODO_WRITE_TOOL,
    label: "Write Todos",
    description:
      "Replace the session's execution checklist with an ordered list of todos and their statuses.",
    promptSnippet: "Create or update the session execution checklist",
    promptGuidelines: [
      "Use todo_write for multi-step work: keep exactly one item in_progress, preserve still-relevant items, and mark completed items completed as work finishes.",
      "Use todo_write with the complete desired checklist, not a partial update.",
    ],
    parameters: Type.Object({
      todos: Type.Array(todoItemSchema, { maxItems: 20 }),
    }),
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      if (signal?.aborted) {
        return {
          content: [{ type: "text", text: "Todo update cancelled." }],
          details: persistedState(todos),
        };
      }

      applyTodos(ctx, normalizeTodos(params.todos));
      return {
        content: [
          { type: "text", text: [todoSummary(todos), ...renderTodoText(todos)].join("\n") },
        ],
        details: persistedState(todos),
      };
    },
  });

  pi.registerCommand("todos", {
    description: "Show the current session todo checklist",
    handler: async (_args, ctx) => {
      paintWidget(ctx);
      ctx.ui.notify([todoSummary(todos), ...renderTodoText(todos)].join("\n"), "info");
    },
  });
}

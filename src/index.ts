import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type, type Static } from "typebox";
import { Value } from "typebox/value";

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

type TodoItem = Static<typeof todoItemSchema>;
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

function displayTodos(todos: TodoItem[]): string[] {
  if (todos.length === 0) return ["No active todos."];

  return [
    "Todos:",
    ...todos.map((todo) => {
      const marker = todo.status === "completed" ? "x" : todo.status === "in_progress" ? ">" : " ";
      return `  [${marker}] ${todo.content}`;
    }),
  ];
}

function todoSummary(todos: TodoItem[]): string {
  if (todos.length === 0) return "No active todos.";

  const completed = todos.filter((todo) => todo.status === "completed").length;
  const inProgress = todos.filter((todo) => todo.status === "in_progress").length;
  return `${todos.length} todos (${inProgress} in progress, ${completed} completed).`;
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

function updateWidget(ctx: ExtensionContext, todos: TodoItem[]): void {
  if (ctx.mode === "tui") {
    ctx.ui.setWidget(TODO_WIDGET_ID, todos.length === 0 ? undefined : displayTodos(todos));
  }
}

export default function (pi: ExtensionAPI) {
  let todos: TodoItem[] = [];

  pi.on("session_start", (_event, ctx) => {
    todos = restoreTodos(ctx);
    updateWidget(ctx, todos);
  });

  pi.on("session_tree", (_event, ctx) => {
    todos = restoreTodos(ctx);
    updateWidget(ctx, todos);
  });

  pi.on("session_shutdown", (_event, ctx) => {
    ctx.ui.setWidget(TODO_WIDGET_ID, undefined);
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
          { type: "text", text: `${todoSummary(todos)}\n${displayTodos(todos).join("\n")}` },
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

      todos = normalizeTodos(params.todos);
      updateWidget(ctx, todos);
      return {
        content: [
          { type: "text", text: `${todoSummary(todos)}\n${displayTodos(todos).join("\n")}` },
        ],
        details: persistedState(todos),
      };
    },
  });

  pi.registerCommand("todos", {
    description: "Show the current session todo checklist",
    handler: async (_args, ctx) => {
      updateWidget(ctx, todos);
      ctx.ui.notify(`${todoSummary(todos)}\n${displayTodos(todos).join("\n")}`, "info");
    },
  });
}

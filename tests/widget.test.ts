import { type TUI, visibleWidth } from "@earendil-works/pi-tui";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderTodoText,
  renderWidgetLines,
  type Sweep,
  TodoWidget,
  todoSummary,
  type WidgetTheme,
} from "../src/widget.js";

const theme: WidgetTheme = {
  fg: (color, text) => `<${color}>${text}</>`,
  strikethrough: (text) => `[s]${text}[/s]`,
};

const NOW = 1_000_000;

function todo(content: string, status: "pending" | "in_progress" | "completed" = "pending") {
  return { content, status };
}

describe("renderWidgetLines", () => {
  it("shows only the first three open todos and notes the rest in the header", () => {
    const lines = renderWidgetLines(
      [
        todo("one", "in_progress"),
        todo("two"),
        todo("three"),
        todo("four"),
        todo("five", "completed"),
      ],
      [],
      theme,
      NOW,
    );

    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain("<success>1/5</>");
    expect(lines[0]).toContain("<dim>+1 more</>");
    expect(lines[1]).toContain("●");
    expect(lines[1]).toContain("one");
    expect(lines[2]).toContain("○");
    expect(lines[2]).toContain("two");
    expect(lines[3]).toContain("○");
    expect(lines[3]).toContain("three");
    expect(lines.join("\n")).not.toContain("four");
    expect(lines.join("\n")).not.toContain("five");
  });

  it("renders nothing once every todo is completed", () => {
    const lines = renderWidgetLines(
      [todo("one", "completed"), todo("two", "completed")],
      [],
      theme,
      NOW,
    );
    expect(lines).toEqual([]);
  });

  it("strikes a completed item out progressively, then drops it", () => {
    const sweep: Sweep = { content: "abcdefgh", startedAt: NOW };

    const mid = renderWidgetLines([todo("open item")], [sweep], theme, NOW + 210);
    const midLine = mid[mid.length - 1];
    expect(midLine).toContain("✓");
    expect(midLine).toContain("[s]");
    expect(midLine).toContain("<success>");
    const struckText = midLine.match(/\[s\]<muted>([^<]+)<\/>/)?.[1];
    expect(struckText).toBe("abcd");

    const held = renderWidgetLines([todo("open item")], [sweep], theme, NOW + 500);
    expect(held[held.length - 1]).toContain("[s]<muted>abcdefgh</>");

    const after = renderWidgetLines([todo("open item")], [sweep], theme, NOW + 800);
    expect(after).toHaveLength(2);
  });
});

describe("plain text output", () => {
  it("lists every todo with a marker", () => {
    expect(renderTodoText([todo("a", "completed"), todo("b", "in_progress"), todo("c")])).toEqual([
      "✓ a",
      "● b",
      "○ c",
    ]);
  });

  it("summarizes softly", () => {
    expect(todoSummary([])).toBe("No active todos.");
    expect(todoSummary([todo("a", "completed"), todo("b", "in_progress"), todo("c")])).toBe(
      "1/3 done, 1 in progress.",
    );
    expect(todoSummary([todo("a", "completed")])).toBe("All 1 todo done.");
  });
});

describe("TodoWidget", () => {
  const fakeTui = () => {
    let renders = 0;
    return {
      tui: { requestRender: () => void renders++ } as unknown as TUI,
      renderCount: () => renders,
    };
  };

  it("caps the visible list and animates completions", () => {
    const { tui, renderCount } = fakeTui();
    const widget = new TodoWidget(tui, theme);
    widget.setTodos([todo("one"), todo("two"), todo("three"), todo("four")]);
    expect(renderCount()).toBe(1);

    const lines = widget.render(80);
    expect(lines.filter((line) => line.includes("○"))).toHaveLength(3);

    widget.completeNow(["one"]);
    const animated = widget.render(80);
    expect(animated.some((line) => line.includes("✓") && line.includes("one"))).toBe(true);
    widget.dispose();
  });

  it("prunes finished sweeps at render time", () => {
    const { tui } = fakeTui();
    const widget = new TodoWidget(tui, theme);
    widget.setTodos([todo("one", "completed")]);
    widget.completeNow(["one"], Date.now() - 10_000);

    expect(widget.render(80)).toEqual([]);
    widget.dispose();
  });

  it("hides and reports empty after the final completion animates out", async () => {
    vi.useFakeTimers();
    try {
      let emptied = false;
      const { tui } = fakeTui();
      const widget = new TodoWidget(tui, theme, () => {
        emptied = true;
      });
      widget.setTodos([todo("last one", "completed")]);
      widget.completeNow(["last one"]);

      expect(widget.render(80).length).toBeGreaterThan(0);
      expect(emptied).toBe(false);

      vi.advanceTimersByTime(800);
      expect(widget.render(80)).toEqual([]);
      await Promise.resolve();
      expect(emptied).toBe(true);
      widget.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reappears when a new open todo arrives after emptiness", async () => {
    vi.useFakeTimers();
    try {
      const { tui } = fakeTui();
      const widget = new TodoWidget(tui, theme);
      widget.setTodos([todo("last one", "completed")]);
      expect(widget.render(80)).toEqual([]);
      await Promise.resolve();

      widget.setTodos([todo("follow-up")]);
      expect(widget.render(80).some((line) => line.includes("follow-up"))).toBe(true);
      widget.dispose();
    } finally {
      vi.useRealTimers();
    }
  });

  it("truncates lines to the supplied width", () => {
    const { tui } = fakeTui();
    const widget = new TodoWidget(tui, theme);
    widget.setTodos([todo("a very long todo item that cannot possibly fit in twenty columns")]);
    for (const line of widget.render(20)) {
      expect(visibleWidth(line)).toBeLessThanOrEqual(20);
    }
    widget.dispose();
  });
});

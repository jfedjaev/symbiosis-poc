import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { config } from "./config.js";
import type { ReviewMemoryInput } from "./types.js";

export async function writeMemory(input: ReviewMemoryInput): Promise<{ path: string; savedAt: string }> {
  await mkdir(config.memoryPath, { recursive: true });
  const savedAt = new Date().toISOString();
  const filename = `decision-brief-${savedAt.replace(/[:.]/g, "-")}.md`;
  const path = join(config.memoryPath, filename);

  const content = [
    "# Decision Brief",
    "",
    `Saved: ${savedAt}`,
    `Mode: ${input.mode}`,
    "",
    "## User Brief",
    "",
    input.brief.trim(),
    "",
    input.followups?.trim() ? "## Human Follow-Up Answers" : "",
    input.followups?.trim() ? "" : "",
    input.followups?.trim() ?? "",
    input.followups?.trim() ? "" : "",
    "## Collaborative Synthesis",
    "",
    input.synthesis.trim(),
    "",
    "## Source References",
    "",
    ...input.contexts.map((hit, index) => {
      const score =
        hit.relevance !== undefined
          ? `relevance ${hit.relevance.toFixed(3)}`
          : hit.distance !== undefined
            ? `distance ${hit.distance.toFixed(3)}`
            : hit.source;
      return [
        `### [S${index + 1}] ${hit.title}`,
        "",
        `- Path: ${hit.path}`,
        `- Retrieval: ${score}`,
        `- Source stage: ${hit.source}`,
        "",
        "> " + hit.text.slice(0, 900).replace(/\n/g, "\n> "),
        "",
      ].join("\n");
    }),
    "",
  ].join("\n");

  await writeFile(path, content, "utf8");
  return { path, savedAt };
}

export async function listMemory(): Promise<Array<{ file: string; path: string; preview: string }>> {
  await mkdir(config.memoryPath, { recursive: true });
  const files = (await readdir(config.memoryPath)).filter((file) => file.endsWith(".md")).sort().reverse();
  const items = [];
  for (const file of files.slice(0, 20)) {
    const path = join(config.memoryPath, file);
    const text = await readFile(path, "utf8");
    items.push({ file: basename(file), path, preview: text.slice(0, 280) });
  }
  return items;
}

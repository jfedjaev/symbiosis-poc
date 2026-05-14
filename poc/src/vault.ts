import { createHash } from "node:crypto";
import { readdir, readFile, stat } from "node:fs/promises";
import { basename, extname, join, relative, resolve } from "node:path";
import { PDFParse } from "pdf-parse";
import mammoth from "mammoth";
import * as XLSX from "xlsx";
import { rootDir } from "./config.js";
import type { VaultChunk, VaultFile } from "./types.js";

const SUPPORTED = new Set([".md", ".txt", ".pdf", ".docx", ".xlsx", ".xls"]);
const TARGET_CHUNK_WORDS = 220;
const MAX_PARAGRAPH_WORDS = 620;
const IGNORED_DIRS = new Set([
  ".git",
  ".obsidian",
  "node_modules",
  ".chroma",
  "memory",
  "Attachments",
  "imports",
  "Imports",
  "raw",
]);

export async function scanVault(vaultPath: string): Promise<{ vault: string; files: VaultFile[]; ignored: string[] }> {
  const vault = resolve(vaultPath);
  const ignored: string[] = [];
  const files: VaultFile[] = [];

  async function visit(dir: string): Promise<void> {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name) || entry.name.startsWith(".")) {
          ignored.push(displayPath(fullPath));
          continue;
        }
        await visit(fullPath);
        continue;
      }

      const extension = extname(entry.name).toLowerCase();
      if (entry.name.startsWith("~$") || !SUPPORTED.has(extension)) {
        ignored.push(displayPath(fullPath));
        continue;
      }
      const info = await stat(fullPath);
      files.push({
        path: displayPath(fullPath),
        bytes: info.size,
        modifiedAt: info.mtime.toISOString(),
      });
    }
  }

  await visit(vault);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return { vault, files, ignored };
}

export async function scanVaults(
  vaultPaths: string[],
): Promise<{ vault: string; vaults: string[]; files: VaultFile[]; ignored: string[] }> {
  const scans = await Promise.all(vaultPaths.map((vaultPath) => scanVault(vaultPath)));
  const files = scans.flatMap((scan) => scan.files).sort((a, b) => a.path.localeCompare(b.path));
  const ignored = scans.flatMap((scan) => scan.ignored).sort((a, b) => a.localeCompare(b));
  const vaults = scans.map((scan) => scan.vault);
  return { vault: vaults.join("; "), vaults, files, ignored };
}

export async function loadChunks(vaultPath: string): Promise<VaultChunk[]> {
  const scan = await scanVault(vaultPath);
  const chunks: VaultChunk[] = [];
  for (const file of scan.files) {
    try {
      const text = await extractText(file.path);
      if (text.trim()) chunks.push(...chunkDocument(file.path, text));
    } catch (error) {
      console.error(
        `Skipping ${file.path}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return chunks;
}

export async function loadChunksFromVaults(vaultPaths: string[]): Promise<VaultChunk[]> {
  const chunkGroups = await Promise.all(vaultPaths.map((vaultPath) => loadChunks(vaultPath)));
  return chunkGroups.flat();
}

async function extractText(path: string): Promise<string> {
  const absolute = resolve(rootDir, path);
  const extension = extname(path).toLowerCase();

  if (extension === ".md" || extension === ".txt") {
    return readFile(absolute, "utf8");
  }
  if (extension === ".pdf") {
    const buffer = await readFile(absolute);
    const parser = new PDFParse({ data: buffer });
    try {
      const result = await parser.getText();
      return result.text;
    } finally {
      await parser.destroy();
    }
  }
  if (extension === ".docx") {
    const result = await mammoth.extractRawText({ path: absolute });
    return result.value;
  }
  if (extension === ".xlsx" || extension === ".xls") {
    const workbook = XLSX.read(await readFile(absolute), { type: "buffer" });
    return workbook.SheetNames.map((sheetName) => {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) return "";
      const csv = XLSX.utils.sheet_to_csv(sheet, { blankrows: false });
      return [`# Sheet: ${sheetName}`, csv].join("\n");
    })
      .filter(Boolean)
      .join("\n\n");
  }

  return "";
}

function chunkDocument(path: string, text: string): VaultChunk[] {
  const sections = splitSections(path, text);
  const chunks: VaultChunk[] = [];

  for (const section of sections) {
    const paragraphs = section.text
      .split(/\n\s*\n/g)
      .map((item) => item.trim())
      .filter(Boolean);
    let buffer: string[] = [];
    for (const paragraph of paragraphs.flatMap(splitLongParagraph)) {
      buffer.push(paragraph);
      if (wordCount(buffer.join(" ")) >= TARGET_CHUNK_WORDS) {
        chunks.push(makeChunk(path, section.title, chunks.length, buffer.join("\n\n")));
        buffer = [];
      }
    }
    if (buffer.length > 0) {
      chunks.push(makeChunk(path, section.title, chunks.length, buffer.join("\n\n")));
    }
  }

  return chunks;
}

function splitLongParagraph(paragraph: string): string[] {
  const words = paragraph.split(/\s+/g).filter(Boolean);
  if (words.length <= MAX_PARAGRAPH_WORDS) return [paragraph];

  const parts: string[] = [];
  for (let index = 0; index < words.length; index += MAX_PARAGRAPH_WORDS) {
    parts.push(words.slice(index, index + MAX_PARAGRAPH_WORDS).join(" "));
  }
  return parts;
}

function splitSections(path: string, text: string): Array<{ title: string; text: string }> {
  const fallbackTitle = basename(path, extname(path));
  const sections: Array<{ title: string; text: string }> = [];
  let title = fallbackTitle;
  let lines: string[] = [];

  for (const line of text.split(/\r?\n/g)) {
    const heading = /^(#{1,4})\s+(.+)$/.exec(line.trim());
    if (heading && lines.length > 0) {
      sections.push({ title, text: lines.join("\n").trim() });
      title = heading[2]?.trim() ?? fallbackTitle;
      lines = [];
      continue;
    }
    if (heading) {
      title = heading[2]?.trim() ?? fallbackTitle;
      continue;
    }
    lines.push(line);
  }

  if (lines.length > 0) sections.push({ title, text: lines.join("\n").trim() });
  return sections.length > 0 ? sections.filter((section) => section.text) : [{ title, text }];
}

function makeChunk(path: string, title: string, chunkIndex: number, text: string): VaultChunk {
  const cleanText = text.replace(/\s+/g, " ").trim();
  const id = createHash("sha1").update(`${path}:${chunkIndex}:${cleanText}`).digest("hex");
  return {
    id,
    path,
    title,
    chunkIndex,
    text: cleanText,
    wordCount: wordCount(cleanText),
  };
}

function wordCount(text: string): number {
  return text.split(/\s+/g).filter(Boolean).length;
}

function displayPath(path: string): string {
  const rel = relative(rootDir, path);
  return rel.startsWith("..") ? path : rel;
}

import type { ManuscriptFloat, SectionNode } from "./types";

export function toRomanNumeral(n: number): string {
  const map: Array<[number, string]> = [
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let num = Math.max(1, Math.floor(n || 1));
  let res = "";
  for (const [v, sym] of map) {
    while (num >= v) {
      res += sym;
      num -= v;
    }
  }
  return res || String(n);
}

export function romanToInt(r: string): number | null {
  const map: Record<string, number> = {
    I: 1,
    II: 2,
    III: 3,
    IV: 4,
    V: 5,
    VI: 6,
    VII: 7,
    VIII: 8,
    IX: 9,
    X: 10,
    XI: 11,
    XII: 12,
  };
  const upper = String(r || "").toUpperCase();
  if (map[upper]) return map[upper];
  const parsed = Number.parseInt(r, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function stripLatexToPlain(tex: string): string {
  return String(tex || "")
    .replace(/(^|[^\\])%.*$/gm, "$1")
    .replace(/\\(?:cite|citep|citet|ref|eqref|label)\{[^}]*\}/g, " ")
    .replace(/\\(?:textbf|textit|emph|texttt|textsc|underline|text)\{([^}]*)\}/g, "$1")
    .replace(/\\[a-zA-Z@]+\*?(?:\[[^\]]*\])?/g, " ")
    .replace(/[{}~$]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function readBracedArg(source: string, openBraceIdx: number): { value: string; endIdx: number } | null {
  if (source[openBraceIdx] !== "{") return null;
  let depth = 0;
  for (let i = openBraceIdx; i < source.length; i++) {
    const ch = source[i];
    if (ch === "\\" && i + 1 < source.length) {
      i++;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        return { value: source.slice(openBraceIdx + 1, i), endIdx: i + 1 };
      }
    }
  }
  return null;
}

export interface ProjectTexFile {
  filePath: string;
  content: string;
}

/**
 * Recursively resolves \input{...} and \include{...} starting from mainTexPath,
 * keeping exact source file paths and 1-indexed line numbers for SyncTeX navigation.
 */
export async function collectProjectTexFiles(
  mainTexPath: string,
  readProjectFile: (path: string) => Promise<string | null>,
): Promise<ProjectTexFile[]> {
  const visited = new Set<string>();
  const collected: ProjectTexFile[] = [];

  async function walk(relPath: string): Promise<void> {
    const normalized = relPath.replace(/^\.\//, "");
    const candidate = normalized.endsWith(".tex") ? normalized : `${normalized}.tex`;
    if (visited.has(candidate)) return;
    const content = await readProjectFile(candidate);
    if (content === null) return;
    visited.add(candidate);
    collected.push({ filePath: candidate, content });

    const dir = candidate.includes("/") ? candidate.slice(0, candidate.lastIndexOf("/") + 1) : "";
    const includeRe = /(?:^|[^\\])\\(?:input|include|subfile)\{([^}]+)\}/g;
    let m: RegExpExecArray | null;
    while ((m = includeRe.exec(content)) !== null) {
      const target = m[1].trim();
      if (!target) continue;
      const nextPath = target.startsWith("/") ? target.slice(1) : `${dir}${target}`;
      await walk(nextPath);
    }
  }

  await walk(mainTexPath);
  return collected;
}

/**
 * Extracts hierarchical sections (1, 1.1, 1.1.1, A, A.1), figures, tables, and
 * manuscript title from a multi-file LaTeX project.
 */
export function extractManuscriptStructure(files: ProjectTexFile[]): {
  titleTex: string;
  sections: SectionNode[];
  floats: ManuscriptFloat[];
} {
  const sections: SectionNode[] = [];
  const floats: ManuscriptFloat[] = [];
  let titleTex = "";

  let secCount = 0;
  let subCount = 0;
  let subsubCount = 0;
  let inAppendix = false;
  let figCount = 0;
  let tblCount = 0;

  for (const file of files) {
    const lines = file.content.split(/\r?\n/);

    // Extract \title{...} from main file if not yet found
    if (!titleTex) {
      const titleIdx = file.content.search(/\\title(?:\[[^\]]*\])?\s*\{/);
      if (titleIdx !== -1) {
        const braceIdx = file.content.indexOf("{", titleIdx);
        const arg = readBracedArg(file.content, braceIdx);
        if (arg) titleTex = arg.value.replace(/\s+/g, " ").trim();
      }
    }

    // Track section/subsection/subsubsection with exact 1-indexed line numbers
    for (let i = 0; i < lines.length; i++) {
      const rawLine = lines[i];
      const noComment = rawLine.replace(/(^|[^\\])%.*$/, "$1");
      if (/\\appendix\b/.test(noComment)) {
        inAppendix = true;
        secCount = 0;
        subCount = 0;
        subsubCount = 0;
      }

      const secMatch = noComment.match(/\\(section|subsection|subsubsection)\*?(?:\[[^\]]*\])?\s*\{/);
      if (secMatch) {
        const cmd = secMatch[1];
        const bracePos = noComment.indexOf("{", secMatch.index);
        const arg = readBracedArg(noComment, bracePos);
        const rawTitle = arg ? arg.value : noComment.slice(bracePos + 1).replace(/}.*$/, "");
        const title = stripLatexToPlain(rawTitle);

        let level: 1 | 2 | 3 = 1;
        let numStr = "";
        if (cmd === "section") {
          level = 1;
          secCount++;
          subCount = 0;
          subsubCount = 0;
          numStr = inAppendix ? String.fromCharCode(64 + secCount) : String(secCount);
        } else if (cmd === "subsection") {
          level = 2;
          if (secCount === 0) secCount = 1;
          subCount++;
          subsubCount = 0;
          const major = inAppendix ? String.fromCharCode(64 + secCount) : String(secCount);
          numStr = `${major}.${subCount}`;
        } else {
          level = 3;
          if (secCount === 0) secCount = 1;
          if (subCount === 0) subCount = 1;
          subsubCount++;
          const major = inAppendix ? String.fromCharCode(64 + secCount) : String(secCount);
          numStr = `${major}.${subCount}.${subsubCount}`;
        }

        // Capture a plain-text excerpt of the following ~25 lines for keyword anchoring
        const excerptLines = lines.slice(i + 1, Math.min(lines.length, i + 26)).join("\n");
        const nextSecIdx = excerptLines.search(/\\(?:sub)*section\*?\s*\{/);
        const sliced = nextSecIdx > 0 ? excerptLines.slice(0, nextSecIdx) : excerptLines;

        if (sections.length > 0 && sections[sections.length - 1].filePath === file.filePath) {
          sections[sections.length - 1].endLineNumber = Math.max(sections[sections.length - 1].lineNumber, i);
        }

        sections.push({
          id: `sec-${sections.length + 1}`,
          level,
          number: numStr,
          title,
          filePath: file.filePath,
          lineNumber: i + 1,
          endLineNumber: lines.length,
          plainExcerpt: stripLatexToPlain(sliced),
        });
      }
    }

    // Extract figure / table environments for Author Response macros
    const floatRe = /\\begin\{(figure|table)\*?\}([\s\S]*?)\\end\{\1\*?\}/g;
    let fm: RegExpExecArray | null;
    while ((fm = floatRe.exec(file.content)) !== null) {
      const kind = fm[1] as "figure" | "table";
      const inner = fm[2];
      const lineNumber = file.content.slice(0, fm.index).split(/\r?\n/).length;
      const num = kind === "figure" ? ++figCount : ++tblCount;

      let caption = "";
      const capIdx = inner.search(/\\caption(?:\[[^\]]*\])?\s*\{/);
      if (capIdx !== -1) {
        const arg = readBracedArg(inner, inner.indexOf("{", capIdx));
        if (arg) caption = arg.value.replace(/\s+/g, " ").trim();
      }

      const labelMatch = inner.match(/\\label\{([^}]+)\}/);
      const images: string[] = [];
      const imgRe = /\\includegraphics(?:\[[^\]]*\])?\{([^}]+)\}/g;
      let im: RegExpExecArray | null;
      while ((im = imgRe.exec(inner)) !== null) {
        images.push(im[1].trim());
      }

      const subcaptions: string[] = [];
      const subRe = /\\subfloat\[([^\]]*)\]/g;
      let sm: RegExpExecArray | null;
      while ((sm = subRe.exec(inner)) !== null) {
        subcaptions.push(sm[1].trim());
      }

      floats.push({
        key: `${kind === "figure" ? "fig" : "tbl"}-${num}`,
        kind,
        num,
        roman: toRomanNumeral(num),
        label: labelMatch ? labelMatch[1].trim() : "",
        caption,
        images,
        subcaptions,
        rawInner: inner,
        filePath: file.filePath,
        lineNumber,
      });
    }
  }

  return { titleTex, sections, floats };
}

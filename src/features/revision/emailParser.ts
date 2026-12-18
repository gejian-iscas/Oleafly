import { romanToInt } from "./latexOutline";
import type { ParsedEmailDraft, ReviewSeverity, SectionNode } from "./types";

const STOP_WORDS = new Set([
  "the", "and", "for", "that", "this", "with", "from", "are", "was", "were",
  "have", "has", "had", "not", "but", "can", "will", "would", "should", "could",
  "may", "might", "also", "into", "about", "than", "then", "their", "there",
  "these", "those", "which", "while", "where", "when", "what", "how", "why",
  "who", "your", "paper", "manuscript", "authors", "author", "work", "section",
  "sections", "figure", "figures", "table", "tables", "algorithm", "please",
  "more", "some", "such", "only", "very", "much", "many", "most", "other",
  "been", "being", "does", "did", "done", "make", "made", "well", "clear",
  "clearly", "good", "better", "need", "needs", "however", "although", "provide",
  "provides", "using", "used", "under", "within", "between",
]);

function tokenize(s: string): string[] {
  return String(s || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

const REVIEWER_HEADER_RE =
  /^(?:[-=_*#\s]{0,16})(?:(Associate\s+Editor|Editor[- ]in[- ]Chief|Handling\s+Editor|Meta[- ]?Review(?:er)?|AE\s+Comments?)|(Reviewer|Referee|Review)\s*(?:#|No\.?|:)?\s*(\d+)|(R\d+)\s*[:：\-])(?:[-=_*#\s:：]*)$/i;

const STOP_SECTION_RE =
  /^(?:Additional\s+Questions\s*:|Confidential\s+Comments\b|Reviewer\s+Metadata\b|Please\s+rate\s+the\s+manuscript\b|\*{6,})/i;

const SKIP_LINE_RE =
  /^(?:From:|To:|Cc:|Sent:|Date:|Subject:|Manuscript ID:|Recommendation\s*:|Comments(?:\s+to\s+the\s+Author)?\s*:|Editor\s+Comments|Reviewer\s+Comments|Please\s+note\s+that\s+some\s+reviewers|Dear\s+(?:Prof|Dr|Author)|Thank\s+you\s+for\s+submitting|Sincerely,|Best\s+regards,|\*{5,}|-{5,}|={5,})/i;

const MAJOR_HINT =
  /\b(major|critical|serious|fundamental|flaw|invalid|incorrect|wrong|unconvincing|not convincing|missing|baseline|ablation|threat model|proof|security|privacy|leak|leakage|insufficient|novelty|weak|overclaim|unfair|must|scalability|recovery|authorization|durability|replay|compromise|workload|utility)\b/i;

const MINOR_HINT =
  /\b(minor|typo|typos|typographical|grammar|grammatical|spelling|nit|formatting|editorial|punctuation|caption|font|spacing|readability|polish|phrasing|clarify|presentation)\b/i;

const NAMED_SECTION_KEYWORDS = [
  "abstract",
  "introduction",
  "related work",
  "background",
  "system design",
  "methodology",
  "threat model",
  "security analysis",
  "evaluation",
  "experiment",
  "discussion",
  "conclusion",
  "appendix",
];

/**
 * Parses ScholarOne / IEEE / ACM / Markdown peer-review decision emails into
 * structured comments and auto-anchors each item to the closest manuscript section & line.
 */
export function parseReviewEmail(rawText: string, sections: SectionNode[]): ParsedEmailDraft[] {
  const text = String(rawText || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");

  const indexedSections = sections.map((sec) => ({
    sec,
    secTitleLow: sec.title.toLowerCase(),
    secNumStr: sec.number.toLowerCase(),
    lowerExcerpt: `${sec.title} ${sec.plainExcerpt}`.toLowerCase(),
    tokens: new Set(tokenize(`${sec.title} ${sec.plainExcerpt}`)),
  }));

  function matchBestAnchor(
    commentText: string,
    explicitLocation = "",
  ): { sectionId: string; filePath: string; lineNumber: number; matchReason: string } {
    if (!indexedSections.length) {
      return { sectionId: "", filePath: "", lineNumber: 1, matchReason: "暂无已加载正文" };
    }
    const probeText = `${explicitLocation ? `${explicitLocation} ` : ""}${commentText}`;
    const low = probeText.toLowerCase();

    // 1. Exact quoted phrase match
    const qRe = /["“]([^"”]{8,120})["”]/g;
    let qm: RegExpExecArray | null;
    while ((qm = qRe.exec(commentText)) !== null) {
      const quote = qm[1].trim().toLowerCase();
      const hit = indexedSections.find((s) => s.lowerExcerpt.includes(quote));
      if (hit) {
        return {
          sectionId: hit.sec.id,
          filePath: hit.sec.filePath,
          lineNumber: hit.sec.lineNumber,
          matchReason: `精确引文匹配 (§${hit.sec.number})`,
        };
      }
    }

    // 2. Explicit section numbers (prefer explicit Location header)
    const targetSecNums: string[] = [];
    const secSource = explicitLocation || commentText;
    const secRefRe = /\b(?:Sections?|Sec\.?|§)\s*([0-9]+|[IVX]+)(?:[-.][A-Z0-9]+)?/gi;
    let sm: RegExpExecArray | null;
    while ((sm = secRefRe.exec(secSource)) !== null) {
      const rawRef = sm[1];
      if (/^\d+$/.test(rawRef)) targetSecNums.push(rawRef);
      else if (/^[IVX]+$/i.test(rawRef)) {
        const ar = romanToInt(rawRef);
        if (ar) targetSecNums.push(String(ar));
      }
    }

    const locLow = (explicitLocation || low).toLowerCase();
    const mentionedSecNames = NAMED_SECTION_KEYWORDS.filter((k) => locLow.includes(k));
    const cTokens = tokenize(commentText);

    let best = indexedSections[0];
    let bestScore = -1;
    let bestReason = "默认锚定 (建议核对)";

    for (const item of indexedSections) {
      let score = 0;
      let secMatched = false;

      if (targetSecNums.length) {
        const primary = targetSecNums[0];
        if (item.secNumStr === primary || item.secNumStr.startsWith(`${primary}.`)) {
          score += 22;
          secMatched = true;
        } else if (
          targetSecNums.some((n) => item.secNumStr === n || item.secNumStr.startsWith(`${n}.`))
        ) {
          score += 14;
          secMatched = true;
        }
      }

      if (!secMatched && mentionedSecNames.length) {
        if (mentionedSecNames.some((k) => item.secTitleLow.includes(k))) {
          score += 14;
          secMatched = true;
        }
      }

      let overlap = 0;
      for (const t of cTokens) {
        if (item.tokens.has(t)) overlap++;
      }
      score += overlap * 3.5;

      if (score > bestScore) {
        bestScore = score;
        best = item;
        if (explicitLocation && secMatched) bestReason = `Location 匹配 (§${item.sec.number})`;
        else if (secMatched && overlap > 0) bestReason = `章节 §${item.sec.number} + 关键词`;
        else if (secMatched) bestReason = `匹配章节 §${item.sec.number}`;
        else if (overlap >= 2) bestReason = `关键词匹配 (§${item.sec.number})`;
        else bestReason = "默认锚定 (建议核对)";
      }
    }

    return {
      sectionId: best.sec.id,
      filePath: best.sec.filePath,
      lineNumber: best.sec.lineNumber,
      matchReason: bestReason,
    };
  }

  // Step 1: Split email into Editor / Reviewer blocks
  const lines = text.split("\n");
  const blocks: Array<{ reviewer: string; text: string }> = [];
  let curReviewer: string | null = null;
  let curLines: string[] = [];

  const pushBlock = () => {
    if (curReviewer && curLines.length) {
      blocks.push({ reviewer: curReviewer, text: curLines.join("\n").trim() });
    }
    curLines = [];
  };

  for (const line of lines) {
    const trimmed = line.trim();
    const hm = trimmed.match(REVIEWER_HEADER_RE);
    if (hm) {
      pushBlock();
      if (hm[1]) curReviewer = /Editor[- ]in[- ]Chief/i.test(hm[1]) ? "EIC" : "AE";
      else if (hm[3]) curReviewer = `R${hm[3]}`;
      else if (hm[4]) curReviewer = hm[4].toUpperCase();
      continue;
    }
    const inlineHm = trimmed.match(/^(?:Reviewer|Referee)\s*#?(\d+)\s*[:：]\s+(.+)$/i);
    if (inlineHm) {
      pushBlock();
      curReviewer = `R${inlineHm[1]}`;
      curLines.push(inlineHm[2]);
      continue;
    }
    if (curReviewer) curLines.push(line);
  }
  pushBlock();

  if (!blocks.length && text.trim()) {
    blocks.push({ reviewer: "R1", text: text.trim() });
  }

  // Step 2: Parse each reviewer's comments
  const results: ParsedEmailDraft[] = [];
  const counters: Record<string, { Major: number; Minor: number }> = {};

  for (const blk of blocks) {
    const rev = blk.reviewer;
    if (!counters[rev]) counters[rev] = { Major: 0, Minor: 0 };

    // Strip ScholarOne "Additional Questions:" questionnaire tail
    const rawLines = blk.text.split("\n");
    const cleanLines: string[] = [];
    for (const rl of rawLines) {
      if (STOP_SECTION_RE.test(rl.trim())) break;
      cleanLines.push(rl);
    }
    const cleanBlock = cleanLines.join("\n").trim();
    if (!cleanBlock) continue;

    const items: Array<{
      title: string;
      text: string;
      explicitLoc: string;
      severity: ReviewSeverity;
    }> = [];

    // Strategy A: Markdown Detailed Comments (### 1. Title ...)
    if (/^###\s+\d+\.\s+/m.test(cleanBlock)) {
      const detailSplit = cleanBlock.split(/^##\s+Detailed\s+Comments\s*$/im);
      const targetText = detailSplit.length > 1 ? detailSplit[1] : cleanBlock;
      const chunks = targetText
        .split(/(?=^###\s+\d+\.\s+)/m)
        .map((c) => c.trim())
        .filter(Boolean);

      for (const chunk of chunks) {
        const m = chunk.match(/^###\s+(\d+\.\s+[^\n]+)\n([\s\S]*)$/);
        if (!m) continue;
        const heading = m[1].trim();
        let body = m[2].trim();
        let explicitLoc = "";
        const locM = body.match(/^\*\*Location:\s*([^*]+)\*\*\s*/i);
        if (locM) {
          explicitLoc = locM[1].trim();
          body = body.slice(locM[0].length).trim();
        }
        const flatBody = body.replace(/\n+/g, " ").replace(/\s+/g, " ").trim();
        const isMinor = MINOR_HINT.test(heading) && !MAJOR_HINT.test(heading);
        items.push({
          title: heading,
          text: `${explicitLoc ? `[Location: ${explicitLoc}] ` : ""}${flatBody}`,
          explicitLoc,
          severity: isMinor ? "Minor" : "Major",
        });
      }
    } else {
      // Strategy B: Numbered / Bulleted / Pros-Cons / Editor prose
      let activeMode: "normal" | "skip" | "major" | "minor" = "normal";
      let curItem: {
        lines: string[];
        fromParagraph: boolean;
        isWeakness: boolean;
        mode: "normal" | "skip" | "major" | "minor";
      } | null = null;
      const hasNumberedItems =
        /^\s*(?:[-*•]\s+)?(?:\d+\.|\(\d+\)|\[\d+\]|[WQCMP]\d+\s*[:.)])\s+/m.test(cleanBlock);

      const flushItem = () => {
        if (!curItem) return;
        const body = curItem.lines.join(" ").replace(/\s+/g, " ").trim();
        const { fromParagraph, isWeakness, mode } = curItem;
        curItem = null;
        if (body.length < 18 || mode === "skip") return;
        if (
          fromParagraph &&
          hasNumberedItems &&
          /^(?:This paper|The paper|In this paper|Summary)\b/i.test(body)
        ) {
          return;
        }

        let sev: ReviewSeverity = "Major";
        if (mode === "minor") sev = "Minor";
        else if (mode === "major" || isWeakness || rev === "AE" || rev === "EIC") sev = "Major";
        else if (MINOR_HINT.test(body) && !MAJOR_HINT.test(body)) sev = "Minor";
        else if (MAJOR_HINT.test(body)) sev = "Major";
        else sev = body.length > 140 ? "Major" : "Minor";

        items.push({ title: "", text: body, explicitLoc: "", severity: sev });
      };

      for (const rawLine of cleanLines) {
        const t = rawLine.trim();
        if (!t) {
          if (curItem?.fromParagraph) flushItem();
          continue;
        }
        if (SKIP_LINE_RE.test(t) && t.length < 160) {
          flushItem();
          continue;
        }
        if (/^(?:##\s*)?(?:Pros|Strengths?|Summary|Overview)\s*[:：]?$/i.test(t)) {
          flushItem();
          activeMode = "skip";
          continue;
        }
        if (
          /^(?:##\s*)?(?:Cons|Weaknesses?|Major\s+(?:Comments?|Concerns?|Issues?|Points?)|Summary\s+of\s+Limitation(?:s)?|Main\s+Concerns?|Detailed\s+Comments?)\s*[:：]?$/i.test(
            t,
          )
        ) {
          flushItem();
          activeMode = "major";
          continue;
        }
        if (
          /^(?:##\s*)?(?:Minor\s+(?:Comments?|Issues?|Points?|Suggestions?)|Typos?(?:\s+and\s+.*)?|Editorial\s+Comments?|Nits?)\s*[:：]?$/i.test(
            t,
          )
        ) {
          flushItem();
          activeMode = "minor";
          continue;
        }
        if (activeMode === "skip") continue;

        const itemStart = t.match(
          /^(?:[-*•]\s+)?(?:(?:\(?\d+\)|\d+\.|\[\d+\])|(?:Major|Minor)?\s*(?:Comment|Issue|Concern|Point|Question|Weakness)\s*#?\d+\s*[:.)\-]|[WQCMP]\d+\s*[:.)\-])\s*(.*)$/i,
        );
        if (itemStart) {
          flushItem();
          const rest = (itemStart[1] || "").trim();
          curItem = {
            lines: rest ? [rest] : [],
            fromParagraph: false,
            isWeakness: /^[-*•\s]*W\d+\b/i.test(t),
            mode: activeMode,
          };
          continue;
        }

        const bulletStart = t.match(/^[-*•]\s+(.+)$/);
        if (bulletStart) {
          flushItem();
          curItem = {
            lines: [bulletStart[1].trim()],
            fromParagraph: false,
            isWeakness: false,
            mode: activeMode,
          };
          continue;
        }

        if (!curItem) {
          curItem = { lines: [t], fromParagraph: true, isWeakness: false, mode: activeMode };
        } else {
          curItem.lines.push(t);
        }
      }
      flushItem();
    }

    for (const it of items) {
      counters[rev][it.severity]++;
      const idx = counters[rev][it.severity];
      const prefix = it.severity === "Major" ? "M" : "m";
      const id = `${rev}-${prefix}${idx}`;
      const anchor = matchBestAnchor(it.text, it.explicitLoc);
      const firstSentence =
        it.title ||
        it.text.split(
          /(?<!\b(?:Eq|Fig|Tab|Sec|Alg|Thm|Def|Ref|vs|Dr|Prof|e\.g|i\.e))(?<=[.!?])\s+/,
        )[0] ||
        it.text;
      const summary = firstSentence.length > 90 ? `${firstSentence.slice(0, 87)}...` : firstSentence;

      results.push({
        id,
        reviewer: rev,
        severity: it.severity,
        sectionId: anchor.sectionId,
        filePath: anchor.filePath,
        lineNumber: anchor.lineNumber,
        matchReason: anchor.matchReason,
        zhSummary: summary,
        originalText: it.text,
        plan: "待填写具体修改方案与实验/文字修订记录。",
        selected: true,
      });
    }
  }

  return results;
}

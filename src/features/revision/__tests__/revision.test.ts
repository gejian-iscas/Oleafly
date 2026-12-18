import { describe, expect, it } from "vitest";
import { parseReviewEmail } from "../emailParser";
import { extractManuscriptStructure } from "../latexOutline";
import { buildAuthorResponseTex } from "../responseExporter";

const SAMPLE_TEX = `
\\title{PrivateMem: Secure Agent Memory}
\\begin{document}
\\section{Introduction}
We study secure agent memory and authorization enforcement.
\\begin{figure}[t]
\\includegraphics[width=\\linewidth]{figures/overview.pdf}
\\caption{System overview.}
\\label{fig:overview}
\\end{figure}
\\section{Evaluation}
\\subsection{Latency Breakdown}
We measure median search latency of 2.63 ms in Table II.
\\begin{table}[t]
\\caption{Latency comparison.}
\\begin{tabular}{lcc}\\toprule
Method & Median (ms) & Overhead \\\\\\midrule
PrivateMem & 2.63 & 1.2x \\\\\\bottomrule
\\end{tabular}
\\end{table}
\\end{document}
`;

const SAMPLE_EMAIL = `
Associate Editor
Comments to the Author:
PrivateMem addresses an important problem, but latency baselines and recovery guarantees need clarification.

Reviewer: 1
Recommendation: Reject
Comments:
## Detailed Comments

### 1. Missing matched latency baseline
**Location: Section 2 and Table II.**

Please report plaintext BM25 latency under the same workload and hardware.

### 2. Figure 1 does not expose motivating failure sequences
**Location: Section 1 and Figure 1.**

Figure 1 labels stale recall but does not trace the operation and interruption step.

Additional Questions:
1. Is the paper clearly written? Yes.
`;

describe("Oleafly Revision Workbench", () => {
  it("extracts hierarchical sections, figures, and tables with line numbers", () => {
    const res = extractManuscriptStructure([{ filePath: "main.tex", content: SAMPLE_TEX }]);
    expect(res.titleTex).toBe("PrivateMem: Secure Agent Memory");
    expect(res.sections.map((s) => s.number)).toEqual(["1", "2", "2.1"]);
    expect(res.floats.map((f) => f.key)).toEqual(["fig-1", "tbl-1"]);
  });

  it("parses ScholarOne AE + Markdown Reviewer email and strips Additional Questions", () => {
    const { sections } = extractManuscriptStructure([
      { filePath: "main.tex", content: SAMPLE_TEX },
    ]);
    const drafts = parseReviewEmail(SAMPLE_EMAIL, sections);
    expect(drafts.length).toBe(3);
    expect(drafts[0].reviewer).toBe("AE");
    expect(drafts[1].reviewer).toBe("R1");
    expect(drafts[1].originalText).not.toContain("Additional Questions");
    expect(drafts[1].sectionId).toBe(sections[1].id);
  });

  it("exports Author Response matching response_letter.tex template with float macros", () => {
    const { titleTex, sections, floats } = extractManuscriptStructure([
      { filePath: "main.tex", content: SAMPLE_TEX },
    ]);
    const drafts = parseReviewEmail(SAMPLE_EMAIL, sections);
    const comments = drafts.map(({ selected: _s, ...rest }) => ({
      ...rest,
      completed: false,
      plan: "We added a matched plaintext BM25 baseline in Table II and updated Figure 1.",
    }));

    const tex = buildAuthorResponseTex({
      comments,
      sections,
      floats,
      meta: {
        manuscriptId: "TDSC-2026-0001",
        titleTex,
        toLine: "Editor-in-Chief and Associate Editor",
        journal: "IEEE Transactions on Dependable and Secure Computing",
        coverSummary: "We have revised the manuscript thoroughly.",
        leadAuthor: "First Author",
        coAuthors: "Co-Author A, Co-Author B",
      },
    });

    expect(tex).toContain("\\definecolor{edtcolor}{RGB}{102,8,116}");
    expect(tex).toContain("\\newenvironment{modifblock}");
    expect(tex).toContain("\\newcommand{\\replyFigureI}");
    expect(tex).toContain("\\newcommand{\\replyTableII}");
    expect(tex).toContain("Response to the Associate Editor");
    expect(tex).toContain("Response to Reviewer 1");
  });
});

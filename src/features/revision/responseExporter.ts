import { romanToInt, toRomanNumeral } from "./latexOutline";
import type {
  ManuscriptFloat,
  ResponseLetterMeta,
  ReviewComment,
  SectionNode,
} from "./types";

export function escapeLatexText(str: string): string {
  return String(str || "")
    .replace(/\\/g, "\\textbackslash{}")
    .replace(/([%&#_$])/g, "\\$1")
    .replace(/\{/g, "\\{")
    .replace(/\}/g, "\\}")
    .replace(/\^/g, "\\textasciicircum{}")
    .replace(/~/g, "\\textasciitilde{}");
}

export function detectReferencedFloatKeys(comment: ReviewComment): string[] {
  if (Array.isArray(comment.floatKeys)) return [...comment.floatKeys];
  const text = `${comment.originalText || ""} ${comment.plan || ""}`;
  const keys = new Set<string>();

  const figRe = /\bFig(?:ure)?s?\.?\s*([0-9]+|[IVX]+)(?:\s*(?:and|,|-)\s*([0-9]+|[IVX]+))?/gi;
  let m: RegExpExecArray | null;
  while ((m = figRe.exec(text)) !== null) {
    const n1 = romanToInt(m[1]);
    if (n1) keys.add(`fig-${n1}`);
    if (m[2]) {
      const n2 = romanToInt(m[2]);
      if (n2) keys.add(`fig-${n2}`);
    }
  }

  const tblRe = /\bTab(?:le)?s?\.?\s*([0-9]+|[IVX]+)(?:\s*(?:and|,|-)\s*([0-9]+|[IVX]+))?/gi;
  while ((m = tblRe.exec(text)) !== null) {
    const n1 = romanToInt(m[1]);
    if (n1) keys.add(`tbl-${n1}`);
    if (m[2]) {
      const n2 = romanToInt(m[2]);
      if (n2) keys.add(`tbl-${n2}`);
    }
  }

  return Array.from(keys);
}

function buildReplyFloatMacro(floatObj: ManuscriptFloat): { macroName: string; def: string } {
  const macroName =
    floatObj.kind === "figure" ? `replyFigure${floatObj.roman}` : `replyTable${floatObj.roman}`;
  const capClean = floatObj.caption ? floatObj.caption.replace(/\s+/g, " ").trim() : "";

  if (floatObj.kind === "figure") {
    let imgLatex = "";
    if (floatObj.images.length > 1) {
      const w = (0.94 / Math.min(floatObj.images.length, 4)).toFixed(3);
      imgLatex = floatObj.images
        .map((img, i) => {
          const sub = floatObj.subcaptions[i]
            ? `\\par (${String.fromCharCode(97 + i)}) ${floatObj.subcaptions[i]}`
            : "";
          return `\\begin{minipage}[t]{${w}\\linewidth}\\centering\\includegraphics[width=\\linewidth]{${img}}${sub}\\end{minipage}`;
        })
        .join("\\hfill\n");
    } else if (floatObj.images.length === 1) {
      imgLatex = `\\includegraphics[width=.83\\linewidth,height=.35\\textheight,keepaspectratio]{${floatObj.images[0]}}`;
    } else {
      imgLatex = `% Insert revised figure graphic here: \\includegraphics[width=.83\\linewidth]{figures/fig${floatObj.num}.pdf}`;
    }

    return {
      macroName,
      def: `\\newcommand{\\${macroName}}[1]{%\n\\par\\smallskip\\noindent\\begin{minipage}{\\linewidth}\\centering\\small\\hypertarget{#1}{}\\textbf{Manuscript Figure ${floatObj.num}. ${capClean}}\\par\\smallskip\n${imgLatex}\n\\end{minipage}\\par\\smallskip\n}`,
    };
  }

  let tabBody = "";
  if (floatObj.rawInner && /\\begin\{(?:tabularx?|tabulary|longtable)\}/.test(floatObj.rawInner)) {
    const match = floatObj.rawInner.match(
      /\\begin\{(tabularx?|tabulary|longtable)\}[\s\S]*?\\end\{\1\}/,
    );
    if (match) tabBody = match[0];
  }
  if (!tabBody) {
    tabBody = `\\begin{tabular}{lcc}\\toprule\n% Insert revised Table ${floatObj.roman} rows here\nMetric & Baseline & Revised \\\\\\midrule\n-- & -- & -- \\\\\\bottomrule\n\\end{tabular}`;
  }

  return {
    macroName,
    def: `\\newcommand{\\${macroName}}[1]{%\n\\par\\smallskip\\noindent\\begin{minipage}{\\linewidth}\\small\\hypertarget{#1}{}\\textbf{Manuscript Table ${floatObj.roman}. ${capClean}}\\par\\smallskip\\centering\\setlength{\\tabcolsep}{3.5pt}\n${tabBody}\n\\end{minipage}\\par\\smallskip\n}`,
  };
}

export function sortReviewerIds(reviewers: string[]): string[] {
  const rank = (r: string) => {
    if (r === "EIC") return 0;
    if (r === "AE") return 1;
    const m = r.match(/^R(\d+)$/i);
    if (m) return 10 + Number.parseInt(m[1], 10);
    return 100;
  };
  return Array.from(new Set(reviewers)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/**
 * Generates a complete, compile-ready Author Response LaTeX file matching
 * the user's exact response_letter.tex template (tcolorbox, modifblock, colors,
 * fixed Cover Letter & per-reply phrases, and reusable Figure/Table macros).
 */
export function buildAuthorResponseTex(params: {
  comments: ReviewComment[];
  sections: SectionNode[];
  floats: ManuscriptFloat[];
  meta: ResponseLetterMeta;
}): string {
  const { comments, sections, floats, meta } = params;
  const today = new Date().toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
  const titleTex = meta.titleTex || "Manuscript Title";

  const floatMap = new Map<string, ManuscriptFloat>();
  for (const f of floats) floatMap.set(f.key, f);

  const usedFloatKeys = new Set<string>();
  const commentFloatMap = new Map<string, string[]>();
  for (const c of comments) {
    const keys = detectReferencedFloatKeys(c);
    commentFloatMap.set(c.id, keys);
    for (const k of keys) usedFloatKeys.add(k);
  }

  const macroDefs: string[] = [];
  const keyToMacro = new Map<string, { macroName: string; obj: ManuscriptFloat }>();
  for (const k of Array.from(usedFloatKeys).sort()) {
    let fObj = floatMap.get(k);
    if (!fObj) {
      const [kindPrefix, numStr] = k.split("-");
      const num = Number.parseInt(numStr, 10) || 1;
      fObj = {
        key: k,
        kind: kindPrefix === "fig" ? "figure" : "table",
        num,
        roman: toRomanNumeral(num),
        label: "",
        caption: "",
        images: [],
        subcaptions: [],
        rawInner: "",
        filePath: "",
        lineNumber: 1,
      };
    }
    const built = buildReplyFloatMacro(fObj);
    keyToMacro.set(k, { macroName: built.macroName, obj: fObj });
    macroDefs.push(built.def);
  }

  const preamble = `\\documentclass[11pt, a4paper]{article}
\\usepackage[top=2.8cm,bottom=2.8cm,left=3.0cm,right=3.0cm]{geometry}
\\usepackage{xcolor}
\\usepackage{amsmath,amssymb}
\\usepackage[most]{tcolorbox}
\\usepackage{enumitem,algorithmic}
\\usepackage{microtype}
\\usepackage{setspace}
\\usepackage[T1]{fontenc}
\\usepackage[utf8]{inputenc}
\\usepackage{booktabs}
\\usepackage{graphicx}
\\usepackage{xltabular}
% Captions inside continued tables have less space above the top rule.
\\setlength{\\abovetopsep}{2pt}
\\AddToHook{env/longtable/begin}{\\setlength{\\abovetopsep}{6pt}}
\\AddToHook{env/xltabular/begin}{\\setlength{\\abovetopsep}{6pt}}
\\usepackage{array}
\\usepackage{makecell}
\\usepackage{multirow}
\\usepackage{threeparttable}
\\usepackage{float}
\\usepackage{needspace}
\\usepackage[caption=false,font=footnotesize]{subfig}
\\usepackage[skip=3pt plus 1pt]{parskip}
\\usepackage{xurl}
\\usepackage[hidelinks]{hyperref}
\\emergencystretch=3em
\\setlength{\\hfuzz}{15pt}
\\hypersetup{colorlinks=true,linkcolor=black,urlcolor=blue}

\\definecolor{edtcolor}{RGB}{102,8,116}
\\definecolor{rv1color}{RGB}{0,70,127}
\\definecolor{quotebg}{RGB}{238,244,251}
\\definecolor{quoterule}{RGB}{90,130,180}
\\definecolor{addcolor}{RGB}{0,80,160}
\\definecolor{needbg}{RGB}{255,248,220}
\\definecolor{needrule}{RGB}{185,120,0}

\\tcbset{
  commentbox/.style={enhanced,colback=quotebg,colframe=quoterule,arc=3pt,
    boxrule=0.7pt,left=7pt,right=7pt,top=5pt,bottom=5pt,
    fontupper=\\itshape\\small},
  needbox/.style={enhanced,colback=needbg,colframe=needrule,arc=3pt,
    boxrule=0.8pt,left=7pt,right=7pt,top=5pt,bottom=5pt,
    fontupper=\\small},
}

\\newlength{\\modiftitlewd}
\\newenvironment{modifblock}[1]{%
  \\par\\smallskip
  \\settowidth{\\modiftitlewd}{\\small\\bfseries #1}%
  \\ifdim\\modiftitlewd > 0.72\\linewidth
    \\noindent\\rule{\\linewidth}{0.4pt}\\par\\nobreak\\vspace{3pt}%
    \\noindent{\\small\\bfseries #1}\\par\\nobreak\\vspace{3pt}%
    \\noindent\\rule{\\linewidth}{0.4pt}%
  \\else
    \\noindent\\makebox[\\linewidth]{\\hrulefill\\enspace{\\small\\bfseries #1}\\enspace\\hrulefill}%
  \\fi
  \\par\\nobreak\\smallskip\\noindent\\ignorespaces
}{\\par\\smallskip\\noindent\\rule{\\linewidth}{0.4pt}\\smallskip}

\\setlist[itemize]{leftmargin=1.8em,itemsep=2pt,topsep=4pt}
\\setlist[enumerate]{leftmargin=1.6em,topsep=2pt,itemsep=2pt}

\\newcommand{\\replylabel}{\\noindent\\textcolor{rv1color}{\\textbf{Response.}}\\enspace}

% Reuse the same revised tables and figures wherever a reply cites them.
${macroDefs.join("\n\n")}
`;

  const cover = `\\begin{document}

\\begin{center}
{\\LARGE\\bfseries Author Response}\\\\[1em]
{\\large ${today}}
\\end{center}
\\bigskip
\\noindent Original manuscript ID: \\textbf{${escapeLatexText(meta.manuscriptId || "TBD")}}

\\noindent Title of Manuscript: \\textbf{${titleTex}}

\\medskip\\noindent\\textbf{To:} ${meta.toLine || "Editor-in-Chief and Associate Editor"}

\\bigskip
Dear Editor and Reviewers,

We sincerely thank you for the careful evaluation of our manuscript and for your detailed comments on the method and its evaluation.

${meta.coverSummary || "In the revised manuscript, we have carefully addressed all comments from the Editor and Reviewers."} The following pages reproduce the relevant changes. Page numbers refer to the highlighted manuscript.

Thank you once again for your consideration. We hope that the revised manuscript is now suitable for further consideration by \\textit{${escapeLatexText(meta.journal || "this journal")}}.

\\bigskip\\noindent Yours sincerely,\\\\[0.7\\baselineskip]
${meta.leadAuthor || "Lead Author"}

\\medskip\\noindent On behalf of all co-authors:\\\\
${meta.coAuthors || "Co-authors"}
`;

  const secMap = new Map<string, SectionNode>();
  for (const s of sections) secMap.set(s.id, s);

  const revs = sortReviewerIds(comments.map((c) => c.reviewer));
  const bodySections = revs
    .map((rev) => {
      const revComments = comments.filter((c) => c.reviewer === rev);
      if (!revComments.length) return "";
      const secHeading =
        rev === "AE"
          ? "\\clearpage\\section*{\\textcolor{edtcolor}{Response to the Associate Editor}}\\noindent\\rule{\\linewidth}{0.4pt}"
          : rev === "EIC"
            ? "\\clearpage\\section*{\\textcolor{edtcolor}{Response to the Editor-in-Chief}}\\noindent\\rule{\\linewidth}{0.4pt}"
            : `\\clearpage\\section*{\\textcolor{rv1color}{Response to Reviewer ${rev.replace(/^R/, "")}}}\\noindent\\rule{\\linewidth}{0.4pt}`;

      const itemsTex = revComments
        .map((c, idx) => {
          const sec = secMap.get(c.sectionId);
          const secLabel = sec ? `Section ${sec.number} (${sec.title})` : "Revised Manuscript";
          const tagId = `${rev}.${idx + 1}`;
          const fKeys = commentFloatMap.get(c.id) || [];

          const floatLinks = fKeys
            .map((k) => {
              const info = keyToMacro.get(k);
              if (!info) return "";
              const targetId = `${tagId}-${k}`;
              const disp =
                info.obj.kind === "figure" ? `Fig. ${info.obj.num}` : `Table ${info.obj.roman}`;
              return `\\hyperlink{${targetId}}{${disp}}`;
            })
            .filter(Boolean);

          const floatCalls = fKeys
            .map((k) => {
              const info = keyToMacro.get(k);
              if (!info) return "";
              const targetId = `${tagId}-${k}`;
              return `\\${info.macroName}{${targetId}}`;
            })
            .filter(Boolean)
            .join("\n\n");

          const locItem = `\\item \\textbf{${escapeLatexText(secLabel)}${floatLinks.length ? `, ${floatLinks.join(" and ")}` : ""}.} ${escapeLatexText(c.zhSummary || "Updated manuscript text and supporting evidence.")}`;
          const excerptHint = c.filePath
            ? `% Revised excerpt from ${c.filePath}:${c.lineNumber}`
            : "% Insert revised manuscript excerpt here.";

          return `\\needspace{4\\baselineskip}\\noindent{\\large\\bfseries ${tagId}  ${escapeLatexText(c.zhSummary || c.id)}}

\\begin{tcolorbox}[commentbox,breakable]${escapeLatexText(c.originalText)}\\end{tcolorbox}

\\replylabel ${escapeLatexText(c.plan)}

\\smallskip\\noindent\\textit{The specific changes are located in the manuscript as follows:}\\par\\begin{enumerate}[leftmargin=1.7em,topsep=2pt,itemsep=0pt]

${locItem}

\\end{enumerate}

\\needspace{4\\baselineskip}\\smallskip\\noindent\\textit{For convenience, the affected revised manuscript text, tables, and figures are reproduced below:}\\par\\nopagebreak
\\begin{modifblock}{${escapeLatexText(secLabel)}}{\\small\\color{addcolor}${excerptHint}}\\end{modifblock}
${floatCalls ? `\n${floatCalls}\n` : ""}`;
        })
        .join("\n\n");

      return `${secHeading}\n\n${itemsTex}`;
    })
    .filter(Boolean)
    .join("\n\n");

  return `${preamble}\n${cover}\n${bodySections}\n\n\\end{document}\n`;
}

export function buildRevisionMarkdown(comments: ReviewComment[], sections: SectionNode[]): string {
  const secMap = new Map(sections.map((s) => [s.id, s]));
  const revs = sortReviewerIds(comments.map((c) => c.reviewer));
  const lines: string[] = ["# Paper Revision Checklist", ""];

  for (const rev of revs) {
    lines.push(`## ${rev}`, "");
    const list = comments.filter((c) => c.reviewer === rev);
    for (const c of list) {
      const sec = secMap.get(c.sectionId);
      const loc = sec ? `§${sec.number} ${sec.title} (${c.filePath}:${c.lineNumber})` : "Unanchored";
      lines.push(`- [${c.completed ? "x" : " "}] **${c.id}** (${c.severity}) · ${c.zhSummary}`);
      lines.push(`  - Location: \`${loc}\``);
      lines.push(`  - Reviewer: ${c.originalText}`);
      lines.push(`  - Plan: ${c.plan}`);
      lines.push("");
    }
  }
  return lines.join("\n");
}

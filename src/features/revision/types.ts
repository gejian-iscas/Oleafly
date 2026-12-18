export type ReviewSeverity = "Major" | "Minor";

export interface SectionNode {
  id: string;
  level: 1 | 2 | 3;
  number: string;
  title: string;
  filePath: string;
  lineNumber: number;
  endLineNumber: number;
  plainExcerpt: string;
}

export interface ManuscriptFloat {
  key: string; // e.g. "fig-1", "tbl-2"
  kind: "figure" | "table";
  num: number;
  roman: string;
  label: string;
  caption: string;
  images: string[];
  subcaptions: string[];
  rawInner: string;
  filePath: string;
  lineNumber: number;
}

export interface ReviewComment {
  id: string;
  reviewer: string; // Dynamic: "EIC" | "AE" | "R1" | "R2" | ...
  severity: ReviewSeverity;
  sectionId: string;
  filePath: string;
  lineNumber: number;
  matchReason: string;
  zhSummary: string;
  originalText: string;
  plan: string;
  completed: boolean;
  floatKeys?: string[];
}

export interface ParsedEmailDraft extends Omit<ReviewComment, "completed"> {
  selected: boolean;
}

export interface ResponseLetterMeta {
  manuscriptId: string;
  titleTex: string;
  toLine: string;
  journal: string;
  coverSummary: string;
  leadAuthor: string;
  coAuthors: string;
}

export interface RevisionSidecarData {
  version: 2;
  updatedAt: string;
  responseMeta: ResponseLetterMeta;
  comments: ReviewComment[];
}

/**
 * Clean 5-method bridge connecting the Revision panel to Oleafly's workspace,
 * CodeMirror editor, SyncTeX PDF viewer, and Tauri filesystem.
 */
export interface OleaflyHostAdapter {
  /** Read a UTF-8 file relative to the active project root (return null if missing). */
  readProjectFile: (relativePath: string) => Promise<string | null>;
  /** Write a UTF-8 file relative to the active project root (auto-create parent dirs). */
  writeProjectFile: (relativePath: string, content: string) => Promise<void>;
  /** Open the file in Oleafly's editor at 1-indexed lineNumber and trigger SyncTeX PDF jump. */
  jumpToSourceLine: (filePath: string, lineNumber: number) => Promise<void>;
  /** Return the currently active editor file path (relative) and 1-indexed cursor line. */
  getCurrentCursor: () => Promise<{ filePath: string; lineNumber: number } | null>;
  /** Return the relative path of the project's main .tex entry file (e.g. "main.tex"). */
  getMainTexPath: () => string;
  /** Optional: trigger Oleafly's built-in Tectonic/latexmk compilation. */
  triggerCompile?: () => Promise<void>;
  /** Optional: show a toast notification in Oleafly's UI. */
  notify?: (message: string, kind?: "info" | "success" | "error") => void;
}

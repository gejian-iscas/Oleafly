import { create } from "zustand";
import { collectProjectTexFiles, extractManuscriptStructure } from "./latexOutline";
import { buildAuthorResponseTex, buildRevisionMarkdown } from "./responseExporter";
import type {
  ManuscriptFloat,
  OleaflyHostAdapter,
  ResponseLetterMeta,
  ReviewComment,
  RevisionSidecarData,
  SectionNode,
} from "./types";

const SIDECAR_PATH = ".revision/reviews.json";

const DEFAULT_META: ResponseLetterMeta = {
  manuscriptId: "TBD",
  titleTex: "",
  toLine: "Editor-in-Chief and Associate Editor",
  journal: "IEEE Transactions on Dependable and Secure Computing",
  coverSummary:
    "In the revised manuscript, we have carefully addressed all comments from the Editor and Reviewers.",
  leadAuthor: "Lead Author",
  coAuthors: "Co-authors",
};

interface RevisionStoreState {
  loading: boolean;
  sections: SectionNode[];
  floats: ManuscriptFloat[];
  comments: ReviewComment[];
  responseMeta: ResponseLetterMeta;
  activeReviewer: string; // "ALL" or reviewer id
  activeSectionId: string | null;
  onlyMajor: boolean;
  onlyUnresolved: boolean;
  activeCommentId: string | null;

  loadProject: (adapter: OleaflyHostAdapter) => Promise<void>;
  persistSidecar: (adapter: OleaflyHostAdapter) => Promise<void>;
  importComments: (
    adapter: OleaflyHostAdapter,
    incoming: ReviewComment[],
    mode: "replace" | "append",
  ) => Promise<void>;
  toggleComplete: (adapter: OleaflyHostAdapter, id: string) => Promise<void>;
  updateComment: (
    adapter: OleaflyHostAdapter,
    id: string,
    patch: Partial<ReviewComment>,
  ) => Promise<void>;
  deleteComment: (adapter: OleaflyHostAdapter, id: string) => Promise<void>;
  reanchorToCursor: (adapter: OleaflyHostAdapter, id: string) => Promise<void>;
  exportAuthorResponseTex: (adapter: OleaflyHostAdapter, targetPath?: string) => Promise<string>;
  exportMarkdownChecklist: (adapter: OleaflyHostAdapter, targetPath?: string) => Promise<string>;
  setFilter: (patch: {
    activeReviewer?: string;
    activeSectionId?: string | null;
    onlyMajor?: boolean;
    onlyUnresolved?: boolean;
    activeCommentId?: string | null;
  }) => void;
}

export const useRevisionStore = create<RevisionStoreState>((set, get) => ({
  loading: false,
  sections: [],
  floats: [],
  comments: [],
  responseMeta: DEFAULT_META,
  activeReviewer: "ALL",
  activeSectionId: null,
  onlyMajor: false,
  onlyUnresolved: false,
  activeCommentId: null,

  loadProject: async (adapter) => {
    set({ loading: true });
    try {
      const mainTex = adapter.getMainTexPath();
      const files = await collectProjectTexFiles(mainTex, adapter.readProjectFile);
      const { titleTex, sections, floats } = extractManuscriptStructure(files);

      let comments: ReviewComment[] = [];
      let responseMeta: ResponseLetterMeta = {
        ...DEFAULT_META,
        titleTex: titleTex || DEFAULT_META.titleTex,
      };

      const sidecarRaw = await adapter.readProjectFile(SIDECAR_PATH);
      if (sidecarRaw) {
        try {
          const parsed = JSON.parse(sidecarRaw) as Partial<RevisionSidecarData>;
          if (Array.isArray(parsed.comments)) comments = parsed.comments;
          if (parsed.responseMeta) {
            responseMeta = {
              ...responseMeta,
              ...parsed.responseMeta,
              titleTex: parsed.responseMeta.titleTex || titleTex || DEFAULT_META.titleTex,
            };
          }
        } catch {
          adapter.notify?.("无法解析 .revision/reviews.json，已使用空列表", "error");
        }
      }

      set({ sections, floats, comments, responseMeta, loading: false });
    } catch (err) {
      set({ loading: false });
      adapter.notify?.(`加载返修数据失败: ${String(err)}`, "error");
    }
  },

  persistSidecar: async (adapter) => {
    const { comments, responseMeta } = get();
    const payload: RevisionSidecarData = {
      version: 2,
      updatedAt: new Date().toISOString(),
      responseMeta,
      comments,
    };
    await adapter.writeProjectFile(SIDECAR_PATH, JSON.stringify(payload, null, 2));
  },

  importComments: async (adapter, incoming, mode) => {
    const next = mode === "replace" ? incoming : [...get().comments, ...incoming];
    set({ comments: next, activeReviewer: "ALL", activeSectionId: null });
    await get().persistSidecar(adapter);
    adapter.notify?.(`已导入 ${incoming.length} 条审稿意见并保存至 ${SIDECAR_PATH}`, "success");
  },

  toggleComplete: async (adapter, id) => {
    set({
      comments: get().comments.map((c) => (c.id === id ? { ...c, completed: !c.completed } : c)),
    });
    await get().persistSidecar(adapter);
  },

  updateComment: async (adapter, id, patch) => {
    set({
      comments: get().comments.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    });
    await get().persistSidecar(adapter);
  },

  deleteComment: async (adapter, id) => {
    set({
      comments: get().comments.filter((c) => c.id !== id),
      activeCommentId: get().activeCommentId === id ? null : get().activeCommentId,
    });
    await get().persistSidecar(adapter);
  },

  reanchorToCursor: async (adapter, id) => {
    const cursor = await adapter.getCurrentCursor();
    if (!cursor) {
      adapter.notify?.("请先在编辑器中点击目标源码行", "info");
      return;
    }
    const { sections } = get();
    const matchedSec =
      sections.find(
        (s) =>
          s.filePath === cursor.filePath &&
          cursor.lineNumber >= s.lineNumber &&
          cursor.lineNumber <= s.endLineNumber,
      ) || sections.find((s) => s.filePath === cursor.filePath);

    await get().updateComment(adapter, id, {
      filePath: cursor.filePath,
      lineNumber: cursor.lineNumber,
      sectionId: matchedSec?.id ?? "",
      matchReason: `手动锚定 (${cursor.filePath}:${cursor.lineNumber})`,
    });
    adapter.notify?.(`已锚定到 ${cursor.filePath}:${cursor.lineNumber}`, "success");
  },

  exportAuthorResponseTex: async (adapter, targetPath = "response_letter.tex") => {
    const { comments, sections, floats, responseMeta } = get();
    const tex = buildAuthorResponseTex({ comments, sections, floats, meta: responseMeta });
    await adapter.writeProjectFile(targetPath, tex);
    adapter.notify?.(`已按模板导出 ${targetPath}`, "success");
    return tex;
  },

  exportMarkdownChecklist: async (adapter, targetPath = ".revision/revision_checklist.md") => {
    const { comments, sections } = get();
    const md = buildRevisionMarkdown(comments, sections);
    await adapter.writeProjectFile(targetPath, md);
    adapter.notify?.(`已导出返修清单 ${targetPath}`, "success");
    return md;
  },

  setFilter: (patch) => set((state) => ({ ...state, ...patch })),
}));

export function useRevisionPendingBadge(): number {
  return useRevisionStore((state) => state.comments.filter((c) => !c.completed).length);
}

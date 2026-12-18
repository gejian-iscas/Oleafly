import { useEffect, useMemo, useState } from "react";
import { RevisionEmailModal } from "./RevisionEmailModal";
import { detectReferencedFloatKeys, sortReviewerIds } from "./responseExporter";
import { useRevisionStore } from "./revisionStore";
import type { OleaflyHostAdapter } from "./types";

interface RevisionSidebarPanelProps {
  adapter: OleaflyHostAdapter;
}

const REVIEWER_BADGE_COLORS: Record<string, string> = {
  EIC: "bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950 dark:text-purple-200 dark:border-purple-800",
  AE: "bg-fuchsia-100 text-fuchsia-800 border-fuchsia-200 dark:bg-fuchsia-950 dark:text-fuchsia-200 dark:border-fuchsia-800",
  R1: "bg-blue-100 text-blue-800 border-blue-200 dark:bg-blue-950 dark:text-blue-200 dark:border-blue-800",
  R2: "bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950 dark:text-emerald-200 dark:border-emerald-800",
  R3: "bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950 dark:text-amber-200 dark:border-amber-800",
  R4: "bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950 dark:text-rose-200 dark:border-rose-800",
};

function getReviewerBadgeClass(rev: string): string {
  return (
    REVIEWER_BADGE_COLORS[rev] ||
    "bg-slate-100 text-slate-800 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700"
  );
}

/**
 * Native Oleafly Revision Workbench Sidebar Panel.
 * Note: Strictly avoids Tailwind `ring-*` and `outline-*` utilities to satisfy
 * Oleafly's `src/styles/no-outline-utilities.test.ts` CI gate.
 */
export function RevisionSidebarPanel({ adapter }: RevisionSidebarPanelProps) {
  const {
    loading,
    sections,
    comments,
    activeReviewer,
    activeSectionId,
    onlyMajor,
    onlyUnresolved,
    activeCommentId,
    loadProject,
    importComments,
    toggleComplete,
    updateComment,
    reanchorToCursor,
    exportAuthorResponseTex,
    exportMarkdownChecklist,
    setFilter,
  } = useRevisionStore();

  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [expandedOriginal, setExpandedOriginal] = useState<Record<string, boolean>>({});

  useEffect(() => {
    void loadProject(adapter);
  }, [adapter, loadProject]);

  const reviewers = useMemo(() => sortReviewerIds(comments.map((c) => c.reviewer)), [comments]);

  const sectionCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of comments) {
      if (!c.sectionId) continue;
      map.set(c.sectionId, (map.get(c.sectionId) || 0) + 1);
    }
    return map;
  }, [comments]);

  const filteredComments = useMemo(() => {
    return comments.filter((c) => {
      if (activeReviewer !== "ALL" && c.reviewer !== activeReviewer) return false;
      if (activeSectionId && c.sectionId !== activeSectionId) return false;
      if (onlyMajor && c.severity !== "Major") return false;
      if (onlyUnresolved && c.completed) return false;
      return true;
    });
  }, [comments, activeReviewer, activeSectionId, onlyMajor, onlyUnresolved]);

  const completedCount = comments.filter((c) => c.completed).length;
  const progressPct = comments.length ? Math.round((completedCount / comments.length) * 100) : 0;

  return (
    <div className="flex h-full w-full flex-col bg-neutral-50 text-neutral-900 dark:bg-neutral-950 dark:text-neutral-100">
      {/* Header & Action Bar */}
      <div className="space-y-2 border-b border-neutral-200 bg-white px-3 py-2.5 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-semibold tracking-tight">论文返修工作台</div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadProject(adapter)}
              className="rounded border border-neutral-200 px-2 py-1 text-[11px] hover:bg-neutral-100 dark:border-neutral-700 dark:hover:bg-neutral-800"
            >
              刷新章节
            </button>
            <button
              type="button"
              onClick={() => setEmailModalOpen(true)}
              className="rounded bg-blue-600 px-2 py-1 text-[11px] font-medium text-white hover:bg-blue-700"
            >
              粘贴审稿邮件
            </button>
          </div>
        </div>

        {/* Export & Progress Row */}
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="text-neutral-500 dark:text-neutral-400">
            已完成 {completedCount}/{comments.length} ({progressPct}%)
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void exportAuthorResponseTex(adapter)}
              disabled={comments.length === 0}
              className="rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100 disabled:opacity-40 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
            >
              导出 Response.tex
            </button>
            <button
              type="button"
              onClick={() => void exportMarkdownChecklist(adapter)}
              disabled={comments.length === 0}
              className="rounded border border-neutral-200 px-2 py-0.5 text-[11px] text-neutral-600 hover:bg-neutral-100 disabled:opacity-40 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
            >
              导出 MD
            </button>
          </div>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-neutral-200 dark:bg-neutral-800">
          <div
            className="h-full bg-emerald-500 transition-all"
            style={{ width: `${progressPct}%` }}
          />
        </div>

        {/* Dynamic Reviewer & Severity Filters */}
        <div className="flex flex-wrap items-center gap-1 pt-0.5">
          <button
            type="button"
            onClick={() => setFilter({ activeReviewer: "ALL" })}
            className={`rounded px-2 py-0.5 text-[11px] font-medium ${
              activeReviewer === "ALL"
                ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
                : "bg-neutral-100 text-neutral-600 hover:bg-neutral-200 dark:bg-neutral-800 dark:text-neutral-300"
            }`}
          >
            全部 ({comments.length})
          </button>
          {reviewers.map((rev) => (
            <button
              key={rev}
              type="button"
              onClick={() => setFilter({ activeReviewer: rev })}
              className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                activeReviewer === rev
                  ? "border-blue-600 bg-blue-600 text-white"
                  : getReviewerBadgeClass(rev)
              }`}
            >
              {rev} ({comments.filter((c) => c.reviewer === rev).length})
            </button>
          ))}
          <button
            type="button"
            onClick={() => setFilter({ onlyMajor: !onlyMajor })}
            className={`rounded border px-2 py-0.5 text-[11px] ${
              onlyMajor
                ? "border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                : "border-neutral-200 text-neutral-600 dark:border-neutral-700 dark:text-neutral-400"
            }`}
          >
            仅 Major
          </button>
          <button
            type="button"
            onClick={() => setFilter({ onlyUnresolved: !onlyUnresolved })}
            className={`rounded border px-2 py-0.5 text-[11px] ${
              onlyUnresolved
                ? "border-amber-500 bg-amber-50 text-amber-700 dark:bg-amber-950 dark:text-amber-300"
                : "border-neutral-200 text-neutral-600 dark:border-neutral-700 dark:text-neutral-400"
            }`}
          >
            未完成
          </button>
        </div>
      </div>

      {/* Section Density Navigator */}
      {sections.length > 0 && (
        <div className="max-h-40 overflow-y-auto border-b border-neutral-200 bg-white/70 px-2 py-1.5 dark:border-neutral-800 dark:bg-neutral-900/50">
          <div className="mb-1 flex items-center justify-between px-1 text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
            <span>章节审稿密度 ({sections.length})</span>
            {activeSectionId && (
              <button
                type="button"
                onClick={() => setFilter({ activeSectionId: null })}
                className="text-blue-600 hover:underline dark:text-blue-400"
              >
                清除章节筛选
              </button>
            )}
          </div>
          <div className="space-y-0.5">
            {sections.map((sec) => {
              const count = sectionCounts.get(sec.id) || 0;
              const isSelected = activeSectionId === sec.id;
              const indentClass = sec.level === 3 ? "pl-5" : sec.level === 2 ? "pl-3" : "pl-1.5";
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => {
                    setFilter({ activeSectionId: isSelected ? null : sec.id });
                    void adapter.jumpToSourceLine(sec.filePath, sec.lineNumber);
                  }}
                  className={`flex w-full items-center justify-between rounded py-1 pr-2 text-left text-[11px] ${indentClass} ${
                    isSelected
                      ? "bg-blue-50 font-medium text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                      : "hover:bg-neutral-100 dark:hover:bg-neutral-800/70"
                  }`}
                >
                  <span className="truncate">
                    <span className="mr-1 font-mono text-[10px] text-neutral-400">
                      {sec.number}
                    </span>
                    {sec.title}
                  </span>
                  {count > 0 && (
                    <span className="ml-2 shrink-0 rounded-full bg-rose-100 px-1.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-950 dark:text-rose-300">
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* 3-Layer Structured Review Cards */}
      <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
        {loading && (
          <div className="py-6 text-center text-xs text-neutral-400">正在扫描项目章节...</div>
        )}
        {!loading && filteredComments.length === 0 && (
          <div className="rounded-lg border border-dashed border-neutral-300 p-6 text-center text-xs text-neutral-500 dark:border-neutral-700 dark:text-neutral-400">
            {comments.length === 0
              ? "点击上方「粘贴审稿邮件」一键解析并锚定审稿意见"
              : "当前筛选条件下没有匹配的审稿意见"}
          </div>
        )}

        {filteredComments.map((c) => {
          const isFocused = activeCommentId === c.id;
          const isOrigOpen = !!expandedOriginal[c.id];
          const floatKeys = detectReferencedFloatKeys(c);

          return (
            <div
              key={c.id}
              onClick={() => setFilter({ activeCommentId: c.id })}
              className={`space-y-2 rounded-lg border bg-white p-3 transition-colors dark:bg-neutral-900 ${
                isFocused
                  ? "border-blue-500 bg-blue-50/20 dark:border-blue-400 dark:bg-blue-950/20"
                  : "border-neutral-200 dark:border-neutral-800"
              } ${c.completed ? "opacity-65" : ""}`}
            >
              {/* Card Header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={c.completed}
                    onChange={() => void toggleComplete(adapter, c.id)}
                    onClick={(e) => e.stopPropagation()}
                  />
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-bold ${getReviewerBadgeClass(c.reviewer)}`}
                  >
                    {c.id}
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                      c.severity === "Major"
                        ? "bg-rose-50 text-rose-700 dark:bg-rose-950 dark:text-rose-300"
                        : "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
                    }`}
                  >
                    {c.severity}
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (c.filePath) void adapter.jumpToSourceLine(c.filePath, c.lineNumber);
                    }}
                    className="rounded border border-neutral-200 px-1.5 py-0.5 text-[10px] text-blue-600 hover:bg-blue-50 dark:border-neutral-700 dark:text-blue-400 dark:hover:bg-blue-950"
                  >
                    跳源码/PDF
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void reanchorToCursor(adapter, c.id);
                    }}
                    title="将此意见重新锚定到当前编辑器光标行"
                    className="rounded border border-neutral-200 px-1.5 py-0.5 text-[10px] text-neutral-600 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
                  >
                    改锚点
                  </button>
                </div>
              </div>

              {/* Layer 1: Chinese Key Point */}
              <input
                type="text"
                value={c.zhSummary}
                onChange={(e) => void updateComment(adapter, c.id, { zhSummary: e.target.value })}
                className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-xs font-semibold text-neutral-900 hover:border-neutral-200 focus:border-blue-500 focus:bg-white dark:text-neutral-100 dark:hover:border-neutral-700 dark:focus:bg-neutral-950"
              />

              {/* Layer 2: Collapsible Reviewer Original Quote */}
              <div className="rounded border border-neutral-200/80 bg-neutral-50 px-2 py-1.5 dark:border-neutral-800 dark:bg-neutral-950">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setExpandedOriginal((prev) => ({ ...prev, [c.id]: !prev[c.id] }));
                  }}
                  className="mb-1 text-[10px] font-medium text-neutral-500 hover:text-neutral-700 dark:text-neutral-400"
                >
                  {isOrigOpen ? "▼ 收起审稿原文" : "▶ 展开审稿原文"} · {c.matchReason}
                </button>
                <p
                  className={`text-[11px] leading-relaxed text-neutral-600 dark:text-neutral-300 ${
                    isOrigOpen ? "" : "line-clamp-2"
                  }`}
                >
                  {c.originalText}
                </p>
              </div>

              {/* Layer 3: Revision Plan / Response Draft */}
              <div className="space-y-1">
                <div className="text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                  修改方案与 Response 草稿
                </div>
                <textarea
                  value={c.plan}
                  rows={2}
                  onChange={(e) => void updateComment(adapter, c.id, { plan: e.target.value })}
                  className="w-full rounded border border-neutral-200 bg-neutral-50 p-1.5 text-xs text-neutral-800 focus:border-emerald-500 focus:bg-white dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
                />
              </div>

              {/* Cited Figures/Tables Badges */}
              {floatKeys.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 pt-0.5">
                  <span className="text-[10px] text-neutral-400">关联图表:</span>
                  {floatKeys.map((fk) => (
                    <span
                      key={fk}
                      className="rounded bg-indigo-50 px-1.5 py-0.5 font-mono text-[10px] text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300"
                    >
                      {fk.toUpperCase()}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <RevisionEmailModal
        open={emailModalOpen}
        sections={sections}
        onClose={() => setEmailModalOpen(false)}
        onImport={(incoming, mode) => importComments(adapter, incoming, mode)}
      />
    </div>
  );
}

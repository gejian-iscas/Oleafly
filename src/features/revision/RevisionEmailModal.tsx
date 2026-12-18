import { useState } from "react";
import { parseReviewEmail } from "./emailParser";
import type { ParsedEmailDraft, ReviewComment, ReviewSeverity, SectionNode } from "./types";

interface RevisionEmailModalProps {
  open: boolean;
  sections: SectionNode[];
  onClose: () => void;
  onImport: (comments: ReviewComment[], mode: "replace" | "append") => Promise<void>;
}

const REVIEWER_PRESETS = ["EIC", "AE", "R1", "R2", "R3", "R4", "R5", "R6"];

export function RevisionEmailModal({
  open,
  sections,
  onClose,
  onImport,
}: RevisionEmailModalProps) {
  const [rawEmail, setRawEmail] = useState("");
  const [drafts, setDrafts] = useState<ParsedEmailDraft[]>([]);
  const [mode, setMode] = useState<"replace" | "append">("replace");

  if (!open) return null;

  const handleParse = () => {
    const parsed = parseReviewEmail(rawEmail, sections);
    setDrafts(parsed);
  };

  const selectedDrafts = drafts.filter((d) => d.selected);
  const majorCount = selectedDrafts.filter((d) => d.severity === "Major").length;
  const revCount = new Set(selectedDrafts.map((d) => d.reviewer)).size;

  const updateDraft = (idx: number, patch: Partial<ParsedEmailDraft>) => {
    setDrafts((prev) => prev.map((item, i) => (i === idx ? { ...item, ...patch } : item)));
  };

  const handleConfirm = async () => {
    const comments: ReviewComment[] = selectedDrafts.map(({ selected: _s, ...rest }) => ({
      ...rest,
      completed: false,
    }));
    await onImport(comments, mode);
    setRawEmail("");
    setDrafts([]);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div className="flex max-h-[86vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xl dark:border-neutral-700 dark:bg-neutral-900">
        <div className="flex items-center justify-between border-b border-neutral-200 px-4 py-3 dark:border-neutral-700">
          <div>
            <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              粘贴审稿邮件自动解析与章节锚定
            </h2>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              支持 IEEE / ScholarOne / ACM / Markdown 审稿格式，自动过滤问卷尾部并匹配源码章节
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded px-2 py-1 text-xs text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            关闭
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto p-4">
          <div className="space-y-2">
            <textarea
              value={rawEmail}
              onChange={(e) => setRawEmail(e.target.value)}
              rows={7}
              placeholder="直接粘贴完整的 Editor / Reviewer 审稿决定邮件..."
              className="w-full rounded-lg border border-neutral-300 bg-neutral-50 p-2.5 font-mono text-xs text-neutral-800 focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-200"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-3 text-xs text-neutral-600 dark:text-neutral-400">
                <label className="flex cursor-pointer items-center gap-1">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={mode === "replace"}
                    onChange={() => setMode("replace")}
                  />
                  替换当前列表
                </label>
                <label className="flex cursor-pointer items-center gap-1">
                  <input
                    type="radio"
                    name="import-mode"
                    checked={mode === "append"}
                    onChange={() => setMode("append")}
                  />
                  追加到现有列表
                </label>
              </div>
              <button
                type="button"
                onClick={handleParse}
                disabled={!rawEmail.trim()}
                className="rounded-md bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-700 disabled:opacity-40"
              >
                解析邮件并自动锚定
              </button>
            </div>
          </div>

          {drafts.length > 0 && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-neutral-600 dark:text-neutral-300">
                已识别 {revCount} 位审稿人 · 勾选 {selectedDrafts.length} / {drafts.length} 条意见（
                {majorCount} 条 Major）
              </div>
              <div className="space-y-2">
                {drafts.map((d, idx) => (
                  <div
                    key={`${d.id}-${idx}`}
                    className={`space-y-1.5 rounded-lg border p-2.5 ${
                      d.selected
                        ? "border-neutral-200 bg-white dark:border-neutral-700 dark:bg-neutral-900"
                        : "border-neutral-200/60 bg-neutral-100/60 opacity-60 dark:border-neutral-800 dark:bg-neutral-950"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="checkbox"
                          checked={d.selected}
                          onChange={(e) => updateDraft(idx, { selected: e.target.checked })}
                        />
                        <select
                          value={d.reviewer}
                          onChange={(e) => updateDraft(idx, { reviewer: e.target.value })}
                          className="rounded border border-neutral-300 bg-neutral-50 px-1.5 py-0.5 text-xs font-semibold dark:border-neutral-700 dark:bg-neutral-800"
                        >
                          {REVIEWER_PRESETS.map((r) => (
                            <option key={r} value={r}>
                              {r}
                            </option>
                          ))}
                        </select>
                        <select
                          value={d.severity}
                          onChange={(e) =>
                            updateDraft(idx, { severity: e.target.value as ReviewSeverity })
                          }
                          className="rounded border border-neutral-300 bg-neutral-50 px-1.5 py-0.5 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                        >
                          <option value="Major">Major</option>
                          <option value="Minor">Minor</option>
                        </select>
                        <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[11px] text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                          {d.matchReason}
                        </span>
                      </div>

                      <select
                        value={d.sectionId}
                        onChange={(e) => {
                          const sec = sections.find((s) => s.id === e.target.value);
                          if (sec) {
                            updateDraft(idx, {
                              sectionId: sec.id,
                              filePath: sec.filePath,
                              lineNumber: sec.lineNumber,
                              matchReason: `手动选择 (§${sec.number})`,
                            });
                          }
                        }}
                        className="max-w-[230px] truncate rounded border border-neutral-300 bg-neutral-50 px-1.5 py-0.5 text-xs dark:border-neutral-700 dark:bg-neutral-800"
                      >
                        <option value="">未锚定章节</option>
                        {sections.map((sec) => (
                          <option key={sec.id} value={sec.id}>
                            §{sec.number} {sec.title}
                          </option>
                        ))}
                      </select>
                    </div>

                    <input
                      type="text"
                      value={d.zhSummary}
                      onChange={(e) => updateDraft(idx, { zhSummary: e.target.value })}
                      className="w-full rounded border border-neutral-200 px-2 py-1 text-xs font-medium text-neutral-800 focus:border-blue-500 dark:border-neutral-700 dark:bg-neutral-950 dark:text-neutral-100"
                    />
                    <p className="line-clamp-3 text-[11px] leading-relaxed text-neutral-500 dark:text-neutral-400">
                      {d.originalText}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-neutral-200 px-4 py-2.5 dark:border-neutral-700">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-neutral-300 px-3 py-1.5 text-xs text-neutral-700 hover:bg-neutral-100 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-800"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={selectedDrafts.length === 0}
            className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700 disabled:opacity-40"
          >
            确认导入 {selectedDrafts.length} 条意见
          </button>
        </div>
      </div>
    </div>
  );
}

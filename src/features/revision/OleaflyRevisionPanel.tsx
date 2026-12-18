import { useMemo } from "react";
import { getCurrentLine, gotoLine } from "@/components/editor/cm/controller";
import { forwardFromCursor } from "@/features/synctex-forward";
import { readFileContent, writeFileContent } from "@/lib/tauri";
import { resolveEffectiveMainDoc } from "@/lib/tex-root";
import { useFilesStore } from "@/store/files";
import { useSettingsStore } from "@/store/settings";
import { useToastStore } from "@/store/toast";
import { RevisionSidebarPanel } from "./RevisionSidebarPanel";
import type { OleaflyHostAdapter } from "./types";

/**
 * Native Oleafly wrapper for the Paper Revision Workbench sidebar panel.
 * Bridges Oleafly's Tauri filesystem, CodeMirror editor, SyncTeX forward jump,
 * and toast notifications to the revision workbench store and UI.
 */
export function OleaflyRevisionPanel() {
  const projectId = useFilesStore((s) => s.projectId);

  const adapter = useMemo<OleaflyHostAdapter | null>(() => {
    if (!projectId) return null;

    return {
      readProjectFile: async (relativePath) => {
        try {
          const content = await readFileContent(projectId, relativePath, true);
          return content.length > 0 ? content : null;
        } catch {
          return null;
        }
      },

      writeProjectFile: async (relativePath, content) => {
        await writeFileContent(projectId, relativePath, content);
      },

      jumpToSourceLine: async (filePath, lineNumber) => {
        useSettingsStore.getState().revealEditor();
        await useFilesStore.getState().openFile(filePath);
        window.setTimeout(() => {
          gotoLine(lineNumber);
          window.setTimeout(() => {
            void forwardFromCursor();
          }, 60);
        }, 80);
      },

      getCurrentCursor: async () => {
        const activePath = useFilesStore.getState().activePath;
        const lineNumber = getCurrentLine();
        if (!activePath || lineNumber == null) return null;
        return { filePath: activePath, lineNumber };
      },

      getMainTexPath: () => resolveEffectiveMainDoc().mainDoc || "main.tex",

      notify: (message, kind = "info") => {
        useToastStore.getState().push(kind, message);
      },
    };
  }, [projectId]);

  if (!adapter) {
    return (
      <div className="flex h-full w-full items-center justify-center p-6 text-center text-xs text-neutral-500 dark:text-neutral-400">
        请先打开一个 LaTeX 论文项目以使用返修工作台
      </div>
    );
  }

  return <RevisionSidebarPanel adapter={adapter} />;
}

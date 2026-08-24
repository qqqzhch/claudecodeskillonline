// 共享事件名称
export const PROJECT_FILES_CHANGED = "project-files-changed";

export function emitProjectFilesChanged() {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(PROJECT_FILES_CHANGED));
  }
}

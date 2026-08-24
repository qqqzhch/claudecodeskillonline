// apps/ui/components/file-explorer/types.ts

export interface FileEntry {
  name: string;
  type: "file" | "directory" | "symlink";
  size: number;
  modified: string;
  path: string;
}

export interface TreeNode {
  entry: FileEntry;
  children: TreeNode[];
  loaded: boolean;
}

export interface FilesResponse {
  path: string;
  parentPath: string | null;
  files: FileEntry[];
}

import { useEffect, useState } from "react";

/** A folder project on this computer, for the context strip: where it is, and its branch if it's a Git repo. */
export function useFolderInfo(projectId: string | null) {
  const [info, setInfo] = useState<{ path: string; branch: string | null } | null>(null);
  useEffect(() => {
    setInfo(null);
    const code = window.mates.code as typeof window.mates.code | undefined;
    if (!projectId || !code?.folderInfo) return;
    let live = true;
    code.folderInfo(projectId).then((found) => live && setInfo(found), () => undefined);
    return () => {
      live = false;
    };
  }, [projectId]);
  return info;
}

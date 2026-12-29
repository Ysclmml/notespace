import { useState } from "react";
import { DetailDialog } from "../../app/shell/DetailDialog";
import { MenuIcon } from "../../app/shell/icons";

export function DocumentProperties({ metadata, zh }: { metadata: string; zh: boolean }) {
  const [open, setOpen] = useState(false);
  const title = zh ? "文档属性" : "Properties";
  return (
    <div className="document-metadata">
      <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <MenuIcon name="file" />
        {title}
      </button>
      {open && (
        <DetailDialog
          title={title}
          closeLabel={zh ? "关闭" : "Close"}
          className="metadata-review"
          onClose={() => setOpen(false)}
        >
          <p>
            {zh
              ? "此处只读。切换到源码即可修改文档属性。"
              : "Read only. Switch to source to edit these properties."}
          </p>
          <pre>{metadata}</pre>
        </DetailDialog>
      )}
    </div>
  );
}

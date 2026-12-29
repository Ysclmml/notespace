use super::{
    clipboard_image::PREVIEW_IMAGE_EXTENSIONS, current_file_manager_platform, external_url,
    is_ignored_workspace_directory, rename::workspace_child, BackendError, BackendResult,
    FileManagerPlatform, WorkspaceNodeKind,
};
use std::path::{Path, PathBuf};

pub(super) fn attachment_kind(path: &Path) -> WorkspaceNodeKind {
    // A dotfile without a file extension is never a system-open target.
    let Some(ext) = path.extension().and_then(|s| s.to_str()) else {
        return WorkspaceNodeKind::Other;
    };
    let ext = ext.to_ascii_lowercase();
    if PREVIEW_IMAGE_EXTENSIONS.contains(&ext.as_str()) {
        WorkspaceNodeKind::Image
    } else if matches!(
        ext.as_str(),
        "pdf" | "doc" | "docx" | "xls" | "xlsx" | "ppt" | "pptx" | "odt" | "ods" | "odp"
    ) {
        WorkspaceNodeKind::Office
    } else {
        WorkspaceNodeKind::Other
    }
}

fn checked_document(root: &Path, path: &Path) -> BackendResult<PathBuf> {
    let root = root
        .canonicalize()
        .map_err(|error| BackendError::io("workspace", error))?;
    let target = workspace_child(&root, path)?;
    let relative = target
        .strip_prefix(&root)
        .map_err(|_| BackendError::new("outsideWorkspace", "missing root"))?;
    if !target.is_file()
        || attachment_kind(&target) != WorkspaceNodeKind::Office
        || relative.components().any(|part| {
            let name = part.as_os_str().to_string_lossy();
            is_ignored_workspace_directory(&name) || name.contains(':')
        })
    {
        return Err(BackendError::new(
            "unsupportedDocument",
            "expected a PDF or office document inside this workspace",
        ));
    }
    Ok(target)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn open_workspace_attachment(workspace_root: String, path: String) -> BackendResult<()> {
    tauri::async_runtime::spawn_blocking(move || {
        let target = checked_document(Path::new(&workspace_root), Path::new(&path))?;
        let program = match current_file_manager_platform()? {
            FileManagerPlatform::MacOs => "/usr/bin/open",
            FileManagerPlatform::Linux => "xdg-open",
            FileManagerPlatform::Windows => {
                return external_url::open_windows_target(&target.to_string_lossy())
            }
        };
        let status = std::process::Command::new(program)
            .arg(&target)
            .status()
            .map_err(|error| BackendError::io("open document", error))?;
        if status.success() {
            Ok(())
        } else {
            Err(BackendError::new(
                "externalOpenFailed",
                "system application could not open the document",
            ))
        }
    })
    .await
    .map_err(|_| BackendError::new("io", "document launcher stopped"))?
}

#[cfg(test)]
mod tests {
    use super::super::{list_workspace_path, tests::TestDirectory};
    use super::*;
    use std::fs;

    #[test]
    fn optional_attachments_are_recursive_and_are_never_text() {
        let tmp = TestDirectory::new("attachments");
        let root = tmp.path().canonicalize().unwrap();
        let folder = root.join("资料");
        fs::create_dir(&folder).unwrap();
        for file in [
            "a.md",
            "b.go",
            "c.PNG",
            "d.PDF",
            "e.zip",
            "f",
            ".g.jpg",
            ".a.md.markdown-workspace-3-0.tmp",
        ] {
            fs::write(folder.join(file), [255, 254]).unwrap();
        }
        fs::create_dir(folder.join("target")).unwrap();
        let basic = list_workspace_path(&root, false, false).unwrap();
        assert_eq!(basic[0].children.len(), 2);
        let all = list_workspace_path(&root, false, true).unwrap();
        use WorkspaceNodeKind::*;
        assert_eq!(
            all[0].children.iter().map(|n| n.kind).collect::<Vec<_>>(),
            [Markdown, Text, Image, Office, Other, Other]
        );
        let hidden = list_workspace_path(&root, true, true).unwrap();
        assert_eq!(hidden[0].children.len(), 7);
    }

    #[test]
    fn system_open_only_accepts_workspace_documents() {
        let tmp = TestDirectory::new("office");
        let root = tmp.path().canonicalize().unwrap();
        let folder = root.join("root");
        fs::create_dir(&folder).unwrap();
        for name in ["空 格.PDF", "a.docx", "a.xlsx", "a.pptx"] {
            let file = folder.join(name);
            fs::write(&file, []).unwrap();
            assert_eq!(checked_document(&folder, &file).unwrap(), file);
        }
        for name in [
            "run.command",
            "invoice.pdf.exe",
            "a.zip",
            "test.md",
            "图片.png",
            ".pdf",
        ] {
            let file = folder.join(name);
            fs::write(&file, []).unwrap();
            assert!(checked_document(&folder, &file).is_err());
        }
        let outside = root.join("outer.pdf");
        fs::write(&outside, []).unwrap();
        assert!(checked_document(&folder, &outside).is_err());
        assert!(checked_document(&folder, &folder.join("../outer.pdf")).is_err());
        assert!(checked_document(&folder, &folder.join("missing.pdf")).is_err());
        #[cfg(unix)]
        {
            let link = folder.join("link.pdf");
            std::os::unix::fs::symlink(&outside, &link).unwrap();
            assert!(checked_document(&folder, &link).is_err());
            assert!(list_workspace_path(&folder, true, true)
                .unwrap()
                .iter()
                .all(|n| n.path != link.to_string_lossy()));
        }
    }
}

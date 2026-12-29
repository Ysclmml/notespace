use super::{
    display_path, filesystem, is_ignored_workspace_directory, is_markdown_path,
    is_single_workspace_entry_name, is_supported_text_path, text_extension, BackendError,
    BackendResult,
};
use std::io;
use std::path::{Component, Path};

#[derive(Debug, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RenamedEntry {
    path: String,
    disk_revision: Option<String>,
}

// A transient candidate list, never an index. Only old-name candidates cross
// back to the webview for Markdown parsing, not the whole workspace.
#[derive(Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReferenceCandidates {
    paths: Vec<String>,
    skipped: usize,
    skip_reasons: SkipReasons,
}

#[derive(Debug, Default, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SkipReasons {
    budget: usize,
    oversized: usize,
    unsupported: usize,
    unreadable: usize,
    blocked: usize,
}

#[tauri::command(rename_all = "camelCase")]
pub async fn rename_link_candidates(
    paths: Vec<String>,
    old_name: String,
    mentions: Option<bool>,
) -> BackendResult<ReferenceCandidates> {
    tauri::async_runtime::spawn_blocking(move || {
        scan_candidates(&paths, &old_name, mentions.unwrap_or(false))
    })
    .await
    .map_err(|_| BackendError::new("renameScanFailed", "could not scan references"))
}

fn scan_candidates(paths: &[String], old_name: &str, mentions: bool) -> ReferenceCandidates {
    const FILE_LIMIT: u64 = 2 * 1024 * 1024;
    let mut remaining = 64 * 1024 * 1024;
    let mut result = ReferenceCandidates::default();
    let stem = Path::new(old_name)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(old_name)
        .to_lowercase();
    for (index, path) in paths.iter().enumerate() {
        if index >= 5000 || remaining == 0 {
            result.skip_reasons.budget += paths.len() - index;
            break;
        }
        let file = Path::new(path);
        let Ok(meta) = file.symlink_metadata() else {
            result.skip_reasons.unreadable += 1;
            continue;
        };
        if !meta.is_file() || !is_markdown_path(file) {
            result.skip_reasons.unsupported += 1;
            continue;
        }
        if meta.len() > FILE_LIMIT {
            result.skip_reasons.oversized += 1;
            continue;
        }
        if meta.len() > remaining {
            result.skip_reasons.budget += 1;
            continue;
        }
        if super::comparable_path(file) != file {
            result.skip_reasons.unsupported += 1;
            continue;
        }
        remaining -= meta.len();
        let content = match super::open_document_path(file) {
            Ok(super::OpenDocumentResult::Editable { content, .. }) => content,
            Ok(super::OpenDocumentResult::Blocked { .. }) => {
                result.skip_reasons.blocked += 1;
                continue;
            }
            Err(_) => {
                result.skip_reasons.unreadable += 1;
                continue;
            }
        };
        if (mentions && content.to_lowercase().contains(&stem))
            || (!mentions
                && (content.contains(']') || content.contains('<'))
                && (stem == "index"
                    || content.contains(['%', '&', '\\'])
                    || content.to_lowercase().contains(&stem)))
        {
            result.paths.push(path.clone());
        }
    }
    let s = &result.skip_reasons;
    result.skipped = s.budget + s.oversized + s.unsupported + s.unreadable + s.blocked;
    result
}

#[tauri::command(rename_all = "camelCase")]
pub fn rename_workspace_entry(
    workspace_root: String,
    path: String,
    new_name: String,
    directory: bool,
    expected_revision: Option<String>,
) -> BackendResult<RenamedEntry> {
    rename_entry(
        Path::new(&workspace_root),
        Path::new(&path),
        &new_name,
        directory,
        expected_revision.as_deref(),
    )
}

fn invalid_entry() -> BackendError {
    BackendError::new(
        "invalidEntry",
        "expected a workspace child of the same type",
    )
}

#[tauri::command(rename_all = "camelCase")]
pub fn move_workspace_markdown(
    workspace_root: String,
    path: String,
    destination: String,
    expected_revision: String,
) -> BackendResult<RenamedEntry> {
    let root = Path::new(&workspace_root);
    let source = workspace_child(root, Path::new(&path))?;
    let directory = Path::new(&destination);
    let canonical = root
        .canonicalize()
        .map_err(|error| BackendError::io("workspace", error))?;
    if directory != canonical {
        workspace_child(root, directory)?;
    }
    if !directory.is_dir()
        || source.parent() == Some(directory)
        || !is_markdown_path(&source)
        || directory
            .strip_prefix(&canonical)
            .map_err(|_| invalid_entry())?
            .components()
            .any(|c| {
                c.as_os_str()
                    .to_str()
                    .is_none_or(is_ignored_workspace_directory)
            })
    {
        return Err(invalid_entry());
    }
    let target = directory.join(source.file_name().ok_or_else(invalid_entry)?);
    rename_checked(&source, &target, false, Some(&expected_revision))
}

fn rename_entry(
    root: &Path,
    source: &Path,
    name: &str,
    directory: bool,
    expected: Option<&str>,
) -> BackendResult<RenamedEntry> {
    if !is_single_workspace_entry_name(name) || name.contains(':') {
        return Err(invalid_entry());
    }
    let current = workspace_child(root, source)?;
    rename_checked(&current, &current.with_file_name(name), directory, expected)
}

pub(super) fn workspace_child(root: &Path, source: &Path) -> BackendResult<std::path::PathBuf> {
    // The workspace tree returns absolute paths below the canonical root.
    let mut current = root
        .canonicalize()
        .map_err(|err| BackendError::io("workspace", err))?;
    let relative = source.strip_prefix(&current).map_err(|_| invalid_entry())?;
    if relative.as_os_str().is_empty() {
        return Err(invalid_entry());
    }
    for part in relative.components() {
        let Component::Normal(child) = part else {
            return Err(invalid_entry());
        };
        current.push(child);
        if current
            .symlink_metadata()
            .map_err(|err| BackendError::io("workspace entry", err))?
            .is_symlink()
        {
            return Err(invalid_entry());
        }
    }
    Ok(current)
}

#[tauri::command(rename_all = "camelCase")]
pub fn duplicate_workspace_file(
    workspace_root: String,
    path: String,
    new_name: String,
    expected_revision: Option<String>,
) -> BackendResult<super::OpenDocumentResult> {
    use std::io::Write;
    let source = workspace_child(Path::new(&workspace_root), Path::new(&path))?;
    if !is_single_workspace_entry_name(&new_name)
        || new_name.contains(':')
        || !is_supported_text_path(&source)
        || !source.is_file()
    {
        return Err(invalid_entry());
    }
    let target = source.with_file_name(new_name);
    if !text_extension(&source)
        .is_some_and(|ext| text_extension(&target).is_some_and(|t| t.eq_ignore_ascii_case(ext)))
    {
        return Err(invalid_entry());
    }
    let super::OpenDocumentResult::Editable {
        content,
        disk_revision,
        ..
    } = super::open_document_path(&source)?
    else {
        return Err(invalid_entry());
    };
    if expected_revision.is_some_and(|expected| expected != disk_revision) {
        return Err(filesystem::external_change_error());
    }
    let (temp, mut file) = super::create_temp_file(
        source.parent().ok_or_else(invalid_entry)?,
        target.file_name(),
    )
    .map_err(|error| BackendError::io("copy", error))?;
    let result = (|| {
        file.write_all(content.as_bytes())
            .and_then(|_| file.flush())
            .and_then(|_| file.sync_all())
            .map_err(|error| BackendError::io("copy", error))?;
        drop(file);
        filesystem::check_expected_revision(&source, Some(&disk_revision))?;
        publish_exclusive(&temp, &target)
    })();
    if result.is_err() {
        let _ = std::fs::remove_file(temp);
    }
    result?;
    super::open_document_path(&target)
}

fn publish_exclusive(source: &Path, target: &Path) -> BackendResult<()> {
    rename_exclusive(source, target).map_err(|err| match err.kind() {
        io::ErrorKind::AlreadyExists => BackendError::new("alreadyExists", "name already in use"),
        _ => BackendError::io("rename", err),
    })
}

fn rename_checked(
    current: &Path,
    target: &Path,
    directory: bool,
    expected: Option<&str>,
) -> BackendResult<RenamedEntry> {
    let name = target
        .file_name()
        .and_then(|n| n.to_str())
        .ok_or_else(invalid_entry)?;
    let before = current
        .symlink_metadata()
        .map_err(|err| BackendError::io("source", err))?;
    if directory {
        if !before.is_dir() || is_ignored_workspace_directory(name) {
            return Err(invalid_entry());
        }
    } else {
        let compatible = is_markdown_path(current) && is_markdown_path(target)
            || is_supported_text_path(current)
                && text_extension(current).is_some_and(|ext| {
                    text_extension(target).is_some_and(|new| ext.eq_ignore_ascii_case(new))
                });
        if !before.is_file() || !compatible {
            return Err(invalid_entry());
        }
        if expected.is_some_and(|value| value != filesystem::metadata_revision(&before)) {
            return Err(filesystem::external_change_error());
        }
    }
    if current != target {
        publish_exclusive(current, target)?;
    }
    // Rename changes ctime on Unix. Keep the old save guard if the new metadata
    // cannot be verified, but always return the new path after a successful rename.
    let disk_revision = if directory {
        None
    } else {
        target
            .symlink_metadata()
            .ok()
            .filter(|after| {
                #[cfg(unix)]
                {
                    use std::os::unix::fs::MetadataExt;
                    if before.ino() != after.ino() || before.dev() != after.dev() {
                        return false;
                    }
                }
                after.is_file()
                    && before.len() == after.len()
                    && before.modified().ok() == after.modified().ok()
            })
            .map(|after| filesystem::metadata_revision(&after))
    };
    Ok(RenamedEntry {
        path: display_path(target),
        disk_revision,
    })
}

#[cfg(any(target_os = "macos", target_os = "linux"))]
fn rename_exclusive(source: &Path, target: &Path) -> io::Result<()> {
    use rustix::fs::{renameat_with, RenameFlags, CWD};
    renameat_with(CWD, source, CWD, target, RenameFlags::NOREPLACE).map_err(io::Error::from)
}

#[cfg(windows)]
fn rename_exclusive(source: &Path, target: &Path) -> io::Result<()> {
    use std::os::windows::ffi::OsStrExt;
    let wide = |p: &Path| p.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let (from, to) = (wide(source), wide(target));
    // SAFETY: both paths are NUL-terminated UTF-16 buffers live for this call.
    if unsafe { windows_sys::Win32::Storage::FileSystem::MoveFileW(from.as_ptr(), to.as_ptr()) }
        == 0
    {
        return Err(io::Error::last_os_error());
    }
    Ok(())
}

#[cfg(not(any(target_os = "macos", target_os = "linux", windows)))]
fn rename_exclusive(_: &Path, _: &Path) -> io::Result<()> {
    Err(io::ErrorKind::Unsupported.into())
}

#[cfg(test)]
mod tests {
    use super::super::tests::TestDirectory;
    use super::*;
    use std::fs;

    #[test]
    fn limits_scan_to_candidate_markdown_and_reports_skipped_files() {
        let temp = TestDirectory::new("rename-refs");
        let mut paths = Vec::new();
        for (name, content) in [
            ("a.md", "[入口](../目录/读我.md)"),
            ("b.md", "[入口](%E7%9B%AE%E5%BD%95/说明.md)"),
            ("c.md", "[其他](../文档/读我.md)"),
            ("d.md", "只有目录二字"),
            ("e.py", "[入口](目录/读我.md)"),
        ] {
            let file = temp.path().join(name);
            fs::write(&file, content).unwrap();
            paths.push(display_path(&file));
        }
        let big = temp.path().join("big.md");
        fs::File::create(&big)
            .unwrap()
            .set_len(2 * 1024 * 1024 + 1)
            .unwrap();
        paths.push(display_path(&big));
        paths.push(display_path(&temp.path().join("gone.md")));
        let result = scan_candidates(&paths, "目录", false);
        assert_eq!(
            scan_candidates(&paths, "目录.md", true).paths,
            [paths[0].clone(), paths[3].clone()]
        );
        assert_eq!(result.paths, paths[..2]);
        assert_eq!(result.skipped, 3);
        assert_eq!(result.skip_reasons.unsupported, 1);
        assert_eq!(result.skip_reasons.oversized, 1);
        assert_eq!(result.skip_reasons.unreadable, 1);
        assert_eq!(result.skip_reasons.blocked, 0);
        assert_eq!(result.skip_reasons.budget, 0);
        assert_eq!(scan_candidates(&paths, "index.md", false).paths.len(), 3);
    }

    #[test]
    fn moves_one_markdown_to_an_existing_directory_under_guard() {
        let temp = TestDirectory::new("move");
        let root = temp.path();
        let outside = TestDirectory::new("outside-move");
        let old = root.join("一 篇.md");
        let dir = root.join("归档");
        let new = dir.join("一 篇.md");
        fs::create_dir(&dir).unwrap();
        fs::write(&old, "content").unwrap();
        let revision = filesystem::metadata_revision(&old.metadata().unwrap());
        let mv = |to: &Path, rev: &str| {
            move_workspace_markdown(
                display_path(root),
                display_path(&old),
                display_path(to),
                rev.into(),
            )
        };
        assert!(mv(outside.path(), &revision).is_err());
        assert!(mv(&dir, "stale").is_err());
        assert!(mv(&root.join("missing"), &revision).is_err());
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(&dir, root.join("alias")).unwrap();
            assert!(mv(&root.join("alias"), &revision).is_err());
        }
        fs::write(&new, "keep").unwrap();
        assert!(mv(&dir, &revision).is_err());
        assert_eq!(fs::read_to_string(&new).unwrap(), "keep");
        fs::remove_file(&new).unwrap();
        let result = mv(&dir, &revision).unwrap();
        assert_eq!(fs::read_to_string(&new).unwrap(), "content");
        assert!(!old.exists());
        move_workspace_markdown(
            display_path(root),
            result.path,
            display_path(root),
            result.disk_revision.unwrap(),
        )
        .unwrap();
        assert!(old.exists());
    }

    #[test]
    fn duplicates_only_verified_files_without_replacement() {
        let temp = TestDirectory::new("duplicate");
        let root = temp.path();
        let old = root.join("a.md");
        fs::write(&old, "\u{feff}# 文字\r\n").unwrap();
        let copy = |name: &str, revision| {
            duplicate_workspace_file(
                display_path(root),
                display_path(&old),
                name.into(),
                revision,
            )
        };
        assert!(copy("../b.md", None).is_err());
        assert!(copy("b.txt", None).is_err());
        assert!(copy("b.md", Some("stale".to_string())).is_err());
        copy("b.md", None).unwrap();
        fs::write(&old, "updated").unwrap();
        assert!(copy("b.md", None).is_err());
        assert_eq!(
            fs::read_to_string(root.join("b.md")).unwrap(),
            "\u{feff}# 文字\r\n"
        );
        assert_eq!(fs::read_dir(root).unwrap().count(), 2);
    }

    #[test]
    fn preserves_contents_and_refreshes_save_guard() {
        let temp = TestDirectory::new("rename");
        let root = temp.path();
        let old = root.join("a.md");
        fs::write(&old, "old").unwrap();
        let revision = filesystem::metadata_revision(&old.metadata().unwrap());
        assert!(rename_entry(root, &old, "b.md", false, Some("stale")).is_err());
        let result = rename_entry(root, &old, "新名.md", false, Some(&revision)).unwrap();
        let new = root.join("新名.md");
        assert!(!old.exists());
        assert_eq!(result.path, display_path(&new));
        assert_eq!(fs::read_to_string(&new).unwrap(), "old");
        assert_eq!(
            result.disk_revision,
            Some(filesystem::metadata_revision(&new.metadata().unwrap()))
        );
        let renamed = rename_entry(
            root,
            &new,
            "after.markdown",
            false,
            result.disk_revision.as_deref(),
        )
        .unwrap();
        let last = root.join("after.markdown");
        super::super::save_document_guarded(&last, "edited", renamed.disk_revision.as_deref())
            .unwrap();
        assert_eq!(fs::read_to_string(last).unwrap(), "edited");
        assert!(!old.exists());
    }

    #[test]
    fn refuses_overwrite_escape_type_change_and_root() {
        let temp = TestDirectory::new("rename-check");
        let root = temp.path();
        let file = root.join("a.ts");
        fs::write(&file, "original").unwrap();
        fs::write(root.join("b.ts"), "keep").unwrap();
        for name in [
            "b.ts",
            "../other.ts",
            "a.md",
            "a",
            "b\\c.ts",
            "a.ts:stream",
            "..",
        ] {
            assert!(rename_entry(root, &file, name, false, None).is_err());
        }
        assert_eq!(fs::read_to_string(root.join("b.ts")).unwrap(), "keep");
        assert!(rename_entry(root, root, "other", true, None).is_err());
        assert!(rename_entry(root, &file, "other", true, None).is_err());
        assert_eq!(fs::read_to_string(file).unwrap(), "original");
    }

    #[test]
    fn moves_whole_subtree_without_replacing_even_empty_folders() {
        let temp = TestDirectory::new("rename-dir");
        let root = temp.path();
        let source = root.join("docs");
        let outside = TestDirectory::new("rename-other");
        fs::create_dir(&source).unwrap();
        fs::create_dir(root.join("taken")).unwrap();
        fs::write(source.join("a.md"), "nested").unwrap();
        assert!(rename_entry(root, outside.path(), "other", true, None).is_err());
        assert!(rename_entry(root, &source, "taken", true, None).is_err());
        assert!(rename_entry(root, &source, "node_modules", true, None).is_err());
        #[cfg(unix)]
        {
            let link = root.join("alias");
            std::os::unix::fs::symlink(&source, &link).unwrap();
            assert!(rename_entry(root, &link, "other", true, None).is_err());
            assert!(rename_entry(root, &link.join("a.md"), "other.md", false, None).is_err());
        }
        rename_entry(root, &source, "资料", true, None).unwrap();
        assert_eq!(
            fs::read_to_string(root.join("资料/a.md")).unwrap(),
            "nested"
        );
    }
}

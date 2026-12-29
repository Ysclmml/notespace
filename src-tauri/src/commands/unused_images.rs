//! An explicit, bounded Markdown inventory. No persistent index and no implicit deletes.
use super::{
    display_path, filesystem::metadata_revision, is_ignored_workspace_directory, is_markdown_path,
    BackendError, BackendResult,
};
use aho_corasick::AhoCorasick;
use icu_normalizer::ComposingNormalizerBorrowed;
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Read,
    path::{Path, PathBuf},
};

const MIB: u64 = 1024 * 1024;
const BATCH: usize = 32;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Image {
    path: String,
    size: u64,
    revision: String,
}

#[derive(Debug, Serialize)]
pub struct Scan {
    files: Vec<Image>,
    documents: usize,
}

fn incomplete() -> BackendError {
    BackendError::new(
        "incompleteImageScan",
        "Could not verify every Markdown file. Check access and scan limits.",
    )
}

fn canonical(path: &Path) -> BackendResult<PathBuf> {
    path.canonicalize().map_err(|_| incomplete())
}

fn image(path: &Path) -> BackendResult<Image> {
    let m = fs::symlink_metadata(path).map_err(|_| incomplete())?;
    if !m.is_file() || canonical(path)? != path {
        return Err(incomplete());
    }
    Ok(Image {
        path: display_path(path),
        size: m.len(),
        revision: metadata_revision(&m),
    })
}

fn normalized(s: &str) -> String {
    ComposingNormalizerBorrowed::new_nfc()
        .normalize(s)
        .to_lowercase()
}

// A matching basename anywhere protects all its copies. This deliberately
// overprotects prose, code fences, reference definitions, HTML and wiki links.
fn protect(text: &str, matcher: &AhoCorasick, escapes: &Regex, used: &mut [bool]) {
    let mut mark = |input: &str| {
        for hit in matcher.find_overlapping_iter(&normalized(input)) {
            used[hit.pattern().as_usize()] = true;
        }
    };
    mark(text);
    if !text.contains(['%', '&', '\\']) {
        return;
    }
    let decoded = escapes.replace_all(text, |caps: &regex::Captures| {
        let token = &caps[0];
        if let Some(s) = token.strip_prefix('\\') {
            return s.to_owned();
        }
        let key = &token[1..];
        let value = if let Some(num) = key.strip_prefix('#') {
            let num = num.trim_end_matches(';');
            let n = if num.starts_with(['x', 'X']) {
                u32::from_str_radix(&num[1..], 16).ok()
            } else {
                num.parse().ok()
            };
            n.map(|n| (n, 0))
        } else {
            web_atoms::NAMED_ENTITIES.get(key).copied()
        };
        value
            .filter(|(a, _)| *a != 0)
            .map(|(a, b)| {
                [a, b]
                    .into_iter()
                    .filter(|n| *n != 0)
                    .filter_map(char::from_u32)
                    .collect()
            })
            .unwrap_or_else(|| token.to_owned())
    });
    mark(&decoded);
    if text.contains('%') {
        mark(&percent_encoding::percent_decode_str(text).decode_utf8_lossy());
    }
    if decoded.contains('%') && decoded != text {
        mark(&percent_encoding::percent_decode_str(&decoded).decode_utf8_lossy());
    }
}

fn scan(roots: &[String], open_texts: &[String]) -> BackendResult<Scan> {
    if roots.is_empty() || roots.len() > 32 {
        return Err(incomplete());
    }
    let mut docs = HashSet::new();
    let mut names = HashMap::new();
    let mut candidates = Vec::new();
    let mut entries = 0;
    for (i, root) in roots.iter().enumerate() {
        let base = canonical(Path::new(root))?;
        if !base.is_absolute() || base.parent().is_none() || !base.is_dir() {
            return Err(incomplete());
        }
        let mut stack = vec![(base.clone(), i == 0)];
        while let Some((dir, collect)) = stack.pop() {
            if canonical(&dir)? != dir {
                return Err(incomplete());
            }
            for entry in fs::read_dir(&dir).map_err(|_| incomplete())? {
                entries += 1;
                if entries > 100_000 {
                    return Err(incomplete());
                }
                let entry = entry.map_err(|_| incomplete())?;
                let kind = entry.file_type().map_err(|_| incomplete())?;
                let path = entry.path();
                let name = entry.file_name().into_string().map_err(|_| incomplete())?;
                let visible = collect && !name.starts_with('.');
                if kind.is_dir() && !is_ignored_workspace_directory(&name) {
                    stack.push((path, visible));
                } else if kind.is_file() {
                    if is_markdown_path(&path) {
                        docs.insert(path);
                    } else if visible
                        && path
                            .extension()
                            .and_then(|ext| ext.to_str())
                            .is_some_and(|ext| {
                                matches!(
                                    ext.to_ascii_lowercase().as_str(),
                                    "png" | "jpeg" | "jpg" | "gif" | "webp" | "bmp" | "avif"
                                )
                            })
                    {
                        if candidates.len() >= 10_000 || !path.starts_with(&base) {
                            return Err(incomplete());
                        }
                        let index = names.len();
                        let id = *names.entry(normalized(&name)).or_insert(index);
                        candidates.push((image(&path)?, id));
                    }
                }
            }
        }
    }
    let documents = docs.len();
    if names.is_empty() {
        return Ok(Scan {
            files: vec![],
            documents,
        });
    }
    let mut patterns = vec![""; names.len()];
    for (name, id) in &names {
        patterns[*id] = name;
    }
    let matcher = AhoCorasick::new(patterns).map_err(|_| incomplete())?;
    let escapes = Regex::new(
        r"\\[[:punct:]]|&(?:#[xX][0-9a-fA-F]{1,6}|#[0-9]{1,7}|[a-zA-Z][a-zA-Z0-9]{1,31});",
    )
    .map_err(|_| incomplete())?;
    let mut used = vec![false; names.len()];
    let mut remaining = 128 * MIB;
    let mut check = |text: &str| -> BackendResult<()> {
        remaining = remaining
            .checked_sub(text.len() as u64)
            .ok_or_else(incomplete)?;
        if text.contains('\0') {
            return Err(incomplete());
        }
        protect(text, &matcher, &escapes, &mut used);
        Ok(())
    };
    for text in open_texts {
        check(text)?;
    }
    for path in docs {
        let before = image(&path)?;
        if before.size > 16 * MIB {
            return Err(incomplete());
        }
        let mut text = String::new();
        fs::File::open(&path)
            .and_then(|f| f.take(before.size + 1).read_to_string(&mut text))
            .map_err(|_| incomplete())?;
        if text.len() as u64 != before.size || image(&path)? != before {
            return Err(incomplete());
        }
        check(&text)?;
    }
    let mut files: Vec<_> = candidates
        .into_iter()
        .filter(|(_, id)| !used[*id])
        .map(|(file, _)| file)
        .collect();
    files.sort_unstable_by(|a, b| a.path.cmp(&b.path));
    Ok(Scan { files, documents })
}

fn trash_checked(
    roots: &[String],
    open_texts: &[String],
    files: &[Image],
    mut trash: impl FnMut(&Path) -> bool,
) -> BackendResult<usize> {
    let stale = || BackendError::new("staleImageScan", "The selection changed. Scan again.");
    if files.is_empty() || files.len() > BATCH {
        return Err(stale());
    }
    let current = scan(roots, open_texts)?;
    let mut unique = HashSet::new();
    if files
        .iter()
        .any(|file| !unique.insert(&file.path) || !current.files.contains(file))
    {
        return Err(stale());
    }
    let root = canonical(Path::new(&roots[0]))?;
    // Validate the entire batch before moving anything, then check each path
    // again. Stop at the first failure and report the exact completed prefix.
    for (i, file) in files.iter().enumerate() {
        let path = Path::new(&file.path);
        if !path.starts_with(&root) || image(path).ok().as_ref() != Some(file) || !trash(path) {
            return Ok(i);
        }
    }
    Ok(files.len())
}

#[tauri::command]
pub async fn scan_unused_images(
    roots: Vec<String>,
    open_texts: Vec<String>,
) -> BackendResult<Scan> {
    tauri::async_runtime::spawn_blocking(move || scan(&roots, &open_texts))
        .await
        .map_err(|_| incomplete())?
}

#[tauri::command]
pub async fn trash_unused_images(
    roots: Vec<String>,
    open_texts: Vec<String>,
    files: Vec<Image>,
) -> BackendResult<usize> {
    tauri::async_runtime::spawn_blocking(move || {
        trash_checked(&roots, &open_texts, &files, |path| {
            trash::delete(path).is_ok()
        })
    })
    .await
    .map_err(|_| incomplete())?
}

#[cfg(test)]
mod tests {
    use super::super::tests::TestDirectory;
    use super::*;

    #[test]
    fn cross_root_hidden_encoded_escaped_unicode_and_draft_references() {
        let a = TestDirectory::new("images");
        let b = TestDirectory::new("notes");
        for name in [
            "a b.png",
            "计划.jpg",
            "a&b.png",
            "a(1).png",
            "café.png",
            "draft.gif",
            "ok.webp",
            ".hidden.bmp",
            "code.svg",
        ] {
            fs::write(a.path().join(name), b"test").unwrap();
        }
        fs::create_dir(a.path().join("dist")).unwrap();
        fs::write(a.path().join("dist/tmp.png"), "").unwrap();
        fs::write(b.path().join(".refs.MARKDOWN"),"![x](a%20b.png)\n[x]: %E8%AE%A1%E5%88%92.jpg\n<img src='a&amp;b.png'>\n![](a\\(1\\).png)\n![[cafe\u{301}.PNG]]").unwrap();
        let roots = [display_path(a.path()), display_path(b.path())];
        let r = scan(&roots, &["![](draft.gif)".into()]).unwrap();
        assert_eq!(r.documents, 1);
        assert_eq!(r.files.len(), 1);
        assert!(r.files[0].path.ends_with("ok.webp"));
    }

    #[test]
    fn rejects_new_references_changes_duplicates_and_foreign_paths_before_first_move() {
        let dir = TestDirectory::new("stale");
        let other = TestDirectory::new("outside");
        let roots = [display_path(dir.path())];
        for f in ["a.png", "b.jpg"] {
            fs::write(dir.path().join(f), "img").unwrap();
        }
        let files = scan(&roots, &[]).unwrap().files;
        assert_eq!(files.len(), 2);
        let reject =
            |list: &[Image]| assert!(trash_checked(&roots, &[], list, |_| panic!()).is_err());
        reject(&[]);
        reject(&[files[0].clone(), files[0].clone()]);
        let mut forged = files.clone();
        forged[1].path = display_path(other.path());
        reject(&forged);
        assert!(trash_checked(&roots, &["![](b.jpg)".into()], &files, |_| panic!()).is_err());
        fs::write(dir.path().join("use.md"), "![used](b.jpg)").unwrap();
        reject(&files);
        fs::write(dir.path().join("use.md"), "").unwrap();
        let mut calls = 0;
        assert_eq!(
            trash_checked(&roots, &[], &files, |p| {
                calls += 1;
                assert!(p.starts_with(dir.path()));
                calls == 1
            })
            .unwrap(),
            1
        );
        fs::write(dir.path().join("b.jpg"), "updated").unwrap();
        reject(&files);
        fs::write(dir.path().join("invalid.md"), [0xff]).unwrap();
        assert!(scan(&roots, &[]).is_err());
    }

    #[cfg(unix)]
    #[test]
    fn does_not_follow_links_or_replaced_directories() {
        let dir = TestDirectory::new("links");
        let other = TestDirectory::new("other");
        let roots = [display_path(dir.path())];
        let sub = dir.path().join("assets");
        fs::create_dir(&sub).unwrap();
        fs::write(sub.join("x.png"), "img").unwrap();
        std::os::unix::fs::symlink(other.path(), dir.path().join("ref")).unwrap();
        let files = scan(&roots, &[]).unwrap().files;
        assert_eq!(files.len(), 1);
        fs::rename(&sub, other.path().join("assets")).unwrap();
        std::os::unix::fs::symlink(other.path().join("assets"), sub).unwrap();
        assert!(trash_checked(&roots, &[], &files, |_| panic!()).is_err());
    }
}

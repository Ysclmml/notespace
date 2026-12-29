//! FSEvents can lag for several seconds just after registration. Compare
//! metadata on the existing worker during that window, never file contents.
use super::{is_ignored_name, metadata_revision, PendingChanges, WatchScope};
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;
use std::time::{Duration, Instant};

const WINDOW: Duration = Duration::from_secs(8);
const INTERVAL: Duration = Duration::from_millis(600);
const EARLY_WINDOW: Duration = Duration::from_secs(2);
const EARLY_INTERVAL: Duration = Duration::from_millis(160);
const EARLY_LIMIT: usize = 32;
const TREE_LIMIT: usize = 128;
const DOCUMENT_LIMIT: usize = 256;
type Versions = BTreeMap<PathBuf, String>;

// All or nothing: comparing two different prefixes of read_dir would
// manufacture removals when the enumeration order changes.
fn small_tree(scope: &WatchScope) -> Option<Versions> {
    let mut remaining = TREE_LIMIT;
    let mut paths = scope.roots.clone();
    let mut files = Versions::new();
    while let Some(dir) = paths.pop() {
        if fs::symlink_metadata(&dir).ok()?.is_symlink() {
            continue;
        }
        for entry in fs::read_dir(dir).ok()? {
            remaining = remaining.checked_sub(1)?;
            let entry = entry.ok()?;
            if is_ignored_name(&entry.file_name()) {
                continue;
            }
            let meta = entry.metadata().ok()?;
            if meta.is_dir() {
                paths.push(entry.path());
            } else if !meta.is_file() {
                continue;
            }
            // Directory creation/removal matters, not its children's mtimes.
            let revision = if meta.is_dir() {
                String::new()
            } else {
                metadata_revision(&meta)
            };
            files.insert(entry.path(), revision);
        }
    }
    Some(files)
}

fn documents(scope: &WatchScope) -> Versions {
    scope
        .documents
        .iter()
        .take(DOCUMENT_LIMIT)
        .filter_map(|path| {
            let meta = fs::symlink_metadata(path).ok()?;
            meta.is_file()
                .then(|| (path.clone(), metadata_revision(&meta)))
        })
        .collect()
}

pub(super) struct StartupCheck {
    started: Instant,
    tree: Option<Versions>,
    document_count: usize,
    open: Versions,
}

impl StartupCheck {
    pub(super) fn new(scope: &WatchScope) -> Self {
        Self {
            started: Instant::now(),
            tree: small_tree(scope),
            document_count: scope.documents.len(),
            open: documents(scope),
        }
    }

    pub(super) fn interval(&self) -> Option<Duration> {
        let elapsed = self.started.elapsed();
        if elapsed >= WINDOW {
            return None;
        }
        // Keep extra startup checks cheap. An oversized tree is already
        // disabled, so only the explicitly opened files remain in that case.
        // Missing files still cost a metadata lookup on every retry.
        let entries = self.tree.as_ref().map_or(0, Versions::len) + self.document_count;
        let interval = if elapsed < EARLY_WINDOW && entries <= EARLY_LIMIT {
            EARLY_INTERVAL
        } else {
            INTERVAL
        };
        Some(interval.min(WINDOW - elapsed))
    }

    pub(super) fn supplement(&mut self, scope: &WatchScope, pending: &mut PendingChanges) {
        fn compare(old: &Versions, new: &Versions, pending: &mut PendingChanges) {
            for (path, version) in old {
                if new.get(path) != Some(version) {
                    pending.insert(path.clone());
                }
            }
            for path in new.keys() {
                if !old.contains_key(path) {
                    pending.insert(path.clone());
                }
            }
        }
        if let Some(old) = &self.tree {
            let next = small_tree(scope);
            if let Some(new) = &next {
                compare(old, new, pending);
            } else {
                pending.full_refresh = true;
            }
            self.tree = next;
        }
        let open = documents(scope);
        compare(&self.open, &open, pending);
        self.open = open;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::commands::filesystem::display_path;
    use crate::commands::tests::TestDirectory;

    #[test]
    fn fast_startup_checks_are_short_lived_and_limited_to_small_snapshots() {
        let scope = WatchScope::new(vec![], vec![]).unwrap();
        let mut check = StartupCheck::new(&scope);
        assert_eq!(check.interval(), Some(EARLY_INTERVAL));
        let temp = TestDirectory::new("missing-open-files");
        let paths = (0..=EARLY_LIMIT)
            .map(|i| display_path(&temp.path().join(format!("{i}.md"))))
            .collect();
        let missing = StartupCheck::new(&WatchScope::new(vec![], paths).unwrap());
        assert!(missing.open.is_empty());
        assert_eq!(missing.interval(), Some(INTERVAL));
        check.started = Instant::now() - EARLY_WINDOW;
        assert_eq!(check.interval(), Some(INTERVAL));
    }

    #[test]
    fn silent_startup_is_bounded_and_still_tracks_open_files() {
        let temp = TestDirectory::new("silent-watch");
        let root = temp.path().canonicalize().unwrap();
        let path = root.join("open.md");
        let scope = WatchScope::new(vec![display_path(&root)], vec![display_path(&path)]).unwrap();
        let mut check = StartupCheck::new(&scope);
        let mut pending = PendingChanges::default();
        fs::create_dir(root.join(".git")).unwrap();
        fs::write(root.join(".git/ignored"), "ignore").unwrap();
        fs::write(&path, "first").unwrap();
        check.supplement(&scope, &mut pending);
        assert_eq!(pending.drain(&scope), [display_path(&path)]);
        check.supplement(&scope, &mut pending);
        assert!(pending.drain(&scope).is_empty());
        for i in 0..TREE_LIMIT {
            fs::write(root.join(format!("{i}.md")), "doc").unwrap();
        }
        check.supplement(&scope, &mut pending);
        assert!(check.tree.is_none() && pending.full_refresh);
        pending.drain(&scope);
        fs::remove_file(&path).unwrap();
        check.supplement(&scope, &mut pending);
        assert_eq!(pending.drain(&scope), [display_path(&path)]);
        check.started = Instant::now() - WINDOW;
        assert!(check.interval().is_none());
    }
}

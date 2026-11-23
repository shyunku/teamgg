package service

import (
	"os"
	"path/filepath"
	"testing"
)

func TestRemoveDataDragonArchivesRemovesEveryDownloadedArchive(t *testing.T) {
	dir := t.TempDir()
	for _, name := range []string{"dragontail-16.23.1.tgz", "dragontail-16.22.1.tgz", "partial-download.tgz"} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte("archive"), 0o644); err != nil {
			t.Fatal(err)
		}
	}

	removeDataDragonArchives(dir)

	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != 0 {
		t.Fatalf("archives left: %d", len(entries))
	}
}

func TestRemoveDataDragonArchivesToleratesMissingDirectory(t *testing.T) {
	// Must only log a warning, never panic or fail startup.
	removeDataDragonArchives(filepath.Join(t.TempDir(), "missing"))
}

package main

import (
	"os"
	"path/filepath"
	"testing"
)

func TestPortableDataLocation(t *testing.T) {
	root := t.TempDir()
	d, e := configuredDataDir(root)
	if e != nil || d != filepath.Join(root, "webview-data") {
		t.Fatal(d, e)
	}
	if e = verifyDataDir(root, root); e == nil {
		t.Fatal("allowed root")
	}
	if e = verifyDataDir(root, filepath.Join(root, "data")); e == nil {
		t.Fatal("allowed Electron directory")
	}
	unrelated := filepath.Join(root, "unrelated")
	os.Mkdir(unrelated, 0700)
	os.WriteFile(filepath.Join(unrelated, "file"), []byte("fixture"), 0600)
	if e = rememberDataDir(root, unrelated); e == nil {
		t.Fatal("accepted unrelated nonempty directory")
	}
	selected := filepath.Join(root, "custom")
	if e = rememberDataDir(root, selected); e != nil {
		t.Fatal(e)
	}
	if d, e = configuredDataDir(root); e != nil || d != selected {
		t.Fatal(d, e)
	}
	moved := filepath.Join(t.TempDir(), "portable")
	if e = os.Rename(root, moved); e != nil {
		t.Fatal(e)
	}
	if d, e = configuredDataDir(moved); e != nil || d != filepath.Join(moved, "custom") {
		t.Fatal("relative path did not move", d, e)
	}
}

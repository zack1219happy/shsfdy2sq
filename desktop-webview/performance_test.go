package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"testing"
)

func snapshotFixture() json.RawMessage {
	m := map[string]any{"version": 1, "syncedAt": "2026-12-11T00:00:00Z"}
	for _, k := range []string{"users", "profiles", "posts", "articles", "wiki", "wishes", "comments", "categories", "tags", "wikiVersions"} {
		m[k] = []any{}
	}
	b, _ := json.Marshal(m)
	return b
}
func fixtureStore(t *testing.T) *store {
	t.Helper()
	h, e := newStatic(payload)
	if e != nil {
		t.Fatal(e)
	}
	s, e := newStore(t.TempDir(), "http://localhost:3456", h)
	if e != nil {
		t.Fatal(e)
	}
	if _, e = s.saveState(true, snapshotFixture()); e != nil {
		t.Fatal(e)
	}
	return s
}
func applyPlan(t *testing.T, s *store, rs ...resource) {
	t.Helper()
	b, _ := json.Marshal(plan{Items: rs})
	if _, e := s.rpc("offlineAssetsPlan", b); e != nil {
		t.Fatal(e)
	}
}
func TestJournalAppendRecoveryAndRevocation(t *testing.T) {
	s := fixtureStore(t)
	a := resource{URL: "https://example.com/a.png", Kind: "image", Mime: "image/png"}
	b := resource{URL: "https://example.com/b.png", Kind: "image", Mime: "image/png"}
	applyPlan(t, s, a, b)
	manifest, e := os.ReadFile(s.path("index.json"))
	if e != nil {
		t.Fatal(e)
	}
	if _, e = s.saveAsset(a, []byte("aaa")); e != nil {
		t.Fatal(e)
	}
	f, e := os.OpenFile(s.path("index.journal"), os.O_APPEND|os.O_WRONLY, 0600)
	if e != nil {
		t.Fatal(e)
	}
	f.WriteString("{\"generation\":\"torn")
	f.Close()
	if _, e = s.saveAsset(b, []byte("bbb")); e != nil {
		t.Fatal(e)
	}
	after, _ := os.ReadFile(s.path("index.json"))
	if !bytes.Equal(manifest, after) {
		t.Fatal("download rewrote entire manifest")
	}
	oldLog, _ := os.ReadFile(s.path("index.journal"))
	restored, e := newStore(s.dir, s.origin, s.static)
	if e != nil {
		t.Fatal(e)
	}
	if len(restored.idx.Entries) != 2 {
		t.Fatal("journal recovery lost completed record")
	}
	applyPlan(t, restored, b)
	if _, e = os.Stat(restored.path(key(a.URL))); !os.IsNotExist(e) {
		t.Fatal("revoked resource survived")
	}
	// Simulate interruption between durable checkpoint and old journal removal.
	if e = os.WriteFile(restored.path("index.journal"), oldLog, 0600); e != nil {
		t.Fatal(e)
	}
	restored, e = newStore(s.dir, s.origin, s.static)
	if e != nil {
		t.Fatal(e)
	}
	if len(restored.idx.Entries) != 1 || restored.idx.Entries[key(a.URL)].URL != "" {
		t.Fatal("old generation resurrected revoked entry")
	}
	// A changed/missing resource cannot count as downloaded after checking disk.
	if e = os.Remove(restored.path(key(b.URL))); e != nil {
		t.Fatal(e)
	}
	applyPlan(t, restored, b)
	if len(restored.idx.Entries) != 0 {
		t.Fatal("missing resource marked present")
	}
}
func TestCopyPublicAndBackup(t *testing.T) {
	s := fixtureStore(t)
	a := resource{URL: "https://example.com/a.png", Kind: "image", Mime: "image/png"}
	applyPlan(t, s, a)
	if _, e := s.saveAsset(a, []byte("aaa")); e != nil {
		t.Fatal(e)
	}
	os.Mkdir(filepath.Join(s.dir, "Local Storage"), 0700)
	os.WriteFile(filepath.Join(s.dir, "Local Storage", "secret"), []byte("private fixture"), 0600)
	target := filepath.Join(t.TempDir(), "new")
	if _, e := s.backupPublic(target); e != nil {
		t.Fatal(e)
	}
	if _, e := os.Stat(filepath.Join(target, "Local Storage")); !os.IsNotExist(e) {
		t.Fatal("private profile copied")
	}
	restored, e := newStore(target, s.origin, s.static)
	if e != nil {
		t.Fatal(e)
	}
	if !restored.enabled || !validSnapshot(restored.state) || len(restored.idx.Entries) != 1 {
		t.Fatal("backup incomplete")
	}
	if _, e := s.backupPublic(target); e == nil {
		t.Fatal("overwrote backup")
	}
	if _, e := os.Stat(filepath.Join(s.dir, "Local Storage", "secret")); e != nil {
		t.Fatal("source altered")
	}
}
func TestNotificationTargetAndHotRevocation(t *testing.T) {
	s := fixtureStore(t)
	var got string
	s.notify = func(n notification) bool { got = n.Href; return true }
	for _, href := range []string{"https://evil.example/", "//evil.example/a", "javascript:alert(1)"} {
		b, _ := json.Marshal(notification{Href: href})
		v, e := s.rpc("showNotification", b)
		if e != nil || v != false {
			t.Fatal("external notification target accepted")
		}
	}
	b, _ := json.Marshal(notification{Title: "title", Body: "body", Href: "/notice"})
	v, e := s.rpc("showNotification", b)
	if e != nil || v != true || got != s.origin+"/notice" {
		t.Fatal("notification target failed")
	}
	a := resource{URL: "https://example.com/a.png", Kind: "image", Mime: "image/png"}
	applyPlan(t, s, a)
	r, e := s.saveAsset(a, []byte("aaa"))
	if e != nil {
		t.Fatal(e)
	}
	if e = os.Remove(s.path(key(a.URL))); e != nil {
		t.Fatal(e)
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest("GET", s.origin+r.Href, nil))
	if w.Code != 200 || w.Body.String() != "aaa" {
		t.Fatal("hot cache failed")
	}
	applyPlan(t, s)
	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest("GET", s.origin+r.Href, nil))
	if w.Code != 404 {
		t.Fatal("revoked hot resource served")
	}
	bad, _ := url.Parse("https://" + projectHost + "/functions/v1/file-gateway/download/------------------------------------")
	if allowedProject(resource{URL: bad.String(), Kind: "attachment"}, bad) {
		t.Fatal("invalid token allowed")
	}
}

package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestCacheCleanupOwnDeadOnly(t *testing.T) {
	root := t.TempDir()
	now := time.Now()
	fixture := func(name string, pid int, age time.Duration, kind string) string {
		dir := filepath.Join(root, cachePrefix+name)
		if e := os.Mkdir(dir, 0700); e != nil {
			t.Fatal(e)
		}
		b, _ := json.Marshal(cacheOwner{PID: pid, Created: now.Add(-age), Kind: kind})
		if e := os.WriteFile(filepath.Join(dir, cacheMarker), b, 0600); e != nil {
			t.Fatal(e)
		}
		return dir
	}
	dead := fixture("dead", 123, 2*time.Hour, "community-webview-cache-v1")
	alive := fixture("alive", 124, 2*time.Hour, "community-webview-cache-v1")
	recent := fixture("recent", 123, time.Minute, "community-webview-cache-v1")
	other := fixture("other", 123, 2*time.Hour, "foreign")
	cleanupCaches(root, now, func(pid int) bool { return pid == 123 })
	if _, e := os.Stat(dead); !os.IsNotExist(e) {
		t.Fatal("dead cache not removed")
	}
	for _, p := range []string{alive, recent, other} {
		if _, e := os.Stat(p); e != nil {
			t.Fatal("removed unowned/active cache", p)
		}
	}
}
func TestJournalWriteVolume(t *testing.T) {
	s := fixtureStore(t)
	const n = 500
	rs := make([]resource, 0, n)
	for i := 0; i < n; i++ {
		rs = append(rs, resource{URL: fmt.Sprintf("https://example.com/images/%04d.png", i), Kind: "image", Mime: "image/png"})
	}
	applyPlan(t, s, rs...)
	first, _ := os.Stat(s.path("index.json"))
	var previous int64
	started := time.Now()
	for _, r := range rs {
		if _, e := s.saveAsset(r, []byte("fixture asset data")); e != nil {
			t.Fatal(e)
		}
		b, _ := json.Marshal(s.idx)
		previous += int64(len(b))
	}
	after, _ := os.Stat(s.path("index.json"))
	if after.Size() != first.Size() {
		t.Fatal("base index changed")
	}
	journal, _ := os.Stat(s.path("index.journal"))
	if journal.Size()*100 >= previous {
		t.Fatalf("index write reduction less than 100x: %d / %d", previous, journal.Size())
	}
	t.Logf("500 synthetic resources, per-download full-index rewrite would write %d B; actual journal %d B (%.1fx less), elapsed %v including durable asset/index writes", previous, journal.Size(), float64(previous)/float64(journal.Size()), time.Since(started))
}

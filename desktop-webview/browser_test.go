package main

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"testing"
	"time"
)

// Invoked only by the Playwright test, never included in the Windows executable.
func TestBrowserFixtureServer(t *testing.T) {
	if os.Getenv("COMMUNITY_BROWSER_FIXTURE") != "1" {
		t.Skip("Playwright fixture only")
	}
	l, e := net.Listen("tcp4", "127.0.0.1:0")
	if e != nil {
		t.Fatal(e)
	}
	defer l.Close()
	port := l.Addr().(*net.TCPAddr).Port
	origin := fmt.Sprintf("http://localhost:%d", port)
	h, e := newStatic(payload)
	if e != nil {
		t.Fatal(e)
	}
	s, e := newStore(t.TempDir(), origin, h)
	if e != nil {
		t.Fatal(e)
	}
	// No real community data, credentials or external service.
	snap := map[string]any{"version": 1, "syncedAt": "2026-12-11T00:00:00Z"}
	for _, k := range []string{"users", "profiles", "posts", "articles", "wiki", "wishes", "comments", "categories", "tags", "wikiVersions", "collections", "emojiLibraries", "wikiAssets", "benben", "agreements"} {
		snap[k] = []any{}
	}
	wiki := map[string]any{"slug": "fixture-wiki", "title": "真实桥接测试", "content": "原生离线存储正文\n\n![测试图片](https://example.com/fixture.png)", "frontmatter": map[string]any{"redirects": []string{"old-fixture"}}, "revision": 1, "updated_at": "2026-12-11T00:00:00Z"}
	snap["wiki"] = []any{wiki}
	raw, _ := json.Marshal(snap)
	if _, e = s.saveState(true, raw); e != nil {
		t.Fatal(e)
	}
	applyPlan(t, s, resource{URL: "https://example.com/fixture.png", Kind: "image"})
	// A valid 1x1 PNG.
	png := []byte{137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 1, 0, 0, 0, 1, 8, 4, 0, 0, 0, 181, 28, 12, 2, 0, 0, 0, 11, 73, 68, 65, 84, 120, 218, 99, 100, 248, 15, 0, 1, 5, 1, 1, 39, 24, 227, 102, 0, 0, 0, 0, 73, 69, 78, 68, 174, 66, 96, 130}
	if _, e = s.saveAsset(resource{URL: "https://example.com/fixture.png", Kind: "image", Mime: "image/png"}, png); e != nil {
		t.Fatal(e)
	}
	// Simulate an actual restart, including resource journal replay.
	s, e = newStore(s.dir, origin, h)
	if e != nil {
		t.Fatal(e)
	}
	server := &http.Server{Handler: s, ReadHeaderTimeout: 5 * time.Second}
	defer server.Close()
	info, _ := json.Marshal(map[string]string{"origin": origin, "script": bridgeScript(origin, s.secret)})
	fmt.Println("BROWSER_FIXTURE " + string(info))
	go server.Serve(l)
	// Child process is stopped by its parent after the browser test.
	select {
	case <-time.After(90 * time.Second):
		t.Fatal("fixture exceeded test timeout")
	}
}

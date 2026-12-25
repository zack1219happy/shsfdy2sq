package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
)

func TestEmbeddedFrontend(t *testing.T) {
	h, e := newStatic(payload)
	if e != nil {
		t.Fatal(e)
	}
	for _, p := range []string{"/", "/wiki/history/", "/wiki/changes/", "/dm/"} {
		w := httptest.NewRecorder()
		h.ServeHTTP(w, httptest.NewRequest("GET", "http://localhost"+p, nil))
		if w.Code != 200 || !strings.Contains(w.Body.String(), "<html") {
			t.Fatalf("%s status %d", p, w.Code)
		}
	}
}
func TestBridgeAndPersistence(t *testing.T) {
	dir := t.TempDir()
	h, e := newStatic(payload)
	if e != nil {
		t.Fatal(e)
	}
	s, e := newStore(dir, "http://localhost:3456", h)
	if e != nil {
		t.Fatal(e)
	}
	request := func(method string, v any, origin, token string) *httptest.ResponseRecorder {
		b, _ := json.Marshal(v)
		r := httptest.NewRequest("POST", s.origin+"/__community_bridge/"+method, bytes.NewReader(b))
		r.Header.Set("Origin", origin)
		r.Header.Set("X-Community-Token", token)
		w := httptest.NewRecorder()
		s.ServeHTTP(w, r)
		return w
	}
	call := func(m string, v any) *httptest.ResponseRecorder { return request(m, v, s.origin, s.secret) }
	if w := request("offlineEnable", true, "https://example.com", s.secret); w.Code != 403 {
		t.Fatal("cross-origin access")
	}
	if w := request("offlineEnable", true, s.origin, "wrong"); w.Code != 403 {
		t.Fatal("missing token")
	}
	if w := call("offlineSave", map[string]any{}); w.Code != 400 {
		t.Fatal("invalid snapshot accepted")
	}
	if w := call("offlineEnable", true); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	snap := map[string]any{"version": 1, "syncedAt": "2026-12-11T00:00:00Z"}
	for _, n := range []string{"users", "profiles", "posts", "articles", "wiki", "wishes", "comments", "categories", "tags", "benben", "agreements", "wikiVersions"} {
		snap[n] = []any{}
	}
	if w := call("offlineSave", snap); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	img := resource{URL: "https://example.com/test.png", Kind: "image", Mime: "image/png"}
	if w := call("offlineAssetsPlan", plan{Items: []resource{img, img}}); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	r := httptest.NewRequest("POST", s.origin+"/__community_bridge/offlineAssetSave", strings.NewReader("abc"))
	item, _ := json.Marshal(img)
	r.Header.Set("X-Community-Asset", string(item))
	r.Header.Set("Origin", s.origin)
	r.Header.Set("X-Community-Token", s.secret)
	w := httptest.NewRecorder()
	s.ServeHTTP(w, r)
	if w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	var saved resource
	if json.Unmarshal(w.Body.Bytes(), &saved) != nil || saved.Size != 3 {
		t.Fatal(w.Body.String())
	}
	w = httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest("GET", s.origin+saved.Href, nil))
	if w.Code != 200 || w.Body.String() != "abc" {
		t.Fatal("asset read failed")
	}
	s, e = newStore(dir, s.origin, h)
	if e != nil {
		t.Fatal(e)
	}
	if !s.enabled || !validSnapshot(s.state) || len(s.idx.Entries) != 1 {
		t.Fatal("restart persistence failed")
	}
	if w = call("offlineAssetsPlan", plan{Items: []resource{}}); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	if _, e = os.Stat(s.path(key(img.URL))); !os.IsNotExist(e) {
		t.Fatal("revoked asset retained")
	}
	if w = call("offlineAssetDownload", img); w.Code != 400 {
		t.Fatal("arbitrary external fetch allowed")
	}
	if w = call("offlineEnable", false); w.Code != 200 {
		t.Fatal(w.Body.String())
	}
	if w = call("offlineSave", snap); w.Code != 400 {
		t.Fatal("disabled writes accepted")
	}
	_ = io.Discard
}
func TestStaticHostRestriction(t *testing.T) {
	h, _ := newStatic(payload)
	s, e := newStore(t.TempDir(), "http://localhost:3456", h)
	if e != nil {
		t.Fatal(e)
	}
	w := httptest.NewRecorder()
	s.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "http://evil.example:3456/", nil))
	if w.Code != 403 {
		t.Fatal("untrusted host")
	}
}

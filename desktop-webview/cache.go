package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"time"
)

const cachePrefix = "community-webview-cache-"
const cacheMarker = ".community-cache-owner.json"

type cacheOwner struct {
	PID     int
	Created time.Time
	Kind    string
}

func createCache(root string) (string, error) {
	dir, e := os.MkdirTemp(root, cachePrefix)
	if e != nil {
		return "", e
	}
	b, _ := json.Marshal(cacheOwner{PID: os.Getpid(), Created: time.Now(), Kind: "community-webview-cache-v1"})
	if e = os.WriteFile(filepath.Join(dir, cacheMarker), b, 0600); e != nil {
		os.RemoveAll(dir)
		return "", e
	}
	return dir, nil
}
func cleanupCaches(root string, now time.Time, dead func(int) bool) {
	files, e := os.ReadDir(root)
	if e != nil {
		return
	}
	for _, f := range files {
		if !f.IsDir() || !strings.HasPrefix(f.Name(), cachePrefix) {
			continue
		}
		dir := filepath.Join(root, f.Name())
		// Ignore unrelated directories, reparse points/symlinks, new and running profiles.
		real, e := filepath.EvalSymlinks(dir)
		if e != nil || !samePath(real, dir) {
			continue
		}
		b, e := os.ReadFile(filepath.Join(dir, cacheMarker))
		if e != nil {
			continue
		}
		var owner cacheOwner
		if json.Unmarshal(b, &owner) != nil || owner.Kind != "community-webview-cache-v1" || owner.PID <= 0 || owner.Created.IsZero() || now.Sub(owner.Created) < time.Hour || !dead(owner.PID) {
			continue
		}
		_ = os.RemoveAll(dir)
	}
}
func samePath(a, b string) bool {
	aa, e := filepath.Abs(a)
	if e != nil {
		return false
	}
	bb, e := filepath.Abs(b)
	return e == nil && filepath.Clean(aa) == filepath.Clean(bb)
}

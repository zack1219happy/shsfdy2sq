package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
)

// Copy only already-public data. Browser credential databases are engine-specific;
// importing them blindly risks corruption and disclosure. Source stays unchanged.
func copyPublicData(src, dst string) error {
	if _, e := os.Lstat(dst); e == nil {
		return errors.New("destination already exists")
	} else if !os.IsNotExist(e) {
		return e
	}
	raw, e := os.ReadFile(filepath.Join(src, "offline-public-v1.json"))
	if e != nil {
		return e
	}
	var state struct {
		Enabled  bool
		Snapshot json.RawMessage
	}
	if e = json.Unmarshal(raw, &state); e != nil {
		return e
	}
	if string(state.Snapshot) != "null" && !validSnapshot(state.Snapshot) {
		return errors.New("invalid offline snapshot")
	}
	stage, e := os.MkdirTemp(filepath.Dir(dst), ".community-migrate-")
	if e != nil {
		return e
	}
	defer os.RemoveAll(stage)
	if e = atomicWrite(filepath.Join(stage, "offline-public-v1.json"), raw); e != nil {
		return e
	}
	a := filepath.Join(stage, "offline-assets-v1")
	if e = os.Mkdir(a, 0700); e != nil {
		return e
	}
	raw, e = os.ReadFile(filepath.Join(src, "offline-assets-v1", "index.json"))
	if e == nil {
		var idx index
		if e = json.Unmarshal(raw, &idx); e != nil {
			return e
		}
		valid := map[string]resource{}
		for k, r := range idx.Entries {
			if !assetKey.MatchString(k) || key(r.URL) != k || !validResource(r) || !validAssetMeta(r) {
				continue
			}
			from := filepath.Join(src, "offline-assets-v1", k)
			st, e := os.Lstat(from)
			if e != nil || !st.Mode().IsRegular() || st.Size() != r.Size {
				continue
			}
			f, e := os.Open(from)
			if e != nil {
				return e
			}
			target := filepath.Join(a, k)
			out, e := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
			if e != nil {
				f.Close()
				return e
			}
			n, copyErr := io.Copy(out, f)
			f.Close()
			syncErr := out.Sync()
			closeErr := out.Close()
			if copyErr != nil || syncErr != nil || closeErr != nil || n != r.Size {
				return fmt.Errorf("incomplete resource copy: %s", k)
			}
			r.Href = ""
			valid[k] = r
		}
		idx.Entries = valid
		raw, e = json.Marshal(idx)
		if e != nil {
			return e
		}
		if e = atomicWrite(filepath.Join(a, "index.json"), raw); e != nil {
			return e
		}
	} else if !os.IsNotExist(e) {
		return e
	}
	return os.Rename(stage, dst)
}
func (s *store) backupPublic(dst string) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if e := s.persist(s.idx); e != nil {
		return "", e
	}
	if e := copyPublicData(s.dir, dst); e != nil {
		return "", e
	}
	return dst, nil
}

// The old portable client may have selected another directory via its sidecar.
func legacyDataDir(root string) string {
	b, e := os.ReadFile(filepath.Join(root, "portable-data-path.json"))
	if e == nil {
		var cfg struct{ Path string }
		if json.Unmarshal(b, &cfg) == nil && strings.TrimSpace(cfg.Path) != "" {
			if filepath.IsAbs(cfg.Path) {
				return filepath.Clean(cfg.Path)
			}
			return filepath.Join(root, cfg.Path)
		}
	}
	return filepath.Join(root, "data")
}

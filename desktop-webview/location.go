package main

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
)

const locationFile = "webview-data-path.json"

type locationConfig struct{ Path string }

func configuredDataDir(root string) (string, error) {
	b, e := os.ReadFile(filepath.Join(root, locationFile))
	if os.IsNotExist(e) {
		return filepath.Join(root, "webview-data"), nil
	}
	if e != nil {
		return "", e
	}
	var cfg locationConfig
	if json.Unmarshal(b, &cfg) != nil || strings.TrimSpace(cfg.Path) == "" {
		return "", errors.New("无效的数据目录配置")
	}
	if filepath.IsAbs(cfg.Path) {
		return filepath.Clean(cfg.Path), nil
	}
	return filepath.Join(root, cfg.Path), nil
}
func verifyDataDir(root, dir string) error {
	// Never share the Electron resource index with a live or future Electron client.
	legacy := legacyDataDir(root)
	sameLegacy := samePath(legacy, dir)
	if a, e := filepath.EvalSymlinks(legacy); e == nil {
		if b, e := filepath.EvalSymlinks(dir); e == nil {
			sameLegacy = sameLegacy || samePath(a, b)
		}
	}
	if sameLegacy {
		return errors.New("不能直接使用旧 Electron 数据目录，请使用独立目录并导入公开资料")
	}
	for _, name := range []string{"Local Storage", "IndexedDB", "Local State", ".community-portable-data.json"} {
		if _, e := os.Lstat(filepath.Join(dir, name)); e == nil {
			return errors.New("检测到旧 Electron 配置，请使用独立 WebView2 数据目录")
		}
	}

	if samePath(root, dir) {
		return errors.New("请选用独立的数据目录")
	}
	files, e := os.ReadDir(dir)
	if os.IsNotExist(e) {
		return nil
	}
	if e != nil {
		return e
	}
	if len(files) == 0 {
		return nil
	}
	for _, f := range files {
		if f.Name() == ".community-webview-data" && !f.IsDir() {
			return nil
		}
	}
	// Older previews have no marker: require both their known directories.
	if p, e := os.Stat(filepath.Join(dir, "profile")); e == nil && p.IsDir() {
		if a, e := os.Stat(filepath.Join(dir, "offline-assets-v1")); e == nil && a.IsDir() {
			return nil
		}
	}
	// A public backup or newly migrated directory is also a valid source.
	if b, e := os.ReadFile(filepath.Join(dir, "offline-public-v1.json")); e == nil {
		var s struct{ Snapshot json.RawMessage }
		if json.Unmarshal(b, &s) == nil && (validSnapshot(s.Snapshot) || string(s.Snapshot) == "null") {
			return nil
		}
	}
	return errors.New("所选目录非空且不是已有社区 WebView2 数据目录")
}
func rememberDataDir(root, dir string) error {
	if e := verifyDataDir(root, dir); e != nil {
		return e
	}
	p := dir
	if rel, e := filepath.Rel(root, dir); e == nil && rel != ".." && !strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		p = rel
	}
	b, e := json.Marshal(locationConfig{p})
	if e != nil {
		return e
	}
	return atomicWrite(filepath.Join(root, locationFile), b)
}

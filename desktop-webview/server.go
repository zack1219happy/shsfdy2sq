package main

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

const projectHost = "iiiyoafpzfqxpaqheojg.supabase.co"
const maxSnapshot = 256 << 20

var assetKey = regexp.MustCompile("^[0-9a-f]{64}$")
var attachmentPath = regexp.MustCompile("^/functions/v1/file-gateway/download/[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}/?$")

type resource struct {
	URL  string `json:"url"`
	Kind string `json:"kind"`
	Mime string `json:"mime,omitempty"`
	Name string `json:"name,omitempty"`
	Size int64  `json:"size,omitempty"`
	Href string `json:"href,omitempty"`
}
type plan struct {
	Items   []resource `json:"items"`
	Skipped int        `json:"skipped"`
}
type index struct {
	Generation string              `json:"generation,omitempty"`
	Entries    map[string]resource `json:"entries"`
	Plan       []resource          `json:"plan"`
	Skipped    int                 `json:"skipped"`
}
type store struct {
	mu                  sync.Mutex
	dir, origin, secret string
	state               json.RawMessage
	enabled             bool
	idx                 index
	wanted              map[string]resource
	static              http.Handler
	openExternal        func(string) error
	notify              func(notification) bool
	hot                 map[string][]byte
	hotOrder            []string
	hotBytes            int
	assetsChecked       bool
}

func secret() string {
	var b [24]byte
	if _, e := rand.Read(b[:]); e != nil {
		panic(e)
	}
	return hex.EncodeToString(b[:])
}
func key(s string) string { h := sha256.Sum256([]byte(s)); return hex.EncodeToString(h[:]) }
func atomicWrite(name string, b []byte) error {
	f, e := os.CreateTemp(filepath.Dir(name), ".community-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	if _, e = f.Write(b); e != nil {
		f.Close()
		return e
	}
	if e = f.Sync(); e != nil {
		f.Close()
		return e
	}
	if e = f.Close(); e != nil {
		return e
	}
	return os.Rename(f.Name(), name)
}
func validSnapshot(b json.RawMessage) bool {
	var s map[string]json.RawMessage
	if json.Unmarshal(b, &s) != nil {
		return false
	}
	if string(s["version"]) != "1" {
		return false
	}
	var ts string
	if json.Unmarshal(s["syncedAt"], &ts) != nil {
		return false
	}
	if _, e := time.Parse(time.RFC3339Nano, ts); e != nil {
		return false
	}
	for _, n := range []string{"users", "profiles", "posts", "articles", "wiki", "wishes", "comments", "categories", "tags", "benben", "agreements", "wikiVersions"} {
		v, ok := s[n]
		if !ok && (n == "benben" || n == "agreements" || n == "wikiVersions") {
			continue
		}
		if len(v) == 0 || v[0] != '[' {
			return false
		}
	}
	return true
}
func newStore(dir, origin string, h http.Handler) (*store, error) {
	if e := os.MkdirAll(filepath.Join(dir, "offline-assets-v1"), 0700); e != nil {
		return nil, e
	}
	s := &store{dir: dir, origin: origin, secret: secret(), state: json.RawMessage("null"), idx: index{Entries: map[string]resource{}}, wanted: map[string]resource{}, static: h, hot: map[string][]byte{}}
	b, e := os.ReadFile(filepath.Join(dir, "offline-public-v1.json"))
	if e == nil {
		var old struct {
			Enabled  bool            `json:"enabled"`
			Snapshot json.RawMessage `json:"snapshot"`
		}
		if e = json.Unmarshal(b, &old); e != nil {
			return nil, e
		}
		s.enabled = old.Enabled
		if validSnapshot(old.Snapshot) {
			s.state = old.Snapshot
		}
	} else if !os.IsNotExist(e) {
		return nil, e
	}
	b, e = os.ReadFile(filepath.Join(dir, "offline-assets-v1", "index.json"))
	if e == nil {
		if e = json.Unmarshal(b, &s.idx); e != nil {
			return nil, e
		}
		if s.idx.Entries == nil {
			s.idx.Entries = map[string]resource{}
		}
		for _, r := range s.idx.Plan {
			if validResource(r) {
				s.wanted[key(r.URL)] = r
			}
		}
		for k, r := range s.idx.Entries {
			if !assetKey.MatchString(k) || key(r.URL) != k || !validResource(r) || !validAssetMeta(r) {
				delete(s.idx.Entries, k)
			}
		}
	} else if !os.IsNotExist(e) {
		return nil, e
	}
	if e = s.replayJournal(); e != nil {
		return nil, e
	}
	return s, nil
}
func validResource(r resource) bool {
	u, e := url.Parse(r.URL)
	return e == nil && u.Scheme == "https" && u.Host != "" && u.User == nil && u.Fragment == "" && len(r.URL) <= 4096 && (r.Kind == "image" || r.Kind == "emoji" || r.Kind == "attachment")
}
func (s *store) snapshot() map[string]any {
	return map[string]any{"enabled": s.enabled, "snapshot": s.state}
}
func (s *store) saveState(enabled bool, raw json.RawMessage) (any, error) {
	b, e := json.Marshal(map[string]any{"enabled": enabled, "snapshot": raw})
	if e != nil {
		return nil, e
	}
	if e = atomicWrite(filepath.Join(s.dir, "offline-public-v1.json"), b); e != nil {
		return nil, e
	}
	s.enabled = enabled
	s.state = raw
	return s.snapshot(), nil
}
func (s *store) path(k string) string { return filepath.Join(s.dir, "offline-assets-v1", k) }
func (s *store) withHref(r resource) resource {
	r.Href = "/__offline_asset/" + s.secret + "/" + key(r.URL)
	return r
}
func (s *store) refreshAssets() error {
	files, e := os.ReadDir(s.path(""))
	if e != nil {
		return e
	}
	valid := map[string]bool{}
	for _, f := range files {
		k := f.Name()
		r, ok := s.idx.Entries[k]
		if !ok {
			continue
		}
		st, e := f.Info()
		if e == nil && st.Mode().IsRegular() && st.Size() == r.Size {
			valid[k] = true
		}
	}
	for k := range s.idx.Entries {
		if !valid[k] {
			delete(s.idx.Entries, k)
			s.forgetHot(k)
		}
	}
	s.assetsChecked = true
	return nil
}
func (s *store) status() map[string]any {
	a := []resource{}
	for _, r := range s.idx.Entries {
		a = append(a, s.withHref(r))
	}
	return map[string]any{"entries": a, "total": len(s.wanted), "skipped": s.idx.Skipped}
}
func validAssetMeta(r resource) bool {
	return r.Size > 0 && r.Size <= maxAsset(r) && ((r.Kind == "attachment" && r.Mime == "application/octet-stream") || (r.Kind != "attachment" && imageMime.MatchString(r.Mime)))
}
func maxAsset(r resource) int64 {
	if r.Kind == "attachment" {
		return 100 << 20
	}
	return 20 << 20
}

var imageMime = regexp.MustCompile("^image/(png|jpeg|gif|webp|avif|bmp|x-icon|vnd\\.microsoft\\.icon|svg\\+xml)$")

func (s *store) saveAsset(r resource, b []byte) (resource, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	k := key(r.URL)
	v, ok := s.wanted[k]
	if !s.enabled || !ok || v.Kind != r.Kind || !validResource(r) {
		return resource{}, errors.New("resource not in enabled plan")
	}
	if len(b) == 0 || int64(len(b)) > maxAsset(r) {
		return resource{}, errors.New("invalid resource size")
	}
	r.Mime = strings.ToLower(strings.TrimSpace(strings.Split(r.Mime, ";")[0]))
	if r.Kind == "attachment" {
		r.Mime = "application/octet-stream"
	} else if !imageMime.MatchString(r.Mime) {
		return resource{}, errors.New("unsupported image type")
	}
	r.Name = strings.Map(func(ch rune) rune {
		if ch < 32 || ch == 127 || ch == '/' || ch == '\\' {
			return '_'
		}
		return ch
	}, r.Name)
	if r.Name == "" {
		r.Name = "attachment"
	}
	if len([]rune(r.Name)) > 180 {
		r.Name = string([]rune(r.Name)[:180])
	}
	r.Size = int64(len(b))
	r.Href = ""
	if e := atomicWrite(s.path(k), b); e != nil {
		return resource{}, e
	}
	if s.idx.Generation == "" {
		if e := s.persist(s.idx); e != nil {
			return resource{}, e
		}
	}
	if e := s.appendAsset(k, r); e != nil {
		return resource{}, e
	}
	s.idx.Entries[k] = r
	s.forgetHot(k)
	if r.Kind != "attachment" {
		s.rememberHot(k, b)
	}
	return s.withHref(r), nil
}
func allowedProject(r resource, u *url.URL) bool {
	if !validResource(r) || u.Host != projectHost || u.Scheme != "https" || u.User != nil || u.Fragment != "" {
		return false
	}
	if r.Kind == "attachment" {
		return attachmentPath.MatchString(u.Path)
	}
	return strings.HasPrefix(u.Path, "/storage/v1/object/public/images/")
}
func (s *store) download(r resource) (any, error) {
	u, e := url.Parse(r.URL)
	if e != nil || !allowedProject(r, u) {
		return nil, errors.New("unsupported project resource")
	}
	s.mu.Lock()
	ok := s.enabled && s.wanted[key(r.URL)].Kind == r.Kind
	s.mu.Unlock()
	if !ok {
		return nil, errors.New("resource not in plan")
	}
	c := http.Client{Timeout: 180 * time.Second, CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if r.Kind != "attachment" || len(via) != 1 || req.URL.Scheme != "https" || req.URL.Host != projectHost || req.URL.User != nil || !strings.HasPrefix(req.URL.Path, "/storage/v1/object/sign/files/") {
			return errors.New("untrusted redirect")
		}
		return nil
	}}
	resp, e := c.Get(r.URL)
	if e != nil {
		return nil, errors.New("resource download failed")
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return nil, fmt.Errorf("resource HTTP %d", resp.StatusCode)
	}
	b, e := io.ReadAll(io.LimitReader(resp.Body, maxAsset(r)+1))
	if e != nil {
		return nil, e
	}
	r.Mime = resp.Header.Get("Content-Type")
	if _, p, e := mime.ParseMediaType(resp.Header.Get("Content-Disposition")); e == nil && p["filename"] != "" {
		r.Name = p["filename"]
	}
	return s.saveAsset(r, b)
}

type notification struct {
	Title string
	Body  string
	Href  string
}

func (s *store) rpc(method string, b []byte) (any, error) {
	if method == "showNotification" {
		var n notification
		if e := json.Unmarshal(b, &n); e != nil {
			return nil, e
		}
		base, _ := url.Parse(s.origin)
		target, e := base.Parse(n.Href)
		if e != nil || target.Scheme != base.Scheme || target.Host != base.Host || target.User != nil {
			return false, nil
		}
		n.Href = target.String()
		if s.notify == nil {
			return false, nil
		}
		return s.notify(n), nil
	}

	if method == "offlineAssetDownload" {
		var r resource
		if e := json.Unmarshal(b, &r); e != nil {
			return nil, e
		}
		return s.download(r)
	}
	if method == "openExternal" {
		var raw string
		if e := json.Unmarshal(b, &raw); e != nil {
			return nil, e
		}
		u, e := url.Parse(raw)
		if e != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") || u.User != nil {
			return nil, errors.New("unsupported link")
		}
		if s.openExternal == nil {
			return nil, errors.New("external links unavailable")
		}
		return nil, s.openExternal(raw)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	switch method {
	case "offlineRead":
		return s.snapshot(), nil
	case "offlineEnable":
		var v bool
		if e := json.Unmarshal(b, &v); e != nil {
			return nil, e
		}
		return s.saveState(v, s.state)
	case "offlineSave":
		if !s.enabled || !validSnapshot(b) {
			return nil, errors.New("invalid snapshot or disabled")
		}
		return s.saveState(true, b)
	case "offlineAssetsRead":
		if !s.assetsChecked {
			if e := s.refreshAssets(); e != nil {
				return nil, e
			}
		}
		return s.status(), nil
	case "offlineAssetsPlan":
		if !s.enabled {
			return nil, errors.New("offline disabled")
		}
		var p plan
		if e := json.Unmarshal(b, &p); e != nil {
			return nil, e
		}
		if len(p.Items) > 20000 {
			return nil, errors.New("too many resources")
		}
		if e := s.refreshAssets(); e != nil {
			return nil, e
		}
		next := index{Entries: map[string]resource{}, Plan: []resource{}, Skipped: max(0, min(20000, p.Skipped))}
		wanted := map[string]resource{}
		for _, r := range p.Items {
			if validResource(r) {
				k := key(r.URL)
				wanted[k] = r
				if old, ok := s.idx.Entries[k]; ok && old.Kind == r.Kind {
					next.Entries[k] = old
				}
			}
		}
		for _, r := range wanted {
			next.Plan = append(next.Plan, r)
		}
		if next.Skipped == s.idx.Skipped && len(wanted) == len(s.wanted) {
			same := true
			for k, v := range wanted {
				if s.wanted[k].Kind != v.Kind {
					same = false
					break
				}
			}
			if same {
				return s.status(), nil
			}
		}
		if e := s.persist(next); e != nil {
			return nil, e
		}
		s.wanted = wanted
		for k := range s.hot {
			if _, ok := next.Entries[k]; !ok {
				s.forgetHot(k)
			}
		}
		// Publish the revocation first; then remove only known content files.
		files, _ := os.ReadDir(s.path(""))
		for _, f := range files {
			if assetKey.MatchString(f.Name()) {
				if _, ok := next.Entries[f.Name()]; !ok {
					_ = os.Remove(s.path(f.Name()))
				}
			}
		}
		return s.status(), nil
	}
	return nil, errors.New("unknown desktop method")
}
func (s *store) forgetHot(k string) {
	if b, ok := s.hot[k]; ok {
		s.hotBytes -= len(b)
		delete(s.hot, k)
	}
	for i, v := range s.hotOrder {
		if v == k {
			s.hotOrder = append(s.hotOrder[:i], s.hotOrder[i+1:]...)
			break
		}
	}
}
func (s *store) rememberHot(k string, b []byte) {
	if len(b) > 2<<20 {
		return
	}
	s.forgetHot(k)
	for s.hotBytes+len(b) > 32<<20 && len(s.hotOrder) > 0 {
		s.forgetHot(s.hotOrder[0])
	}
	s.hot[k] = b
	s.hotBytes += len(b)
	s.hotOrder = append(s.hotOrder, k)
}
func (s *store) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	if r.Host != strings.TrimPrefix(s.origin, "http://") {
		http.Error(w, "Forbidden host", 403)
		return
	}
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if strings.HasPrefix(r.URL.Path, "/__community_bridge/") {
		w.Header().Set("Cache-Control", "no-store")
		if r.Method != "POST" || r.Header.Get("Origin") != s.origin || r.Header.Get("X-Community-Token") != s.secret {
			http.Error(w, "Unauthorized", 403)
			return
		}
		var result any
		var e error
		m := strings.TrimPrefix(r.URL.Path, "/__community_bridge/")
		if m == "offlineAssetSave" {
			var item resource
			raw, err := url.QueryUnescape(r.Header.Get("X-Community-Asset"))
			if err != nil || json.Unmarshal([]byte(raw), &item) != nil {
				http.Error(w, "Invalid asset", 400)
				return
			}
			b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxAsset(item)))
			if err != nil {
				http.Error(w, "Asset too large", 413)
				return
			}
			result, e = s.saveAsset(item, b)
		} else {
			b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxSnapshot))
			if err != nil {
				http.Error(w, "Request too large", 413)
				return
			}
			result, e = s.rpc(m, b)
		}
		w.Header().Set("Content-Type", "application/json")
		if e != nil {
			w.WriteHeader(400)
			_ = json.NewEncoder(w).Encode(map[string]string{"error": e.Error()})
			return
		}
		_ = json.NewEncoder(w).Encode(result)
		return
	}
	if strings.HasPrefix(r.URL.Path, "/__offline_asset/") {
		p := strings.Split(strings.TrimPrefix(r.URL.Path, "/__offline_asset/"), "/")
		if len(p) != 2 || p[0] != s.secret || !assetKey.MatchString(p[1]) || (r.Method != "GET" && r.Method != "HEAD") {
			http.NotFound(w, r)
			return
		}
		s.mu.Lock()
		item, ok := s.idx.Entries[p[1]]
		enabled := s.enabled
		s.mu.Unlock()
		if !ok || !enabled {
			http.NotFound(w, r)
			return
		}
		if item.Kind != "attachment" && item.Size <= 2<<20 && r.Method == "GET" {
			s.mu.Lock()
			cached := s.hot[p[1]]
			s.mu.Unlock()
			if cached == nil {
				b, e := os.ReadFile(s.path(p[1]))
				if e != nil || int64(len(b)) != item.Size {
					http.NotFound(w, r)
					return
				}
				s.mu.Lock()
				if !s.enabled || s.idx.Entries[p[1]] != item {
					s.mu.Unlock()
					http.NotFound(w, r)
					return
				}
				s.rememberHot(p[1], b)
				s.mu.Unlock()
				cached = b
			}
			s.mu.Lock()
			valid := s.enabled && s.idx.Entries[p[1]] == item
			s.mu.Unlock()
			if !valid {
				http.NotFound(w, r)
				return
			}
			w.Header().Set("Content-Type", item.Mime)
			w.Header().Set("Cache-Control", "no-store")
			w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
			w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
			http.ServeContent(w, r, item.Name, time.Time{}, bytes.NewReader(cached))
			return
		}
		f, e := os.Open(s.path(p[1]))
		if e != nil {
			http.NotFound(w, r)
			return
		}
		defer f.Close()
		st, e := f.Stat()
		if e != nil || !st.Mode().IsRegular() || st.Size() != item.Size {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", item.Mime)
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; sandbox")
		w.Header().Set("Cross-Origin-Resource-Policy", "same-origin")
		if item.Kind == "attachment" {
			w.Header().Set("Content-Disposition", "attachment; filename*=UTF-8''"+strings.ReplaceAll(url.QueryEscape(item.Name), "+", "%20"))
		}
		http.ServeContent(w, r, item.Name, st.ModTime(), f)
		return
	}
	s.static.ServeHTTP(w, r)
}
func bridgeScript(origin, token string) string {
	a, _ := json.Marshal(origin)
	b, _ := json.Marshal(token)
	return "(()=>{if(window!==window.top||location.origin!==" + string(a) + ")return;const t=" + string(b) + ";" + `const call=async(n,v)=>{const r=await fetch('/__community_bridge/'+n,{method:'POST',headers:{'X-Community-Token':t,'Content-Type':'application/json'},body:JSON.stringify(v??null)});const d=await r.json();if(!r.ok)throw Error(d.error||'Desktop request failed');return d};const api={isElectron:true};for(const n of ['offlineRead','offlineEnable','offlineSave','offlineAssetsRead','offlineAssetsPlan','offlineAssetDownload','showNotification','openExternal'])api[n]=v=>call(n,v);api.offlineAssetSave=async(item,bytes)=>{const r=await fetch('/__community_bridge/offlineAssetSave',{method:'POST',headers:{'X-Community-Token':t,'X-Community-Asset':encodeURIComponent(JSON.stringify(item))},body:bytes});const d=await r.json();if(!r.ok)throw Error(d.error||'Asset save failed');return d};Object.defineProperty(window,'electronAPI',{value:Object.freeze(api),configurable:false});})();`
}

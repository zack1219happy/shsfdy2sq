package main

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"io"
	"mime"
	"net/http"
	"path"
	"strings"
	"sync"
)

//go:embed payload.zip
var payload []byte

type staticEntry struct {
	file *zip.File
	once sync.Once
	data []byte
	err  error
}

func newStatic(data []byte) (http.Handler, error) {
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, err
	}
	files := map[string]*staticEntry{}
	for _, f := range z.File {
		if f.FileInfo().IsDir() {
			continue
		}
		if f.UncompressedSize64 > 32<<20 {
			return nil, zip.ErrFormat
		}
		files["/"+f.Name] = &staticEntry{file: f}
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "GET" && r.Method != "HEAD" {
			http.Error(w, "Method not allowed", 405)
			return
		}
		n := r.URL.Path
		if strings.Contains(n, "\\") || strings.Contains(n, "\x00") || strings.Contains(n, "/../") || strings.HasSuffix(n, "/..") {
			http.Error(w, "Forbidden", 403)
			return
		}
		if strings.HasPrefix(n, "/shsfdy2sq/") {
			n = strings.TrimPrefix(n, "/shsfdy2sq")
		}
		n = path.Clean(n)
		f := files[n]
		if f == nil {
			f = files[strings.TrimRight(n, "/")+"/index.html"]
		}
		if f == nil {
			http.NotFound(w, r)
			return
		}
		f.once.Do(func() {
			rd, e := f.file.Open()
			if e != nil {
				f.err = e
				return
			}
			defer rd.Close()
			f.data, f.err = io.ReadAll(rd)
		})
		if f.err != nil {
			http.Error(w, "Invalid embedded resource", 500)
			return
		}
		ext := path.Ext(f.file.Name)
		typ := mime.TypeByExtension(ext)
		switch ext {
		case ".js":
			typ = "text/javascript"
		case ".css":
			typ = "text/css; charset=utf-8"
		case ".json":
			typ = "application/json"
		case ".woff2":
			typ = "font/woff2"
		case ".woff":
			typ = "font/woff"
		}
		if typ == "" {
			typ = "application/octet-stream"
		}
		w.Header().Set("Content-Type", typ)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		http.ServeContent(w, r, f.file.Name, f.file.Modified, bytes.NewReader(f.data))
	}), nil
}

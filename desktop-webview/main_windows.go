//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	webview "github.com/jchv/go-webview2"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"time"
	"unsafe"
)

var user32 = syscall.NewLazyDLL("user32.dll")
var shell32 = syscall.NewLazyDLL("shell32.dll")
var kernel32 = syscall.NewLazyDLL("kernel32.dll")

func processDead(pid int) bool {
	h, _, e := kernel32.NewProc("OpenProcess").Call(0x1000, 0, uintptr(pid))
	if h == 0 {
		return errors.Is(e, syscall.Errno(87))
	}
	defer kernel32.NewProc("CloseHandle").Call(h)
	var code uint32
	ok, _, _ := kernel32.NewProc("GetExitCodeProcess").Call(h, uintptr(unsafe.Pointer(&code)))
	return ok != 0 && code != 259
}

func textPtr(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }
func alert(s string) {
	user32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(textPtr(s))), uintptr(unsafe.Pointer(textPtr("二旦社区 WebView2 试验版"))), 0x10)
}
func openLink(raw string) error {
	n, _, _ := shell32.NewProc("ShellExecuteW").Call(0, uintptr(unsafe.Pointer(textPtr("open"))), uintptr(unsafe.Pointer(textPtr(raw))), 0, 0, 1)
	if n <= 32 {
		return fmt.Errorf("无法打开外部链接")
	}
	return nil
}
func run() error {
	exe, e := os.Executable()
	if e != nil {
		return e
	}
	// Isolated experimental profile: never mutate the existing Electron data.
	root := filepath.Dir(exe)
	dir, e := configuredDataDir(root)
	if e != nil {
		return e
	}
	if e = verifyDataDir(root, dir); e != nil {
		return e
	}

	h, e := newStatic(payload)
	if e != nil {
		return e
	}
	l, e := net.Listen("tcp4", "127.0.0.1:3456")
	if e != nil {
		return fmt.Errorf("本地端口被占用，请先退出其他社区客户端: %w", e)
	}
	defer l.Close()
	// Prompt only when no WebView profile exists; retain the original Electron directory.
	if _, e := os.Stat(dir); os.IsNotExist(e) {
		legacy := legacyDataDir(filepath.Dir(exe))
		if _, e := os.Stat(filepath.Join(legacy, "offline-public-v1.json")); e == nil {
			choice, _, _ := user32.NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(textPtr("发现旧版离线资料。是否复制到 WebView2 数据目录？原资料保留，登录需要重新进行。"))), uintptr(unsafe.Pointer(textPtr("二旦社区"))), 0x24)
			if choice == 6 {
				if e = copyPublicData(legacy, dir); e != nil {
					return fmt.Errorf("离线资料迁移失败: %w", e)
				}
			}
		}
	}
	if e = os.MkdirAll(dir, 0700); e != nil {
		return e
	}
	if e = os.WriteFile(filepath.Join(dir, ".community-webview-data"), []byte("webview-data-v1"), 0600); e != nil {
		return e
	}
	s, e := newStore(dir, "http://localhost:3456", h)
	if e != nil {
		return e
	}
	s.openExternal = openLink
	srv := &http.Server{Handler: s, ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 30 * time.Second}
	tempRoot, e := filepath.EvalSymlinks(os.TempDir())
	if e != nil {
		return e
	}
	go cleanupCaches(tempRoot, time.Now(), processDead)
	cache, e := createCache(tempRoot)
	if e != nil {
		return e
	}
	defer os.RemoveAll(cache)
	// Keep the durable WebView profile with the USB. Only move discardable cache.
	if e = os.Setenv("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS", "--disk-cache-dir=\""+cache+"\" --disable-gpu-shader-disk-cache"); e != nil {
		return e
	}
	initial := initialWindowRect(systemDPI(), primaryWorkArea())
	w := webview.NewWithOptions(webview.WebViewOptions{DataPath: filepath.Join(dir, "profile"), AutoFocus: true, WindowOptions: webview.WindowOptions{Title: "二旦社区 · WebView2 试验版", Width: uint(initial.width()), Height: uint(initial.height()), Center: true}})
	if w == nil {
		return fmt.Errorf("WebView2 初始化失败。请确认已安装 Microsoft Edge WebView2 Runtime")
	}
	defer w.Destroy()
	if e = installDPI(w); e != nil {
		return e
	}
	tray, err := installTray(w, dir, func() (string, error) { return s.backupPublic(backupLocation(dir)) })
	if err == nil {
		defer tray.close()
		s.notify = tray.notify
		tray.changeLocation = func() error {
			chosen := chooseFolder(tray.hwnd)
			if chosen == "" || samePath(chosen, dir) {
				return nil
			}
			if e := verifyDataDir(root, chosen); e != nil {
				return e
			}
			choice, _, _ := user32.NewProc("MessageBoxW").Call(tray.hwnd, uintptr(unsafe.Pointer(textPtr("将在下次启动使用所选目录。当前登录、草稿和离线资料保留在原目录；可随时切回。是否保存设置并退出？"))), uintptr(unsafe.Pointer(textPtr("更改数据目录"))), 0x24)
			if choice != 6 {
				return nil
			}
			if e := rememberDataDir(root, chosen); e != nil {
				return e
			}
			tray.quitting = true
			user32.NewProc("PostMessageW").Call(tray.hwnd, 0x10, 0, 0)
			return nil
		}

	}
	go srv.Serve(l)
	defer func() {
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		if srv.Shutdown(ctx) != nil {
			_ = srv.Close()
		}
	}()
	w.Init(bridgeScript(s.origin, s.secret))
	w.Navigate(s.origin)
	w.Run()
	return nil
}
func main() {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if e := run(); e != nil {
		alert(e.Error())
	}
}

//go:build windows

package main

import (
	"errors"
	"fmt"
	webview "github.com/jchv/go-webview2"
	"path/filepath"
	"syscall"
	"time"
	"unsafe"
)

const trayMessage = 0x8000 + 42
const (
	nimAdd     = 0
	nimModify  = 1
	nimDelete  = 2
	nifMessage = 1
	nifIcon    = 2
	nifTip     = 4
	nifInfo    = 16
)

type notifyIconData struct {
	Size                uint32
	Window              uintptr
	ID, Flags, Callback uint32
	Icon                uintptr
	Tip                 [128]uint16
	State, StateMask    uint32
	Info                [256]uint16
	Timeout             uint32
	InfoTitle           [64]uint16
	InfoFlags           uint32
	GUID                [16]byte
	BalloonIcon         uintptr
}
type point struct{ X, Y int32 }
type nativeTray struct {
	changeLocation      func() error
	w                   webview.WebView
	hwnd, proc          uintptr
	icon                notifyIconData
	installed, quitting bool
	target              string
	taskbarCreated      uint32
	dataDir             string
	backup              func() (string, error)
}

var comctl32 = syscall.NewLazyDLL("comctl32.dll")

func setText(dst []uint16, s string) {
	for i := range dst {
		dst[i] = 0
	}
	v, e := syscall.UTF16FromString(s)
	if e != nil {
		return
	}
	n := copy(dst[:len(dst)-1], v[:len(v)-1])
	if n > 0 && dst[n-1] >= 0xd800 && dst[n-1] <= 0xdbff {
		dst[n-1] = 0
	}
}
func (t *nativeTray) update(cmd uintptr) bool {
	ok, _, _ := shell32.NewProc("Shell_NotifyIconW").Call(cmd, uintptr(unsafe.Pointer(&t.icon)))
	return ok != 0
}
func installTray(w webview.WebView, dir string, backup func() (string, error)) (*nativeTray, error) {
	t := &nativeTray{w: w, hwnd: uintptr(w.Window()), dataDir: dir, backup: backup}
	ico, _, _ := user32.NewProc("LoadIconW").Call(0, 32512)
	t.icon = notifyIconData{Window: t.hwnd, ID: 1, Flags: nifMessage | nifIcon | nifTip, Callback: trayMessage, Icon: ico}
	t.icon.Size = uint32(unsafe.Sizeof(t.icon))
	setText(t.icon.Tip[:], "二旦社区")
	msg, _, _ := user32.NewProc("RegisterWindowMessageW").Call(uintptr(unsafe.Pointer(textPtr("TaskbarCreated"))))
	t.taskbarCreated = uint32(msg)
	t.proc = syscall.NewCallback(t.wndproc)
	ok, _, _ := comctl32.NewProc("SetWindowSubclass").Call(t.hwnd, t.proc, 1, 0)
	if ok == 0 {
		return nil, errors.New("无法安装窗口托盘回调")
	}
	if !t.update(nimAdd) {
		comctl32.NewProc("RemoveWindowSubclass").Call(t.hwnd, t.proc, 1)
		return nil, errors.New("无法创建系统托盘")
	}
	t.installed = true
	return t, nil
}
func (t *nativeTray) close() {
	if t.installed {
		t.update(nimDelete)
		t.installed = false
	}
	comctl32.NewProc("RemoveWindowSubclass").Call(t.hwnd, t.proc, 1)
}
func (t *nativeTray) reveal() {
	user32.NewProc("ShowWindow").Call(t.hwnd, 9)
	user32.NewProc("SetForegroundWindow").Call(t.hwnd)
}
func (t *nativeTray) menu() {
	m, _, _ := user32.NewProc("CreatePopupMenu").Call()
	if m == 0 {
		return
	}
	defer user32.NewProc("DestroyMenu").Call(m)
	for i, v := range []string{"打开二旦社区", "打开数据目录", "备份离线资料", "更改数据目录…", "退出"} {
		user32.NewProc("AppendMenuW").Call(m, 0, uintptr(i+1), uintptr(unsafe.Pointer(textPtr(v))))
	}
	var p point
	user32.NewProc("GetCursorPos").Call(uintptr(unsafe.Pointer(&p)))
	user32.NewProc("SetForegroundWindow").Call(t.hwnd)
	cmd, _, _ := user32.NewProc("TrackPopupMenu").Call(m, 0x100|2, uintptr(p.X), uintptr(p.Y), 0, t.hwnd, 0)
	user32.NewProc("PostMessageW").Call(t.hwnd, 0, 0, 0)
	switch cmd {
	case 1:
		t.reveal()
	case 2:
		shell32.NewProc("ShellExecuteW").Call(0, uintptr(unsafe.Pointer(textPtr("open"))), uintptr(unsafe.Pointer(textPtr(t.dataDir))), 0, 0, 1)
	case 3:
		go func() {
			p, e := t.backup()
			t.w.Dispatch(func() {
				if e != nil {
					alert("备份失败：" + e.Error())
				} else {
					user32.NewProc("MessageBoxW").Call(t.hwnd, uintptr(unsafe.Pointer(textPtr("离线资料已备份至："+p))), uintptr(unsafe.Pointer(textPtr("二旦社区"))), 0x40)
				}
			})
		}()
	case 4:
		if t.changeLocation != nil {
			if e := t.changeLocation(); e != nil {
				alert(e.Error())
			}
		}
	case 5:
		t.quitting = true
		user32.NewProc("PostMessageW").Call(t.hwnd, 0x10, 0, 0)
	}
}
func (t *nativeTray) wndproc(hwnd, msg, wp, lp, id, ref uintptr) uintptr {
	switch {
	case msg == 0x10 && !t.quitting && t.installed:
		user32.NewProc("ShowWindow").Call(hwnd, 0)
		return 0
	case msg == trayMessage:
		switch lp & 0xffff {
		case 0x202, 0x203:
			t.reveal()
		case 0x205, 0x7b:
			t.menu()
		case 0x405:
			t.reveal()
			if t.target != "" {
				t.w.Navigate(t.target)
				t.target = ""
			}
		}
		return 0
	case t.taskbarCreated != 0 && uint32(msg) == t.taskbarCreated:
		t.icon.Flags = nifMessage | nifIcon | nifTip
		t.installed = t.update(nimAdd)
	case msg == 0x82:
		t.close()
	}
	r, _, _ := comctl32.NewProc("DefSubclassProc").Call(hwnd, msg, wp, lp)
	return r
}
func (t *nativeTray) notify(n notification) bool {
	result := make(chan bool, 1)
	t.w.Dispatch(func() {
		visible, _, _ := user32.NewProc("IsWindowVisible").Call(t.hwnd)
		iconic, _, _ := user32.NewProc("IsIconic").Call(t.hwnd)
		fg, _, _ := user32.NewProc("GetForegroundWindow").Call()
		if !t.installed || t.quitting || (visible != 0 && iconic == 0 && fg == t.hwnd) {
			result <- false
			return
		}
		t.icon.Flags = nifInfo
		setText(t.icon.InfoTitle[:], n.Title)
		setText(t.icon.Info[:], n.Body)
		t.icon.InfoFlags = 1
		t.icon.Timeout = 5000
		t.target = n.Href
		result <- t.update(nimModify)
		t.icon.Flags = nifMessage | nifIcon | nifTip
	})
	select {
	case ok := <-result:
		return ok
	case <-time.After(2 * time.Second):
		return false
	}
}
func backupLocation(dir string) string {
	return filepath.Join(filepath.Dir(dir), fmt.Sprintf("webview-backup-%s", time.Now().Format("20060102-150405.000")))
}

type browseInfo struct {
	Owner    uintptr
	Root     uintptr
	Display  *uint16
	Title    *uint16
	Flags    uint32
	Callback uintptr
	Param    uintptr
	Image    int32
}

func chooseFolder(hwnd uintptr) string {
	var display [260]uint16
	bi := browseInfo{Owner: hwnd, Display: &display[0], Title: textPtr("选择空目录或已有 WebView2 数据目录"), Flags: 0x0001 | 0x0040}
	pidl, _, _ := shell32.NewProc("SHBrowseForFolderW").Call(uintptr(unsafe.Pointer(&bi)))
	if pidl == 0 {
		return ""
	}
	defer syscall.NewLazyDLL("ole32.dll").NewProc("CoTaskMemFree").Call(pidl)
	var buf [260]uint16
	ok, _, _ := shell32.NewProc("SHGetPathFromIDListW").Call(pidl, uintptr(unsafe.Pointer(&buf[0])))
	if ok == 0 {
		return ""
	}
	return syscall.UTF16ToString(buf[:])
}
